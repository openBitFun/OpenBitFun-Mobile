//! Dedicated MiniApp generator / editor / repair subagent runtime.
//!
//! Isolates OpenUI Lang / HtmlView generation into a dedicated `obf-agent-runtime`
//! agent & session so the main Bifang conversation stays fast, small, and free
//! of heavy UI-language instructions.

use crate::events::{EventHub, NativeEvent};
use crate::miniapp_prompt::{
    build_miniapp_subagent_instructions, build_repair_prompt, summarize_state_schema,
};
use crate::runtime::{host_capabilities_json, BoxedProvider};
use crate::secret_store::SecretStore;
use crate::storage::{LocalStore, StoredMiniApp};
use anyhow::{anyhow, ensure, Result};
use obf_agent_core::ModelProvider;
use obf_agent_runtime::{
    AgentBuilder, CancellationToken, PermissionReply, Tool, ToolContext, TurnEvent, TurnOutcome,
};
use schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use uuid::Uuid;

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

#[derive(Clone)]
pub struct MiniAppSubagentDeps {
    pub store: Arc<LocalStore>,
    pub secrets: Arc<dyn SecretStore>,
    pub events: Arc<EventHub>,
    pub workspace_root: PathBuf,
    pub data_root: PathBuf,
    pub override_provider: Option<Arc<dyn Fn() -> Box<dyn ModelProvider> + Send + Sync>>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct SubmitMiniAppSourceArgs {
    /// Short user-facing title (1-80 chars).
    #[serde(default)]
    title: Option<String>,
    /// Brief description of what the mini app does.
    #[serde(default)]
    description: Option<String>,
    /// Complete OpenUI Lang program starting with `root = Page(...)`.
    source: String,
    /// Optional initial JSON object matching `$var` state declarations.
    #[serde(default)]
    values: Option<Value>,
}

#[derive(Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct SubmitMiniAppPatchArgs {
    /// Optional updated title.
    #[serde(default)]
    title: Option<String>,
    /// Optional updated description.
    #[serde(default)]
    description: Option<String>,
    /// Changed or new OpenUI Lang statements, or complete program when `full_rewrite` is true.
    patch_source: String,
    /// Set true only when replacing the entire program from scratch.
    #[serde(default)]
    full_rewrite: Option<bool>,
    /// Optional initial values for newly introduced `$var` state declarations.
    #[serde(default)]
    values: Option<Value>,
}

#[derive(Clone, Debug)]
struct SubmittedCandidate {
    title: Option<String>,
    description: Option<String>,
    source: String,
    full_rewrite: bool,
    values_json: Option<String>,
}

fn push_miniapp_event(events: &EventHub, conversation_id: &str, app: &StoredMiniApp) {
    events.push(NativeEvent::MiniAppUpdated {
        conversation_id: conversation_id.to_string(),
        app_id: app.id.clone(),
        title: app.title.clone(),
        description: app.description.clone(),
        kind: app.kind.clone(),
        source_revision: app.source_revision,
        candidate_revision: app.candidate_revision,
        phase: app.status.clone(),
        repair_attempt: app.repair_attempts,
        detail: app.status_detail.clone(),
        saved: app.saved,
        can_revert: app.prev_source.is_some(),
    });
}

fn non_empty_trimmed(opt: Option<&str>, max_chars: usize) -> Option<String> {
    opt.map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= max_chars)
        .map(str::to_string)
}

fn sanitize_values_json(values: Option<Value>) -> Option<String> {
    match values {
        Some(v) if v.is_object() => Some(v.to_string()),
        _ => None,
    }
}

/// Fallback extractor when a model emits raw OpenUI Lang in text instead of invoking the submit tool.
pub(crate) fn extract_fallback_openui(text: &str) -> Option<String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }

    // Prefer fenced block if present and contains `root =`.
    let mut cursor = trimmed;
    while let Some(start) = cursor.find("```") {
        let after_ticks = &cursor[start + 3..];
        let body_start = after_ticks.find('\n').map(|i| i + 1).unwrap_or(0);
        let body_and_rest = &after_ticks[body_start..];
        if let Some(end) = body_and_rest.find("```") {
            let block = body_and_rest[..end].trim();
            if block.contains("root =") {
                return Some(block.to_string());
            }
            cursor = &body_and_rest[end + 3..];
        } else {
            break;
        }
    }

    // Otherwise check from the first `root =` line or any line assignment when `root =` appears.
    if trimmed.contains("root =") {
        let lines: Vec<&str> = trimmed
            .lines()
            .skip_while(|l| {
                let lt = l.trim_start();
                !lt.starts_with("root =") && !lt.starts_with('$')
            })
            .collect();
        let candidate = lines.join("\n").trim().to_string();
        if candidate.contains("root =") {
            return Some(candidate);
        }
    }
    None
}

