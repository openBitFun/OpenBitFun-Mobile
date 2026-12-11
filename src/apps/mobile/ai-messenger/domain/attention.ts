import type { Conversation, State } from "./types.ts";

export interface CompanionPresence {
  mood: "idle" | "awaiting" | "running";
  label: string;
  decision?: { taskId: string; label: string; expiresAt: number };
}

export function companionPresence(state: State, conversation: Conversation, now: number): CompanionPresence {
  const idle = { mood: "idle", label: "在这里" } as const;
  if (conversation.kind === "direct") return idle;

  const tasks = state.tasks.filter(task => task.ownerAgentId === "bifang" &&
    (conversation.kind === "primary" || task.conversationId === conversation.id));
  for (const task of tasks) {
    if (task.status !== "needs_input") continue;
    const approval = state.approvals.find(item => item.id === task.approvalId && item.taskId === task.id);
    const device = state.devices.find(item => item.id === task.deviceId);
    if (approval?.status !== "pending" || approval.expiresAt <= now || !device?.online) continue;
    const session = state.remoteSessions.find(item => item.id === task.sessionId && item.deviceId === device.id);
    return {
      mood: "awaiting", label: "等你确认",
      decision: { taskId: task.id, label: (session?.title ?? task.title) + " · 查看授权", expiresAt: approval.expiresAt }
    };
  }
  if (conversation.kind === "primary" && state.outing?.phase === "replied") {
    return { mood: "awaiting", label: "小林已回复，等你决定" };
  }
  const livePending = state.messages.find(message =>
    message.conversationId === conversation.id &&
    message.liveApproval?.status === "pending" &&
    message.liveApproval.expiresAt > now
  );
  if (livePending) {
    return { mood: "awaiting", label: "等待你确认一次设备操作" };
  }
  if (state.messages.some(message => message.streaming && message.conversationId === conversation.id)) {
    return { mood: "running", label: "正在思考与回复" };
  }
  if (tasks.some(task => task.status === "running" &&
    state.runs.some(run => run.id === task.currentRunId && run.taskId === task.id && run.status === "running"))) {
    return { mood: "running", label: "正在处理你的委托" };
  }
  return idle;
}
