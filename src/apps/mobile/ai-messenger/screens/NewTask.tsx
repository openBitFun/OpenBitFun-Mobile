import { Keyboard, keyboardFrame, Scroll, signal, View } from "nsh";
import { Input } from "nsh/base";
import { appState, dispatch, hapticSelection } from "../store";
import { navigation } from "../navigation";
import { Action, Copy, FormField, PageHeader } from "../ui";
import { TaskContextPicker } from "../components/TaskContextPicker";

export function NewTask(p: { conversationId: string }) {
  const title = signal("");
  const objective = signal("");
  const deviceId = signal<string | undefined>(undefined);
  const failed = signal(false);
  const canCreate = () => !!title().trim() && !!objective().trim();

  function create() {
    if (!canCreate()) return;
    const now = Date.now();
    const id = "task-" + now;
    const before = appState();
    dispatch({
      type: "save_task_draft", id, conversationId: p.conversationId, title: title(),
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
    <PageHeader title="新建任务" back={() => navigation.pop()}/>
    <Scroll class="flex-1" testID="task-form-body" keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentClass="gap-5 px-5 py-4 pb-8">
      <FormField testID="task-title" label="任务名称" value={title()} onChange={value => title.set(value)} placeholder="例如，整理本周产品讨论"/>
      <View class="gap-2">
        <Copy muted size={13}>希望毕方完成什么？</Copy>
        <Input testID="task-objective" multiline submitBehavior="newline" value={objective()}
          onChange={({ value }) => objective.set(value)} accessibilityLabel="任务目标"
          placeholder="写下想要的结果和需要注意的细节" class="h-28 rounded-xl bg-secondary px-3.5 text-foreground"
          style={{ fontSize: 16, textAlignVertical: "top", paddingTop: 12 }}/>
      </View>
      {appState().devices.length || deviceId() !== undefined ? <TaskContextPicker state={appState()}
        selected={deviceId()} choose={id => { deviceId.set(id); failed.set(false); }}/> : null}
      <View class="gap-3">
        <Copy muted size={13}>草稿只保存在本机。你可以在对话里检查内容，再发给毕方。</Copy>
        {failed() ? <Copy size={14} class="text-obf-warning-ink">未能保存，请检查来源对话或重新选择电脑。</Copy> : null}
      </View>
    </Scroll>
    <View class="px-5 py-3">
      <Action testID="task-create" variant="primary" title="保存任务草稿" disabled={!canCreate()} onPress={create}/>
    </View>
  </View>;
}
