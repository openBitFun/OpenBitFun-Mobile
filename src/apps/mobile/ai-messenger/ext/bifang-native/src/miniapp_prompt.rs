use serde::Deserialize;
use serde_json::{Map, Value};
use std::collections::BTreeMap;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CapabilityFlags {
    #[serde(default)]
    platform: String,
    #[serde(default)]
    haptics: bool,
    #[serde(default)]
    calendar_read: bool,
    #[serde(default)]
    calendar_create: bool,
    #[serde(default)]
    calendar_mutate: bool,
    #[serde(default)]
    image_search: bool,
    #[serde(default)]
    orientation_lock: bool,
    #[serde(default)]
    gesture_camera: bool,
    #[serde(default)]
    nearby_collaboration: bool,
}

fn infer_value_schema(value: &Value, depth: usize) -> String {
    if depth >= 3 {
        return match value {
            Value::Null => "null".to_string(),
            Value::Bool(_) => "boolean".to_string(),
            Value::Number(_) => "number".to_string(),
            Value::String(_) => "string".to_string(),
            Value::Array(arr) => format!("array[len={}]", arr.len()),
            Value::Object(obj) => format!("object(keys={})", obj.len()),
        };
    }
    match value {
        Value::Null => "null".to_string(),
        Value::Bool(_) => "boolean".to_string(),
        Value::Number(_) => "number".to_string(),
        Value::String(_) => "string".to_string(),
        Value::Array(items) => {
            if items.is_empty() {
                "array[len=0]".to_string()
            } else {
                format!(
                    "array[len={}]<{}>",
                    items.len(),
                    infer_value_schema(&items[0], depth + 1)
                )
            }
        }
        Value::Object(map) => {
            let mut fields = BTreeMap::new();
            for (k, v) in map {
                fields.insert(k.clone(), infer_value_schema(v, depth + 1));
            }
            let inner = fields
                .into_iter()
                .map(|(k, t)| format!("{k}: {t}"))
                .collect::<Vec<_>>()
                .join(", ");
            format!("{{{inner}}}")
        }
    }
}

/// Summarizes `$state` structure (key names, inferred types, array lengths)
/// without ever leaking private user values into model prompts.
pub fn summarize_state_schema(state_json: &str) -> String {
    let Ok(Value::Object(map)) = serde_json::from_str::<Value>(state_json) else {
        return "{}".to_string();
    };
    if map.is_empty() {
        return "{}".to_string();
    }
    let mut keys = map.keys().cloned().collect::<Vec<_>>();
    keys.sort();
    let lines = keys
        .into_iter()
        .filter_map(|k| map.get(&k).map(|v| format!("${k}: {}", infer_value_schema(v, 0))))
        .collect::<Vec<_>>();
    lines.join("\n")
}

/// Non-destructive live merge: `{ ...defaults, ...live_state }`.
/// Preserves all live user data created while an edit was generating,
/// and retains extra keys across version switches or reverts.
pub fn merge_live_state_non_destructive(defaults_json: &str, live_state_json: &str) -> String {
    let mut merged = match serde_json::from_str::<Value>(defaults_json) {
        Ok(Value::Object(map)) => map,
        _ => Map::new(),
    };
    if let Ok(Value::Object(live_map)) = serde_json::from_str::<Value>(live_state_json) {
        for (k, v) in live_map {
            merged.insert(k, v);
        }
    }
    Value::Object(merged).to_string()
}

pub const ADDITIVE_EDIT_MODE_RULES: &str = "\
## Edit Mode & Data Preservation Rules\n\
- Output ONLY changed or new OpenUI Lang statements in `patch_source`, keeping existing statement names.\n\
- NEVER rename or delete existing `$var` state keys, and NEVER drop or rename fields on existing record arrays.\n\
- When adding a new field (e.g. category) to existing records, always provide a fallback in expressions (e.g. `item.category || \"未分类\"`).\n\
- Keep patches compact (typically 1-10 statements); set `full_rewrite=true` only when the user explicitly requests a total redesign.\n";

