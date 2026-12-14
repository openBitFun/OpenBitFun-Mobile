import type { RecoveryItem } from "../runtime/bridge.ts";
import type { State } from "./types.ts";

export function needsDecision(item: RecoveryItem) {
  return item.reconciliationRequired > 0 && !item.interruptedRead &&
    !["succeeded", "failed"].includes(item.reconciliationJournalStatus ?? "");
}

// A turn may contain several requests. Never use a nearby approval as evidence.
export function recoveryApproval(state: State, item: RecoveryItem) {
  if (!item.reconciliationCallId || !item.reconciliationToolName) return;
  const matches = state.messages.filter(m => m.conversationId === item.conversationId &&
    m.turnId === item.turnId && m.liveApproval?.turnId === item.turnId &&
    m.liveApproval.toolCallId === item.reconciliationCallId &&
    m.liveApproval.toolName === item.reconciliationToolName && m.liveApproval.status === "approved");
  return matches.length === 1 ? matches[0].liveApproval : undefined;
}

export function recoveryChoice(item: RecoveryItem) {
  switch (item.reconciliationToolName) {
    case "remote_send_session_input":
      return { question: "电脑收到这条指令了吗？", yes: "确认已收到", no: "确认未收到" };
    case "remote_create_session":
      return { question: "电脑上建好这个会话了吗？", yes: "确认已创建", no: "确认未创建" };
    case "remote_decide_host_permission":
      return { question: "电脑收到权限答复了吗？", yes: "确认已收到", no: "确认未收到" };
    case "remote_control_session":
      return { question: "电脑上的操作停下来了吗？", yes: "确认已停止", no: "确认未停止" };
    case "schedule_reminder":
      return { question: "这条提醒设好了吗？", yes: "确认已设置", no: "确认未设置" };
    default:
      return { question: "这次操作完成了吗？", yes: "确认已完成", no: "确认未完成" };
  }
}

export function recoveryTitle(item: RecoveryItem) {
  if (item.interruptedRead) {
    switch (item.reconciliationToolName) {
      case "memory_search": return "查阅记忆时中断了";
      case "remote_list_devices": return "查看电脑连接时中断了";
      case "remote_read_session_digest": return "读取电脑进展时中断了";
      default: return "查找相关内容时中断了";
    }
  }
  if (!item.reconciliationRequired) return item.awaitingApproval ? "需要重新确认操作" : "上次对话中断了";
  if (needsDecision(item)) return recoveryChoice(item).question;
  const operation = {
    remote_send_session_input: "发送电脑指令",
    remote_create_session: "新建电脑会话",
    remote_decide_host_permission: "答复电脑权限请求",
    remote_control_session: "停止电脑操作",
    schedule_reminder: "设置提醒",
  }[item.reconciliationToolName ?? ""] ?? "上次操作";
  return operation + (item.reconciliationJournalStatus === "failed" ? " · 已失败" : " · 已成功");
}
