import { PersonalWork } from "../components/PersonalWork";
import { hostSession } from "../runtime/host";
import { recoveryTitle, needsDecision } from "../domain/recovery";
import { MemoryRow } from "../components/MemoryRow";
import { DeliveryPreview } from "../components/DeliveryPreview";
import { BifangGreeting } from "../components/BifangCompanion";
import { Button } from "nsh/base";
import { LocalReminders } from "../components/LocalReminders";
import { CalendarEvents } from "../components/CalendarEvents";
import { computed, Image, Scroll, signal, View } from "nsh";
import { miniAppCoverAsset } from "../assets";
import { chatDrafts, hapticSelection, pinnedMiniApps, recoveryItems, removeChatReadingPosition } from "../store";
import { ApprovalCard } from "../components/ApprovalCard";
import { turnGoal, currentWork, type pendingApprovals } from "../domain/attention";
import { navigation, openChat, openMessage as navigateToMessage } from "../navigation";
import { conversationById, deviceById } from "../domain/model";
import { ControlIcon, Copy, ListGroup } from "../ui";
import { TaskCard } from "../components/TaskCard";
import type { State, TaskStatus } from "../domain/types";

const TASK_PRIORITY: Record<TaskStatus, number> = {
  needs_input: 0, waiting_resource: 1, failed: 2, running: 3, queued: 4, paused: 5,
  draft: 6, completed: 7, cancelled: 8
};

