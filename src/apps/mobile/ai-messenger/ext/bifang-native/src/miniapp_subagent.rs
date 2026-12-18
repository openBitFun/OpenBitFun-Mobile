//! Dedicated MiniApp generator / editor / repair subagent runtime.
//!
//! Isolates OpenUI Lang / HtmlView generation into a dedicated `obf-agent-runtime`
//! agent & session so the main Bifang conversation stays fast, small, and free
//! of heavy UI-language instructions.

use crate::events::{EventHub, NativeEvent};
use crate::miniapp_prompt::{
    build_miniapp_subagent_instructions, build_native_ui_subagent_instructions, build_repair_prompt,
    summarize_state_schema,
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
struct SubmitNativeUiArgs {
    /// Short user-facing title (1-80 chars).
    #[serde(default)]
    title: Option<String>,
    /// Brief description of what the native page does.
    #[serde(default)]
    description: Option<String>,
    /// Complete native_ui v1 page object.
    page: Value,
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

#[derive(Clone, Debug)]
struct NativeUiCandidate {
    title: Option<String>,
    description: Option<String>,
    page: Value,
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

/// Only fixed, host-owned controls can be selected by the generator.
#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct WaterOptions {
    /// Daily goal in millilitres, 250..10000.
    pub goal_ml: Option<u32>,
    /// One to three distinct buttons in millilitres, each 1..2000.
    pub cups_ml: Option<Vec<u32>>,
    /// Host-owned sections to show, in order. Supported values are trend and history.
    pub sections: Option<Vec<WaterSection>>,
}

#[derive(Clone, Copy, Debug, serde::Serialize, Deserialize, JsonSchema, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum WaterSection {
    Trend,
    History,
}

fn default_water_sections() -> Vec<WaterSection> {
    vec![WaterSection::Trend, WaterSection::History]
}

#[derive(serde::Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct WaterPage {
    version: u8,
    goal_ml: u32,
    cups_ml: Vec<u32>,
    #[serde(default = "default_water_sections")]
    sections: Vec<WaterSection>,
}

