import type { Conversation, Message, State } from "./types.ts";

export const workConversationId = "im-chen";
export const workQuestionId = "work-dark-question";
export const workSessionId = "sess-mobile-ui";
export const workQuestionText = "昨天那个深色模式问题修好了吗？";

export function workContact(): Conversation {
  return {
    id: workConversationId, title: "陈工", subtitle: "同事 · 本机演示", kind: "direct",
    participantIds: ["user", "chen"], messageIds: [], unreadCount: 0, revision: 0
  };
}

export function isWorkQuestion(message?: Message): boolean {
  return !!message && message.id === workQuestionId && message.conversationId === workConversationId &&
    message.authorId === "chen" && message.kind === "text";
}

// Only handle a status question in this local fixture. Requests to fix code or
// execute commands must still enter the explicit task/approval flow.
export function isWorkStatusQuestion(text: string): boolean {
  const clean = text.trim().toLowerCase().replace(/\s+/g, "");
  if (/别查|不用查|不要查|不想查|别问|不要问|不用问|不想问|帮我修|帮我跑|请修|执行|打补丁|重跑|重新跑/.test(clean)) return false;
  // Recognise this one demo session, not every question containing “回归”.
  const target = /(?:ios|mac(?:book(?:pro)?)?|电脑)(?:上|里的|里|端)?(?:的)?(?:那个|那次|这个|这次)?(?:ios)?(?:深色模式|深色|截图)?(?:截图)?回归|深色模式(?:对比度)?(?:问题|回归)|截图回归修复/.test(clean);
  return target && !/安卓|android|支付|windows/.test(clean) && /怎么样|进展|进度|状态|修好了吗|修完了吗|修复了吗|有结果了吗/.test(clean);
}

export function workEvidence(state: State, now: number) {
  const session = state.remoteSessions.find(item => item.id === workSessionId);
  const device = state.devices.find(item => item.id === session?.deviceId);
  const task = state.tasks.find(item => item.id === session?.linkedTaskId && item.sessionId === workSessionId);
  const approval = state.approvals.find(item => item.id === task?.approvalId && item.taskId === task?.id);

  if (!session || !device) return {
    summary: "这台手机还没有这次回归的会话记录，修复结果暂时无法核实。",
    reply: "我这边还没有拿到这次回归的结果。"
  };
  if (!device.online || session.status === "offline") return {
    summary: device.name + " 当前离线。手机只保留了上次的会话记录，暂时无法核实最新结果。",
    reply: "我暂时查不到这次回归的最新结果。"
  };
  if (task?.status === "cancelled" || task?.status === "failed" || task?.status === "paused" ||
      task?.status === "waiting_resource" || (approval?.status === "pending" && approval.expiresAt <= now)) {
    const detail = task?.status === "cancelled" ? "修复委托已取消" : task?.status === "failed" ? "这次修复运行失败" :
      task?.status === "paused" ? "修复委托已暂停" : "修复委托正在等待重新确认";
    return { summary: detail + "，还没有新的验证结果。", reply: "这处问题还没有得到验证。" };
  }
  switch (session.status) {
    case "awaiting_approval": return {
      summary: session.headline + "。当前还没有修复后的验证结果。",
      reply: "深色模式的回归已经定位，修复和复验还在等确认。"
    };
    case "running": return {
      summary: session.headline + "。这次运行还没有最终结果。",
      reply: "这处问题还在处理中，复验结果还没出来。"
    };
    case "completed": return {
      summary: session.headline + "。会话已经结束，可以打开交付物核对修复结果。",
      reply: "这次回归的处理已经结束，具体的修复结果还需要核对。"
    };
    default: return {
      summary: "这次回归会话目前空闲，现有记录还不足以确认是否修好。",
      reply: "我这里暂时没有可以确认的复验结果。"
    };
  }
}

export function workReplyContext(state: State, summary: Message) {
  const source = state.messages.find(item => item.id === summary.sourceMessageId);
  const thread = state.conversations.find(item => item.id === source?.conversationId);
  if (summary.kind !== "work_summary" || summary.conversationId !== "primary" || summary.authorId !== "bifang" ||
      summary.sessionId !== workSessionId || !isWorkQuestion(source) || !source || thread?.kind !== "direct" ||
      !thread.participantIds.includes(source.authorId) || !thread.participantIds.includes("user") ||
      !thread.messageIds.includes(source.id)) return undefined;
  const sent = state.messages.some(item => item.conversationId === thread.id && item.authorId === "user" && item.replyToId === source.id);
  return { source, thread, sent };
}