export function NowTab(p: { state: State; approvals: ReturnType<typeof pendingApprovals>; clock?: number; topInset?: number; bottomInset?: number }) {
  const expanded = signal(false);
  const showSaved = signal(false);
  const reminders = signal(false);
  const reminderCount = signal(0);
  const calendar = signal(false);
  const calendarCount = signal(0);
  const drafts = computed(() => p.state.tasks
    .filter(task => task.archivedAt === undefined && !["completed", "cancelled"].includes(task.status))
    .slice()
    .sort((a, b) => TASK_PRIORITY[a.status] - TASK_PRIORITY[b.status] || b.updatedAt - a.updatedAt));
  const interrupted = computed(() => recoveryItems().filter(item =>
    p.state.conversations.some(c => c.id === item.conversationId && c.kind !== "direct")));
  const memos = () => p.state.memories.filter(item => item.scope === "备忘");
  const artifacts = computed(() => p.state.artifacts.slice().sort((a, b) => b.createdAt - a.createdAt));
  const progress = computed(() => currentWork(p.state, p.approvals));
  const onlineComputers = () => p.state.devices.filter(d => d.online && !d.presenceUnknown && d.awarenessEnabled !== false).length;
  const activeRemoteSessions = computed(() => p.state.remoteSessions.filter(s => {
    if (s.status !== "running" && s.status !== "awaiting_approval") return false;
    const device = deviceById(p.state, s.deviceId);
    return !!device?.online && !device.presenceUnknown && device.awarenessEnabled !== false;
  }));
  const personal = () => hostSession.remote() && !!hostSession.latest()?.personal;
  const quiet = () => !personal() && !interrupted().length && !artifacts().length && !p.approvals.length &&
    !progress().length && !activeRemoteSessions().length && !reminders() && !calendar() && !pinnedMiniApps().length;
  const savedCount = () => drafts().length + memos().length;
  const overviewSignals = computed(() => {
    const items: Array<{ label: string; count: number; highlight?: boolean }> = [];
    if (p.approvals.length > 0) items.push({ label: "待确认", count: p.approvals.length, highlight: true });
    if (activeRemoteSessions().length > 0) items.push({ label: "电脑进行中", count: activeRemoteSessions().length, highlight: true });
    if (calendarCount() > 0) items.push({ label: "近期日程", count: calendarCount() });
    if (reminderCount() > 0) items.push({ label: "待提醒", count: reminderCount() });
    if (onlineComputers() > 0) items.push({ label: "电脑在线", count: onlineComputers() });
    return items;
  });

  function draftTodayBrief() {
    hapticSelection();
    const parts = overviewSignals().map(item => `${item.count} 项${item.label}`);
    const prompt = parts.length
      ? `结合我现在这几项情况（${parts.join("、")}），帮我梳理今天最优先要处理的事。`
      : "帮我梳理今天最优先要处理的事。";
    const current = chatDrafts().primary ?? "";
    if (current !== prompt && !current.endsWith("\n\n" + prompt)) {
      chatDrafts.set({ ...chatDrafts(), primary: current ? current + "\n\n" + prompt : prompt });
    }
    openChat("primary");
  }

  // A source link targets a particular message even when history has an older bookmark.
  function openMessage(thread: string, messageId: string) {
    navigateToMessage(thread, messageId, conversationById(p.state, thread)?.messageIds);
  }

  return <Scroll testID="now-body" class={quiet() ? "flex-1 bg-im-paper" : "flex-1 bg-background ios:bg-grouped"} contentClass="gap-6"
    contentStyle={{ paddingTop: (p.topInset ?? 0) + 12, paddingBottom: (p.bottomInset ?? 0) + 28 }}>
    {personal() ? <PersonalWork/> : null}
    {!quiet() && overviewSignals().length ? <View class="px-4">
      <View testID="now-today-overview" class="rounded-[14px] bg-card ios:bg-grouped-row px-4 py-3.5 gap-2.5">
        <View class="flex-row items-center justify-between gap-2">
          <Copy size={13} bold muted>今日概览</Copy>
          <Button testID="now-brief-today" onPress={() => draftTodayBrief()}
            class="min-h-8 justify-center active:opacity-60">
            <Copy size={12} bold class="text-obf-link">梳理今日重点 ›</Copy>
          </Button>
        </View>
        <View class="flex-row flex-wrap gap-2">
          {overviewSignals().map(sig => <View class="flex-row items-center gap-1.5 pr-3">
            <Copy size={13} bold class={sig.highlight ? "text-accent-foreground" : ""}>{sig.count}</Copy>
            <Copy size={12} muted={!sig.highlight} class={sig.highlight ? "text-accent-foreground" : ""}>{sig.label}</Copy>
          </View>)}
        </View>
      </View>
    </View> : null}

    {p.approvals.length ? <View class="px-4 gap-3">
      {p.approvals.map(message =>
        <ApprovalCard request={message.liveApproval} clock={p.clock ?? Date.now()}
          goal={turnGoal(p.state, message.conversationId, message.liveApproval.turnId)}
          source={conversationById(p.state, message.conversationId)?.title ?? "毕方"}
          onSource={() => openMessage(message.conversationId, message.id)}/>
      )}
    </View> : null}

    {interrupted().length ? <View class="mx-4 rounded-[14px] bg-card ios:bg-grouped-row overflow-hidden">
      {interrupted().map((item, index) =>
        <View role="button" focusable testID={"now-recover-" + item.turnId}
          class="px-4 py-3.5 flex-row items-center gap-3 active:bg-secondary"
          onPress={() => {
            removeChatReadingPosition(item.conversationId);
            openChat(item.conversationId);
          }}>
          {index ? <View class="absolute top-0 left-4 right-0 bg-separator" style={{ height: 0.5 }}/> : null}
          <View class="w-6 items-center">
            <ControlIcon name={needsDecision(item) ? "alert" : "now"} size={18} tone={needsDecision(item) ? "warning" : "accent"}/>
          </View>
          <View class="min-w-0 flex-1 gap-1">
            <Copy size={12} bold class={needsDecision(item) ? "text-obf-warning-ink" : "text-obf-link"}>
              {needsDecision(item) ? "需要核对" : "可以继续"} · {conversationById(p.state, item.conversationId)?.title}
            </Copy>
            <Copy bold size={16} lines={2}>{turnGoal(p.state, item.conversationId, item.turnId) || recoveryTitle(item)}</Copy>
            {turnGoal(p.state, item.conversationId, item.turnId) ? <Copy size={13} muted>{recoveryTitle(item)}</Copy> : null}
          </View>
          <ControlIcon name="chevron" size={16} tone="muted"/>
        </View>)}
    </View> : null}

    {progress().length ? <View class="mx-4 overflow-hidden rounded-[14px] bg-card ios:bg-grouped-row">
      {progress().map((item, index) => <Button testID={"now-progress-" + item.id}
        class="px-4 py-3.5 gap-2 active:bg-secondary"
        onPress={() => openMessage(item.thread, item.id)}>
        <View class="flex-row items-center justify-between gap-2">
          <View class="flex-row items-center gap-2 py-0.5">

            <Copy size={12} bold class="text-accent-foreground">{item.activity}</Copy>
          </View>
          <ControlIcon name="chevron" size={16} tone="muted"/>
        </View>
        <Copy size={16} bold lines={2}>{item.goal}</Copy>
        <Copy size={12} muted>{item.source}</Copy>
        {index + 1 < progress().length ? <View class="absolute bottom-0 left-4 right-0 bg-separator" style={{ height: 0.5 }}/> : null}
        </Button>)}
    </View> : null}

    {activeRemoteSessions().length ? <View class="px-4 gap-2">
      <View class="px-4">
        <Copy size={13} muted>电脑上正在进行</Copy>
      </View>
      <View class="overflow-hidden rounded-[14px] bg-card ios:bg-grouped-row">
        {activeRemoteSessions().map((sess, index) => {
          const awaiting = sess.status === "awaiting_approval";
          const deviceName = deviceById(p.state, sess.deviceId)?.name ?? "电脑";
          return <Button testID={"now-remote-" + sess.id}
            onPress={() => { hapticSelection(); navigation.push({ name: "session", id: sess.id }); }}
            class="px-4 py-3.5 gap-2 active:bg-secondary">
            <View class="flex-row items-center justify-between gap-2">
              <View class="flex-row items-center gap-1.5">

                <Copy size={12} bold class={awaiting ? "text-obf-warning-ink" : "text-accent-foreground"}>
                  {awaiting ? "等待电脑确认" : "运行中"}
                </Copy>
              </View>
              <ControlIcon name="chevron" size={16} tone="muted"/>
            </View>
            <Copy size={16} bold lines={2}>{sess.title}</Copy>
            {sess.headline ? <Copy size={13} muted lines={2}>{sess.headline}</Copy> : null}
            <Copy size={12} muted lines={1}>
              {deviceName}{sess.workspaceName ? " · " + sess.workspaceName : ""}{sess.recentSteps.length ? ` · ${sess.recentSteps.length} 条进展` : ""}{sess.updatedLabel ? " · " + sess.updatedLabel : ""}
            </Copy>
            {index + 1 < activeRemoteSessions().length ? <View class="absolute bottom-0 left-4 right-0 bg-separator" style={{ height: 0.5 }}/> : null}
        </Button>;
        })}
      </View>
    </View> : null}

    <LocalReminders onVisible={visible => reminders.set(visible)} onCount={count => reminderCount.set(count)}/>
    <CalendarEvents onVisible={visible => calendar.set(visible)} onCount={count => calendarCount.set(count)}/>

    {pinnedMiniApps().length ? <View testID="now-pinned-miniapps" class="px-4 gap-2">
      <View class="px-1 flex-row items-center justify-between">
        <Copy size={13} muted class="pl-3">置顶小应用</Copy>
        <Button testID="now-miniapps-all" onPress={() => { hapticSelection(); navigation.push({ name: "miniapp_list" }); }}
          class="min-h-9 justify-center active:opacity-60">
          <Copy size={13} bold class="text-obf-link">全部 ›</Copy>
        </Button>
      </View>
      <Scroll horizontal scrollbar={false} contentClass="flex-row gap-2.5">
        {pinnedMiniApps().map(app => {
          const cover = !app.hideCoverPreview ? miniAppCoverAsset(app.id) : undefined;
          const subtitle = app.nowDigest || "点击打开";
          return <Button testID={"now-miniapp-" + app.id}
            onPress={() => { hapticSelection(); navigation.push({ name: "miniapp_runner", id: app.id, source: "now" }); }}
            class="rounded-[14px] bg-card ios:bg-grouped-row px-3.5 py-2.5 flex-row items-center gap-2.5 active:bg-secondary">
            <View class="h-10 w-10 rounded-xl bg-accent overflow-hidden items-center justify-center">
              {cover
                ? <Image src={cover} style={{ width: 40, height: 40, objectFit: "cover" }}/>
                : <ControlIcon name={app.hideCoverPreview ? "eyeOff" : "apps"} size={17} tone={app.hideCoverPreview ? "muted" : "accent"}/>}
            </View>
            <View class="gap-0.5 pr-1">
              <Copy size={14} bold lines={1}>{app.title}</Copy>
              <Copy size={11} muted lines={1}>{subtitle}</Copy>
            </View>
          </Button>;
        })}
      </Scroll>
    </View> : null}

    {artifacts().length ? <View class="px-4 gap-2.5">
      <View class="px-1 min-h-10 flex-row items-center justify-between">
        <Copy size={13} muted class="pl-3">最近交付</Copy>
        {artifacts().length > 2 ? <Button expanded={expanded()} onPress={() => expanded.set(!expanded())}
          class="min-h-11 min-w-11 justify-center items-end active:opacity-60">
          <Copy size={13} bold class="text-obf-link">{expanded() ? "收起" : "查看全部"}</Copy>
        </Button> : null}
      </View>
      <ListGroup>
        {(expanded() ? artifacts() : artifacts().slice(0, 2)).map((item, i, rows) =>
          <DeliveryPreview state={p.state} item={item} divider={i + 1 < rows.length}/>)}
      </ListGroup>
    </View> : null}

    {quiet() ? <View class="px-4 pt-6">
      <View class="px-6 py-8 items-center gap-3.5">
        <BifangGreeting mood="idle" interactive/>
        <View class="items-center gap-1.5">
          <Copy bold size={19}>暂时没有待处理的事</Copy>
          <Copy size={14} muted class="text-center">有结果或需要你决定时，我会在这里告诉你。</Copy>
        </View>
        {onlineComputers() > 0 || p.state.memories.length > 0 ? <View class="flex-row flex-wrap justify-center gap-2 pt-0.5">
          {onlineComputers() > 0 ? <View class="py-1 flex-row items-center gap-1.5">

            <Copy size={12} muted>{onlineComputers()} 台电脑在线</Copy>
          </View> : null}
          {p.state.memories.length > 0 ? <View class="py-1">
            <Copy size={12} muted>已记住 {p.state.memories.length} 条偏好</Copy>
          </View> : null}
        </View> : null}
        <Button class="min-h-11 rounded-full bg-im-tint px-6 justify-center mt-1 active:opacity-80" onPress={() => openChat("primary")}>
          <Copy size={15} bold class="text-im-surface">和毕方聊聊</Copy>
        </Button>
      </View>
    </View> : null}

    {savedCount() ? <View class="px-4">
      <View class="rounded-[14px] bg-card ios:bg-grouped-row overflow-hidden">
        <Button testID="now-saved" expanded={showSaved()} onPress={() => showSaved.set(!showSaved())}
          class="px-4 min-h-12 flex-row items-center justify-between active:bg-secondary">
          <View class="flex-row items-center gap-2">
            <ControlIcon name="memory" size={16} tone="muted"/>
            <Copy size={14} bold muted>留待继续 · {savedCount()}</Copy>
          </View>
          <Copy size={13} bold class="text-obf-link">{showSaved() ? "收起" : "展开"}</Copy>
        </Button>
        {showSaved() ? <View>
          {drafts().map(task => <TaskCard compact state={p.state} task={task}
            onPress={() => navigation.push({ name: "task", id: task.id })}/>)}
          {memos().map(note => <MemoryRow item={note} inNow/>)}
        </View> : null}
      </View>
    </View> : null}
  </Scroll>;
}
