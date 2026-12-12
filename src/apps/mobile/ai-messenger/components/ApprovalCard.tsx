import { View } from "nsh";
import type { LiveApprovalRequest } from "../domain/types";
import { actionable } from "../domain/attention";
import { approvalFeedback, decideLiveApproval, hapticImpact, hapticSelection } from "../store";
import { Action, Copy } from "../ui";

function operation(request: LiveApprovalRequest) {
  switch (request.toolName) {
    case "schedule_reminder": return "设置提醒";
    case "remote_send_session_input": return "向电脑发送指令";
    case "remote_decide_host_permission": return "答复电脑上的权限请求";
    case "remote_control_session": return "控制电脑会话";
    case "remote_create_session": return "在电脑上新建会话";
    default: return request.operation === "write" ? "写入电脑" : "在电脑上执行操作";
  }
}

function deadline(expiresAt: number) {
  const time = new Date(expiresAt);
  return [time.getHours(), time.getMinutes(), time.getSeconds()].map(value => String(value).padStart(2, "0")).join(":");
}

export function ApprovalCard(p: {
  request: LiveApprovalRequest;
  clock: number;
  source?: string;
  onSource?: () => void;
}) {
  const id = () => p.request.approvalId;
  const pending = () => actionable(p.request, Math.max(Date.now(), p.clock));
  const busy = () => approvalFeedback()[id()] === "submitting";
  const label = () => pending() ? (p.onSource ? "需要你决定" : "等你确认") : p.request.status === "approved" ? "已允许本次操作"
    : p.request.status === "denied" ? "已拒绝" : p.request.status === "cancelled" ? "请求已中断" : "请求已过期";

  return <View class="w-full rounded-2xl border border-border bg-card px-4 pt-3 pb-4 gap-2.5">
    <View class="flex-row items-center justify-between gap-2">
      <View class={pending() ? "bg-obf-warning rounded-lg px-2 py-1" : ""}>
        <Copy size={12} bold class={pending() ? "text-obf-warning-ink" : "text-muted-foreground"}>{label()}</Copy>
      </View>
      {pending() ? <Copy size={12} muted>{deadline(p.request.expiresAt)} 到期</Copy> : null}
    </View>
    <View class="gap-1">
      <Copy bold size={17}>{operation(p.request)}</Copy>
      <Copy size={14} muted>{p.request.resource}</Copy>
    </View>
    <Copy size={15}>{p.request.purpose}</Copy>
    {p.request.argumentsPreview ? <View class="border-l-2 border-border pl-3 py-0.5">
      <Copy size={14}>{p.request.argumentsPreview}</Copy>
    </View> : null}
    {p.request.reason ? <Copy size={13} muted>{p.request.reason}</Copy> : null}
    {p.onSource ? <View role="button" focusable testID={"approval-source-" + id()}
      onPress={p.onSource} class="min-h-11 justify-center border-t border-border active:opacity-60">
      <Copy size={14} class="text-obf-link" lines={1}>查看原对话 · {p.source} ›</Copy>
    </View> : null}
    {pending() ? <View class="gap-2">
      {approvalFeedback()[id()] === "failed" ? <Copy size={13} class="text-destructive">未能确认处理结果，请核对原对话。</Copy> : null}
      {busy() ? <Copy size={14} muted>正在确认结果…</Copy> : null}
      <View class="flex-row gap-2">
        <Action grow disabled={busy()} testID={(p.onSource ? "now-approval-deny-" : "live-deny-") + id()}
          title="拒绝" onPress={() => { hapticSelection(); void decideLiveApproval(id(), "deny"); }}/>
        <Action grow disabled={busy()} testID={(p.onSource ? "now-approval-allow-" : "live-approve-") + id()}
          title="允许本次" variant="primary" onPress={() => { hapticImpact(); void decideLiveApproval(id(), "approve"); }}/>
      </View>
    </View> : null}
  </View>;
}
