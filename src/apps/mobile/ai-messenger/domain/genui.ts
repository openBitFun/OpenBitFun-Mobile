// Strict allowlisted validator for structured GenUI v1 payloads.
// Aligns with `docs/ai-messenger/GENUI_INTEGRATION.md`:
// - Structured payloads are pure data, NEVER executable source.
// - Component types and action intents are strictly allowlisted and versioned.
// - Malformed or unsupported payloads degrade cleanly to `fallbackText`.

export const CURRENT_GENUI_RENDERER_VERSION = 1;
export const MAX_GENUI_BYTES = 16 * 1024;
export const MAX_GENUI_BLOCKS = 24;
export const MAX_GENUI_DEPTH = 3;

export type GenUITone = "default" | "accent" | "warning";
export type GenUIActionIntent = "save_memory" | "propose_task" | "open_artifact";

export interface GenUIMetricItem {
  label: string;
  value: string;
  tone: GenUITone;
}

export interface GenUIChecklistItem {
  id: string;
  label: string;
  checked: boolean;
  detail?: string;
}

export interface GenUIKeyValueRow {
  key: string;
  value: string;
}

export interface GenUIActionItem {
  id: string;
  label: string;
  intent: GenUIActionIntent;
  payload: Record<string, string>;
}

export type GenUIBlock =
  | { type: "section"; title: string; subtitle?: string; children: GenUIBlock[] }
  | { type: "metric_row"; items: GenUIMetricItem[] }
  | { type: "checklist"; items: GenUIChecklistItem[] }
  | { type: "key_value"; rows: GenUIKeyValueRow[] }
  | { type: "callout"; tone: GenUITone; text: string }
  | { type: "action_bar"; actions: GenUIActionItem[] };

export interface ValidatedGenUIPayload {
  schemaVersion: 1;
  minRendererVersion: number;
  title: string;
  fallbackText: string;
  blocks: GenUIBlock[];
}

export type GenUIValidationResult =
  | { ok: true; payload: ValidatedGenUIPayload }
  | { ok: false; reason: string; fallbackText: string };

const ALLOWED_TONES = new Set<GenUITone>(["default", "accent", "warning"]);
const ALLOWED_INTENTS = new Set<GenUIActionIntent>(["save_memory", "propose_task", "open_artifact"]);

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function nonEmptyString(v: unknown, maxLen = 400): string | null {
  if (typeof v !== "string") return null;
  const trimmed = v.trim();
  if (!trimmed || trimmed.length > maxLen) return null;
  return trimmed;
}

function parseTone(v: unknown): GenUITone {
  if (typeof v === "string" && ALLOWED_TONES.has(v as GenUITone)) {
    return v as GenUITone;
  }
  return "default";
}

