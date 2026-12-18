import {
  BUILTIN_MINIAPPS,
  MINIAPP_THEME_TOKENS,
  type BuiltinMiniAppBundle,
} from "./builtin-miniapps.generated.ts";

export type MiniAppKind = "native_water" | "native_ui" | "builtin" | "openui" | "html_sandbox";
export type MiniAppTrustTier = MiniAppKind;
export type MiniAppPhase = "checking" | "repairing" | "ready" | "failed";

export interface MiniAppVerificationCheck {
  name: string;
  result: "passed" | "failed" | "unverified";
  detail: string;
}

export interface LocalProbeReportInput {
  requestId: string;
  appId: string;
  sourceRevision: number;
  viewport: { width: number; height: number; devicePixelRatio: number };
  contentBounds: { left: number; right: number; top: number; bottom: number };
  scrollWidth: number;
  visibleElements: number;
  componentCount: number;
  renderErrors: string[];
  unsupportedComponents: string[];
  hostPartsInDocument: number;
  contractOk: boolean;
  widestElement?: string;
}

export interface MiniAppSummary {
  id: string;
  kind: MiniAppKind;
  title: string;
  description: string;
  pinnedToNow: boolean;
  saved: boolean;
  hideCoverPreview: boolean;
  shareNowDigest: boolean;
  nowDigest?: string;
  lastOpenedAt?: number;
  updatedAt: number;
  status?: MiniAppPhase;
  sourceRevision?: number;
  canRevert?: boolean;
  conversationId?: string;
  messageId?: string;
}

export interface MiniAppRecord {
  id: string;
  kind: MiniAppKind;
  title: string;
  description: string;
  source: string;
  sourceRevision: number;
  prevSource?: string | null;
  stateJson: string;
  stateRevision: number;
  saved: boolean;
  savedOrder: number;
  pinnedToNow: boolean;
  hideCoverPreview: boolean;
  shareNowDigest?: boolean;
  thumbnailPath?: string | null;
  conversationId?: string | null;
  messageId?: string | null;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt?: number | null;
  status?: MiniAppPhase;
  statusDetail?: string | null;
  candidateSource?: string | null;
  candidateBaseSource?: string | null;
  candidateRevision?: number;
  repairAttempts?: number;
  repairErrorKeys?: string;
}

export interface HostCapabilityManifest {
  platform: string;
  webview: boolean;
  sqlite: boolean;
  haptics: boolean;
  calendarRead: boolean;
  calendarCreate: boolean;
  calendarMutate: boolean;
  imageSearch: boolean;
  orientationLock: boolean;
  nowDigest: boolean;
  desktopShortcut: "none" | "url_shortcut" | "native_pin";
  gestureCamera: boolean;
  nearbyCollaboration: boolean;
  desktopWidget: boolean;
}

export interface MiniAppBridgeRequest {
  jsonrpc?: string;
  id: string;
  method: string;
  params?: Record<string, unknown>;
}

export interface MiniAppBridgeReply {
  jsonrpc: "2.0";
  id: string;
  result?: unknown;
  error?: { message: string };
}

export const MAX_MINIAPP_KV_BYTES = 64 * 1024;
export const MAX_CLIPBOARD_BYTES = 8 * 1024;

export const BUILTIN_ALLOWED_KEYS: Record<string, readonly string[]> = Object.fromEntries(
  BUILTIN_MINIAPPS.map(app => [app.id, app.allowedStorageKeys]),
);

const ALLOWED_BRIDGE_METHODS = new Set(["storage.get", "storage.set", "clipboard.writeText"]);

export function getBuiltinMiniApp(id: string): BuiltinMiniAppBundle | undefined {
  return BUILTIN_MINIAPPS.find(app => app.id === id);
}

export function trustTierForKind(kind: MiniAppKind): MiniAppTrustTier {
  return kind;
}