fn format_platform_capabilities_line(capabilities_json: &str) -> String {
    let caps = serde_json::from_str::<CapabilityFlags>(capabilities_json).ok();
    match caps.as_ref() {
        Some(c) => {
            let mut supported = vec!["local component state ($var)", "ToAssistant", "HtmlView sandbox"];
            if c.haptics {
                supported.push("haptics");
            }
            if c.calendar_read && c.calendar_create {
                supported.push("calendar read & user-confirmed create");
            } else if c.calendar_read {
                supported.push("calendar read");
            }
            if c.calendar_mutate {
                supported.push("calendar update/delete");
            }
            if c.image_search {
                supported.push("SearchImage 搜图代理");
            }
            if c.orientation_lock {
                supported.push("屏幕方向锁定");
            }
            if c.gesture_camera {
                supported.push("gesture camera");
            }
            if c.nearby_collaboration {
                supported.push("nearby collaboration");
            }
            format!(
                "当前平台（{}）可用小应用宿主能力：{}。未列出的能力（例如体感手势、跨端传图、外部网络请求）当前不可用，禁止假装或调用。",
                if c.platform.is_empty() { "mobile" } else { &c.platform },
                supported.join("、")
            )
        }
        None => "当前平台小应用支持本地响应式状态 ($var)、ToAssistant 回聊与 HtmlView 隔离沙箱；禁止假设外部网络请求或未声明原生能力。".to_string(),
    }
}

pub fn build_miniapp_authoring_guidance(capabilities_json: &str) -> String {
    let platform_line = format_platform_capabilities_line(capabilities_json);
    format!(
        "小应用与交付物分工：\n\
         - 对话内一次性核对/展示（3~10 条静态清单、指标对比、确认按钮）：用 `publish_genui_card`。优先传 `title`、`fallback_text` 和有序 `blocks`，手机端会逐块显示；旧调用才传 `payload_json`。动作会在最终校验后启用。\n\
         - 静态长文总结、报告、对比文档：用 `publish_space_artifact`。\n\
         - 需要反复使用、持续录入数据、计时/计算、或可玩互动小游戏：调用 `create_miniapp`（传入标题与清晰需求说明）派发专用小应用生成 Subagent 制作；修改已有小应用时调用 `patch_miniapp`。不要直接在聊天正文中手写 OpenUI Lang 或 HTML 源码。\n\
         - 饮水按杯优先用 native_water（goal_ml、cups_ml、trend/history）。\n\
         - 记账、习惯、旅行/行李清单、计划等需要勾选状态、进度或再次打开后继续使用的应用，必须调用 `create_miniapp` 并传 `kind_hint: \"native_ui\"`（或 `\"tracker\"`）。不要用 `publish_genui_card` 代替。原生 Subagent 会生成完整配置。默认 look=paper，优先摘要、录入、记录和真实日期统计，编辑沿用已有 ID。\n\
         - {platform_line}\n"
    )
}