function validateBlock(raw: unknown, depth: number, counter: { total: number; checks: Set<string>; actions: Set<string> }): GenUIBlock | string {
  if (depth > MAX_GENUI_DEPTH) return "超出组件树最大嵌套深度限制";
  if (!isRecord(raw)) return "组件节点格式非法";
  counter.total += 1;
  if (counter.total > MAX_GENUI_BLOCKS) return "超出单卡片最大组件数量限制";

  const type = raw.type;
  switch (type) {
    case "section": {
      const title = nonEmptyString(raw.title, 120);
      if (!title) return "section 缺少合法 title";
      const subtitle = typeof raw.subtitle === "string" && raw.subtitle.trim() ? raw.subtitle.trim().slice(0, 200) : undefined;
      if (!Array.isArray(raw.children)) return "section 缺少 children 数组";
      const children: GenUIBlock[] = [];
      for (const child of raw.children) {
        const parsed = validateBlock(child, depth + 1, counter);
        if (typeof parsed === "string") return parsed;
        children.push(parsed);
      }
      return { type: "section", title, subtitle, children };
    }
    case "metric_row": {
      if (!Array.isArray(raw.items) || !raw.items.length || raw.items.length > 4) {
        return "metric_row 必须包含 1~4 个指标项";
      }
      const items: GenUIMetricItem[] = [];
      for (const item of raw.items) {
        if (!isRecord(item)) return "metric_row 项格式非法";
        const label = nonEmptyString(item.label, 48);
        const value = nonEmptyString(item.value, 64);
        if (!label || !value) return "metric_row 项缺少 label 或 value";
        items.push({ label, value, tone: parseTone(item.tone) });
      }
      return { type: "metric_row", items };
    }
    case "checklist": {
      if (!Array.isArray(raw.items) || !raw.items.length || raw.items.length > 12) {
        return "checklist 必须包含 1~12 条待办项";
      }
      const items: GenUIChecklistItem[] = [];
      for (const item of raw.items) {
        if (!isRecord(item)) return "checklist 项格式非法";
        const id = nonEmptyString(item.id, 64);
        const label = nonEmptyString(item.label, 180);
        if (!id || !label || typeof item.checked !== "boolean") {
          return "checklist 项缺少 id/label/checked";
        }
        if (counter.checks.has(id)) return "清单项标识重复";
        counter.checks.add(id);
        const detail = typeof item.detail === "string" && item.detail.trim() ? item.detail.trim().slice(0, 200) : undefined;
        items.push({ id, label, checked: item.checked, detail });
      }
      return { type: "checklist", items };
    }
    case "key_value": {
      if (!Array.isArray(raw.rows) || !raw.rows.length || raw.rows.length > 10) {
        return "key_value 必须包含 1~10 行键值";
      }
      const rows: GenUIKeyValueRow[] = [];
      for (const row of raw.rows) {
        if (!isRecord(row)) return "key_value 行格式非法";
        const key = nonEmptyString(row.key, 64);
        const value = nonEmptyString(row.value, 240);
        if (!key || !value) return "key_value 缺少 key 或 value";
        rows.push({ key, value });
      }
      return { type: "key_value", rows };
    }
    case "callout": {
      const text = nonEmptyString(raw.text, 500);
      if (!text) return "callout 缺少 text";
      return { type: "callout", tone: parseTone(raw.tone), text };
    }
    case "action_bar": {
      if (!Array.isArray(raw.actions) || !raw.actions.length || raw.actions.length > 3) {
        return "action_bar 必须包含 1~3 个白名单动作";
      }
      const actions: GenUIActionItem[] = [];
      for (const act of raw.actions) {
        if (!isRecord(act)) return "action_bar 动作格式非法";
        const id = nonEmptyString(act.id, 64);
        const label = nonEmptyString(act.label, 48);
        const intent = act.intent;
        if (!id || !label || typeof intent !== "string" || !ALLOWED_INTENTS.has(intent as GenUIActionIntent)) {
          return "action_bar 包含未在白名单内的动作意图";
        }
        if (counter.actions.has(id)) return "操作标识重复";
        counter.actions.add(id);
        const payload: Record<string, string> = {};
        if (isRecord(act.payload)) {
          for (const [k, v] of Object.entries(act.payload)) {
            if (typeof v === "string" && k.length <= 48 && v.length <= 300) {
              payload[k] = v;
            }
          }
        }
        actions.push({ id, label, intent: intent as GenUIActionIntent, payload });
      }
      return { type: "action_bar", actions };
    }
    default:
      return `不支持的 GenUI 组件类型：${String(type)}`;
  }
}

export function validateGenUIPayload(rawJson: string, outerFallback?: string): GenUIValidationResult {
  const defaultFallback = (outerFallback ?? "").trim() || "内容无法以卡片渲染，已降级为文本提示。";
  if (typeof rawJson !== "string" || rawJson.length === 0 || rawJson.length > MAX_GENUI_BYTES) {
    return { ok: false, reason: "GenUI 数据为空或超过 16 KiB 限制", fallbackText: defaultFallback };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, reason: "GenUI JSON 解析失败", fallbackText: defaultFallback };
  }
  if (!isRecord(parsed)) {
    return { ok: false, reason: "GenUI 根节点必须为对象", fallbackText: defaultFallback };
  }
  const fallbackText = nonEmptyString(parsed.fallbackText, 600) ?? defaultFallback;
  if (parsed.schemaVersion !== 1) {
    return { ok: false, reason: `不支持的 schemaVersion：${String(parsed.schemaVersion)}`, fallbackText };
  }
  const minVer = typeof parsed.minRendererVersion === "number" ? parsed.minRendererVersion : 1;
  if (minVer > CURRENT_GENUI_RENDERER_VERSION) {
    return {
      ok: false,
      reason: `需要更新客户端（最低渲染器版本 v${minVer}，当前 v${CURRENT_GENUI_RENDERER_VERSION}）`,
      fallbackText,
    };
  }
  const title = nonEmptyString(parsed.title, 120);
  if (!title || !Array.isArray(parsed.blocks) || !parsed.blocks.length) {
    return { ok: false, reason: "GenUI 缺少 title 或 blocks", fallbackText };
  }
  const counter = { total: 0, checks: new Set<string>(), actions: new Set<string>() };
  const blocks: GenUIBlock[] = [];
  for (const b of parsed.blocks) {
    const res = validateBlock(b, 1, counter);
    if (typeof res === "string") {
      return { ok: false, reason: res, fallbackText };
    }
    blocks.push(res);
  }
  return {
    ok: true,
    payload: {
      schemaVersion: 1,
      minRendererVersion: minVer,
      title,
      fallbackText,
      blocks,
    },
  };
}

export function checklistItems(blocks: GenUIBlock[]): GenUIChecklistItem[] {
  return blocks.flatMap(block => block.type === "section" ? checklistItems(block.children)
    : block.type === "checklist" ? block.items : []);
}