export function listMiniAppCatalog(records: readonly MiniAppRecord[]): MiniAppSummary[] {
  const byId = new Map(records.map(item => [item.id, item]));
  const builtins: MiniAppSummary[] = BUILTIN_MINIAPPS.map(bundle => {
    const persisted = byId.get(bundle.id);
    return {
      id: bundle.id,
      kind: "builtin",
      title: bundle.name,
      description: bundle.description,
      pinnedToNow: persisted?.pinnedToNow ?? false,
      saved: true,
      hideCoverPreview: persisted?.hideCoverPreview ?? false,
      shareNowDigest: false,
      lastOpenedAt: persisted?.lastOpenedAt ?? undefined,
      updatedAt: persisted?.updatedAt ?? 0,
    };
  });

  const builtinIds = new Set(BUILTIN_MINIAPPS.map(app => app.id));
  const custom: MiniAppSummary[] = records
    .filter(item => !builtinIds.has(item.id) && item.saved)
    .slice()
    .sort((a, b) => (b.savedOrder - a.savedOrder) || (b.updatedAt - a.updatedAt))
    .map(item => {
      const digest = computeMiniAppNowDigest(item);
      return {
        id: item.id,
        kind: item.kind,
        title: item.title,
        description: item.description,
        pinnedToNow: item.pinnedToNow,
        saved: item.saved,
        hideCoverPreview: item.hideCoverPreview ?? false,
        shareNowDigest: item.shareNowDigest ?? false,
        nowDigest: digest ?? undefined,
        lastOpenedAt: item.lastOpenedAt ?? undefined,
        updatedAt: item.updatedAt,
        status: item.status ?? "ready",
        sourceRevision: item.sourceRevision,
        canRevert: !!item.prevSource,
        conversationId: item.conversationId ?? undefined,
        messageId: item.messageId ?? `msg-miniapp-${item.id}`,
      };
    });

  return [...custom, ...builtins];
}

/**
 * Local, deterministic summary for user-authorized pinned MiniApps on 「此刻」.
 * Never invokes an LLM and never exposes free-text private fields.
 */
export function computeMiniAppNowDigest(
  record: Pick<MiniAppRecord, "pinnedToNow" | "shareNowDigest" | "hideCoverPreview" | "stateJson">,
): string | null {
  if (!record.pinnedToNow || !record.shareNowDigest || record.hideCoverPreview) {
    return null;
  }
  let state: Record<string, unknown>;
  try {
    const parsed = JSON.parse(record.stateJson || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    state = parsed as Record<string, unknown>;
  } catch {
    return null;
  }

  const pickNumeric = (keys: readonly string[]) => {
    for (const k of keys) {
      const val = state[k];
      if (typeof val === "number" && Number.isFinite(val)) return val;
    }
    return undefined;
  };
  const currentNum = pickNumeric(["today", "current", "completed", "cups", "intake", "spent"]);
  const goalNum = pickNumeric(["goal", "target", "budget", "total"]);
  if (currentNum !== undefined && goalNum !== undefined && goalNum > 0) {
    const pct = Math.max(0, Math.round((currentNum / goalNum) * 100));
    return `进度 ${currentNum}/${goalNum}（${pct}%）`;
  }

  for (const listKey of ["tasks", "todos", "checklist", "items", "records", "logs", "entries"]) {
    const list = state[listKey];
    if (!Array.isArray(list)) continue;
    const total = list.length;
    const hasDoneField = total > 0 && list.some(entry =>
      entry && typeof entry === "object" && (
        typeof (entry as Record<string, unknown>).done === "boolean" ||
        typeof (entry as Record<string, unknown>).completed === "boolean"
      ),
    );
    if (hasDoneField) {
      const doneCount = list.filter(entry => {
        if (!entry || typeof entry !== "object") return false;
        const obj = entry as Record<string, unknown>;
        return obj.done === true || obj.completed === true;
      }).length;
      return `已完成 ${doneCount}/${total} 项`;
    }
    return `已记录 ${total} 条`;
  }

  const singleMetric = pickNumeric(["streak", "days", "count", "cups", "score"]);
  if (singleMetric !== undefined) {
    return `当前记录 ${singleMetric}`;
  }
  return null;
}

export function miniAppDeepLinkUrl(id: string): string {
  return `openbitfun://miniapp/${encodeURIComponent(id)}`;
}

export function chunkIntoPairs<T>(items: readonly T[]): Array<[T, T | null]> {
  const pairs: Array<[T, T | null]> = [];
  for (let i = 0; i < items.length; i += 2) {
    pairs.push([items[i]!, items[i + 1] ?? null]);
  }
  return pairs;
}

export function formatMiniAppLastUsed(ts?: number, now = Date.now()): string {
  if (typeof ts !== "number" || ts <= 0) return "";
  const current = new Date(now);
  const startOfToday = new Date(current.getFullYear(), current.getMonth(), current.getDate()).getTime();
  const target = new Date(ts);
  const startOfTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfTarget) / 86_400_000);
  if (diffDays <= 0) return "今天使用过";
  if (diffDays === 1) return "昨天使用过";
  if (diffDays < 30) return `${diffDays} 天前使用`;
  return `${Math.floor(diffDays / 30)} 个月前使用`;
}