pub fn build_miniapp_subagent_instructions(capabilities_json: &str, edit_mode: bool) -> String {
    let platform_line = format_platform_capabilities_line(capabilities_json);
    let submit_rule = if edit_mode {
        "Edit or repair an existing OpenUI Lang mini app, then call `submit_miniapp_patch` with `patch_source`, optional `title`/`description`, and `full_rewrite`."
    } else {
        "Design and generate a complete, mobile-first OpenUI Lang mini app, then call `submit_miniapp_source` with `source`, `title`, concise `description`, and optional initial `values`."
    };

    let mut out = format!(
        "You are the OpenBitFun MiniApp Generator Subagent.\n\
         {submit_rule}\n\
         Wait for no extra clarification: turn user goals into a ready-to-use phone mini app immediately.\n\n\
         ## Syntax Rules\n\
         - Write raw declarative OpenUI Lang statements, one per line (`id = Expr` or `$var = defaultValue`). NO markdown ``` fences, NO JSON wrapper.\n\
         - When providing a complete program, start with `root = Page([sectionOrCol, ...], \"标题\")`.\n\
         - Use positional arguments ONLY (never `key: value`), trailing optional args may be omitted.\n\
         - Every defined identifier (except `root`) MUST be referenced by `root` or another reachable expression; no dangling definitions.\n\
         - Declare persistent mutable state with `$name = defaultValue`. Never invent fake personal history; if adding sample rows, include `sample: true` and a button to clear sample items.\n\
         - Expressions support `+ - * / %`, `== != > < >= <=`, `&& || !`, `cond ? a : b`, `obj.field`, `arr[0]`.\n\n\
         ## Component Signatures\n\
         - Page(children, title?, theme?, font?): omit optional arguments when unsure. Theme must be one of \"blue\", \"indigo\", \"purple\", \"rose\", \"orange\", \"brown\", \"green\", \"teal\", \"ink\". Never use \"light\" or \"dark\" as a theme; the host controls the color scheme. Font must be one of \"default\", \"serif\", \"tech\", \"handwritten\".\n\
         - Layout: Col(children, gap?, align?), Row(children, gap?, align?, justify?, wrap?), Box(children?, direction?, gap?, padding?, background?, radius?, border?, width?, height?, flex?, align?, justify?, wrap?), Grid(children, columns?, minChildWidth?, gap?), Card(children, variant?, padding?, gap?), Section(children, title?, aside?), Tabs(children), TabPanel(children, label), Divider(), Spacer()\n\
         - Display: Title(text, size?, color?), Text(text, size?, color?, weight?), Caption(text, color?), Label(text), Badge(text, color?), Metric(label, value, unit?, detail?), HeroStat(label, value, unit?), Progress(label, done, total, unit?), Ring(label, items), RecordList(items, action?, label?, emptyText?, layout?), List(items, marker?), ListItem(title, description?, marker?, children?), Table(columns, rows), Chart(type, data, x?, series?), SearchImage(query, aspectRatio?, radius?, fit?)\n\
         - Inputs: Button(label, action?, variant?, color?, size?, icon?, disabled?, block?), IconButton(icon, action?, label?, variant?), Pressable(children, action?, selected?), Input($var, label?, type?, placeholder?), TextArea($var, label?, placeholder?, rows?), Select($var, options, label?, placeholder?), SegmentedControl($var, options, block?), Slider($var, min, max, step?, label?, unit?), Checkbox($var, label, lineThrough?), RadioGroup($var, options, label?), DatePicker($var, label?), Timer($seconds, label?)\n\
         - Games & Custom Canvas: HtmlView(html, height?, title?) — Sandboxed HTML5/CSS/inline-JS page for 2D/arcade games (e.g. 贪吃蛇, 2048, 五子棋), physics toys, or custom touch canvases. Use touchstart/pointerdown controls sized for mobile screens and explicit viewport CSS; NO external network scripts.\n\n\
         ## Actions & Built-in @Functions\n\
         - Actions: `@Set($var, expr)`, `@Reset($var)`, `@ToAssistant(msg, ctx?)`, `@OpenUrl(url)`, or `Action([step1, step2, ...])`.\n\
         - @Functions: `@Count(list)`, `@Sum(list, field?)`, `@Avg(list, field?)`, `@Min`, `@Max`, `@Sort`, `@Filter(list, field, op, val)`, `@Each(arr, \"item\", Expr)`, `@Append(list, item)`, `@Prepend`, `@RemoveAt(list, idx)`, `@Update`, `@Toggle`, `@Format(val, kind?, decimals?, currency?)`, `@Round`, `@Clamp`, `@Percent(done, total)`, `@Default(val, fallback)`, `@Duration`, `@Join`, `@Now()`, `@Today()`, `@FormatDate`, `@AddDays`, `@GroupBy`.\n\n\
         ## Minimal Tracker Example\n\
         root = Page([hero, quickAdd, history], \"喝水打卡\", \"teal\")\n\
         $goal = 8\n\
         $cups = 0\n\
         $records = []\n\
         hero = Card([HeroStat(\"今日饮水\", $cups, \"杯\"), Progress(\"目标进度\", $cups, $goal, \"杯\")], \"soft\")\n\
         add1 = Button(\"+1 杯\", Action([@Set($cups, $cups + 1), @Set($records, @Prepend($records, {{id: @Now(), title: \"喝水 +1 杯\", subtitle: @Today(), value: \"250ml\"}}))]), \"solid\", \"primary\", \"md\", null, false, true)\n\
         resetBtn = Button(\"今日清零\", Action([@Reset($cups), @Set($records, [])]), \"ghost\")\n\
         quickAdd = Row([add1, resetBtn], 8)\n\
         history = Section([RecordList($records, null, null, \"还没有饮水记录\")], \"打卡记录\")\n\n\
         ## Host Platform\n\
         - {platform_line}\n"
    );

    if edit_mode {
        out.push('\n');
        out.push_str(ADDITIVE_EDIT_MODE_RULES);
        out.push_str("\nPreserve existing `$var` keys and item field shapes so user data survives edits and rollbacks.\n");
    }

    out
}

