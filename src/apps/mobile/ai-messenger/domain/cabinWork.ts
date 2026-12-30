import { currentWork, pendingApprovals } from "./attention.ts";
import type { State } from "./types.ts";

export type WorkDestination =
  | { kind: "chat"; id: string }
  | { kind: "task"; id: string }
  | { kind: "session"; id: string };

export type WorkItem = {
  key: string;
  title: string;
  detail: string;
  approval?: boolean;
  destination: WorkDestination;
};

// The same work can surface as a task and a remote session. Prefer the
// session when it has live progress or a decision on the computer.
export function cabinWork(state: State, now: number) {
  const waiting: WorkItem[] = [];
  const running: WorkItem[] = [];
  const drafts: WorkItem[] = [];
  const live = pendingApprovals(state, now);
  for (const message of live) {
    const request = message.liveApproval;
    waiting.push({
      key: message.id, approval: true,
      title: request.purpose || request.resource,
      detail: "待确认 · " + request.resource,
      destination: { kind: "chat", id: message.conversationId },
    });
  }
  for (const turn of currentWork(state, live)) {
    running.push({
      key: turn.id, title: turn.goal, detail: turn.activity,
      destination: { kind: "chat", id: turn.thread },
    });
  }
  const sessions = state.remoteSessions.filter(s => s.status === "running" || s.status === "awaiting_approval" || s.status === "failed");
  const tasks = state.tasks.filter(t => t.archivedAt === undefined).sort((a, b) => b.updatedAt - a.updatedAt);
  const pending = new Map(state.approvals.filter(a => a.status === "pending" && a.expiresAt > now)
    .map(a => [a.taskId, a]));
  const linked = new Set<string>();
  for (const session of sessions) {
    const task = tasks.find(t => t.id === session.linkedTaskId || t.sessionId === session.id);
    const needsInput = session.status === "awaiting_approval";
    const failed = session.status === "failed";
    // A local approval is actionable even if the session still says running.
    if (task && !needsInput && !failed && pending.has(task.id) && task.status !== "cancelled" && task.status !== "completed") continue;
    if (task) linked.add(task.id);
    (needsInput || failed ? waiting : running).push({
      key: session.id, approval: needsInput, title: session.title,
      detail: needsInput
        ? "电脑上有操作待确认"
        : failed
          ? (session.headline || "电脑会话执行异常")
          : (session.headline || session.workspaceName || "电脑正在处理"),
      destination: { kind: "session", id: session.id },
    });
  }
  for (const task of tasks) {
    if (task.status === "cancelled" || task.status === "completed") continue;
    const request = pending.get(task.id);
    if (linked.has(task.id)) continue;
    const draft = !request && task.status === "draft";
    const active = !request && (task.status === "running" || task.status === "queued");
    const detail = request ? "待确认 · " + request.purpose :
      task.status === "needs_input" ? "等你补充信息" :
      task.status === "paused" ? "已暂停" :
      task.status === "waiting_resource" ? "等待资源" :
      task.status === "failed" ? "执行失败" :
      task.status === "queued" ? "排队中" :
      draft ? "未发送的委托" : task.effectiveTarget === "connected" ? "电脑正在处理" : "正在处理";
    (draft ? drafts : active ? running : waiting).push({
      key: task.id, approval: !!request, title: task.title, detail,
      destination: { kind: "task", id: task.id },
    });
  }
  return { waiting, running, drafts };
}

export function shelfArtifacts(state: State) {
  return [...state.artifacts].sort((a, b) => b.createdAt - a.createdAt);
}
