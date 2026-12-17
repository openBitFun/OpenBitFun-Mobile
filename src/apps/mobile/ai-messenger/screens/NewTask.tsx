import { Keyboard, keyboardFrame, Scroll, signal, View } from "nsh";
import { Button, Input } from "nsh/base";
import { appState, chatDrafts, deviceListStatus, dispatch, hapticSelection } from "../store";
import { navigation, openChat } from "../navigation";
import { goalText } from "../domain/task-draft";
import { Action, ControlIcon, Copy, FormField, PageHeader } from "../ui";
import { TaskContextPicker } from "../components/TaskContextPicker";

export function NewTask(p: { conversationId: string; initialObjective?: string }) {
  const title = signal("");
  const objective = signal(p.initialObjective ?? "");
  const options = signal(false);
  const composing = signal(false);
  const deviceId = signal<string | undefined>(undefined);
  const failed = signal(false);
  const existing = () => chatDrafts()[p.conversationId] ?? "";
  const request = () => {
    if (!objective().trim() || composing() || (deviceId() && deviceListStatus() !== "ready")) return;
    return goalText(appState(), {
      conversationId: p.conversationId, title: title().trim() || objective().trim(),
      objective: objective().trim(), requestedTarget: deviceId() ? "connected" : "mobile",
      deviceId: deviceId(),
    });
  };

  function prepare() {
    const text = request();
    if (!text) return;
    const draft = existing();
    if (draft !== text && !draft.endsWith("\n\n" + text)) {
      chatDrafts.set({ ...chatDrafts(), [p.conversationId]: draft ? draft + "\n\n" + text : text });
    }
    Keyboard.dismiss();
    openChat(p.conversationId);
  }

  function save() {
    if (!request()) return;
    const now = Date.now();
    const id = "task-" + now;
    const before = appState();
    dispatch({
      type: "save_task_draft", id, conversationId: p.conversationId, title: title().trim() || objective().trim(),
      objective: objective(), deviceId: deviceId(), now,
    });
    if (appState() === before) {
      failed.set(true);
      return;
    }
    Keyboard.dismiss();
    hapticSelection();
    navigation.replace({ name: "task", id });
  }

  return <View class="flex-1 bg-background" style={{ paddingBottom: keyboardFrame().height }}>
    <PageHeader title="委托毕方" back={() => navigation.pop()}/>
    <Scroll class="flex-1" testID="task-form-body" keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentClass="gap-4 px-4 py-4 pb-8">
      <Copy bold size={22} class="px-1">希望我帮你做什么？</Copy>
      <Input testID="task-objective" multiline submitBehavior="newline" value={objective()}
        onChange={({ value }) => objective.set(value)} accessibilityLabel="委托内容"
        onCompositionChange={({ composing: active }) => composing.set(active)}
        placeholder="例如，接着昨天的发布检查，列出还需要我决定的事" class="h-36 rounded-2xl border border-border bg-card px-4 text-foreground"
        style={{ fontSize: 16, lineHeight: 24, textAlignVertical: "top", paddingTop: 14 }}/>
      <View class="rounded-2xl border border-border bg-card overflow-hidden">
        <Button testID="task-options" expanded={options()} onPress={() => options.set(!options())}
          class="min-h-12 px-4 flex-row items-center justify-between active:bg-secondary">
          <Copy size={14} bold muted>{options() ? "收起选项" : deviceId() || title().trim() ? "编辑已选条件" : "更多选项"}</Copy>
          <ControlIcon name={options() ? "minus" : "plus"} size={18} tone="muted"/>
        </Button>
        {options() ? <View class="px-4 pb-4 pt-2 border-t border-border gap-4">
          <FormField testID="task-title" label="标题（选填）" value={title()} onChange={value => title.set(value)} placeholder="方便以后查找"/>
          <TaskContextPicker state={appState()} selected={deviceId()} choose={id => { deviceId.set(id); failed.set(false); }}/>
        </View> : null}
      </View>
      {failed() || (deviceId() && !request() && !composing() && !!objective().trim()) ?
        <Copy size={14} class="text-obf-warning-ink px-1">请检查来源对话或重新选择电脑。</Copy> : null}
    </Scroll>
    <View class="border-t border-border bg-background px-4 py-3 gap-2">
      <Copy muted size={12}>{existing() ? "原来的内容会保留。回到对话后，由你确认发送。" : "回到对话后可以修改，确认发送后毕方才会收到。"}</Copy>
      <View class="flex-row gap-2.5">
        <Action testID="task-create" title="存为草稿" disabled={!request()} onPress={save}/>
        <Action grow testID="goal-prepare" variant="primary" title={existing() ? "追加到对话" : "带到对话"} disabled={!request()} onPress={prepare}/>
      </View>
    </View>
  </View>;
}
