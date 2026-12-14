import { computed, signal, View } from "nsh";
import { AlertDialog, Button } from "nsh/base";
import { needsDecision, recoveryApproval, recoveryChoice, recoveryTitle } from "../domain/recovery";
import type { RecoveryItem } from "../runtime/bridge";
import { appState, activeConversationId, activeTurnFor, recovering, recoveryFailed, recoverInterruptedTurn } from "../store";
import { Action, ControlIcon, Copy } from "../ui";

export function RecoveryCard(p: { item: RecoveryItem }) {
  const approval = computed(() => recoveryApproval(appState(), p.item));
  const expanded = signal(false);
  const instruction = () => p.item.reconciliationToolName === "remote_send_session_input";
  const showPreview = () => instruction() || expanded();
  const source = () => {
    const request = approval();
    const name = request?.deviceName !== request?.deviceId ? request?.deviceName : undefined;
    const date = p.item.recordedAt ? new Date(p.item.recordedAt) : undefined;
    const time = date && Number.isFinite(date.getTime()) ?
      (date.getMonth() + 1) + "月" + date.getDate() + "日 " +
        [date.getHours(), date.getMinutes()].map(n => String(n).padStart(2, "0")).join(":") : "";
    return [name, time].filter(Boolean).join(" · ");
  };
  function detail() {
    if (recoveryFailed() === p.item) return p.item.interruptedRead
      ? "暂时无法接着查，请稍后再试。" : "未能确认恢复结果，请先查看最新进展。";
    if (p.item.interruptedRead) return "我可以在当前授权范围内接着查。";
    if (!needsDecision(p.item)) return "可以接着上次的进度继续。需要授权时，我会再问你。";
    return instruction() ? "请核对电脑上的对话。只需确认是否收到指令，不用等工作完成。"
      : "我没收到明确的结果。请先核对，避免重复执行。";
  }
  const busyHere = () => !!activeTurnFor(p.item.conversationId);
  function actionLabel() {
    if (recovering() === p.item) return "正在恢复…";
    if (busyHere()) return "等待当前回复结束";
    if (p.item.interruptedRead) return "继续查找";
    return needsDecision(p.item) ? "确认核对结果" : "继续对话";
  }
  async function resume() {
    const item = p.item;
    if (!needsDecision(item)) return recoverInterruptedTurn(item);
    const choice = recoveryChoice(item);
    const { action } = await AlertDialog.show({
      title: choice.question,
      description: "我会按你的核对结果继续对话。还不确定时，请先取消。",
      actions: [
        { id: "done", label: choice.yes },
        { id: "failed", label: choice.no },
        { id: "cancel", role: "cancel", label: "取消" },
      ],
    });
    if (item.conversationId !== activeConversationId() || (action !== "done" && action !== "failed")) return;
    await recoverInterruptedTurn(item, action === "done" ? "mark_succeeded" : "mark_failed");
  }
  return <View class="mt-2 rounded-3xl border border-border bg-card p-4 gap-2.5">
    <View class="flex-row items-center gap-2">
      <View class={`h-7 w-7 rounded-lg items-center justify-center ${needsDecision(p.item) ? "bg-obf-warning" : "bg-accent"}`}>
        <ControlIcon name={needsDecision(p.item) ? "alert" : "now"} size={15} tone={needsDecision(p.item) ? "warning" : "accent"}/>
      </View>
      {source() ? <Copy size={12} muted class="flex-1">{source()}</Copy>
        : <Copy size={12} bold class={needsDecision(p.item) ? "text-obf-warning-ink" : "text-obf-link"}>
          {needsDecision(p.item) ? "待核对结果" : "可恢复进度"}
        </Copy>}
    </View>
    <Copy size={17} bold>{recoveryTitle(p.item)}</Copy>
    {approval() ? <View class="gap-1">
      {showPreview() && approval()?.argumentsPreview ? <View class="rounded-2xl bg-secondary px-3.5 py-2.5 flex-row gap-2.5">
        <View class="w-[3px] self-stretch rounded-full bg-obf-link"/>
        <View class="min-w-0 flex-1"><Copy size={14} lines={expanded() ? undefined : 3}>{approval()?.argumentsPreview}</Copy></View>
      </View> : null}
      <Button testID={"recovery-source-" + p.item.turnId} expanded={expanded()}
        onPress={() => expanded.set(!expanded())} class="self-start min-h-11 justify-center active:opacity-60">
        <Copy size={13} bold class="text-obf-link">{expanded() ? "收起授权记录" : "查看原授权 ›"}</Copy>
      </Button>
      {expanded() ? <View class="rounded-2xl bg-secondary px-3.5 py-2.5 gap-1">
        <Copy size={13} bold>已允许本次操作</Copy>
        <Copy size={13}>{approval()?.resource}</Copy>
        {approval()?.purpose ? <Copy size={13} muted>{approval()?.purpose}</Copy> : null}
      </View> : null}
    </View> : null}
    <Copy size={14} class={recoveryFailed() === p.item ? "text-obf-warning-ink" : "text-muted-foreground"}>{detail()}</Copy>
    <Action testID={"recover-" + p.item.turnId} variant="primary" disabled={!!recovering() || busyHere()} title={actionLabel()}
      onPress={() => void resume()}/>
  </View>;
}
