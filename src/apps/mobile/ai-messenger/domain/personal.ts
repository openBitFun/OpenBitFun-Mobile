import { labels, type Activity, type Job, type Snapshot } from "./plugins.ts";

// Keep every original job and its own approval revision. Only group an
// explicitly linked Issue when the matching PR is visible at that exact SHA.
export function issuesFor(pr: Job, jobs: Job[]) {
  if (pr.kind !== "pr" || !pr.head || pr.quiet || !pr.url) return [];
  return jobs.filter(issue => issue.kind === "issue" && issue.related?.url === pr.url &&
    issue.related.head === pr.head && !issue.quiet && !issue.brief?.pending &&
    (issue.status === "ready" || (issue.status === "todo" && (!issue.repair || issue.repair.stage === "proposed"))));
}

export function personalWork(snapshot: Snapshot | null) {
  const jobs = (snapshot?.jobs ?? []).filter(job =>
    !job.quiet && (job.kind === "pr" || job.kind === "issue"));
  const running = jobs.filter(job => job.brief?.pending || job.repair?.stage === "opening" ||
    ["queued", "running", "sending", "merging"].includes(job.status));
  const choices = jobs.filter(job => !running.includes(job) &&
    (job.canMerge || ["draft", "failed", "uncertain", "merge_uncertain", "needs_permission"].includes(job.status) ||
      job.status === "ready" && !job.related || job.status === "todo" && !job.repair?.number));
  const grouped = new Set([...choices, ...running].flatMap(pr => issuesFor(pr, jobs).map(issue => issue.id)));
  return { running, decisions: choices.filter(job => !grouped.has(job.id)) };
}

export function hostPresence(snapshot: Snapshot | null, replying: boolean) {
  if (!snapshot?.chat) return { mood: "idle", label: "主机已断开" } as const;
  const { running, decisions } = personalWork(snapshot);
  const job = running[0];
  if (job) {
    const verb = job.brief?.pending ? "正在整理" : job.repair?.stage === "opening" ? "正在创建草稿" :
      job.status === "running" ? job.kind === "pr" ? "正在审阅" : "正在准备修复" : labels[job.status];
    return { mood: "running", label: verb + " " + (job.target.match(/#\d+/)?.[0] ?? job.title) } as const;
  }
  if (replying || snapshot.personal?.turns.length) return { mood: "running", label: "正在回复" } as const;
  if (decisions.length) return { mood: "awaiting", label: decisions.length + " 项等你决定" } as const;
  const watches = (snapshot.watches?.length ?? 0) + (snapshot.tracking?.length ?? 0);
  return { mood: "idle", label: watches ? "跟进中 · " + watches + " 项" : "在这里" } as const;
}

const events: Record<string, string> = {
  ...labels, tracking: "开始跟进", stopped: "停止跟进", rescheduled: "已调整晨报", scheduled: "已设提醒", prepared: "已拟好追问", reported: "已反馈", cancelled: "已取消",
  hold: "暂停写入", release: "解除暂停", proposed: "已拟好修复方案", opening: "正在创建草稿 PR",
  opened: "已建草稿 PR", checked: "已核对检查结果", created: "已设目标", active: "已恢复",
  progress: "步骤已更新", paused: "已暂停", completed: "目标已完成", saving: "保存中",
  saved: "草稿已保存", expired: "草稿已过期", unchanged: "暂无新进展"
};
export function eventLabel(row: Activity) {
  return row.event === "uncertain" ? "结果待核对" : events[row.event] ?? "状态已更新";
}

// Only suggest a goal for an unambiguous, unfinished step in this repository.
// The external event is never authority to mark the step complete.
export function trackingGoal(snapshot: Snapshot | null, note: { number?: number; url?: string }) {
  const { number, url } = note;
  const repo = snapshot?.plugins.find(p => p.name === "GitHub")?.scope;
  if (!repo || !number || !Number.isSafeInteger(number) ||
      !["pull", "issues"].some(path => url === "https://github.com/" + repo + "/" + path + "/" + number)) return;
  const reference = new RegExp("(?:^|[^a-zA-Z0-9_./-]|PR|Issue)#" + number + "(?![0-9])", "i");
  const goals = snapshot?.personal?.goals.filter(g => g.state === "active" &&
    g.steps.some(step => !step.done && reference.test(step.text)));
  return goals?.length === 1 ? goals[0] : undefined;
}
