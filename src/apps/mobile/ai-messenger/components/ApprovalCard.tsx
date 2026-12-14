import { signal, View } from "nsh";
import { Button } from "nsh/base";
import type { LiveApprovalRequest } from "../domain/types";
import { actionable } from "../domain/attention";
import { accessBlock, approvalFeedback, decideLiveApproval, hapticImpact, hapticSelection } from "../store";
import { Action, ControlIcon, Copy } from "../ui";

function operation(request: LiveApprovalRequest) {
  switch (request.toolName) {
    case "schedule_reminder": return "设置提醒";
    case "calendar_create_event": return "创建日历日程";
    case "remote_send_session_input": return "向电脑发送指令";
    case "remote_decide_host_permission":
      return request.hostDecision === true ? "代你同意电脑上的请求" :
        request.hostDecision === false ? "代你拒绝电脑上的请求" : "无法核实电脑上的请求";
    case "remote_control_session": return "停止电脑上的当前操作";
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
  goal?: string;
  onSource?: () => void;
}) {
  const id = () => p.request.approvalId;
  const showTarget = signal(false);
  const target = () => p.request.workLabel && p.request.deviceName
    ? p.request.deviceName + " · " + p.request.workLabel : undefined;
  const pending = () => actionable(p.request, Math.max(Date.now(), p.clock));
  const delegated = () => p.request.toolName === "remote_decide_host_permission";
  const isReminder = () => p.request.toolName === "schedule_reminder";
  const isCalendar = () => p.request.toolName === "calendar_create_event";
  const unclear = () => delegated() && typeof p.request.hostDecision !== "boolean";
  const allowLabel = () => !delegated() ? "允许本次" : unclear() ? "无法确认" :
    p.request.hostDecision ? "发送同意" : "发送拒绝";
  const blocked = () => accessBlock(p.request.deviceId);
  const busy = () => approvalFeedback()[id()] === "submitting";
  const label = () => pending() ? (p.onSource ? "需要你决定" : "等你确认") : p.request.status === "approved" ? "已允许本次操作"
    : p.request.status === "denied" ? (delegated() ? "已取消代办" : "已拒绝") : p.request.status === "cancelled" ? "请求已中断" : "请求已过期";

  return <View class="w-full rounded-3xl border border-border bg-card p-4 gap-3">
    <View class="flex-row items-center justify-between gap-2">
      <View class={`flex-row items-center gap-1.5 rounded-full px-2.5 py-1 ${pending() ? "bg-obf-warning" : "bg-secondary"}`}>
        <ControlIcon name={isCalendar() ? "calendar" : isReminder() ? "clock" : "shield"} size={14} tone={pending() ? "warning" : "muted"}/>
        <Copy size={12} bold class={pending() ? "text-obf-warning-ink" : "text-muted-foreground"}>{label()}</Copy>
      </View>
      {pending() ? <Copy size={12} muted>{deadline(p.request.expiresAt)} 到期</Copy> : null}
    </View>
    {p.goal ? <View class="rounded-2xl bg-secondary px-3.5 py-2.5 gap-0.5">
      <Copy muted size={12} bold>你的要求</Copy>
      <Copy size={15} lines={3}>{p.goal}</Copy>
    </View> : null}
    <View class="gap-2">
      <Copy bold size={18}>{operation(p.request)}</Copy>
      {target() ? <View class="rounded-2xl bg-secondary px-3 py-1 gap-1">
        <Button expanded={showTarget()} testID={"approval-target-" + id()}
          onPress={() => showTarget.set(!showTarget())}
          class="min-h-11 flex-row items-center gap-2 active:opacity-60">
          <ControlIcon name="laptop" size={16} tone="link"/>
          <Copy size={14} bold class="min-w-0 flex-1">{target()}</Copy>
          <Copy size={13} bold class="text-obf-link">{showTarget() ? "收起" : "核对编号"}</Copy>
        </Button>
        {showTarget() ? <View class="pb-2 pl-6"><Copy size={12} muted>{p.request.resource}</Copy></View> : null}
      </View> : <View class="flex-row items-center gap-2">
        <ControlIcon name={isCalendar() ? "calendar" : isReminder() ? "clock" : "laptop"} size={15} tone="muted"/>
        <Copy size={14} muted class="flex-1">{p.request.resource}</Copy>
      </View>}
    </View>
    {p.request.purpose && p.request.purpose !== p.goal ? <Copy size={14} muted>{p.request.purpose}</Copy> : null}
    {unclear() ? <View class="rounded-2xl bg-obf-warning px-3.5 py-2.5">
      <Copy size={13} class="text-obf-warning-ink">请回到电脑核对，手机无法确认答复内容。</Copy>
    </View> : p.request.argumentsPreview ? <View class="rounded-2xl bg-secondary px-3.5 py-2.5 flex-row gap-2.5">
      <View class="w-[3px] self-stretch rounded-full bg-obf-link"/>
      <View class="min-w-0 flex-1"><Copy size={14}>{p.request.argumentsPreview}</Copy></View>
    </View> : null}
    {p.request.reason ? <Copy size={13} muted>{p.request.reason}</Copy> : null}
    {p.onSource ? <View role="button" focusable testID={"approval-source-" + id()}
      onPress={p.onSource} class="min-h-11 flex-row items-center justify-between border-t border-border pt-1 active:opacity-60">
      <Copy size={14} bold class="text-obf-link flex-1" lines={1}>查看原对话 · {p.source}</Copy>
      <ControlIcon name="chevron" size={16} tone="link"/>
    </View> : null}
    {pending() ? <View class="gap-2 pt-0.5">
      {approvalFeedback()[id()] === "failed" ? <Copy size={13} class="text-destructive">未能确认处理结果，请核对原对话。</Copy> : null}
      {blocked() ? <Copy size={13} muted>{blocked()}</Copy> : null}
      {busy() ? <Copy size={13} muted>正在确认结果…</Copy> : null}
      <View class="flex-row gap-2.5">
        <Action grow disabled={busy()} testID={(p.onSource ? "now-approval-deny-" : "live-deny-") + id()}
          title={delegated() ? "不代办" : "拒绝"} onPress={() => { hapticSelection(); void decideLiveApproval(id(), "deny"); }}/>
        <Action grow disabled={busy() || unclear() || !!blocked()} testID={(p.onSource ? "now-approval-allow-" : "live-approve-") + id()}
          title={allowLabel()} variant="primary" onPress={() => { hapticImpact(); void decideLiveApproval(id(), "approve"); }}/>
      </View>
    </View> : null}
  </View>;
}
