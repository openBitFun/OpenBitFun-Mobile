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
    const tool = livePending.liveApproval?.toolName;
    const label = tool === "schedule_reminder" ? "等你确认提醒"
      : tool === "calendar_create_event" ? "等你确认日程"
      : "等你确认电脑操作";
    return { mood: "awaiting", label };
  }
  if (state.messages.some(message => message.streaming && message.conversationId === conversation.id)) {
    return { mood: "running", label: "正在思考与回复" };
  }
  return idle;
}

// A live turn is evidence of work. A saved draft or cached desktop title isn't.
export function currentWork(state: State, approvals: ReturnType<typeof pendingApprovals>) {
  return state.messages.flatMap(message => {
    if (!message.streaming || !message.turnId || message.authorId !== "bifang" ||
        approvals.some(item => item.conversationId === message.conversationId && item.liveApproval.turnId === message.turnId)) return [];
    const thread = state.conversations.find(c => c.id === message.conversationId && c.kind !== "direct");
    if (!thread) return [];
    const source = message.sourceMessageId && state.messages.find(m =>
      m.id === message.sourceMessageId && m.conversationId === thread.id && m.authorId === "user");
    return [{ id: message.id, thread: thread.id, source: thread.title,
      goal: source && source.text.trim() || thread.title, activity: message.toolNote || "毕方正在回复" }];
  });
}

export function turnGoal(state: State, thread: string, turn: string) {
  const response = state.messages.find(m => m.conversationId === thread && m.turnId === turn &&
    m.kind === "text" && m.authorId === "bifang" && m.sourceMessageId);
  if (!response) return;
  return state.messages.find(m => m.id === response.sourceMessageId && m.conversationId === thread &&
    m.authorId === "user" && m.kind === "text")?.text.trim();
}
