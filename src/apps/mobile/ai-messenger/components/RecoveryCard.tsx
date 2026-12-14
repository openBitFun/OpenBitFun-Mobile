import { computed, signal, View } from "nsh";
import { AlertDialog, Button } from "nsh/base";
import { needsDecision, recoveryApproval, recoveryChoice, recoveryTitle } from "../domain/recovery";
import type { RecoveryItem } from "../runtime/bridge";
import { appState, activeConversationId, activeTurnId, recovering, recoveryFailed, recoverInterruptedTurn } from "../store";
import { Action, Copy } from "../ui";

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
  function actionLabel() {
    if (recovering() === p.item) return "正在恢复…";
    if (activeTurnId()) return "等待当前回复结束";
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
  return <View class="mt-2 rounded-2xl border border-border bg-card p-4 gap-2">
    {source() ? <Copy size={13} muted>{source()}</Copy> : null}
    <Copy size={17} bold>{recoveryTitle(p.item)}</Copy>
    {approval() ? <View>
      {showPreview() && approval()?.argumentsPreview ? <View class="border-l-2 border-border pl-3 py-0.5">
        <Copy size={15} lines={expanded() ? undefined : 3}>{approval()?.argumentsPreview}</Copy>
      </View> : null}
      <Button testID={"recovery-source-" + p.item.turnId} expanded={expanded()}
        onPress={() => expanded.set(!expanded())} class="min-h-11 justify-center active:opacity-60">
        <Copy size={14} class="text-obf-link">{expanded() ? "收起授权记录" : "查看原授权 ›"}</Copy>
      </Button>
      {expanded() ? <View class="gap-1 pb-2">
        <Copy size={14} bold>已允许本次操作</Copy>
        <Copy size={14}>{approval()?.resource}</Copy>
        {approval()?.purpose ? <Copy size={14} muted>{approval()?.purpose}</Copy> : null}
      </View> : null}
    </View> : null}
    <Copy size={14} class={recoveryFailed() === p.item ? "text-obf-warning-ink" : "text-muted-foreground"}>{detail()}</Copy>
    <Action testID={"recover-" + p.item.turnId} disabled={!!recovering() || !!activeTurnId()} title={actionLabel()}
      onPress={() => void resume()}/>
  </View>;
}
