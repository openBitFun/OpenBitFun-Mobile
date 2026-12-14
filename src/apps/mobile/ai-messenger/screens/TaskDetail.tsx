import { Keyboard, keyboardFrame, Scroll, signal, View } from "nsh";
import { appState, chatDrafts, dispatch, hapticSelection } from "../store";
import { navigation, openChat } from "../navigation";
import { conversationById, taskById } from "../domain/model";
import { taskContext, taskRequest } from "../domain/task-draft";
import { TaskStatusBadge } from "../components/TaskStatusBadge";
import { Action, Copy, FormField, PageHeader } from "../ui";

export function TaskDetail(p: { id: string }) {
  const task = () => taskById(appState(), p.id);
  const current = () => task()!;
  const thread = () => conversationById(appState(), current().conversationId);
  const sourceAvailable = () => !!thread() && thread()?.kind !== "direct";
  const artifact = () => appState().artifacts.find(item => item.id === current().artifactId &&
    item.taskId === p.id && item.conversationId === current().conversationId);
  const addition = signal("");
  const isDraft = () => current().status === "draft";
  const archived = () => current().archivedAt !== undefined;
  const existing = () => chatDrafts()[current().conversationId] ?? "";
  const request = () => taskRequest(appState(), current());
  const alreadyIncluded = () => !!request() && (existing() === request() || existing().endsWith("\n\n" + request()));
  const append = () => !!existing() && !alreadyIncluded();

  function prepare() {
    const text = request();
    if (!text || addition().trim() || !isDraft()) return;
    const id = current().conversationId;
    if (!alreadyIncluded()) chatDrafts.set({ ...chatDrafts(), [id]: append() ? existing() + "\n\n" + text : text });
    Keyboard.dismiss();
    openChat(id);
  }

  function add() {
    if (!addition().trim() || !isDraft() || archived()) return;
    const now = Date.now();
    dispatch({ type: "add_instruction", taskId: p.id, id: "instruction-" + now, authorId: "user", text: addition(), now });
    addition.set("");
    Keyboard.dismiss();
    hapticSelection();
  }

  return <View class="flex-1 bg-background" style={{ paddingBottom: keyboardFrame().height }}>
    <PageHeader title={task() ? "任务详情" : "找不到这项任务"} back={() => navigation.pop()}/>
    {task() ? <View class="flex-1">
      <Scroll class="flex-1" testID="task-detail-body" keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
        contentClass="px-5 pt-4 pb-8 gap-5">
        <View class="gap-3">
          <View class="flex-row items-center justify-between gap-2">
            <TaskStatusBadge task={current()}/>
            {isDraft() ? <Action testID="task-archive" variant="quiet" disabled={!!addition().trim()} title={archived() ? "恢复到此刻" : "从此刻收起"}
              onPress={() => dispatch({ type: "archive_task_draft", taskId: p.id, archived: !archived(), now: Date.now() })}/> : null}
          </View>
          <Copy bold size={24}>{current().title}</Copy>
          {current().title !== current().objective ? <Copy size={16}>{current().objective}</Copy> : null}
          {current().instructionIds.map(id => <View class="border-l-2 border-border pl-3">
            <Copy size={15}>{appState().instructions.find(item => item.id === id && item.taskId === p.id)?.text}</Copy>
          </View>)}
        </View>
        <View class="border-t border-border pt-4 gap-2">
          <Copy muted size={13}>来源对话</Copy>
          <Copy bold>{sourceAvailable() ? thread()?.title : "原对话不可用"}</Copy>
          {current().requestedTarget === "connected" ? <Copy size={14}>关联电脑 · {taskContext(appState(), current())}</Copy> : null}
        </View>
        {isDraft() && !archived() ? <View class="gap-2">
          <FormField testID="task-addition" label="补充要求" value={addition()} onChange={value => addition.set(value)}
            placeholder="例如，优先列出需要我决定的事"/>
        </View> : null}
        {isDraft() ? <View class="gap-3">
          <Copy size={14} muted>{!request() ? "请先检查来源对话和关联电脑。"
            : alreadyIncluded() ? "这份内容已经在对话输入框里。"
            : append() ? "原对话有未发送的内容。你可以把任务追加到末尾，一起检查后再发送。"
            : "先在对话里检查内容，点发送后毕方才会收到。"}</Copy>
        </View> : <View class="gap-3">
          <Copy size={14} muted>旧版任务保留在本机。请回到原对话核对实际进展和授权。</Copy>
          {artifact() ? <Action title="查看历史文档" onPress={() => navigation.push({ name: "artifact", id: artifact()!.id })}/> : null}
        </View>}
        {sourceAvailable() && (!isDraft() || !!existing() || !request()) ? <Action title="回到原对话" variant="quiet" onPress={() => openChat(current().conversationId)}/> : null}
      </Scroll>
      {isDraft() ? <View class="px-5 py-3">
        {addition().trim() ? <Action title="加入草稿" testID="task-add" variant="primary" onPress={add}/>
          : <Action testID="task-prepare" title={alreadyIncluded() ? "查看对话草稿" : append() ? "追加到对话草稿" : "带到对话"}
              variant="primary" disabled={!request()} onPress={prepare}/>}
      </View> : null}
    </View> : null}
  </View>;
}