impl MiniAppSubagentDeps {
    pub fn build_provider(&self) -> Result<Box<dyn ModelProvider>> {
        if let Some(factory) = &self.override_provider {
            return Ok(factory());
        }
        let settings = self.store.load_model_settings()?;
        settings.build_model_provider(self.secrets.as_ref())
    }

    async fn run_subagent_turn(
        &self,
        edit_mode: bool,
        prompt: String,
        cancel: CancellationToken,
        on_progress: &(dyn Fn(&str) + Send + Sync),
    ) -> Result<SubmittedCandidate> {
        let provider = self.build_provider()?;
        let instructions = build_miniapp_subagent_instructions(host_capabilities_json(), edit_mode);
        let captured = Arc::new(Mutex::new(None::<SubmittedCandidate>));

        let submit_tool = if edit_mode {
            let slot = Arc::clone(&captured);
            Tool::new(
                "submit_miniapp_patch",
                "Submit the updated OpenUI Lang patch or full rewrite for the mini app.",
                move |args: SubmitMiniAppPatchArgs, _ctx: ToolContext| {
                    let slot = Arc::clone(&slot);
                    async move {
                        let source = args.patch_source.trim().to_string();
                        ensure!(
                            !source.is_empty() && source.len() <= 256 * 1024,
                            "提交的小应用补丁为空或超出 256 KiB 限制"
                        );
                        *slot.lock().expect("captured miniapp lock") = Some(SubmittedCandidate {
                            title: non_empty_trimmed(args.title.as_deref(), 80),
                            description: non_empty_trimmed(args.description.as_deref(), 240),
                            source,
                            full_rewrite: args.full_rewrite.unwrap_or(false),
                            values_json: sanitize_values_json(args.values),
                        });
                        Ok(json!({ "accepted": true }))
                    }
                },
            )?
        } else {
            let slot = Arc::clone(&captured);
            Tool::new(
                "submit_miniapp_source",
                "Submit the generated OpenUI Lang source for the new mini app.",
                move |args: SubmitMiniAppSourceArgs, _ctx: ToolContext| {
                    let slot = Arc::clone(&slot);
                    async move {
                        let source = args.source.trim().to_string();
                        ensure!(
                            !source.is_empty() && source.len() <= 256 * 1024,
                            "提交的小应用源码为空或超出 256 KiB 限制"
                        );
                        *slot.lock().expect("captured miniapp lock") = Some(SubmittedCandidate {
                            title: non_empty_trimmed(args.title.as_deref(), 80),
                            description: non_empty_trimmed(args.description.as_deref(), 240),
                            source,
                            full_rewrite: true,
                            values_json: sanitize_values_json(args.values),
                        });
                        Ok(json!({ "accepted": true }))
                    }
                },
            )?
        };

        let expected_tool = if edit_mode {
            "submit_miniapp_patch"
        } else {
            "submit_miniapp_source"
        };

        let agent = AgentBuilder::from_provider(BoxedProvider(provider))
            .instructions(instructions)
            .tool(submit_tool)?
            .open(&self.workspace_root, &self.data_root)?;

        let session = agent
            .create_session(&format!("miniapp-subagent-{}", Uuid::new_v4()))
            .await?;
        let mut handle = session.start_turn(prompt, cancel).await;

        let mut accumulated_text = String::new();
        while let Some(ev) = handle.next_event().await {
            match ev {
                TurnEvent::TextDelta { text, .. } => {
                    accumulated_text.push_str(&text);
                }
                TurnEvent::ToolStarted { call } if call.tool_name == expected_tool => {
                    on_progress("正在校验并写入小应用源码…");
                }
                TurnEvent::PermissionRequested(req) => {
                    if req.source.identity == expected_tool {
                        let _ = handle.reply(&req.request_id, PermissionReply::Once).await;
                    } else {
                        let _ = handle
                            .reply(
                                &req.request_id,
                                PermissionReply::Reject {
                                    feedback: Some("MiniApp subagent only runs submit tools".into()),
                                },
                            )
                            .await;
                    }
                }
                TurnEvent::Lagged { .. } => {
                    for req in handle.pending_permissions().await {
                        if req.source.identity == expected_tool {
                            let _ = handle.reply(&req.request_id, PermissionReply::Once).await;
                        }
                    }
                }
                _ => {}
            }
        }

        let settled = handle.wait().await;
        if let Some(candidate) = captured.lock().expect("captured miniapp lock").take() {
            return Ok(candidate);
        }

        match settled.outcome {
            TurnOutcome::Failed(err) => Err(anyhow!("小应用生成 Subagent 执行失败：{err}")),
            TurnOutcome::Cancelled => Err(anyhow!("小应用生成已取消")),
            TurnOutcome::Completed(text) => {
                let raw = if text.trim().is_empty() {
                    accumulated_text
                } else {
                    text
                };
                if let Some(source) = extract_fallback_openui(&raw) {
                    return Ok(SubmittedCandidate {
                        title: None,
                        description: None,
                        source,
                        full_rewrite: !edit_mode,
                        values_json: None,
                    });
                }
                Err(anyhow!("小应用生成 Subagent 未输出可用的 OpenUI Lang 源码"))
            }
            _ => Err(anyhow!("小应用生成 Subagent 异常结束")),
        }
    }