export type MiniAppCalendarActionName =
  | "CreateCalendarEvent"
  | "UpdateCalendarEvent"
  | "DeleteCalendarEvent"
  | "ListCalendarEvents";

export type MiniAppOrientationMode = "auto" | "portrait" | "landscape";

export type ValidatedGenUiRuntimeAction =
  | { ok: true; kind: "state"; stateJson: string; sourceRevision: number; baseStateRevision: number }
  | { ok: true; kind: "continue_conversation"; message: string }
  | { ok: true; kind: "haptic"; hapticKind: string }
  | { ok: true; kind: "image_search"; requestId: string; query: string }
  | { ok: true; kind: "orientation"; orientation: MiniAppOrientationMode }
  | {
    ok: true;
    kind: "calendar";
    action: MiniAppCalendarActionName;
    requestId?: string;
    sourceRevision: number;
    params: Record<string, unknown>;
    message: string;
  }
  | { ok: false; message: string };

const CALENDAR_ACTION_NAMES = new Set<string>([
  "CreateCalendarEvent",
  "UpdateCalendarEvent",
  "DeleteCalendarEvent",
  "ListCalendarEvents",
]);

export const MAX_GENUI_STATE_BYTES = 256 * 1024;
export const MAX_GENUI_TURN_CHARS = 2000;

export function validateGenUiRuntimeAction(
  appId: string,
  msg: Record<string, unknown>,
  options?: { dryRun?: boolean },
): ValidatedGenUiRuntimeAction {
  const msgAppId = typeof msg.appId === "string" ? msg.appId : "";
  if (!msgAppId || msgAppId !== appId) {
    return { ok: false, message: "消息目标应用与当前挂载实例不一致" };
  }
  const type = typeof msg.type === "string" ? msg.type : "";
  if (options?.dryRun) {
    return { ok: false, message: "只读校验模式下禁止执行副作用操作" };
  }
  if (type === "state") {
    const sourceRevision = typeof msg.sourceRevision === "number" ? msg.sourceRevision : -1;
    const baseStateRevision = typeof msg.baseStateRevision === "number" ? msg.baseStateRevision : -1;
    if (sourceRevision < 0 || baseStateRevision < 0) {
      return { ok: false, message: "状态版本号非法" };
    }
    const rawState = msg.state && typeof msg.state === "object" && !Array.isArray(msg.state) ? msg.state : {};
    let stateJson: string;
    try {
      stateJson = JSON.stringify(rawState);
    } catch {
      return { ok: false, message: "应用状态无法序列化" };
    }
    if (utf8Bytes(stateJson) > MAX_GENUI_STATE_BYTES) {
      return { ok: false, message: "应用状态超出 256 KiB 限制" };
    }
    return { ok: true, kind: "state", stateJson, sourceRevision, baseStateRevision };
  }
  if (type === "action" && msg.action === "continue_conversation") {
    const message = typeof msg.message === "string" ? msg.message.trim() : "";
    if (!message || message.length > MAX_GENUI_TURN_CHARS) {
      return { ok: false, message: "回聊消息为空或超出 2000 字限制" };
    }
    return { ok: true, kind: "continue_conversation", message };
  }
  if (type === "action" && typeof msg.action === "string" && CALENDAR_ACTION_NAMES.has(msg.action)) {
    const params = msg.params && typeof msg.params === "object" && !Array.isArray(msg.params)
      ? (msg.params as Record<string, unknown>)
      : {};
    const requestId = typeof msg.requestId === "string" && msg.requestId.trim() ? msg.requestId.trim() : undefined;
    const sourceRevision = typeof msg.sourceRevision === "number" ? msg.sourceRevision : 1;
    const message = typeof msg.message === "string" ? msg.message.trim() : "";
    return {
      ok: true,
      kind: "calendar",
      action: msg.action as MiniAppCalendarActionName,
      requestId,
      sourceRevision,
      params,
      message,
    };
  }
  if (type === "image_search") {
    const requestId = typeof msg.requestId === "string" && msg.requestId.length > 0 && msg.requestId.length <= 128
      ? msg.requestId
      : "";
    const query = typeof msg.query === "string" ? msg.query.trim() : "";
    if (!requestId || query.length < 2 || query.length > 200) {
      return { ok: false, message: "搜图请求参数非法" };
    }
    return { ok: true, kind: "image_search", requestId, query };
  }
  if (type === "orientation") {
    const orientation = msg.orientation;
    if (orientation !== "auto" && orientation !== "portrait" && orientation !== "landscape") {
      return { ok: false, message: "不支持的屏幕方向锁定值" };
    }
    return { ok: true, kind: "orientation", orientation };
  }
  if (type === "haptic") {
    const hapticKind = typeof msg.kind === "string" ? msg.kind.trim() : "";
    if (!hapticKind || hapticKind.length > 16) {
      return { ok: false, message: "触觉反馈类型非法" };
    }
    return { ok: true, kind: "haptic", hapticKind };
  }
  return { ok: false, message: `当前宿主不支持该小应用动作：${type || "unknown"}` };
}

