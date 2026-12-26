import type { BriefingPlan, DailyDigest } from "./briefing.ts";
export type { DailyDigest } from "./briefing.ts";
export const labels = {
  cancelled: "已停止", ready: "待派发", merging: "正在合并", merged: "已合并", merge_uncertain: "请核对合并结果",
  queued: "等待处理", running: "处理中", needs_permission: "等待授权", failed: "处理失败",
  draft: "待确认", todo: "待跟进", sending: "发布中", published: "已发布", stale: "已失效",
  uncertain: "请核对发布结果", done: "已处理"
};

export const access = {
  gmail: "登录 Gmail 并授权读取邮件头",
  search: "允许 Gmail 只读搜索",
  compose: "授权 Gmail 保存草稿",
  github: "管理 GitHub App 权限",
  bitfun: "登录 bitfun-ai 并授权评论"
};

export type Provider = keyof typeof access;
export type PluginIntent = "github" | "gmail";
export type Repair = {
  stage: "proposed" | "opening" | "uncertain" | "opened" | "checked";
  repo: string; path: string; line: number; base: string; before: string; after: string;
  branch: string; report: string; number?: number; head?: string;
  checks?: { name: string; result: string }[]; green?: boolean;
  testFile?: string; testDiff?: string; tests?: { passed: number; total: number; previousFailures: number };
  blocked?: boolean;
};
export type Job = {
  quiet?: boolean; thread?: string; related?: { number: number; url: string; draft: boolean; title: string; head: string };
  brief?: { change: "received" | "edited" | "commit" | "ready" | "reopened"; pending: boolean; summary?: string; excerpt?: string };
  cancellable?: boolean; publicationHeld?: boolean; head?: string; readOnly?: boolean; canMerge?: boolean;
  cliAuthor?: string; canReReview?: boolean; draftPr?: boolean;
  repair?: Repair; local?: boolean; repairOptions?: { repo: string; path: string; write: boolean };
  id: string; revision: string; title: string; target: string; url: string;
  status: keyof typeof labels; kind: "pr" | "issue" | "merge" | "mail"; updated: number;
  body?: string; author?: string; error?: string; connect?: Provider;
};
export function taskNotice(job: Job) {
  if (job.kind !== "pr" && job.kind !== "issue") return;
  if (job.quiet || job.brief?.pending || (job.related && job.status === "ready")) return;
  const pr = job.kind === "pr";
  const state = job.status;
  const event = state === "ready" ? (job.brief && job.brief.change !== "received" ? (pr ? "PR 有更新" : "Issue 有更新") :
    pr ? "PR 待审阅" : "新 Issue") :
    state === "draft" || state === "todo" ? (pr ? "审阅完成" : job.repair ? "修复建议已生成" : "分析完成") :
    state === "failed" || state === "stale" || state === "needs_permission" ? labels[state] : "";
  if (!event) return;
  return { title: event + " · " + job.target.split(" · ")[0], body: job.title.slice(0, 160), id: "github:" + job.id };
}
export type Goal = {
  id: number; title: string; state: "active" | "paused" | "completed"; version: number;
  steps: { text: string; done: boolean }[];
};
export type Activity = { seq: number; at: number; kind: string; event: string; subject: string; job?: string; version?: string };
export type Tracking = {
  id: string; kind: "mail" | "issue" | "pr"; title: string; target?: string; url: string;
  thread?: string; owner?: string; number?: number; checked: number; error: boolean;
  ci?: "failed" | "passed" | "none" | "partial" | "unknown" | "pending" | "other";
};
export type Snapshot = {
  tracking?: Tracking[];
  personal?: { goals: Goal[]; activity: Activity[]; turns: { id: string; status: string }[] };
  chat?: { model: string; persistent: boolean; concurrent?: boolean };
  quietDrafts?: boolean;
  watches?: { thread?: string; number?: number; title?: string; due: number; target?: string }[];
  jobs: Job[];
  plugins: { tracking?: boolean; compose?: boolean; readOnly?: boolean; allowMerge?: boolean; cliAuthor?: string; createDraft?: boolean;
    name: string; scope: string; detail: string; connect?: Provider; error?: string; checked?: number }[];
  briefing?: BriefingPlan;
  digest?: DailyDigest | null;
};

/**
 * Keep provider access requests out of the model round-trip when the matching
 * plugin is not connected. This is deliberately conservative and only covers
 * explicit provider names or common provider-specific nouns.
 */
export function pluginIntent(text: string): PluginIntent | null {
  const value = text.trim().toLowerCase();
  if (!value) return null;
  if (/github|pull\s*request|\bpr\b|\bissue\b|拉取请求|审视|评审|代码审查|发布评论/.test(value)) return "github";
  if (/gmail|收件箱|邮箱|邮件|inbox|email/.test(value)) return "gmail";
  return null;
}

/**
 * The chat card is a recovery affordance, not an intent classifier. Require
 * the assistant reply to describe a missing login, permission, or computer so
 * a successful remote execution does not leave a stale “connect” card behind.
 */
