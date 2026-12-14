import { signal, View } from "nsh";
import { AlertDialog, Button, Input } from "nsh/base";
import type { MemoryItem } from "../domain/types";
import { appState, changeMemory, memoryWrites, hapticSelection, hapticSuccess } from "../store";
import { Action, Copy } from "../ui";

const EDIT_SCOPES: readonly MemoryItem["scope"][] = ["偏好", "工作", "边界", "备忘"];

export function MemoryRow(p: { item: MemoryItem; inNow?: boolean }) {
  const editing = signal(false);
  const textDraft = signal(p.item.text);
  const scopeDraft = signal<MemoryItem["scope"]>(p.item.scope);
  const sharedDraft = signal(!p.item.conversationId);

  function startEdit() {
    hapticSelection();
    textDraft.set(p.item.text);
    scopeDraft.set(p.item.scope);
    sharedDraft.set(!p.item.conversationId);
    editing.set(true);
  }

  async function saveEdit() {
    const trimmed = textDraft().trim();
    if (!trimmed) return;
    const targetConversationId = sharedDraft() ? "" : (p.item.conversationId ?? "");
    const changed = trimmed !== p.item.text || scopeDraft() !== p.item.scope
      || (p.item.conversationId ?? "") !== targetConversationId;
    if (!changed) {
      editing.set(false);
      return;
    }
    const ok = await changeMemory({
      type: "update_memory",
      id: p.item.id,
      text: trimmed,
      scope: scopeDraft(),
      conversationId: targetConversationId,
    });
    if (ok) {
      hapticSuccess();
      editing.set(false);
    }
  }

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

  const busy = () => memoryWrites()[p.item.id] === "pending";
  const failed = () => memoryWrites()[p.item.id] === "failed";

  return <View>{!p.inNow && editing() ? <View class="border-b border-border bg-card px-4 py-3.5 gap-3">
    <Input testID={"memory-edit-input-" + p.item.id} value={textDraft()} onChange={({ value }) => textDraft.set(value)}
      placeholder="编辑记忆内容…" class="min-h-11 rounded-xl border border-border bg-background px-3 text-foreground"/>
    <View class="flex-row flex-wrap gap-1.5">
      {EDIT_SCOPES.map(scope => {
        const active = () => scopeDraft() === scope;
        return <Button testID={`memory-edit-scope-${p.item.id}-${scope}`}
          accessibilityLabel={"设为" + scope}
          onPress={() => { hapticSelection(); scopeDraft.set(scope); }}
          class={`min-h-9 rounded-full px-3 justify-center border ${active() ? "bg-primary border-primary" : "bg-secondary border-border"}`}>
          <Copy size={12} bold={active()} class={active() ? "text-primary-foreground" : "text-muted-foreground"}>{scope}</Copy>
        </Button>;
      })}
    </View>
    {p.item.conversationId ? <Button testID={"memory-edit-visibility-" + p.item.id}
      onPress={() => { hapticSelection(); sharedDraft.set(!sharedDraft()); }}
      class="min-h-10 rounded-xl bg-secondary px-3 flex-row items-center justify-between active:opacity-70">
      <Copy size={12} muted>{sharedDraft() ? "适用范围：所有毕方对话" : "适用范围：仅原专题"}</Copy>
      <Copy size={12} bold class="text-obf-link">{sharedDraft() ? "改为仅原专题" : "改为所有对话"}</Copy>
    </Button> : null}
    {failed() ? <Copy size={13} class="text-obf-warning-ink">保存失败，请重试。</Copy> : null}
    <View class="flex-row gap-2">
      <Action grow title="取消" disabled={busy()} onPress={() => editing.set(false)}/>
      <Action grow variant="primary" testID={"memory-edit-save-" + p.item.id}
        title={busy() ? "保存中…" : "保存"} disabled={busy() || !textDraft().trim()}
        onPress={() => void saveEdit()}/>
    </View>
  </View> : <View class={`${p.inNow ? "border-t" : "border-b"} border-border bg-card pl-4 pr-3 py-3.5 flex-row items-center gap-2`}>
    <View class="min-w-0 flex-1 gap-1">
      <Copy size={15}>{p.item.text}</Copy>
      <View class="flex-row flex-wrap items-center gap-1.5">
        {!p.inNow ? <View class="rounded-full bg-secondary px-2 py-0.5">
          <Copy size={11} bold muted>{p.item.scope}</Copy>
        </View> : null}
        {!p.inNow && p.item.conversationId ? <View class="rounded-full bg-accent px-2 py-0.5">
          <Copy size={11} bold class="text-accent-foreground">仅专题</Copy>
        </View> : null}
        <Copy size={12} muted lines={1}>{p.item.source}</Copy>
      </View>
      {failed() ? <Copy size={13} class="text-obf-warning-ink">删除失败，请重试。</Copy> : null}
    </View>
    {!p.inNow ? <Button testID={"memory-edit-" + p.item.id} disabled={busy()}
      accessibilityLabel={"编辑" + p.item.scope + "：" + p.item.text}
      onPress={startEdit} class="min-h-11 min-w-10 items-center justify-center rounded-xl px-2 active:bg-secondary">
      <Copy size={13} bold class="text-obf-link">编辑</Copy>
    </Button> : null}
    <Button disabled={busy()} accessibilityLabel={"删除" + p.item.scope + "：" + p.item.text}
      onPress={() => void remove()} class="min-h-11 min-w-10 items-center justify-center rounded-xl px-2 active:bg-secondary">
      <Copy size={13} muted>{busy() ? "处理中" : "删除"}</Copy>
    </Button>
  </View>}</View>;
}