export function formatCalendarActionSummary(
  action: MiniAppCalendarActionName,
  params: Record<string, unknown>,
): { actionLabel: string; title: string; timeLabel: string; locationLabel?: string } {
  const actionLabel = action === "CreateCalendarEvent"
    ? "添加到系统日历"
    : action === "UpdateCalendarEvent"
      ? "修改系统日历日程"
      : action === "DeleteCalendarEvent"
        ? "删除系统日历日程"
        : "读取系统日历日程";
  const rawTitle = typeof params.title === "string" && params.title.trim()
    ? params.title.trim()
    : typeof params.summary === "string" && params.summary.trim()
      ? params.summary.trim()
      : "未命名日程";
  const startRaw = params.startTime ?? params.start ?? params.start_ms ?? params.date;
  const endRaw = params.endTime ?? params.end ?? params.end_ms;
  const startMs = parseCalendarTimestamp(startRaw);
  const endMs = parseCalendarTimestamp(endRaw) ?? (startMs ? startMs + 3_600_000 : undefined);
  const timeLabel = startMs
    ? formatTimeRangeLabel(startMs, endMs ?? startMs + 3_600_000)
    : (typeof startRaw === "string" && startRaw.trim() ? startRaw.trim() : "未指定具体时间");
  const locationLabel = typeof params.location === "string" && params.location.trim()
    ? params.location.trim()
    : undefined;
  return { actionLabel, title: rawTitle, timeLabel, locationLabel };
}

