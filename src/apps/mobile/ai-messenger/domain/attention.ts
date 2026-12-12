import type { Conversation, LiveApprovalRequest, Message, State } from "./types.ts";

export function actionable(request: LiveApprovalRequest | undefined, now: number): request is LiveApprovalRequest {
  return request?.status === "pending" && request.expiresAt > now;
}

export function pendingApprovals(state: State, now: number) {
  return state.messages.filter((message): message is Message & { liveApproval: LiveApprovalRequest } =>
    actionable(message.liveApproval, now)
  ).sort((a, b) => a.liveApproval.expiresAt - b.liveApproval.expiresAt);
}

export interface CompanionPresence {
  mood: "idle" | "awaiting" | "running";
  label: string;
}

export function companionPresence(state: State, conversation: Conversation, now: number): CompanionPresence {
  const idle = { mood: "idle", label: "在这里" } as const;
  if (conversation.kind === "direct") return idle;

  if (conversation.kind === "primary" && state.outing?.phase === "replied") {
    return { mood: "awaiting", label: "小林已回复，等你决定" };
  }
  const livePending = state.messages.find(message =>
    message.conversationId === conversation.id &&
    actionable(message.liveApproval, now)
  );
  if (livePending) {
    return { mood: "awaiting", label: livePending.liveApproval?.toolName === "schedule_reminder" ? "等你确认提醒" : "等你确认电脑操作" };
  }
  if (state.messages.some(message => message.streaming && message.conversationId === conversation.id)) {
    return { mood: "running", label: "正在思考与回复" };
  }
  return idle;
}
