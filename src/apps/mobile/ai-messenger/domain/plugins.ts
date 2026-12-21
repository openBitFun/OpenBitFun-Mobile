export const labels = {
  queued: "等待处理", running: "处理中", needs_permission: "等待授权", failed: "处理失败",
  draft: "待确认", todo: "待跟进", sending: "发布中", published: "已发布", stale: "已失效",
  uncertain: "请核对发布结果", done: "已处理"
};

export const access = {
  gmail: "登录 Gmail 并授权读取邮件头",
  search: "允许 Gmail 只读搜索",
  github: "管理 GitHub App 权限",
  bitfun: "登录 bitfun-ai 并授权评论"
};

export type Provider = keyof typeof access;
export type PluginIntent = "github" | "gmail";
export type Job = {
  id: string; revision: string; title: string; target: string; url: string;
  status: keyof typeof labels; kind: "pr" | "issue" | "merge" | "mail"; updated: number;
  body?: string; author?: string; error?: string; connect?: Provider;
};
export type DailyDigest = {
  day: string; body: string; mailCount: number; githubCount: number; created: number;
};
export type Snapshot = {
  jobs: Job[];
  plugins: { name: string; scope: string; detail: string; connect?: Provider; error?: string; checked?: number }[];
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
    ? [provider === "gmail" || provider === "search" ? "https://accounts.google.com" : "https://github.com"]
    : ["https://mail.google.com", "https://github.com"];
  if (!origins.includes(url.origin) || url.username || url.password) throw new Error("外部地址无效");
  return url.href;
}