export function parseCalendarTimestamp(raw: unknown): number | undefined {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw < 10_000_000_000 ? Math.round(raw * 1000) : Math.round(raw);
  }
  if (typeof raw === "string" && raw.trim()) {
    const num = Number(raw);
    if (Number.isFinite(num) && raw.trim().length >= 9) {
      return num < 10_000_000_000 ? Math.round(num * 1000) : Math.round(num);
    }
    const parsed = Date.parse(raw.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function formatTimeRangeLabel(startMs: number, endMs: number): string {
  const start = new Date(startMs);
  const end = new Date(endMs);
  const pad = (n: number) => String(n).padStart(2, "0");
  const datePart = `${start.getMonth() + 1}月${start.getDate()}日`;
  return `${datePart} ${pad(start.getHours())}:${pad(start.getMinutes())} – ${pad(end.getHours())}:${pad(end.getMinutes())}`;
}

export function buildProbeChecksFromReport(report: LocalProbeReportInput): MiniAppVerificationCheck[] {
  const renderIssues = [
    ...report.renderErrors,
    ...report.unsupportedComponents.map(name => `不支持的组件：${name}`),
  ];
  const actualRenderOk =
    renderIssues.length === 0 &&
    report.contractOk &&
    report.componentCount > 0 &&
    report.visibleElements > 0;

  const viewportWidth = Math.max(1, Number(report.viewport?.width) || 0);
  const contentWidth = Math.max(0, report.contentBounds.right - report.contentBounds.left);
  const overflowPx = Math.max(
    report.scrollWidth - viewportWidth,
    report.contentBounds.right - viewportWidth,
    contentWidth - viewportWidth,
  );
  const overflowOk = overflowPx <= 2;

  const boundaryOk =
    report.contentBounds.left >= -2 &&
    report.contentBounds.top >= -2 &&
    report.contentBounds.bottom >= report.contentBounds.top;

  const noHostDuplication = report.hostPartsInDocument === 0;

  return [
    {
      name: "actual-render",
      result: actualRenderOk ? "passed" : "failed",
      detail: actualRenderOk
        ? ""
        : renderIssues[0] ?? (report.componentCount === 0 ? "未渲染任何有效组件" : "合约或可见元素校验未通过"),
    },
    {
      name: "content-boundary",
      result: boundaryOk ? "passed" : "failed",
      detail: boundaryOk ? "" : "内容边界超出视口安全范围",
    },
    {
      name: "no-horizontal-overflow",
      result: overflowOk ? "passed" : "failed",
      detail: overflowOk
        ? ""
        : `横向溢出 ${Math.round(overflowPx)}px${report.widestElement ? `（最宽元素：${report.widestElement}）` : ""}`,
    },
    {
      name: "host-shell-duplication",
      result: noHostDuplication ? "passed" : "failed",
      detail: noHostDuplication ? "" : "生成内容中包含了重复的宿主壳层元素",
    },
  ];
}

export type ValidatedBridgeCall =
  | { ok: true; id: string; method: "storage.get"; key: string }
  | { ok: true; id: string; method: "storage.set"; key: string; valueJson: string }
  | { ok: true; id: string; method: "clipboard.writeText"; text: string }
  | { ok: false; id: string | null; message: string };

function utf8Bytes(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

export function validateBuiltinBridgeRequest(
  appId: string,
  raw: string,
  options?: { dryRun?: boolean },
): ValidatedBridgeCall {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, id: null, message: "无效的桥接消息格式" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, id: null, message: "桥接消息必须为对象" };
  }
  const req = parsed as Record<string, unknown>;
  const id = typeof req.id === "string" && req.id.length > 0 && req.id.length <= 128 ? req.id : null;
  if (!id) {
    return { ok: false, id: null, message: "桥接请求缺少合法标识" };
  }
  const method = typeof req.method === "string" ? req.method : "";
  if (!ALLOWED_BRIDGE_METHODS.has(method)) {
    return { ok: false, id, message: "该小应用无权调用此宿主能力" };
  }
  const allowedKeys = BUILTIN_ALLOWED_KEYS[appId];
  if (!allowedKeys) {
    return { ok: false, id, message: "未注册的内置小应用" };
  }
  const params = req.params && typeof req.params === "object" && !Array.isArray(req.params)
    ? (req.params as Record<string, unknown>)
    : {};

  if (method === "clipboard.writeText") {
    if (options?.dryRun) {
      return { ok: false, id, message: "只读校验模式下禁止写入剪贴板" };
    }
    if (typeof params.text !== "string") {
      return { ok: false, id, message: "剪贴板内容必须为文本" };
    }
    if (utf8Bytes(params.text) > MAX_CLIPBOARD_BYTES) {
      return { ok: false, id, message: "剪贴板文本超出长度限制" };
    }
    return { ok: true, id, method: "clipboard.writeText", text: params.text };
  }

  const key = typeof params.key === "string" ? params.key : "";
  if (!key || !allowedKeys.includes(key)) {
    return { ok: false, id, message: "该小应用无权访问此存储键" };
  }
  if (method === "storage.get") {
    return { ok: true, id, method: "storage.get", key };
  }
  if (options?.dryRun) {
    return { ok: false, id, message: "只读校验模式下禁止写入应用数据" };
  }
  let valueJson: string;
  try {
    valueJson = JSON.stringify(params.value === undefined ? null : params.value);
  } catch {
    return { ok: false, id, message: "存储值无法序列化为 JSON" };
  }
  if (utf8Bytes(valueJson) > MAX_MINIAPP_KV_BYTES) {
    return { ok: false, id, message: "应用存储数据超出 64 KiB 限制" };
  }
  return { ok: true, id, method: "storage.set", key, valueJson };
}

export function buildMiniAppThemeCss(
  scheme: "light" | "dark",
  safeTop: number,
  safeBottom: number,
): string {
  const palette = MINIAPP_THEME_TOKENS[scheme];
  const top = Number.isFinite(safeTop) ? Math.max(0, Math.round(safeTop)) : 0;
  const bottom = Number.isFinite(safeBottom) ? Math.max(0, Math.round(safeBottom)) : 0;
  return `:root {
  color-scheme: ${scheme};
  --openbitfun-safe-top: ${top}px;
  --openbitfun-safe-bottom: ${bottom}px;
  --openbitfun-bg: ${palette.bg};
  --openbitfun-bg-secondary: ${palette.bgSecondary};
  --openbitfun-bg-tertiary: ${palette.bgTertiary};
  --openbitfun-bg-elevated: ${palette.bgElevated};
  --openbitfun-text: ${palette.text};
  --openbitfun-text-secondary: ${palette.textSecondary};
  --openbitfun-text-muted: ${palette.textMuted};
  --openbitfun-text-on-accent: ${palette.textOnAccent};
  --openbitfun-accent: ${palette.accent};
  --openbitfun-accent-hover: ${palette.accentHover};
  --openbitfun-accent-secondary: ${palette.accentSecondary};
  --openbitfun-success: ${palette.success};
  --openbitfun-warning: ${palette.warning};
  --openbitfun-error: ${palette.error};
  --openbitfun-info: ${palette.info};
  --openbitfun-border: ${palette.border};
  --openbitfun-border-subtle: ${palette.borderSubtle};
  --openbitfun-element-bg: ${palette.elementBg};
  --openbitfun-element-hover: ${palette.elementHover};
  --openbitfun-focus-ring: ${palette.focusRing};
  --openbitfun-link: ${palette.link};
  --openbitfun-field-bg: ${palette.fieldBg};
  --openbitfun-field-border: ${palette.fieldBorder};
  --openbitfun-field-border-focus: ${palette.fieldBorderFocus};
}`;
}

export function buildBuiltinMiniAppShellHtml(
  innerHtml: string,
  opts: {
    locale: string;
    scheme: "light" | "dark";
    safeTop: number;
    safeBottom: number;
  },
): string {
  const language = JSON.stringify(opts.locale).replace(/</g, "\\u003c");
  const themeCss = buildMiniAppThemeCss(opts.scheme, opts.safeTop, opts.safeBottom);
  const headInjection = `<script>window.__miniappLocale=${language};</script><style id="openbitfun-host-theme">${themeCss}</style>`;
  let localized = innerHtml.replace(
    /data-openbitfun-appearance-mode="(?:light|dark)"/,
    `data-openbitfun-appearance-mode="${opts.scheme}"`,
  );
  if (localized.includes("<head>")) {
    localized = localized.replace("<head>", `<head>${headInjection}`);
  } else {
    localized = `${headInjection}${localized}`;
  }
  const serializedSource = JSON.stringify(localized).replace(/</g, "\\u003c");
  const bg = MINIAPP_THEME_TOKENS[opts.scheme].bg;

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'">
<style>
:root { color-scheme: ${opts.scheme}; }
html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: ${bg}; }
iframe { width: 100%; height: 100%; border: 0; display: block; }
</style>
</head>
<body>
<iframe sandbox="allow-scripts" title="MiniApp"></iframe>
<script>
(function () {
  var frame = document.querySelector('iframe');
  var pending = new Map();

  function postToHost(payload) {
    var raw = JSON.stringify(payload);
    if (window.nsh && typeof window.nsh.postMessage === 'function') {
      window.nsh.postMessage(raw);
    } else if (window.parent && window.parent !== window) {
      window.parent.postMessage(raw, '*');
    }
  }

  function replyError(id, message) {
    if (!pending.has(id)) return;
    clearTimeout(pending.get(id));
    pending.delete(id);
    if (frame && frame.contentWindow) {
      frame.contentWindow.postMessage({ jsonrpc: '2.0', id: id, error: { message: message } }, '*');
    }
  }

  window.addEventListener('message', function (event) {
    if (frame && event.source === frame.contentWindow) {
      var req = event.data;
      if (!req || typeof req !== 'object') return;
      if (typeof req.id !== 'string' || typeof req.method !== 'string' || pending.has(req.id)) return;
      pending.set(req.id, setTimeout(function () {
        replyError(req.id, '操作超时');
      }, 10000));
      if (['storage.get', 'storage.set', 'clipboard.writeText'].indexOf(req.method) < 0) {
        replyError(req.id, '当前小应用不支持该能力');
        return;
      }
      try {
        postToHost({ jsonrpc: '2.0', id: req.id, method: req.method, params: req.params || {} });
      } catch (err) {
        replyError(req.id, String(err));
      }
      return;
    }

    var incoming = event.data;
    if (typeof incoming === 'string') {
      try { incoming = JSON.parse(incoming); } catch (_e) { return; }
    }
    if (!incoming || typeof incoming !== 'object') return;
    if (incoming.type === 'openbitfun:theme' && frame && frame.contentWindow) {
      frame.contentWindow.postMessage(incoming, '*');
      return;
    }
    if (typeof incoming.id === 'string' && pending.has(incoming.id)) {
      clearTimeout(pending.get(incoming.id));
      pending.delete(incoming.id);
      if (frame && frame.contentWindow) {
        frame.contentWindow.postMessage(incoming, '*');
      }
    }
  });

  frame.srcdoc = ${serializedSource};
})();
</script>
</body>
</html>`;
}

export function defaultCapabilityManifest(platform: string): HostCapabilityManifest {
  const isNativeMobile = platform === "ios" || platform === "android" || platform === "harmonyos";
  return {
    platform,
    webview: true,
    sqlite: platform !== "web",
    haptics: isNativeMobile,
    calendarRead: platform === "ios",
    calendarCreate: platform === "ios",
    calendarMutate: platform === "ios",
    imageSearch: platform !== "web",
    orientationLock: isNativeMobile,
    nowDigest: true,
    desktopShortcut: platform === "ios" ? "url_shortcut" : "none",
    gestureCamera: false,
    nearbyCollaboration: false,
    desktopWidget: false,
  };
}

export interface DeckCardLayout {
  translateX: number;
  translateY: number;
  scale: number;
  rotateDeg: number;
  opacity: number;
  zIndex: number;
  interactive: boolean;
  visible: boolean;
}

export function resolveDeckFocusIndex(
  items: readonly { id: string }[],
  focusedId: string | null | undefined,
): number {
  if (!items.length) return 0;
  if (focusedId) {
    const found = items.findIndex(item => item.id === focusedId);
    if (found >= 0) return found;
  }
  return items.length >= 3 ? 1 : 0;
}

export function computeDeckCardLayout(distance: number, viewportWidth: number): DeckCardLayout {
  const stepX = viewportWidth >= 600 ? 60 : 66;
  if (distance === 0) {
    return {
      translateX: 0,
      translateY: 0,
      scale: 1,
      rotateDeg: 0,
      opacity: 1,
      zIndex: 10,
      interactive: true,
      visible: true,
    };
  }
  const abs = Math.abs(distance);
  if (abs === 1) {
    return {
      translateX: distance * stepX,
      translateY: 12,
      scale: 0.87,
      rotateDeg: distance < 0 ? -7 : 7,
      opacity: 0.72,
      zIndex: 6,
      interactive: true,
      visible: true,
    };
  }
  if (abs === 2) {
    return {
      translateX: Math.round(distance * stepX * 0.88),
      translateY: 26,
      scale: 0.77,
      rotateDeg: distance < 0 ? -13 : 13,
      opacity: 0.34,
      zIndex: 3,
      interactive: true,
      visible: true,
    };
  }
  return {
    translateX: (distance < 0 ? -1 : 1) * Math.round(stepX * 2.1),
    translateY: 34,
    scale: 0.7,
    rotateDeg: distance < 0 ? -16 : 16,
    opacity: 0,
    zIndex: 1,
    interactive: false,
    visible: false,
  };
}

export function deckCardTransform(layout: DeckCardLayout): string {
  return `translateX(${layout.translateX}px) translateY(${layout.translateY}px) scale(${layout.scale}) rotate(${layout.rotateDeg}deg)`;
}