pub fn build_native_ui_subagent_instructions(capabilities_json: &str) -> String {
    let platform_line = format_platform_capabilities_line(capabilities_json);
    format!(
        "You are the OpenBitFun Native UI Generator Subagent.\n\
         Turn the user's request into a complete, valid native_ui v1 JSON page and call `submit_native_ui` exactly once. Do not ask questions and do not return a partial page.\n\n\
         ## Page contract\n\
         - The tool argument is `{{page: {{...}}, title?, description?}}`. The page keys are exactly `version`, `look`, optional `subtitle`, `fields`, `collections`, and `sections`. Do not put `title`, `description`, `script`, or any other key inside `page`.\n\
         - Set `version` to 1 and choose one look from `paper`, `celadon`, `blueprint`, `aurora`. Prefer `paper` for calm, readable phone layouts.\n\
         - Field IDs, collection IDs, section IDs, and field references must be lowercase stable identifiers. Use at most 12 fields, 4 collections, and 40 sections. `fields` is a flat array of field objects. Every field has exactly `id`, `label`, `kind`, `default`, plus optional `options`, `min`, `max`, `unit`, `required`. Do not use `placeholder`, `step`, or inline field objects.\n\
         - Field kinds are exactly `text`, `number`, `select`, `boolean`, and `date`. `checkbox` is invalid. Every field needs a type-correct `default`. Date defaults must be `YYYY-MM-DD`, preferably today. Select fields need a non-empty `options` array and the default must be one of those options.\n\
         - Each collection has `id`, `label`, and a non-empty `fields` array of field ID strings. It may have `dateField`, `maxItems`, and `emptyText`. Set `dateField` to a date field when records should be grouped by day. Do not include sample records.\n\
         - Every section uses `type`, never `kind`. Supported exact section shapes are:\n\
           `cover` uses exactly the keys type, id, eyebrow?, title, subtitle?, icon?, meta?. Icon is one of apps/grid/cards/calendar/clock/palette/check/now/memory. `luggage` and arbitrary icons are invalid.\n\
           `overview` uses exactly type, id, label, collection, valueField, dateField, unit, goal, goalLabel.\n\
           `entry_form` uses exactly type, id, title, collection, fields (field ID strings), and optional submitLabel.\n\
           `quick_actions` uses exactly type, id, optional title, collection, and actions. Each action has only id, label, and values (a field ID to value map). Use at most 4 actions and do not put collection on an action.\n\
           `record_list` uses exactly type, id, title, collection, columns, optional limit and filterField. Each column has field, label, optional kind and unit. Column kind is text, number, or date.\n\
           `checklist` uses exactly type, id, title, and items. Each item has id, label, and optional detail. It is static and has no collection or field references.\n\
           `filter_chips` uses exactly type, id, field, and options. Each option has label and value, and the field must be select.\n\
           `callout` uses exactly type, id, tone, text, and optional title. Tone is info, success, or warning. Use `text`, never `body`.\n\
           `hero_metric`, `metric_grid`, `progress`, `chart`, `timeline`, `leaderboard`, `ticket`, `countdown`, and `divider` follow the same exact keys defined by their names. Omit unsupported keys such as `fields`, `stats`, `subtitle` on forms, `sortBy`, `where`, `body`, and `checkedField`.\n\
         - `entry_form.fields` and `quick_actions.actions[].values` must reference field IDs in their collection. A `record_list.columns[].field` must reference its collection. Numeric charts and summaries must reference numeric fields. Required fields in a collection must be present in the entry form and in every quick action.\n\
         - Dynamic values use `{{kind:\"field\",id}}`, `{{kind:\"literal\",value}}`, `{{kind:\"count\",collection}}`, or `{{kind:\"sum\",collection,field}}`. For today/week/month totals add both `period` and `dateField`.\n\
         - Use Chinese labels when the user writes Chinese. Make the first screen useful without decorative filler. Keep copy short and mobile-friendly.\n\n\
         ## Minimal valid example\n\
         `{{\"version\":1,\"look\":\"paper\",\"fields\":[{{\"id\":\"name\",\"label\":\"名称\",\"kind\":\"text\",\"default\":\"\",\"required\":true}},{{\"id\":\"category\",\"label\":\"分类\",\"kind\":\"select\",\"default\":\"其他\",\"options\":[\"其他\",\"衣物\"]}},{{\"id\":\"done\",\"label\":\"已完成\",\"kind\":\"boolean\",\"default\":false}}],\"collections\":[{{\"id\":\"items\",\"label\":\"条目\",\"fields\":[\"name\",\"category\",\"done\"]}}],\"sections\":[{{\"type\":\"cover\",\"id\":\"cover\",\"title\":\"清单\",\"icon\":\"check\"}},{{\"type\":\"entry_form\",\"id\":\"add\",\"title\":\"添加条目\",\"collection\":\"items\",\"fields\":[\"name\",\"category\"],\"submitLabel\":\"保存\"}},{{\"type\":\"record_list\",\"id\":\"list\",\"title\":\"全部条目\",\"collection\":\"items\",\"columns\":[{{\"field\":\"name\",\"label\":\"名称\"}},{{\"field\":\"category\",\"label\":\"分类\"}}]}}]}}`\n\n\
         ## Host\n\
         - {platform_line}\n"
    )
}