    pub async fn create_via_subagent(
        &self,
        conversation_id: String,
        title_hint: String,
        description_hint: Option<String>,
        requirements: String,
        kind_hint: Option<String>,
        cancel: CancellationToken,
        on_progress: &(dyn Fn(&str) + Send + Sync),
    ) -> Result<StoredMiniApp> {
        let title_trimmed = title_hint.trim();
        ensure!(
            !title_trimmed.is_empty() && title_trimmed.chars().count() <= 80,
            "小应用标题需要在 1 到 80 字以内"
        );
        let req_trimmed = requirements.trim();
        ensure!(!req_trimmed.is_empty(), "小应用功能需求描述不能为空");

        on_progress("正在设计小应用交互与状态模型…");

        let kind_line = kind_hint
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|k| format!("推荐形态（kind_hint）：{k}\n"))
            .unwrap_or_default();
        let desc_line = description_hint
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|d| format!("简介：{d}\n"))
            .unwrap_or_default();

        let prompt = format!(
            "请为手机端用户生成一个全新小应用，并通过 `submit_miniapp_source` 提交。\n\
             建议标题：{title_trimmed}\n\
             {desc_line}{kind_line}用户详细需求：\n{req_trimmed}\n"
        );

        let candidate = self
            .run_subagent_turn(false, prompt, cancel, on_progress)
            .await?;

        let final_title = candidate
            .title
            .as_deref()
            .unwrap_or(title_trimmed)
            .to_string();
        let desc_fallback = description_hint
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let final_desc = candidate.description.or(desc_fallback);

        let app_id = format!("miniapp-{}", Uuid::new_v4());
        let message_id = format!("msg-miniapp-{app_id}");
        let staged = self.store.stage_miniapp_candidate(
            &app_id,
            Some(&final_title),
            final_desc.as_deref(),
            &candidate.source,
            None,
            candidate.values_json.as_deref(),
            Some(&conversation_id),
            Some(&message_id),
            false,
            now_ms(),
        )?;
        push_miniapp_event(&self.events, &conversation_id, &staged);
        Ok(staged)
    }

    pub async fn edit_via_subagent(
        &self,
        conversation_id: String,
        app_id: String,
        instruction: String,
        title_hint: Option<String>,
        description_hint: Option<String>,
        full_rewrite: bool,
        cancel: CancellationToken,
        on_progress: &(dyn Fn(&str) + Send + Sync),
    ) -> Result<StoredMiniApp> {
        let existing = self
            .store
            .get_miniapp(app_id.trim())?
            .ok_or_else(|| anyhow!("找不到对应的小应用"))?;
        ensure!(existing.kind != "builtin", "内置小应用不支持代码修改");
        let instr_trimmed = instruction.trim();
        ensure!(!instr_trimmed.is_empty(), "修改说明不能为空");

        on_progress("正在分析小应用源码并生成增量修改…");

        let current_source = if existing.status == "repairing" {
            existing
                .candidate_source
                .clone()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| existing.source.clone())
        } else if !existing.source.trim().is_empty() {
            existing.source.clone()
        } else {
            existing.candidate_source.clone().unwrap_or_default()
        };
        let state_schema = summarize_state_schema(&existing.state_json);
        let rewrite_note = if full_rewrite {
            "（本次按完整重写模式修改；若非必要仍请保留现有 `$var` 键名与数据结构。）\n"
        } else {
            ""
        };

        let prompt = format!(
            "请修改现有小应用「{}」（app_id: {}），并通过 `submit_miniapp_patch` 提交结果。\n\
             修改要求：\n{}\n{}\n\
             当前状态结构摘要（已脱敏，禁止改动已有数据键意）：\n{}\n\n\
             当前 OpenUI Lang 源码：\n{}",
            existing.title, existing.id, instr_trimmed, rewrite_note, state_schema, current_source
        );

        let candidate = self
            .run_subagent_turn(true, prompt, cancel, on_progress)
            .await?;

        let use_full_rewrite = full_rewrite || candidate.full_rewrite;
        let base_source = if use_full_rewrite {
            None
        } else if !current_source.trim().is_empty() {
            Some(current_source.as_str())
        } else {
            None
        };

        let final_title = candidate
            .title
            .or_else(|| non_empty_trimmed(title_hint.as_deref(), 80));
        let final_desc = candidate
            .description
            .or_else(|| non_empty_trimmed(description_hint.as_deref(), 240));
        let fallback_msg_id = format!("msg-miniapp-{}", existing.id);
        let message_id = existing.message_id.as_deref().or(Some(fallback_msg_id.as_str()));
        let is_repair = existing.status == "repairing";

        let staged = self.store.stage_miniapp_candidate(
            &existing.id,
            final_title.as_deref(),
            final_desc.as_deref(),
            &candidate.source,
            base_source,
            candidate.values_json.as_deref(),
            Some(&conversation_id),
            message_id,
            is_repair,
            now_ms(),
        )?;
        push_miniapp_event(&self.events, &conversation_id, &staged);
        Ok(staged)
    }

    pub async fn repair_via_subagent(
        &self,
        repairing: &StoredMiniApp,
        failed_source: &str,
        checks_json: &str,
        repeated: bool,
    ) -> Result<StoredMiniApp> {
        let state_schema = summarize_state_schema(&repairing.state_json);
        let prompt = build_repair_prompt(
            &repairing.title,
            failed_source,
            &state_schema,
            checks_json,
            repairing.repair_attempts,
            repeated,
        );
        let cancel = CancellationToken::new();
        let candidate = self
            .run_subagent_turn(true, prompt, cancel, &|_| {})
            .await?;

        // Do not overwrite if a newer user edit already superseded this candidate revision.
        let latest = self
            .store
            .get_miniapp(&repairing.id)?
            .ok_or_else(|| anyhow!("待修复的小应用已不存在"))?;
        ensure!(
            latest.candidate_revision == repairing.candidate_revision && latest.status == "repairing",
            "小应用已有更新版本，跳过旧版自动修复"
        );

        let base_source = if candidate.full_rewrite || failed_source.trim().is_empty() {
            None
        } else {
            Some(failed_source)
        };
        let conv = latest
            .conversation_id
            .clone()
            .unwrap_or_else(|| "primary".to_string());
        let fallback_msg_id = format!("msg-miniapp-{}", latest.id);
        let message_id = latest.message_id.as_deref().or(Some(fallback_msg_id.as_str()));

        let staged = self.store.stage_miniapp_candidate(
            &latest.id,
            candidate.title.as_deref(),
            candidate.description.as_deref(),
            &candidate.source,
            base_source,
            candidate.values_json.as_deref(),
            Some(&conv),
            message_id,
            true,
            now_ms(),
        )?;
        push_miniapp_event(&self.events, &conv, &staged);
        Ok(staged)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use obf_agent_core::{Message, ModelStream, ToolDefinition, UnifiedResponse, UnifiedToolCall};
    use serde_json::Value;

    struct ScriptedMiniAppProvider {
        responses: Mutex<Vec<Result<Vec<UnifiedResponse>>>>,
        seen_prompts: Arc<Mutex<Vec<String>>>,
    }

    impl ScriptedMiniAppProvider {
        fn new(responses: Vec<UnifiedResponse>, seen_prompts: Arc<Mutex<Vec<String>>>) -> Self {
            let items = responses.into_iter().map(|r| Ok(vec![r])).collect();
            Self {
                responses: Mutex::new(items),
                seen_prompts,
            }
        }
    }

    #[async_trait::async_trait]
    impl ModelProvider for ScriptedMiniAppProvider {
        fn model_id(&self) -> &str {
            "scripted-miniapp-subagent"
        }

        async fn stream(
            &self,
            messages: Vec<Message>,
            _tools: Vec<ToolDefinition>,
        ) -> Result<ModelStream> {
            let joined = messages
                .iter()
                .map(|m| format!("{:?}", m))
                .collect::<Vec<_>>()
                .join("\n");
            self.seen_prompts.lock().unwrap().push(joined);

            let mut queue = self.responses.lock().unwrap();
            let batch = if queue.is_empty() {
                Ok(vec![UnifiedResponse {
                    text: Some("done".into()),
                    finish_reason: Some("stop".into()),
                    ..Default::default()
                }])
            } else {
                queue.remove(0)
            };
            Ok(ModelStream::new(futures::stream::iter(
                batch.unwrap().into_iter().map(Ok),
            )))
        }
    }

    fn make_deps(
        dir: &tempfile::TempDir,
        provider_fn: Arc<dyn Fn() -> Box<dyn ModelProvider> + Send + Sync>,
    ) -> MiniAppSubagentDeps {
        let data_root = dir.path().join("agent_data");
        let workspace_root = dir.path().join("workspace");
        let secrets_dir = dir.path().join("secrets");
        std::fs::create_dir_all(&data_root).unwrap();
        std::fs::create_dir_all(&workspace_root).unwrap();
        let store = Arc::new(LocalStore::open(dir.path().join("bifang.db")).unwrap());
        let secrets: Arc<dyn SecretStore> =
            Arc::new(crate::secret_store::SandboxSecretStore::open(secrets_dir).unwrap());
        let events = Arc::new(EventHub::new());
        MiniAppSubagentDeps {
            store,
            secrets,
            events,
            workspace_root,
            data_root,
            override_provider: Some(provider_fn),
        }
    }

    #[test]
    fn subagent_creates_miniapp_via_submit_tool_and_isolates_session() {
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        rt.block_on(async {
            let dir = tempfile::tempdir().unwrap();
            let seen = Arc::new(Mutex::new(Vec::new()));
            let seen_clone = Arc::clone(&seen);
            let deps = make_deps(
                &dir,
                Arc::new(move || {
                    let tool_call = UnifiedToolCall {
                        tool_call_index: Some(0),
                        id: Some("call_1".into()),
                        name: Some("submit_miniapp_source".into()),
                        arguments: Some(json!({
                            "title": "每日喝水",
                            "description": "喝水杯数记录",
                            "source": "root = Page([hero], \"每日喝水\")\n$cups = 0\nhero = Card([HeroStat(\"今日\", $cups, \"杯\")], \"soft\")",
                            "values": { "cups": 0 }
                        }).to_string()),
                        arguments_is_snapshot: true,
                    };
                    Box::new(ScriptedMiniAppProvider::new(
                        vec![
                            UnifiedResponse {
                                tool_call: Some(tool_call),
                                finish_reason: Some("tool_calls".into()),
                                ..Default::default()
                            },
                            UnifiedResponse {
                                text: Some("已提交".into()),
                                finish_reason: Some("stop".into()),
                                ..Default::default()
                            },
                        ],
                        Arc::clone(&seen_clone),
                    ))
                }),
            );

            let staged = deps
                .create_via_subagent(
                    "conv-main".into(),
                    "喝水打卡".into(),
                    None,
                    "记录每天喝水杯数并统计目标进度".into(),
                    Some("tracker".into()),
                    CancellationToken::new(),
                    &|_| {},
                )
                .await
                .unwrap();

            assert_eq!(staged.title, "每日喝水");
            assert_eq!(staged.status, "checking");
            assert_eq!(staged.candidate_revision, 1);
            assert!(staged
                .candidate_source
                .as_deref()
                .unwrap()
                .contains("root = Page"));
            assert_eq!(staged.conversation_id.as_deref(), Some("conv-main"));
            // Main chat conversation must NOT have a bound session created by subagent.
            assert!(deps.store.get_session_id("conv-main").unwrap().is_none());
            assert!(seen.lock().unwrap()[0].contains("## Syntax Rules"));
        });
    }

    #[test]
    fn subagent_edit_summarizes_state_schema_without_leaking_values() {
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        rt.block_on(async {
            let dir = tempfile::tempdir().unwrap();
            let seen = Arc::new(Mutex::new(Vec::new()));
            let seen_clone = Arc::clone(&seen);
            let deps = make_deps(
                &dir,
                Arc::new(move || {
                    let tool_call = UnifiedToolCall {
                        tool_call_index: Some(0),
                        id: Some("call_patch".into()),
                        name: Some("submit_miniapp_patch".into()),
                        arguments: Some(json!({
                            "patch_source": "$goal = 10\nhint = Caption(\"目标 10 杯\")",
                            "full_rewrite": false
                        }).to_string()),
                        arguments_is_snapshot: true,
                    };
                    Box::new(ScriptedMiniAppProvider::new(
                        vec![
                            UnifiedResponse {
                                tool_call: Some(tool_call),
                                finish_reason: Some("tool_calls".into()),
                                ..Default::default()
                            },
                            UnifiedResponse {
                                text: Some("patched".into()),
                                finish_reason: Some("stop".into()),
                                ..Default::default()
                            },
                        ],
                        Arc::clone(&seen_clone),
                    ))
                }),
            );

            deps.store
                .stage_miniapp_candidate(
                    "app-water",
                    Some("喝水"),
                    Some("喝水统计"),
                    "root = Page([hero], \"喝水\")\n$secretNote = \"\" \n$cups = 0\nhero = Title(\"hi\")",
                    None,
                    Some(r#"{"cups":5,"secretNote":"SECRET_USER_DIARY_999"}"#),
                    Some("conv-1"),
                    Some("msg-1"),
                    false,
                    100,
                )
                .unwrap();
            deps.store
                .promote_miniapp_candidate(
                    "app-water",
                    1,
                    "root = Page([hero], \"喝水\")\n$secretNote = \"\"\n$cups = 0\nhero = Title(\"hi\")",
                    None,
                    110,
                )
                .unwrap();

            let edited = deps
                .edit_via_subagent(
                    "conv-1".into(),
                    "app-water".into(),
                    "把目标改成 10 杯".into(),
                    None,
                    None,
                    false,
                    CancellationToken::new(),
                    &|_| {},
                )
                .await
                .unwrap();

            assert_eq!(edited.status, "checking");
            assert_eq!(edited.candidate_revision, 2);
            let first_prompt = &seen.lock().unwrap()[0];
            assert!(
                !first_prompt.contains("SECRET_USER_DIARY_999"),
                "subagent prompt must redact user state values"
            );
            assert!(first_prompt.contains("submit_miniapp_patch"));
        });
    }

    #[test]
    fn subagent_extracts_fenced_fallback_openui_and_repair_works() {
        let extracted = extract_fallback_openui(
            "好的，下面是源码：\n```openui-lang\nroot = Page([t], \"测试\")\nt = Title(\"Hello\")\n```",
        );
        assert_eq!(
            extracted.as_deref(),
            Some("root = Page([t], \"测试\")\nt = Title(\"Hello\")")
        );

        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        rt.block_on(async {
            let dir = tempfile::tempdir().unwrap();
            let seen = Arc::new(Mutex::new(Vec::new()));
            let seen_clone = Arc::clone(&seen);
            let deps = make_deps(
                &dir,
                Arc::new(move || {
                    Box::new(ScriptedMiniAppProvider::new(
                        vec![UnifiedResponse {
                            text: Some("```openui\nroot = Page([t], \"修好了\")\nt = Title(\"OK\")\n```".into()),
                            finish_reason: Some("stop".into()),
                            ..Default::default()
                        }],
                        Arc::clone(&seen_clone),
                    ))
                }),
            );

            deps.store
                .stage_miniapp_candidate(
                    "app-repair",
                    Some("损坏应用"),
                    None,
                    "root = Unknown()",
                    None,
                    None,
                    Some("conv-r"),
                    Some("msg-r"),
                    false,
                    100,
                )
                .unwrap();
            let (repairing, repeated) = deps
                .store
                .mark_miniapp_repairing("app-repair", 1, "actual-render:Unknown", "Unknown component", 110)
                .unwrap()
                .unwrap();

            let restaged = deps
                .repair_via_subagent(
                    &repairing,
                    "root = Unknown()",
                    r#"[{"name":"actual-render","result":"failed","detail":"Unknown"}]"#,
                    repeated,
                )
                .await
                .unwrap();

            assert_eq!(restaged.status, "checking");
            assert_eq!(restaged.candidate_revision, 2);
            assert_eq!(
                restaged.candidate_source.as_deref(),
                Some("root = Page([t], \"修好了\")\nt = Title(\"OK\")")
            );
            let events = deps
                .events
                .next_events(0, std::time::Duration::from_millis(10))
                .await;
            let last_json: Value = serde_json::to_value(&events.last().unwrap().event).unwrap();
            assert_eq!(last_json["type"], "mini_app_updated");
        });
    }
}
