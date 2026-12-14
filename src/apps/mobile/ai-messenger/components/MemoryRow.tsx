import { View } from "nsh";
import { AlertDialog, Button } from "nsh/base";
import type { MemoryItem } from "../domain/types";
import { appState, changeMemory, memoryWrites, hapticSelection } from "../store";
import { Copy } from "../ui";

export function MemoryRow(p: { item: MemoryItem; inNow?: boolean }) {
  async function remove() {
    const item = p.item;
    const note = item.scope === "备忘";
    const result = await AlertDialog.show({
      title: note ? "删除这条备忘？" : "删除这条记忆？",
      description: note ? "「此刻」和「记忆」中的这条备忘会一起删除。原对话不受影响。" : "删除后无法恢复这条记忆。原对话不受影响。",
      actions: [{ id: "cancel", label: "取消", role: "cancel" }, { id: "delete", label: "删除", role: "destructive" }],
    });
    if (result.action !== "delete" || !appState().memories.includes(item)) return;
    hapticSelection();
    await changeMemory({ type: "forget_memory", memoryId: item.id });
  }

  return <View class={`${p.inNow ? "border-t" : "border-b"} border-border bg-card pl-4 pr-3 py-3.5 flex-row items-center gap-3`}>
    <View class="min-w-0 flex-1 gap-1">
      <Copy size={15}>{p.item.text}</Copy>
      <View class="flex-row items-center gap-2">
        {!p.inNow ? <View class="rounded-full bg-secondary px-2 py-0.5">
          <Copy size={11} bold muted>{p.item.scope}</Copy>
        </View> : null}
        <Copy size={12} muted lines={1}>{p.item.source}</Copy>
      </View>
      {memoryWrites()[p.item.id] === "failed" ? <Copy size={13} class="text-obf-warning-ink">删除失败，请重试。</Copy> : null}
    </View>
    <Button disabled={memoryWrites()[p.item.id] === "pending"} accessibilityLabel={"删除" + p.item.scope + "：" + p.item.text}
      onPress={() => void remove()} class="min-h-11 min-w-11 items-center justify-center rounded-xl px-2 active:bg-secondary">
      <Copy size={13} muted>{memoryWrites()[p.item.id] === "pending" ? "删除中" : "删除"}</Copy>
    </Button>
  </View>;
}