export function pluginAuthRequired(text: string): boolean {
  const value = text.trim().toLowerCase();
  if (!value) return false;
  return /未登录|未授权|没有权限|缺少权限|需要.*(?:登录|授权|权限|连接电脑|连接一台电脑)|请先.*(?:登录|授权|连接电脑|连接一台电脑)|无法找到.*(?:电脑|会话)|没有匹配.*(?:电脑|会话)|登录后才能|授权后才能/.test(value);
}

export function hostOrigin(value: string) {
  const url = new URL(value.trim());
  if ((url.protocol !== "https:" && !(url.protocol === "http:" && url.hostname === "127.0.0.1")) ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error("主机地址无效");
  return url.origin;
}

export function allowedLink(value: string, provider?: Provider) {
  const url = new URL(value);
  const origins = provider
    ? [provider === "gmail" || provider === "search" || provider === "compose" ? "https://accounts.google.com" : "https://github.com"]
    : ["https://mail.google.com", "https://github.com"];
  if (!origins.includes(url.origin) || url.username || url.password) throw new Error("外部地址无效");
  return url.href;
}

export function serviceState(snapshot: Snapshot | null, id: PluginIntent) {
  const plugin = snapshot?.plugins.find(item => item.name.toLowerCase() === id);
  // A host can return a separate OAuth grant for search or the review writer.
  const provider = plugin?.connect;
  const connect = (id === "gmail" ? provider === "gmail" || provider === "search" :
    provider === "github" || provider === "bitfun") ? provider : undefined;
  const connected = !!plugin?.checked && !plugin.error && !provider;
  const label = !snapshot ? "未连接" : !plugin || plugin.scope === "未配置" ? "未配置" :
    connect === "search" || connect === "bitfun" ? "需授权" : connect ? "未连接" :
    plugin.error || provider ? "连接异常" : connected ? "已连接" : "待检查";
  return { plugin, connect, connected, label };
}

// Actions are scoped to the host job. Publishing and merging stay in the
// revision-bound detail views, even when the message includes a review.
export function githubMessage(job: Job) {
  const pr = job.kind === "pr";
  const kind = pr ? "PR" : "Issue";
  const target = job.target.split(" · ")[0];
  const title = job.title.trim().replace(/\s+/g, " ");
  const targetNumber = target.match(/ #(\d+)$/)?.[1];
  const source = targetNumber ? target.replace(/ #(\d+)$/, " · " + kind + " #$1") : target;
  const event = job.brief?.change ?? "received";
  const introduction = job.brief?.summary && !job.brief.pending ? "" :
    (title || kind) + (event === "commit" ? "有了新提交。" : event === "edited" ? "有了更新。" : "");
  const excerpt = job.brief?.excerpt || (job.status === "ready" && !job.brief ? job.body : undefined);
  const summary = job.brief?.pending ? "我正在整理这次变化…" :
    job.brief?.summary || (excerpt?.trim() ? "原帖摘录：“" + excerpt.trim().replace(/\s+/g, " ").slice(0, 160) + "”" :
      job.status === "ready" ? "原帖没有补充说明。" : "");
  const writable = !!job.author && !job.readOnly && !job.publicationHeld;
  const repair = !!job.repair && !!job.repairOptions;
  const detail = { introduction, summary, text: job.error || labels[job.status] + "。", source, action: "查看详情", decline: "", dispatch: false };
  if (job.status === "done") return { ...detail, text: "这项任务已结束。", action: "" };
  if (!pr && job.related && job.repair?.stage === "proposed" && job.status === "todo") {
    return { ...detail, text: "另有一份本地修复方案，尚未提交。", action: "查看方案" };
  }
  if (job.status === "ready") {
    if (job.brief?.pending) return { ...detail, text: "", action: "" };
    if (!pr && job.related) return { ...detail, text: "", action: "" };
    const available = pr || !!job.repairOptions;
    return {
      ...detail, dispatch: available, decline: "跳过",
      text: pr ? "要我检查代码改动，整理一份审阅意见吗？"
        : available ? "要我检查相关代码，准备一份修复方案吗？" : "主机还没设置可修改的文件。",
      action: !available ? "查看详情" : pr ? "批准审阅" : "批准修复"
    };
  }
  if (job.status === "running" || job.status === "queued") {
    return { ...detail, text: job.status === "queued" ? "任务已排队，完成后我会在这里告诉你。" :
      pr ? "我正在审阅这个 PR。" : "我正在准备修复方案。", action: "" };
  }
  if (job.error) return detail;
  if (pr && (job.status === "draft" || job.status === "todo")) {

    const canPublish = writable && job.status === "draft";
    return {
      ...detail,
      text: job.publicationHeld ? "审阅意见写好了，还没发布。" : canPublish ? "审阅意见写好了。要先看看，再决定是否发布吗？" : "审阅意见已经整理好了。",
      action: "查看意见", decline: job.canMerge ? "" : canPublish ? "不发布" : "结束任务"
    };
  }
  if (!pr && repair && job.repair?.stage === "proposed") {
    return { ...detail, text: job.repair.blocked ? "修改没有通过本地测试。" : "修复方案准备好了，要看看具体改动吗？",
      action: "查看修改", decline: "不采纳" };
  }
  if (job.status === "published") return { ...detail, text: "审阅意见已发到 GitHub。" };
  if (job.status === "merged") return { ...detail, text: "这个 PR 已经合入 main。" };
  return detail;
}
