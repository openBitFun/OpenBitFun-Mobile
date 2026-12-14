import { View } from "nsh";
import { AlertDialog } from "nsh/base";
import { needsDecision, recoveryTitle } from "../domain/recovery";
import type { RecoveryItem } from "../runtime/bridge";
import { activeConversationId, activeTurnId, recovering, recoveryFailed, recoverInterruptedTurn } from "../store";
import { Action, Copy } from "../ui";

export function RecoveryCard(p: { item: RecoveryItem }) {
  async function resume() {
    const item = p.item;
    if (!needsDecision(item)) return recoverInterruptedTurn(item);
    const { action } = await AlertDialog.show({
      title: "核对过操作结果了吗？",
      description: "毕方会根据你确认的结果继续。还不确定时，请先取消。",
      actions: [
        { id: "done", label: "确认已完成" },
        { id: "failed", label: "确认未完成" },
        { id: "cancel", role: "cancel", label: "取消" },
      ],
    });
    if (item.conversationId !== activeConversationId() || (action !== "done" && action !== "failed")) return;
    await recoverInterruptedTurn(item, action === "done" ? "mark_succeeded" : "mark_failed");
  }
  return <View class="mt-2 rounded-2xl border border-border bg-card p-4 gap-2">
    <Copy size={16} bold>{recoveryTitle(p.item)}</Copy>
    {recoveryFailed() === p.item
      ? <Copy size={14} class="text-obf-warning-ink">未能确认恢复结果，请先查看最新进展。</Copy>
      : <Copy size={14} muted>{needsDecision(p.item)
      ? "我没收到明确的结果。请先查看原操作是否完成，避免重复执行。"
      : "可以接着上次的进度继续。需要授权时，我会再问你。"}</Copy>}
    <Action testID={"recover-" + p.item.turnId} disabled={!!recovering() || !!activeTurnId()}
      title={recovering() === p.item ? "正在恢复…" : activeTurnId() ? "等待当前回复结束" : needsDecision(p.item) ? "确认核对结果" : "继续对话"}
      onPress={() => void resume()}/>
  </View>;
}
