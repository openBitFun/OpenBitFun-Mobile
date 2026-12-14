import { Keyboard, keyboardFrame, Scroll, signal, View } from "nsh";
import { accessState, deviceListStatus, discussions, prepareDiscussion, appState, chatDrafts, dispatch, hapticSelection } from "../store";
import { navigation, openChat } from "../navigation";
import { conversationById, taskById } from "../domain/model";
import { computerIssue, taskContext, taskRequest } from "../domain/task-draft";
import { TaskStatusBadge } from "../components/TaskStatusBadge";
import { Action, ControlIcon, Copy, FormField, PageHeader } from "../ui";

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
  const saving = () => !!current().deviceId && accessState(current().deviceId!)?.saving;
  const discussion = () => {
    if (!isDraft()) return false;
    if (current().discussionOnly) return true;
    return current().requestedTarget === "connected" &&
      (!!computerIssue(appState(), current().deviceId, deviceListStatus(), saving()) || !!discussions()[current().conversationId]);
  };
  const request = () => taskRequest(appState(), current(), discussion());
  const alreadyIncluded = () => !!request() && (existing() === request() || existing().endsWith("\n\n" + request()));
  const append = () => !!existing() && !alreadyIncluded();
  function guidance() {
    if (!request()) return "原对话不可用，草稿仍保留在本机。";
    if (discussion()) {
      if (alreadyIncluded()) return "内容已在输入框里，本次只讨论。";
      if (append()) return "追加到原草稿，整条消息仅用于讨论。";
      return current().discussionOnly ? "沿用原消息的仅讨论范围，不执行操作。" : "保留原电脑选择，先用已有信息讨论。";
    }
    if (alreadyIncluded()) return "这份内容已经在对话输入框里。";
    return append() ? "原对话有未发送的内容，可以追加后一起检查。" : "回到对话后，由你确认发送。";
  }

  function prepare() {
    const text = request();
    if (!text || addition().trim() || !isDraft()) return;
    const id = current().conversationId;
    if (discussion()) prepareDiscussion(id, text);
    else if (!alreadyIncluded()) chatDrafts.set({ ...chatDrafts(), [id]: append() ? existing() + "\n\n" + text : text });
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
        contentClass="px-4 pt-3 pb-8 gap-4">
        <View class="rounded-3xl border border-border bg-card p-5 gap-3">
          <View class="flex-row items-center justify-between gap-2">
            <TaskStatusBadge task={current()}/>
            {isDraft() ? <Action testID="task-archive" variant="quiet" disabled={!!addition().trim()} title={archived() ? "恢复到此刻" : "从此刻收起"}
              onPress={() => dispatch({ type: "archive_task_draft", taskId: p.id, archived: !archived(), now: Date.now() })}/> : null}
          </View>
          <Copy bold size={22}>{current().title}</Copy>
          {current().title !== current().objective ? <Copy size={15} muted>{current().objective}</Copy> : null}
          {current().instructionIds.map(id => <View class="rounded-xl bg-secondary px-3.5 py-2 flex-row gap-2.5">
            <View class="w-[3px] self-stretch rounded-full bg-obf-link"/>
            <View class="min-w-0 flex-1"><Copy size={14}>{appState().instructions.find(item => item.id === id && item.taskId === p.id)?.text}</Copy></View>
          </View>)}
        </View>
        <View class="rounded-2xl border border-border bg-card p-4 gap-2.5">
          <View class="flex-row items-center justify-between gap-2">
            <Copy muted size={13}>来源对话</Copy>
            <Copy size={14} bold>{sourceAvailable() ? thread()?.title : "原对话不可用"}</Copy>
          </View>
          {current().requestedTarget === "connected" ? <View class="border-t border-border pt-2.5 flex-row items-center gap-2">
            <ControlIcon name="laptop" size={16} tone="muted"/>
            <Copy size={14} class="flex-1">关联电脑 · {taskContext(appState(), current(), deviceListStatus(), saving())}</Copy>
          </View> : null}
        </View>
        {isDraft() && !archived() ? <View class="gap-2">
          <FormField testID="task-addition" label="补充要求" value={addition()} onChange={value => addition.set(value)}
            placeholder="例如，优先列出需要我决定的事"/>
        </View> : null}
        {!isDraft() ? <View class="rounded-2xl border border-border bg-card p-4 gap-3">
          <Copy size={14} muted>旧版任务保留在本机。请回到原对话核对实际进展和授权。</Copy>
          {artifact() ? <Action title="查看历史文档" onPress={() => navigation.push({ name: "artifact", id: artifact()!.id })}/> : null}
        </View> : null}
        {sourceAvailable() && (!isDraft() || (!!existing() && !alreadyIncluded())) ? <Action title="回到原对话" variant="quiet" onPress={() => openChat(current().conversationId)}/> : null}
      </Scroll>
      {isDraft() ? <View class="border-t border-border bg-background px-4 py-3 gap-2">
        {!addition().trim() ? <Copy size={12} muted>{guidance()}</Copy> : null}
        {addition().trim() ? <Action title="加入草稿" testID="task-add" variant="primary" onPress={add}/>
          : <Action testID="task-prepare" title={alreadyIncluded() ? "查看对话草稿" : discussion() ? "先和毕方讨论" : append() ? "追加到对话草稿" : "带到对话"}
              variant="primary" disabled={!request()} onPress={prepare}/>}
      </View> : null}
    </View> : null}
  </View>;
}