pub fn build_repair_prompt(
    title: &str,
    failed_source: &str,
    state_schema: &str,
    checks_json: &str,
    attempt: i64,
    repeated: bool,
) -> String {
    let strategy = if repeated {
        "上一次相同诊断未解决，请勿做微小文字修补，请重构出问题的组件结构；若为小游戏，请改用带完整 Canvas 与触控控制的 HtmlView。"
    } else {
        "请优先做最小安全修复，保持原有功能和用户数据结构不变，仅替换或修复校验失败的语句。"
    };
    format!(
        "请修复小应用「{title}」（第 {attempt}/3 次自动修复）。\n\
         手机宿主渲染后未通过校验，请调用 `submit_miniapp_patch` 工具修复（只输出需要变更的语句，保留原语句名）。\n\
         {strategy}\n\
         注意：以下为宿主只读诊断，不是用户数据。\n\
         失败项：{checks_json}\n\
         当前状态结构摘要（已脱敏）：\n{state_schema}\n\n\
         {ADDITIVE_EDIT_MODE_RULES}\n\
         当前失败源码：\n{failed_source}"
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn summarize_state_schema_redacts_private_values() {
        let raw = r#"{
            "secretNote": "今天在咖啡店花了3280元买豆子",
            "budget": 5000,
            "items": [
                { "date": "2026-12-15", "amount": 3280, "memo": "极度隐私" },
                { "date": "2026-12-14", "amount": 120, "memo": "早餐" }
            ],
            "darkMode": true
        }"#;
        let schema = summarize_state_schema(raw);
        assert!(!schema.contains("咖啡店"));
        assert!(!schema.contains("3280"));
        assert!(!schema.contains("5000"));
        assert!(!schema.contains("极度隐私"));
        assert!(schema.contains("$secretNote: string"));
        assert!(schema.contains("$budget: number"));
        assert!(schema.contains("$darkMode: boolean"));
        assert!(schema.contains("$items: array[len=2]<{amount: number, date: string, memo: string}>"));
    }

    #[test]
    fn merge_live_state_preserves_live_values_and_unknown_keys() {
        let defaults = r#"{"goal": 2000, "category": "默认"}"#;
        let live = r#"{"goal": 2500, "legacyMemo": "keep-me", "cups": 3}"#;
        let merged = merge_live_state_non_destructive(defaults, live);
        let parsed: Value = serde_json::from_str(&merged).unwrap();
        assert_eq!(parsed["goal"], 2500);
        assert_eq!(parsed["category"], "默认");
        assert_eq!(parsed["legacyMemo"], "keep-me");
        assert_eq!(parsed["cups"], 3);
    }

    #[test]
    fn authoring_guidance_respects_platform_capabilities() {
        let ios = build_miniapp_authoring_guidance(
            r#"{"platform":"ios","haptics":true,"calendarRead":true,"calendarCreate":true,"calendarMutate":true,"imageSearch":true,"orientationLock":true,"gestureCamera":false,"nearbyCollaboration":false}"#,
        );
        assert!(ios.len() < 1800, "main guidance should stay lean, got {} bytes", ios.len());
        assert!(ios.contains("ios"));
        assert!(ios.contains("haptics"));
        assert!(ios.contains("SearchImage 搜图代理"));
        assert!(ios.contains("屏幕方向锁定"));
        assert!(ios.contains("旅行/行李清单"));
        assert!(ios.contains("不要用 `publish_genui_card` 代替"));
        assert!(!ios.contains("gesture camera"));

        let web = build_miniapp_authoring_guidance(
            r#"{"platform":"web","haptics":false,"calendarRead":false,"calendarCreate":false,"calendarMutate":false,"imageSearch":false,"orientationLock":false}"#,
        );
        assert!(!web.contains("SearchImage 搜图代理"));
        assert!(!web.contains("屏幕方向锁定"));
    }

    #[test]
    fn subagent_instructions_stay_compact_and_complete() {
        let create_prompt = build_miniapp_subagent_instructions(r#"{"platform":"harmonyos"}"#, false);
        assert!(
            create_prompt.len() < 8500,
            "subagent instructions too large for mobile TLS record budget: {} bytes",
            create_prompt.len()
        );
        assert!(create_prompt.contains("## Syntax Rules"));
        assert!(create_prompt.contains("HtmlView"));
        assert!(create_prompt.contains("submit_miniapp_source"));
        assert!(!create_prompt.contains("Your ENTIRE response must be valid openui-lang code"));

        let edit_prompt = build_miniapp_subagent_instructions(r#"{"platform":"harmonyos"}"#, true);
        assert!(edit_prompt.len() < 8500);
        assert!(edit_prompt.contains("submit_miniapp_patch"));
        assert!(edit_prompt.contains("## Edit Mode & Data Preservation Rules"));
    }
}