impl WaterOptions {
    fn source(self, prior: Option<&str>) -> Result<String> {
        let previous = match prior {
            Some(raw) => serde_json::from_str::<WaterPage>(raw)?,
            None => WaterPage { version: 1, goal_ml: 2000, cups_ml: vec![150, 250, 350], sections: default_water_sections() },
        };
        ensure!(previous.version == 1, "不支持此版本的饮水记录");
        let goal_ml = self.goal_ml.unwrap_or(previous.goal_ml);
        let cups_ml = self.cups_ml.unwrap_or(previous.cups_ml);
        let sections = self.sections.unwrap_or(previous.sections);
        ensure!((250..=10000).contains(&goal_ml), "目标范围为 250 到 10000 毫升");
        ensure!(
            (1..=3).contains(&cups_ml.len()) && cups_ml.iter().enumerate().all(|(i, ml)| {
                (1..=2000).contains(ml) && !cups_ml[..i].contains(ml)
            }),
            "请提供 1 到 3 个不同的快捷杯量，每个 1 到 2000 毫升"
        );
        ensure!(
            sections.len() <= 2 && sections.iter().enumerate().all(|(i, section)| !sections[..i].contains(section)),
            "sections 只能包含 trend 和 history，且不能重复"
        );
        Ok(serde_json::to_string(&WaterPage { version: 1, goal_ml, cups_ml, sections })?)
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

/// Accept a complete native_ui page when a model emits it in plain text instead
/// of invoking the submit tool. This keeps the mobile path useful with models
/// that advertise text output but omit function-calling metadata.
pub(crate) fn extract_fallback_native_ui(text: &str) -> Option<Value> {
    fn is_page(value: &Value) -> bool {
        value.get("version").and_then(Value::as_u64) == Some(1)
            && value.get("look").and_then(Value::as_str).is_some()
            && value.get("fields").is_some_and(Value::is_array)
            && value.get("collections").is_some_and(Value::is_array)
            && value.get("sections").is_some_and(Value::is_array)
    }

    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }
    let mut candidates = Vec::new();
    let mut cursor = trimmed;
    while let Some(start) = cursor.find("```") {
        let after_ticks = &cursor[start + 3..];
        let body_start = after_ticks.find('\n').map(|i| i + 1).unwrap_or(0);
        let body_and_rest = &after_ticks[body_start..];
        if let Some(end) = body_and_rest.find("```") {
            candidates.push(body_and_rest[..end].trim());
            cursor = &body_and_rest[end + 3..];
        } else {
            break;
        }
    }
    candidates.push(trimmed);
    for candidate in candidates {
        if let Ok(value) = serde_json::from_str::<Value>(candidate) {
            if is_page(&value) {
                return Some(value);
            }
        }
        // Models sometimes prefix a fenced JSON object with a short sentence.
        if let Some(start) = candidate.find('{') {
            if let Some(end) = candidate.rfind('}') {
                if end > start {
                    if let Ok(value) = serde_json::from_str::<Value>(&candidate[start..=end]) {
                        if is_page(&value) {
                            return Some(value);
                        }
                    }
                }
            }
        }
    }
    None
}

/// Keep the mobile flow useful when an OpenAI-compatible model returns a
/// natural-language explanation instead of invoking the native UI tool. This
/// template is intentionally small and uses only the host-owned schema, so it
/// remains editable and persists data just like a model-authored page.
fn safe_native_ui_fallback(title: &str, requirements: &str) -> Value {
    let text = format!("{title} {requirements}").to_lowercase();
    let is_money = ["记账", "账本", "预算", "支出", "收入", "金额", "花费"]
        .iter()
        .any(|keyword| text.contains(keyword));
    let is_habit = ["习惯", "打卡", "健身", "阅读", "计划", "待办", "任务"]
        .iter()
        .any(|keyword| text.contains(keyword));

    if is_money {
        return json!({
            "version": 1,
            "look": "paper",
            "subtitle": "简单记录，数据保存在本机",
            "fields": [
                {"id":"name","label":"项目","kind":"text","default":"","required":true},
                {"id":"category","label":"分类","kind":"select","default":"其他","options":["其他","餐饮","交通","购物","住房"]},
                {"id":"amount","label":"金额","kind":"number","default":0,"min":0,"max":100000000,"unit":"元"},
                {"id":"note","label":"备注","kind":"text","default":""}
            ],
            "collections": [
                {"id":"records","label":"记录","fields":["name","category","amount","note"],"maxItems":200,"emptyText":"还没有记录，先添加一笔吧"}
            ],
            "sections": [
                {"type":"cover","id":"cover","eyebrow":"本机记录","title":title,"subtitle":"轻量、清晰、随时可编辑","icon":"memory"},
                {"type":"hero_metric","id":"total","label":"累计金额","value":{"kind":"sum","collection":"records","field":"amount"},"unit":"元","tone":"accent"},
                {"type":"entry_form","id":"add","title":"添加记录","collection":"records","fields":["name","category","amount","note"],"submitLabel":"保存记录"},
                {"type":"record_list","id":"list","title":"最近记录","collection":"records","columns":[{"field":"name","label":"项目"},{"field":"category","label":"分类"},{"field":"amount","label":"金额","kind":"number","unit":"元"},{"field":"note","label":"备注"}]}
            ]
        });
    }

    let item_label = if is_habit { "事项" } else { "商品" };
    let list_title = if is_habit { "事项列表" } else { "清单" };
    json!({
        "version": 1,
        "look": "paper",
        "subtitle": "简单记录，数据保存在本机",
        "fields": [
            {"id":"name","label":item_label,"kind":"text","default":"","required":true},
            {"id":"category","label":"分类","kind":"select","default":"其他","options":["其他","重要","日常","可选"]},
            {"id":"quantity","label":"数量","kind":"number","default":1,"min":1,"max":999},
            {"id":"done","label":if is_habit { "已完成" } else { "已购买" },"kind":"boolean","default":false}
        ],
        "collections": [
            {"id":"items","label":list_title,"fields":["name","category","quantity","done"],"maxItems":200,"emptyText":"还没有记录，先添加一项吧"}
        ],
        "sections": [
            {"type":"cover","id":"cover","eyebrow":"本机记录","title":title,"subtitle":"轻量、清晰、随时可编辑","icon":"check"},
            {"type":"hero_metric","id":"count","label":"已添加","value":{"kind":"count","collection":"items"},"unit":"项","tone":"accent"},
            {"type":"entry_form","id":"add","title":"添加一项","collection":"items","fields":["name","category","quantity","done"],"submitLabel":"保存"},
            {"type":"record_list","id":"list","title":list_title,"collection":"items","columns":[{"field":"name","label":item_label},{"field":"category","label":"分类"},{"field":"quantity","label":"数量","kind":"number"},{"field":"done","label":if is_habit { "完成" } else { "已购" }}]}
        ]
    })
}

pub fn should_generate_native_ui(title: &str, requirements: &str, kind_hint: Option<&str>) -> bool {
    let hint = kind_hint.unwrap_or("").trim().to_ascii_lowercase();
    if matches!(hint.as_str(), "native_ui" | "data" | "tracker" | "planner" | "habit") {
        return true;
    }
    if matches!(hint.as_str(), "game" | "learning") {
        return false;
    }
    let text = format!("{} {}", title, requirements).to_lowercase();
    [
        "记账", "账本", "预算", "旅行清单", "行李清单", "购物清单", "待办", "任务清单",
        "习惯", "打卡", "健身记录", "阅读记录", "库存", "收支", "日记", "计划表", "课程表",
        "旅行计划", "清单",
    ]
    .iter()
    .any(|keyword| text.contains(keyword))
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

    async fn run_native_ui_subagent_turn(
        &self,
        prompt: String,
        cancel: CancellationToken,
        on_progress: &(dyn Fn(&str) + Send + Sync),
    ) -> Result<NativeUiCandidate> {
        let provider = self.build_provider()?;
        let instructions = build_native_ui_subagent_instructions(host_capabilities_json());
        let captured = Arc::new(Mutex::new(None::<NativeUiCandidate>));
        let slot = Arc::clone(&captured);
        let submit_tool = Tool::new(
            "submit_native_ui",
            "Submit a complete native_ui v1 page object for the new mini app.",
            move |args: SubmitNativeUiArgs, _ctx: ToolContext| {
                let slot = Arc::clone(&slot);
                async move {
                    let object = args.page.as_object().ok_or_else(|| anyhow!("native_ui page must be a JSON object"))?;
                    ensure!(object.get("version").and_then(Value::as_u64) == Some(1), "native_ui version must be 1");
                    ensure!(matches!(object.get("look").and_then(Value::as_str), Some("paper" | "celadon" | "blueprint" | "aurora")), "native_ui look is invalid");
                    ensure!(object.get("fields").is_some_and(Value::is_array), "native_ui fields is required");
                    ensure!(object.get("collections").is_some_and(Value::is_array), "native_ui collections is required");
                    ensure!(object.get("sections").is_some_and(Value::is_array), "native_ui sections is required");
                    ensure!(serde_json::to_vec(&args.page)?.len() <= 32 * 1024, "native_ui page exceeds 32 KiB");
                    *slot.lock().expect("captured native ui lock") = Some(NativeUiCandidate {
                        title: non_empty_trimmed(args.title.as_deref(), 80),
                        description: non_empty_trimmed(args.description.as_deref(), 240),
                        page: args.page,
                    });
                    Ok(json!({ "accepted": true }))
                }
            },
        )?;

        let agent = AgentBuilder::from_provider(BoxedProvider(provider))
            .instructions(instructions)
            .tool(submit_tool)?
            .open(&self.workspace_root, &self.data_root)?;
        let session = agent
            .create_session(&format!("native-ui-subagent-{}", Uuid::new_v4()))
            .await?;
        let mut handle = session.start_turn(prompt, cancel).await;
        let mut accumulated_text = String::new();
        while let Some(ev) = handle.next_event().await {
            match ev {
                TurnEvent::TextDelta { text, .. } => accumulated_text.push_str(&text),
                TurnEvent::ToolStarted { call } if call.tool_name == "submit_native_ui" => {
                    on_progress("正在校验原生组件页面…");
                }
                TurnEvent::PermissionRequested(req) => {
                    if req.source.identity == "submit_native_ui" {
                        let _ = handle.reply(&req.request_id, PermissionReply::Once).await;
                    } else {
                        let _ = handle.reply(&req.request_id, PermissionReply::Reject {
                            feedback: Some("Native UI subagent only runs submit_native_ui".into()),
                        }).await;
                    }
                }
                TurnEvent::Lagged { .. } => {
                    for req in handle.pending_permissions().await {
                        if req.source.identity == "submit_native_ui" {
                            let _ = handle.reply(&req.request_id, PermissionReply::Once).await;
                        }
                    }
                }
                _ => {}
            }
        }
        let settled = handle.wait().await;
        if let Some(candidate) = captured.lock().expect("captured native ui lock").take() {
            return Ok(candidate);
        }
        match settled.outcome {
            TurnOutcome::Failed(err) => Err(anyhow!("原生组件生成 Subagent 执行失败：{err}")),
            TurnOutcome::Cancelled => Err(anyhow!("原生组件生成已取消")),
            TurnOutcome::Completed(text) => {
                let raw = if text.trim().is_empty() { accumulated_text } else { text };
                let page = extract_fallback_native_ui(&raw)
                    .ok_or_else(|| anyhow!("原生组件生成 Subagent 未输出可用的 native_ui 页面"))?;
                Ok(NativeUiCandidate { title: None, description: None, page })
            }
            _ => Err(anyhow!("原生组件生成 Subagent 异常结束")),
        }
    }

    pub fn stage_water(
        &self,
        conversation: &str,
        app_id: Option<&str>,
        title: &str,
        options: WaterOptions,
    ) -> Result<StoredMiniApp> {
        let id = app_id.map(str::to_owned).unwrap_or_else(|| format!("miniapp-{}", Uuid::new_v4()));
        let prior = self.store.get_miniapp(&id)?;
        if app_id.is_some() {
            let old = prior.as_ref().ok_or_else(|| anyhow!("找不到饮水记录"))?;
            ensure!(old.kind == "native_water" && old.status == "ready", "只能修改已就绪的原生饮水记录");
            ensure!(options.goal_ml.is_some() || options.cups_ml.is_some() || options.sections.is_some(), "请指定每日目标、快捷杯量或显示区块");
        } else {
            ensure!((1..=80).contains(&title.trim().chars().count()), "请提供 1 到 80 字的标题");
        }
        let source = options.source(prior.as_ref().map(|r| r.source.as_str()))?;
        let staged = self.store.stage_native_candidate(
            "native_water",
            &id, title.trim(), &source, conversation, prior.as_ref(), now_ms(),
        )?;
        push_miniapp_event(&self.events, conversation, &staged);
        Ok(staged)
    }

    pub fn stage_native_ui(
        &self,
        conversation: &str,
        app_id: Option<&str>,
        title: &str,
        page: Value,
    ) -> Result<StoredMiniApp> {
        let object = page.as_object().ok_or_else(|| anyhow!("原生页面必须是 JSON 对象"))?;
        ensure!(object.get("version").and_then(Value::as_u64) == Some(1), "原生页面版本无效");
        ensure!(matches!(object.get("look").and_then(Value::as_str), Some("paper" | "celadon" | "blueprint" | "aurora")), "原生页面风格无效");
        for (key, max) in [("fields", 12usize), ("collections", 4), ("sections", 40)] {
            let values = object.get(key).and_then(Value::as_array).ok_or_else(|| anyhow!("原生页面缺少 {key}"))?;
            ensure!(values.len() <= max && (key != "sections" || !values.is_empty()), "原生页面 {key} 数量超出限制");
        }
        ensure!(object.keys().all(|key| ["version", "look", "subtitle", "fields", "collections", "sections"].contains(&key.as_str())), "原生页面含有未知属性");
        let source = serde_json::to_string(&page)?;
        ensure!(source.len() <= 32 * 1024, "原生页面配置不能超过 32 KiB");
        let id = app_id.map(str::to_owned).unwrap_or_else(|| format!("miniapp-{}", Uuid::new_v4()));
        let prior = self.store.get_miniapp(&id)?;
        if let Some(old) = prior.as_ref() {
            ensure!(old.kind == "native_ui" && old.status == "ready", "只能修改已就绪的原生组件应用");
            let previous: Value = serde_json::from_str(&old.source)?;
            for key in ["fields", "collections"] {
                for prior in previous[key].as_array().into_iter().flatten() {
                    let next = page[key].as_array().unwrap().iter().find(|item| item["id"] == prior["id"])
                        .ok_or_else(|| anyhow!("修改时必须保留原有字段和集合"))?;
                    ensure!(next["kind"] == prior["kind"] && next["dateField"] == prior["dateField"],
                        "修改时必须保留字段类型和日期关联");
                    for list in ["fields", "options"] {
                        for value in prior[list].as_array().into_iter().flatten() {
                            ensure!(next[list].as_array().is_some_and(|values| values.contains(value)),
                                "修改时必须保留原有记录列和选项");
                        }
                    }
                }
            }
        } else {
            ensure!(app_id.is_none(), "未找到要修改的小应用");
            ensure!((1..=80).contains(&title.trim().chars().count()), "请提供 1 到 80 字的标题");
        }
        let staged = self.store.stage_native_candidate(
            "native_ui", &id, title.trim(), &source, conversation, prior.as_ref(), now_ms(),
        )?;
        push_miniapp_event(&self.events, conversation, &staged);
        Ok(staged)
    }

    pub async fn create_native_ui_via_subagent(
        &self,
        conversation_id: String,
        title_hint: String,
        description_hint: Option<String>,
        requirements: String,
        cancel: CancellationToken,
        on_progress: &(dyn Fn(&str) + Send + Sync),
    ) -> Result<StoredMiniApp> {
        let title_trimmed = title_hint.trim();
        ensure!(!title_trimmed.is_empty() && title_trimmed.chars().count() <= 80, "小应用标题需要在 1 到 80 字以内");
        let req_trimmed = requirements.trim();
        ensure!(!req_trimmed.is_empty(), "小应用功能需求描述不能为空");
        on_progress("正在设计原生组件页面与数据结构…");
        let desc_line = description_hint
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|d| format!("简介：{d}\n"))
            .unwrap_or_default();
        let prompt = format!(
            "请为手机端用户生成一个全新的 native_ui v1 原生组件小应用，并调用 `submit_native_ui` 提交完整 page。\n\
             建议标题：{title_trimmed}\n{desc_line}用户详细需求：\n{req_trimmed}\n"
        );
        let candidate = match self.run_native_ui_subagent_turn(prompt, cancel, on_progress).await {
            Ok(candidate) => candidate,
            Err(error) if error.to_string().contains("未输出可用的 native_ui 页面") => {
                // Some OpenAI-compatible DeepSeek deployments expose the
                // schema but still answer with prose instead of a tool call.
                // Keep the request useful with a validated, editable page.
                on_progress("模型未返回结构化页面，已切换到安全原生模板…");
                NativeUiCandidate {
                    title: None,
                    description: None,
                    page: safe_native_ui_fallback(title_trimmed, req_trimmed),
                }
            }
            Err(error) => return Err(error),
        };
        let final_title = candidate.title.as_deref().unwrap_or(title_trimmed);
        let _ = candidate.description.or_else(|| description_hint.map(|value| value.trim().to_string()));
        self.stage_native_ui(&conversation_id, None, final_title, candidate.page)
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
        ensure!(existing.kind != "native_water", "此饮水记录仅支持通过 native_water 修改目标、快捷杯量和显示区块");
        ensure!(existing.kind != "native_ui", "原生组件应用请通过 native_ui 提交完整配置");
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

    #[test]
    fn native_ui_requests_are_classified_without_hijacking_games() {
        assert!(should_generate_native_ui("旅行清单", "记录行李和准备状态", None));
        assert!(should_generate_native_ui("我的计划", "", Some("planner")));
        assert!(!should_generate_native_ui("2048", "做一个小游戏", Some("game")));
    }

    #[test]
    fn native_ui_text_fallback_extracts_a_complete_page() {
        let page = extract_fallback_native_ui(
            "已生成：\n```json\n{\"version\":1,\"look\":\"paper\",\"fields\":[],\"collections\":[],\"sections\":[{\"type\":\"cover\",\"id\":\"intro\",\"title\":\"清单\"}]}\n```",
        )
        .expect("native page");
        assert_eq!(page["version"], 1);
        assert_eq!(page["sections"][0]["id"], "intro");
    }

    #[test]
    fn safe_native_ui_fallback_is_a_small_editable_list_page() {
        let page = safe_native_ui_fallback("购物清单", "记录商品和购买状态");
        assert_eq!(page["version"], 1);
        assert_eq!(page["look"], "paper");
        assert_eq!(page["fields"][0]["id"], "name");
        assert_eq!(page["collections"][0]["fields"], json!(["name", "category", "quantity", "done"]));
        assert_eq!(page["sections"][1]["type"], "hero_metric");
        assert_eq!(page["sections"][2]["type"], "entry_form");
        assert_eq!(page["sections"][3]["type"], "record_list");
    }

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
    fn subagent_creates_native_ui_via_submit_tool() {
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .unwrap();
        rt.block_on(async {
            let dir = tempfile::tempdir().unwrap();
            let page = json!({
                "version": 1,
                "look": "paper",
                "fields": [],
                "collections": [],
                "sections": [{"type":"cover","id":"intro","title":"旅行清单"}]
            });
            let deps = make_deps(
                &dir,
                Arc::new(move || {
                    let tool_call = UnifiedToolCall {
                        tool_call_index: Some(0),
                        id: Some("call_native_ui".into()),
                        name: Some("submit_native_ui".into()),
                        arguments: Some(json!({
                            "title": "旅行清单",
                            "page": page.clone()
                        }).to_string()),
                        arguments_is_snapshot: true,
                    };
                    Box::new(ScriptedMiniAppProvider::new(
                        vec![UnifiedResponse {
                            tool_call: Some(tool_call),
                            finish_reason: Some("tool_calls".into()),
                            ..Default::default()
                        }],
                        Arc::new(Mutex::new(Vec::new())),
                    ))
                }),
            );
            let staged = deps
                .create_native_ui_via_subagent(
                    "conv-native".into(),
                    "旅行清单".into(),
                    None,
                    "记录旅行准备事项".into(),
                    CancellationToken::new(),
                    &|_| {},
                )
                .await
                .unwrap();
            assert_eq!(staged.kind, "native_ui");
            assert_eq!(staged.status, "checking");
            assert!(staged.candidate_source.as_deref().unwrap().contains("旅行清单"));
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

    #[test]
    fn native_water_sections_keep_old_pages_editable() {
        let old = r#"{"version":1,"goalMl":1600,"cupsMl":[200]}"#;
        let parse = |json| serde_json::from_str::<WaterOptions>(json).unwrap();
        let patch = parse(r#"{"sections":["history"]}"#).source(Some(old)).unwrap();
        let updated = parse(r#"{"goal_ml":2000}"#).source(Some(&patch)).unwrap();
        let value: serde_json::Value = serde_json::from_str(&updated).unwrap();
        assert_eq!(value["sections"], serde_json::json!(["history"]));
        assert_eq!(value["cupsMl"], serde_json::json!([200]));
        assert!(parse(r#"{"sections":["trend","trend"]}"#).source(None).is_err());
        assert!(serde_json::from_str::<WaterOptions>(r#"{"sections":["html"]}"#).is_err());
    }

    #[test]
    fn native_water_edits_and_rollback_keep_records_and_reject_stale_writes() {
        let dir = tempfile::tempdir().unwrap();
        let deps = make_deps(&dir, Arc::new(|| panic!("native pages need no code generator")));
        let options = |raw| serde_json::from_str::<WaterOptions>(raw).unwrap();
        assert!(serde_json::from_str::<WaterOptions>(r#"{"script":"alert(1)"}"#).is_err());
        assert!(deps.stage_water("chat", None, "喝水", options(r#"{"cups_ml":[250,250]}"#)).is_err());
        let first = deps.stage_water("chat", None, "喝水", options(r#"{"goal_ml":1800,"cups_ml":[300,500]}"#)).unwrap();
        let id = &first.id;
        assert_eq!(first.kind, "native_water");
        assert_eq!(first.status, "checking");
        let source = first.candidate_source.unwrap();
        assert_eq!(source, r#"{"version":1,"goalMl":1800,"cupsMl":[300,500],"sections":["trend","history"]}"#);
        deps.store.promote_miniapp_candidate(id, 1, &source, None, 2).unwrap();
        let data = r#"{"days":{"2026-12-16":300}}"#;
        deps.store.save_miniapp_state(id, 1, 0, data, 3).unwrap();
        deps.store.save_miniapp_state(id, 1, 0, "{}", 4).unwrap();
        let edit = deps.stage_water("chat", Some(id), "", options(r#"{"goal_ml":2100}"#)).unwrap();
        let next = edit.candidate_source.unwrap();
        assert_eq!(next, r#"{"version":1,"goalMl":2100,"cupsMl":[300,500],"sections":["trend","history"]}"#);
        let edited = deps.store.promote_miniapp_candidate(id, 2, &next, None, 5).unwrap().unwrap();
        assert_eq!(edited.state_json, data);
        let reverted = deps.store.revert_miniapp_revision(id, 6).unwrap().unwrap();
        assert_eq!(reverted.source, source);
        assert_eq!(reverted.state_json, data);
        let reopened = LocalStore::open(dir.path().join("bifang.db")).unwrap();
        assert_eq!(reopened.get_miniapp(id).unwrap().unwrap().state_json, data);
        reopened.reset_miniapp_data(id, 7).unwrap();
        let stale = reopened.save_miniapp_state(id, 3, 1, data, 8).unwrap().unwrap();
        assert_eq!(stale.state_json, "{}");
    }
}
