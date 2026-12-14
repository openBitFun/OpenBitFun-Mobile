import { recoveryTitle, needsDecision } from "../domain/recovery";
import { MemoryRow } from "../components/MemoryRow";
import { DeliveryPreview } from "../components/DeliveryPreview";
import { Button } from "nsh/base";
import { LocalReminders } from "../components/LocalReminders";
import { computed, Scroll, signal, View } from "nsh";
import { recoveryItems, removeChatReadingPosition, saveChatReadingPosition } from "../store";
import { ApprovalCard } from "../components/ApprovalCard";
import { turnGoal, currentWork, type pendingApprovals } from "../domain/attention";
import { navigation, openChat } from "../navigation";
import { conversationById } from "../domain/model";
import { Copy } from "../ui";
import { TaskCard } from "../components/TaskCard";
import type { State, TaskStatus } from "../domain/types";

const TASK_PRIORITY: Record<TaskStatus, number> = {
  needs_input: 0, waiting_resource: 1, failed: 2, running: 3, queued: 4, paused: 5,
  draft: 6, completed: 7, cancelled: 8
};

export function NowTab(p: { state: State; approvals: ReturnType<typeof pendingApprovals> }) {
  const expanded = signal(false);
  const showSaved = signal(false);
  const reminders = signal(false);
  const drafts = computed(() => p.state.tasks
    .filter(task => task.archivedAt === undefined && !["completed", "cancelled"].includes(task.status))
    .slice()
    .sort((a, b) => TASK_PRIORITY[a.status] - TASK_PRIORITY[b.status] || b.updatedAt - a.updatedAt));
  const interrupted = computed(() => recoveryItems().filter(item =>
    p.state.conversations.some(c => c.id === item.conversationId && c.kind !== "direct")));
  const memos = () => p.state.memories.filter(item => item.scope === "备忘");
  const artifacts = computed(() => p.state.artifacts.slice().sort((a, b) => b.createdAt - a.createdAt));
  const progress = computed(() => currentWork(p.state, p.approvals));
  const quiet = () => !interrupted().length && !artifacts().length && !p.approvals.length && !progress().length && !reminders();
  const savedCount = () => drafts().length + memos().length;

  // A source link targets a particular message even when history has an older bookmark.
  function openMessage(thread: string, messageId: string) {
    const ids = conversationById(p.state, thread)?.messageIds;
    const lastId = ids?.at(-1);
    if (lastId && lastId !== messageId && ids?.includes(messageId)) {
      saveChatReadingPosition(thread, { firstId: messageId, offset: 0, lastId });
    } else {
      removeChatReadingPosition(thread);
    }
    openChat(thread);
  }

  return <Scroll testID="now-body" class="flex-1 bg-background" contentClass="pt-2 pb-16">
    {p.approvals.length ? <View class="px-4 py-3 gap-3">
      {p.approvals.map(message =>
        <ApprovalCard request={message.liveApproval} clock={Date.now()}
          goal={turnGoal(p.state, message.conversationId, message.liveApproval.turnId)}
          source={conversationById(p.state, message.conversationId)?.title ?? "毕方"}
          onSource={() => openMessage(message.conversationId, message.id)}/>
      )}
    </View> : null}
    {interrupted().map(item =>
      <View role="button" focusable testID={"now-recover-" + item.turnId}
        class="px-5 py-4 border-b border-border flex-row items-center gap-2 active:bg-secondary"
        onPress={() => {
          removeChatReadingPosition(item.conversationId);
          openChat(item.conversationId);
        }}>
        <View class="min-w-0 flex-1 gap-1">
          <Copy size={13} bold class={needsDecision(item) ? "text-obf-warning-ink" : "text-obf-link"}>
            {needsDecision(item) ? "需要核对" : "可以继续"} · {conversationById(p.state, item.conversationId)?.title}
          </Copy>
          <Copy bold size={17} lines={2}>{turnGoal(p.state, item.conversationId, item.turnId) || recoveryTitle(item)}</Copy>
          {turnGoal(p.state, item.conversationId, item.turnId) ? <Copy size={14} muted>{recoveryTitle(item)}</Copy> : null}
        </View>
        <Copy size={18} muted>›</Copy>
      </View>)}
    {progress().map(item => <Button testID={"now-progress-" + item.id}
      class="px-5 py-4 border-b border-border gap-1 active:bg-secondary"
      onPress={() => openMessage(item.thread, item.id)}>
      <Copy size={13} bold class="text-obf-link">{item.activity}</Copy>
      <Copy size={17} bold lines={2}>{item.goal}</Copy>
      <Copy size={13} muted>{item.source} ›</Copy>
    </Button>)}
    <LocalReminders onVisible={visible => reminders.set(visible)}/>
    {artifacts().length ? <View>
      <View class="px-5 min-h-11 flex-row items-center justify-between">
        <Copy size={18} bold>最近交付</Copy>
        {artifacts().length > 2 ? <Button expanded={expanded()} onPress={() => expanded.set(!expanded())}
          class="min-h-11 min-w-11 justify-center items-end">
          <Copy size={14} class="text-obf-link">{expanded() ? "收起" : "查看全部"}</Copy>
        </Button> : null}
      </View>
      {(expanded() ? artifacts() : artifacts().slice(0, 2)).map(item => <DeliveryPreview state={p.state} item={item}/>)}
    </View> : null}
    {quiet() ? <View class="px-6 py-12 items-center gap-2">
      <Copy bold size={18}>暂时没有待处理的事</Copy>
      <Copy size={14} muted class="text-center">有结果或需要你决定时，我会在这里告诉你。</Copy>
      <Button class="min-h-11 justify-center" onPress={() => openChat("primary")}>
        <Copy size={15} class="text-obf-link">和毕方聊聊</Copy>
      </Button>
    </View> : null}
    {savedCount() ? <View class="pt-3">
      <Button testID="now-saved" expanded={showSaved()} onPress={() => showSaved.set(!showSaved())}
        class="px-5 min-h-12 flex-row items-center justify-between active:bg-secondary">
        <Copy size={15} muted>留待继续 · {savedCount()}</Copy>
        <Copy size={14} class="text-obf-link">{showSaved() ? "收起" : "展开"}</Copy>
      </Button>
      {showSaved() ? <View>
        {drafts().map(task => <TaskCard compact state={p.state} task={task}
          onPress={() => navigation.push({ name: "task", id: task.id })}/>)}
        {memos().map(note => <MemoryRow item={note} inNow/>)}
      </View> : null}
    </View> : null}
  </Scroll>;
}
