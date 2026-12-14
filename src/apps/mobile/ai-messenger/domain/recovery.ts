import type { RecoveryItem } from "../runtime/bridge.ts";

export function needsDecision(item: RecoveryItem) {
  return item.reconciliationRequired > 0 &&
    !["succeeded", "failed"].includes(item.reconciliationJournalStatus ?? "");
}

export function recoveryTitle(item: RecoveryItem) {
  if (!item.reconciliationRequired) return item.awaitingApproval ? "需要重新确认操作" : "上次对话中断了";
  const operation = {
    remote_send_session_input: "发送电脑指令",
    remote_create_session: "新建电脑会话",
    remote_decide_host_permission: "答复电脑权限请求",
    remote_control_session: "控制电脑会话",
    schedule_reminder: "设置提醒",
  }[item.reconciliationToolName ?? ""] ?? "上次操作";
  return operation + (needsDecision(item) ? " · 结果待核对" :
    item.reconciliationJournalStatus === "failed" ? " · 已失败" : " · 已成功");
}
