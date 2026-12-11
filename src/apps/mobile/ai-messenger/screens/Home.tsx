import { DeviceSessions } from "../components/DeviceSessions";
import { LocalReminders } from "../components/LocalReminders";
import { ControlIcon } from "../components/ControlIcon";
import { TopicsScreen } from "./Topics";
import { createAnimatedValue, effect, Image, Keyboard, keyboardFrame, reduceMotion, safeArea, Scroll, signal, View, windowSize } from "nsh";
import { Button, Input, Sheet } from "nsh/base";
import { isAvailable, TabBar } from "nsh/mobile";
import {
  activeConversationId, activeTab, activeTurnConversationId, activeTurnId, appState, authState,
  bifangColor, bifangFinish, cancelBifangTurn, decideLiveApproval, deviceListStatus, dispatch, hapticImpact,
  hapticSelection, markLiveImRead, modelConfig, notificationPrefs, recoverInterruptedTurn,
  recoveryItems, refreshAccountDevices, returnToWelcomeLogin, runtimeNotice, sendDirectImMessage,
  sendToBifang, type Tab
} from "../store";
import { navigation, openChat } from "../navigation";
import { attentionCount, resolveDraftRecipient, conversationById, latestMessages, proposalById, taskById } from "../domain/model";
import { companionPresence } from "../domain/attention";
import { ART, BIFANG_COLORS } from "../assets";
import { HeaderCompanion } from "../components/HeaderCompanion";
import { BifangAvatar } from "../components/BifangCompanion";
import { Copy } from "../components/Primitives";
import { ProposalCard } from "../components/ProposalCard";
import { TaskCard } from "../components/TaskCard";
import { GenUICard } from "../components/GenUICard";
import type { Message, State, TaskStatus } from "../domain/types";

const TABS: readonly Tab[] = ["对话", "此刻", "我的"];

const TASK_PRIORITY: Record<TaskStatus, number> = {
  needs_input: 0, waiting_resource: 1, failed: 2, running: 3, queued: 4, paused: 5,
  draft: 6, completed: 7, cancelled: 8
};

// ── Tab 1: 对话（X-style uncluttered messaging canvas） ────────────────────────

function ChatTab(p: { headerHeight: number; tabBarHeight: number; state: State; drafts: Record<string, string>; setDraft: (id: string, value: string) => void }) {

  const selectedMessageId = signal<string | null>(null);
  const menuThread = signal(activeConversationId());
  const decisionClock = signal(Date.now());
  let scroll: import("nsh").ScrollRef | undefined;
  let follow = true;
  let lastThread = "";

  const conversation = () => p.state.conversations.find(c => c.id === activeConversationId()) ?? p.state.conversations[0];
  const direct = () => conversation().kind === "direct";
  const messages = () => latestMessages(p.state, conversation().id);
  const draft = () => p.drafts[conversation().id] ?? "";

  const presence = () => companionPresence(p.state, conversation(), Math.max(decisionClock(), Date.now()));
  const isStreamingHere = () => activeTurnId() !== null && activeTurnConversationId() === conversation().id;

  effect(() => {
    const expires = presence().decision?.expiresAt;
    if (!expires) return;
    const timer = setTimeout(() => decisionClock.set(Date.now()), Math.max(1, expires - Date.now()));
    return () => clearTimeout(timer);
  });

  effect(() => {
    const id = activeConversationId();
    if (menuThread() !== id) {
      menuThread.set(id);
      selectedMessageId.set(null);
    }
  });

  effect(() => {
    if (lastThread !== conversation().id) {
      lastThread = conversation().id;
      follow = true;
    }
    if (conversation().unreadCount > 0) {
      dispatch({ type: "mark_read", conversationId: conversation().id });
      if (conversation().isLiveIm && conversation().lastServerSeq) {
        markLiveImRead(conversation().id, conversation().lastServerSeq!);
      }
    }
  });

  function toggleMessage(id: string) {
    hapticSelection();
    selectedMessageId.set(selectedMessageId() === id ? null : id);
  }

  function saveMemo(message: Message) {
    if (message.conversationId !== conversation().id || direct() || message.authorId !== "user") return;
    dispatch({
      type: "add_memory",
      conversationId: message.conversationId,
      id: "memo-" + message.id,
      scope: "备忘",
      text: message.text,
      source: conversation().title + " · 备忘",
    });
    selectedMessageId.set(null);
  }

  function propose(message: Message) {
    if (message.conversationId !== conversation().id || direct() || message.authorId !== "user") return;
    const title = Array.from(message.text);
    follow = true;
    dispatch({
      type: "propose_task",
      conversationId: message.conversationId,
      id: "proposal-from-" + message.id,
      title: title.length > 24 ? title.slice(0, 24).join("") + "…" : message.text,
      objective: message.text,
      suggestedTarget: "mobile",
      now: Date.now(),
    });
    selectedMessageId.set(null);
  }

  function editDraft(value: string) {
    p.setDraft(conversation().id, value);
  }

  function send() {
    const text = draft().trim();
    if (!text) return;
    const now = Date.now();
    const id = conversation().id;
    follow = true;
    editDraft("");
    selectedMessageId.set(null);

    if (direct()) {
      void sendDirectImMessage(id, text);
      return;
    }

    dispatch({ type: "send_message", conversationId: id, authorId: "user", text, now });
    if (modelConfig().ready) {
      void sendToBifang(id, text).catch(error => {
        dispatch({
          type: "send_message",
          conversationId: id,
          authorId: "bifang",
          text: `端侧模型暂时无法响应：${String(error)}`,
          now: Date.now(),
        });
      });
    } else {
      runtimeNotice.set("尚未配置模型，请前往「我的 → 模型与端侧引擎」完成配置后再发消息。");
    }
  }

  const composerHeight = signal(56);
  const bottomControls = () => keyboardFrame().height || p.tabBarHeight;
  return <View class="flex-1 bg-background" style={{ paddingTop: safeArea().top, paddingBottom: keyboardFrame().height }}>
    <Scroll class="flex-1" keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
      ref={node => { scroll = node; }}
      onScroll={e => { follow = e.contentSize.height - e.size.height - e.offset.y < 80; }}>
      <View class="gap-2 px-4" style={{
        paddingTop: p.headerHeight + 12,
        paddingBottom: composerHeight() + (keyboardFrame().height ? 0 : p.tabBarHeight) + 10,
      }} onLayout={e => {
        if (follow) scroll?.scrollTo({ y: e.bounds.size.height, animated: false });
      }}>
      {!direct() && presence().decision ? <View role="button" focusable testID="pending-task-decision"
        onPress={() => {
          const decision = presence().decision;
          if (decision) navigation.push({ name: "task", id: decision.taskId });
        }}
        class="px-4 py-2 border-t border-border bg-obf-warning flex-row items-center justify-between">
        <Copy size={12} bold class="text-obf-warning-ink">{presence().decision?.label}</Copy>
        <Copy size={12} bold class="text-obf-warning-ink">查看 ›</Copy>
      </View> : null}
        {!messages().length ? <View class="items-start gap-1 rounded-2xl bg-secondary px-4 py-3 self-start max-w-[88%]">
          <Copy>{direct() ? "和" + conversation().title + "的私聊" : modelConfig().ready
            ? "今天想聊点什么？" : "选好模型，我们就可以开始聊天了。"}</Copy>
          {!direct() && !modelConfig().ready ? <View role="button" focusable testID="empty-configure-model"
            onPress={() => navigation.push({ name: "settings_model" })} class="min-h-11 justify-center active:opacity-60">
            <Copy size={14} bold class="text-obf-link">选择模型 ›</Copy>
          </View> : null}
        </View> : null}

        {messages().map(message => {
          const mine = message.authorId === "user";
          const linkedTask = message.taskId ? taskById(p.state, message.taskId) : undefined;
          const linkedProposal = message.proposalId ? proposalById(p.state, message.proposalId) : undefined;

          if (message.kind === "system") {
            return <View class="items-center py-0.5">
              <View class="max-w-[92%] rounded-2xl bg-muted px-3.5 py-2 gap-1">
                <Copy size={12} muted>{message.text}</Copy>
                {linkedTask ? <View role="button" focusable onPress={() => navigation.push({ name: "task", id: linkedTask.id })} class="self-start">
                  <Copy size={12} bold class="text-obf-link">查看任务「{linkedTask.title}」 ›</Copy>
                </View> : null}
              </View>
            </View>;
          }

          if (message.kind === "task" && linkedTask) {
            return <View class="items-start w-full">
              <View class="w-full max-w-[356px]">
                <TaskCard state={p.state} task={linkedTask} onPress={() => navigation.push({ name: "task", id: linkedTask.id })}/>
              </View>
            </View>;
          }

          if (message.kind === "memory_proposal" && message.memoryProposal) {
            const prop = message.memoryProposal;
            return <View class="items-start w-full">
              <View class="w-full max-w-[356px] rounded-2xl border border-border bg-card p-4 gap-2.5">
                <View class="flex-row items-center gap-2">
                  <Copy size={11} bold class="text-obf-link">记忆提议 · {prop.scope}</Copy>
                  <Copy size={11} muted>{prop.source}</Copy>
                </View>
                <Copy size={14} bold>{prop.text}</Copy>
                {prop.status === "pending" ? <View class="flex-row gap-2 pt-1">
                  <View role="button" focusable onPress={() => { hapticSelection(); dispatch({ type: "decide_memory_proposal", messageId: message.id, decision: "accept" }); }}
                    class="flex-1 h-9 items-center justify-center rounded-full bg-primary px-3">
                    <Copy size={12} bold class="text-primary-foreground">在此会话记住</Copy>
                  </View>
                  <View role="button" focusable onPress={() => { hapticSelection(); dispatch({ type: "decide_memory_proposal", messageId: message.id, decision: "dismiss" }); }}
                    class="flex-1 h-9 items-center justify-center rounded-full border border-border px-3">
                    <Copy size={12} muted>不用</Copy>
                  </View>
                </View> : <Copy size={12} muted>{prop.status === "accepted" ? "已保存到「我的 → 毕方的记忆」" : "已忽略"}</Copy>}
              </View>
            </View>;
          }

          if (message.kind === "outbound_draft" && message.outboundDraft) {
            const sug = message.outboundDraft;
            const matchedThread = resolveDraftRecipient(p.state.conversations, sug.recipient);
            const accountId = authState().userId;
            return <View class="items-start w-full">
              <View class="w-full max-w-[356px] rounded-2xl border border-border bg-card p-4 gap-2">
                <Copy size={11} bold class="text-obf-link">拟给「{sug.recipient}」的草稿（不会自动发出）</Copy>
                <View testID={"draft-body-" + message.id}><Copy size={14}>{sug.body}</Copy></View>
                {sug.note ? <Copy size={12} muted>仅自己可见 · {sug.note}</Copy> : null}
                {matchedThread?.peerUserId && accountId ? <View role="button" focusable
                  onPress={() => navigation.push({
                    name: "outbound_preview",
                    draft: { kind: "direct_im", threadId: matchedThread.id, recipient: matchedThread.title, requestedRecipient: sug.recipient, peerUserId: matchedThread.peerUserId!, accountId, initialText: sug.body },
                  })}
                  class="self-start rounded-full bg-primary px-3.5 py-1.5 mt-1">
                  <Copy size={12} bold class="text-primary-foreground">编辑并预览发送 ›</Copy>
                </View> : <Copy size={12} muted>{accountId ? "请用联系人的完整账号核对收件人。" : "登录并关联联系人后可发送。"}</Copy>}
              </View>
            </View>;
          }

          if (message.kind === "live_approval" && message.liveApproval) {
            const appr = message.liveApproval;
            const pending = appr.status === "pending";
            return <View class="items-start w-full">
              <View class="w-full max-w-[356px] rounded-2xl border border-border bg-card p-4 gap-2.5">
                <View class="flex-row items-center justify-between gap-2">
                  <View class={`rounded-full px-2.5 py-0.5 ${pending ? "bg-obf-warning" : "bg-secondary"}`}>
                    <Copy size={10} bold class={pending ? "text-obf-warning-ink" : "text-muted-foreground"}>
                      {pending ? (appr.toolName === "schedule_reminder" ? "待确认提醒" : "一次性设备授权 · 待确认") : appr.status === "approved" ? "已允许" : appr.status === "denied" ? "已拒绝" : "已过期 / 中断"}
                    </Copy>
                  </View>
                  <Copy size={11} muted>{appr.operation}</Copy>
                </View>
                <Copy bold size={15}>{appr.resource}</Copy>
                <Copy size={13}>用途：{appr.purpose}</Copy>
                {appr.argumentsPreview ? <View class="rounded-xl bg-secondary px-3 py-2">
                  <Copy size={12} muted>{appr.argumentsPreview}</Copy>
                </View> : null}
                {appr.reason ? <Copy size={12} class="text-obf-warning-ink">{appr.reason}</Copy> : null}
                {pending ? <View class="flex-row gap-2 pt-1">
                  <View role="button" focusable testID={"live-approve-" + appr.approvalId}
                    onPress={() => { hapticImpact(); void decideLiveApproval(appr.approvalId, "approve"); }}
                    class="flex-1 h-10 items-center justify-center rounded-full bg-primary px-3">
                    <Copy size={13} bold class="text-primary-foreground">允许本次操作</Copy>
                  </View>
                  <View role="button" focusable testID={"live-deny-" + appr.approvalId}
                    onPress={() => { hapticSelection(); void decideLiveApproval(appr.approvalId, "deny"); }}
                    class="flex-1 h-10 items-center justify-center rounded-full border border-border px-3">
                    <Copy size={13} bold>拒绝</Copy>
                  </View>
                </View> : null}
              </View>
            </View>;
          }

          if (message.kind === "genui" && message.genUiCard) {
            return <View class="items-start w-full">
              <GenUICard
                conversationId={conversation().id}
                cardId={message.genUiCard.cardId}
                payloadJson={message.genUiCard.payloadJson}
                fallbackText={message.genUiCard.fallbackText}
              />
            </View>;
          }

          const editable = !direct() && mine && message.kind === "text";
          const liveImQuotable = direct() && !mine && message.kind === "text";
          const hasActions = editable || liveImQuotable;
          const memoSaved = () => p.state.memories.some(m => m.id === "memo-" + message.id);
          const proposal = () => p.state.proposals.find(t => t.id === "proposal-from-" + message.id);
          return <View class={mine ? "items-end gap-1" : "items-start gap-1"}>
            <View role={hasActions ? "button" : undefined} focusable={hasActions}
              testID={hasActions ? "message-actions-" + message.id : undefined}
              onPress={hasActions ? () => toggleMessage(message.id) : undefined}
              onLongPress={hasActions ? () => selectedMessageId.set(message.id) : undefined}
              class={`max-w-[88%] rounded-2xl px-3.5 py-2.5 gap-1.5 ${mine ? "bg-accent" : "bg-secondary"}`}>
              {message.toolNote ? <Copy size={11} bold class="text-obf-link">{message.toolNote}</Copy> : null}
              {message.text ? <Copy class={mine ? "text-accent-foreground" : ""}>{message.text}</Copy>
                : message.streaming && !message.toolNote ? <Copy muted>正在回复…</Copy> : null}
              {message.deliveryStatus === "queued_offline" ? <Copy size={10} class={mine ? "text-accent-foreground" : "text-obf-warning-ink"}>离线发件箱排队中</Copy> : null}
              {message.error ? <Copy size={12} class="text-obf-warning-ink">{message.error}</Copy> : null}
            </View>
            {liveImQuotable && selectedMessageId() === message.id ? <View role="button" focusable
              class="min-h-9 justify-center rounded-full border border-border bg-card px-3"
              onPress={() => {
                const quoted = `帮我私下核对${conversation().title}发来的这条消息（不要回写给对方）：「${message.text}」`;
                selectedMessageId.set(null);
                openChat("primary");
                dispatch({ type: "send_message", conversationId: "primary", authorId: "user", text: quoted, now: Date.now() });
                if (modelConfig().ready) void sendToBifang("primary", quoted);
              }}>
              <Copy size={12} bold class="text-obf-link">引用这条来信，私下问毕方 ›</Copy>
            </View> : null}
            {editable && selectedMessageId() === message.id ? <View class="flex-row gap-2">
              <View role="button" focusable class="h-9 justify-center rounded-full border border-border bg-card px-3"
                onPress={() => memoSaved() ? activeTab.set("此刻") : saveMemo(message)}>
                <Copy size={12} bold>{memoSaved() ? "已留作备忘" : "留作备忘"}</Copy>
              </View>
              <View role="button" focusable disabled={!!proposal()} class="h-9 justify-center rounded-full border border-border bg-card px-3 disabled:opacity-45"
                onPress={() => propose(message)}>
                <Copy size={12} bold>{proposal() ? "已生成提案" : "转为任务提案"}</Copy>
              </View>
            </View> : null}
            {message.kind === "proposal" && linkedProposal ? <ProposalCard state={p.state} proposal={linkedProposal}/> : null}
            {message.kind === "artifact" && message.artifactId ? <View role="button" focusable
              onPress={() => navigation.push({ name: "artifact", id: message.artifactId! })}
              class="w-full max-w-[356px] rounded-2xl border border-border bg-card overflow-hidden active:opacity-85">
              <Image src={ART.coverBrief} style={{ width: "100%", height: 92, objectFit: "cover" }}/>
              <View class="p-3.5 gap-0.5">
                <Copy size={11} bold class="text-obf-link">毕方已交付</Copy>
                <Copy bold size={15}>{p.state.artifacts.find(item => item.id === message.artifactId)?.title ?? "查看交付物"}</Copy>
                <Copy size={12} muted>点此阅读 ›</Copy>
              </View>
            </View> : null}
          </View>;
        })}

        {recoveryItems().map(item =>
          <View class="rounded-2xl border border-border bg-obf-warning p-3.5 gap-2">
            <Copy size={12} bold class="text-obf-warning-ink">
              发现上次中断的回合（{item.reconciliationRequired ? `待对账：${item.reconciliationToolName ?? "远端操作"}` : `${item.awaitingApproval} 项待重新确认`}）
            </Copy>
            {item.reconciliationRequired && item.reconciliationJournalStatus === "unknown" ? <View class="flex-row gap-2">
              <View role="button" focusable onPress={() => void recoverInterruptedTurn(item, "mark_succeeded")}
                class="flex-1 h-9 items-center justify-center rounded-full bg-primary px-3">
                <Copy size={12} bold class="text-primary-foreground">电脑已收到 · 继续</Copy>
              </View>
              <View role="button" focusable onPress={() => void recoverInterruptedTurn(item, "mark_failed")}
                class="flex-1 h-9 items-center justify-center rounded-full bg-card px-3">
                <Copy size={12} bold>按未完成结账</Copy>
              </View>
            </View> : <View role="button" focusable onPress={() => void recoverInterruptedTurn(item)}
              class="h-9 items-center justify-center rounded-full bg-primary px-3">
              <Copy size={12} bold class="text-primary-foreground">安全恢复（不重复写操作）</Copy>
            </View>}
          </View>)}

        {runtimeNotice() ? <View class="rounded-2xl bg-obf-warning px-3.5 py-2.5 flex-row items-center justify-between gap-2">
          <Copy size={12} class="text-obf-warning-ink flex-1">{runtimeNotice()}</Copy>
          <View role="button" focusable onPress={() => runtimeNotice.set(null)}>
            <Copy size={12} bold class="text-obf-warning-ink">关闭</Copy>
          </View>
        </View> : null}
      </View>
    </Scroll>

    <View class="absolute left-0 right-0 px-4 py-1.5" style={{ bottom: bottomControls(), pointerEvents: "box-none" }}
      onLayout={e => composerHeight.set(e.bounds.size.height)}>
      <View class="h-12 flex-row items-center rounded-[24px] border border-border bg-background px-0.5"
        style={{ glassEffect: "regular", overflow: "hidden" }}>
        {!direct() ? <Button accessibilityLabel="发起委托任务"
          onPress={() => { Keyboard.dismiss(); navigation.push({ name: "new_task", conversationId: conversation().id }); }}
          class="h-11 w-11 items-center justify-center rounded-full active:bg-secondary">
          <ControlIcon name="plus"/>
        </Button> : <View class="w-4"/>}
        <Input testID="chat-message-input" value={draft()} onChange={({ value }) => editDraft(value)}
          returnKeyType="send" onSubmit={() => { if (!isStreamingHere()) send(); }}
          accessibilityLabel={direct() ? "发给" + conversation().title : "发消息给毕方"}
          placeholder="发消息" class="min-w-0 flex-1 h-11 text-foreground" style={{ fontSize: 16 }}/>
        {isStreamingHere() || draft().trim() ? <Button
          accessibilityLabel={isStreamingHere() ? "停止生成" : direct() ? "发给" + conversation().title : "发给毕方"}
          onPress={() => { if (isStreamingHere()) void cancelBifangTurn(); else send(); }}
          class="w-11 h-11 items-center justify-center active:opacity-60">
          <View class="w-8 h-8 rounded-full bg-primary items-center justify-center">
            <ControlIcon name={isStreamingHere() ? "stop" : "send"} size={20} inverted/>
          </View>
        </Button> : <View class="w-4"/>}
      </View>
    </View>
  </View>;
}

// ── Tab 2: 此刻（X-style underline segmented feed: 待处理 / 设备 / 交付） ───────

type NowSegment = "待处理" | "设备" | "交付";
const NOW_SEGMENTS: readonly NowSegment[] = ["待处理", "设备", "交付"];

function NowTab(p: { state: State }) {
  const segment = signal<NowSegment>("待处理");
  const refreshing = signal(false);

  const activeTasks = () => p.state.tasks
    .filter(task => !["completed", "cancelled"].includes(task.status))
    .slice()
    .sort((a, b) => TASK_PRIORITY[a.status] - TASK_PRIORITY[b.status] || b.updatedAt - a.updatedAt);
  const memos = () => p.state.memories.filter(item => item.scope === "备忘");
  const artifacts = () => p.state.artifacts.slice().sort((a, b) => b.createdAt - a.createdAt);

  async function refreshDevices() {
    if (refreshing()) return;
    refreshing.set(true);
    try {
      await refreshAccountDevices();
    } catch {
      // The shared status presents the retry action in this tab.
    } finally {
      refreshing.set(false);
    }
  }

  return <View class="flex-1 bg-background">
    <View class="bg-background">
      <View class="px-4 pt-3 pb-2 flex-row items-center justify-between">
        <Copy bold size={22}>此刻</Copy>
        {segment() === "设备" && authState().signedIn ? <View role="button" focusable disabled={refreshing()}
          onPress={() => void refreshDevices()} class="rounded-full bg-secondary px-3 py-1.5 disabled:opacity-45">
          <Copy size={12} bold>{refreshing() ? "刷新中…" : "刷新"}</Copy>
        </View> : null}
      </View>
      <View class="mx-4 mb-2 flex-row rounded-xl bg-secondary p-1">
        {NOW_SEGMENTS.map(seg => {
          const active = () => segment() === seg;
          return <View role="tab" focusable accessibilityState={{ selected: active() }}
            onPress={() => { hapticSelection(); segment.set(seg); }}
            class={`min-h-9 flex-1 items-center justify-center rounded-lg ${active() ? "bg-card" : ""}`}>
            <Copy size={14} bold={active()} muted={!active()}>{seg}</Copy>
          </View>;
        })}
      </View>
    </View>

    <Scroll class="flex-1" contentClass={isAvailable ? "pb-24" : "pb-10"}>
      {segment() === "待处理" ? <View>
        {activeTasks().length ? <View class="p-4 gap-3 border-b border-border">
          <Copy size={13} bold muted>进行中的委托</Copy>
          {activeTasks().map(task =>
            <TaskCard state={p.state} task={task} onPress={() => navigation.push({ name: "task", id: task.id })}/>
          )}
        </View> : null}

        {!memos().length && !activeTasks().length ? <View class="px-6 py-20 items-center gap-1.5">
          <Copy bold size={16}>暂时没有待处理的事</Copy>
          <Copy size={13} muted class="text-center">需要确认的电脑操作、进行中的任务和备忘会出现在这里。</Copy>
        </View> : memos().length ? <View class="pt-4">
          <View class="px-4 pb-2 flex-row items-center justify-between">
            <Copy size={13} bold muted>我的备忘</Copy>
            <Copy size={12} muted>{memos().length} 条</Copy>
          </View>
          {memos().map(note =>
            <View class="px-4 py-3.5 border-t border-border flex-row items-start justify-between gap-3">
              <View class="min-w-0 flex-1 gap-0.5">
                <Copy size={14}>{note.text}</Copy>
                <Copy size={12} muted>{note.source}</Copy>
              </View>
              <View role="button" focusable onPress={() => dispatch({ type: "forget_memory", memoryId: note.id })}
                class="min-h-9 justify-center px-2">
                <Copy size={12} class="text-obf-link">删除</Copy>
              </View>
            </View>)}
        </View> : null}
      </View> : null}

      {segment() === "设备" ? <View>
        {authState().signedIn && p.state.devices.length > 0 && deviceListStatus() === "failed"
          ? <View class="px-4 py-2"><Copy size={13} muted>刷新失败，以下是上次同步的电脑。</Copy></View> : null}
        {(!authState().signedIn || authState().requiresDeviceAuthorization) ? <View class="px-6 py-20 items-center gap-3">
          <Copy bold size={16}>{authState().requiresDeviceAuthorization ? "重新授权以查看电脑" : "连接你的电脑"}</Copy>
          <Copy size={13} muted class="text-center">在电脑上登录同一账号，就能在这里查看工作进展。</Copy>
          <View role="button" focusable onPress={() => navigation.push({ name: "settings_account" })}
            class="h-11 items-center justify-center rounded-[14px] bg-primary px-6 mt-1 active:opacity-85">
            <Copy size={14} bold class="text-primary-foreground">{authState().requiresDeviceAuthorization ? "前往账号与电脑" : "登录账号"}</Copy>
          </View>
        </View> : !p.state.devices.length ? <View class="px-6 py-20 items-center gap-1.5">
          <Copy bold size={16}>{deviceListStatus() === "failed" ? "暂时无法读取电脑列表" : deviceListStatus() === "loading" ? "正在查找电脑…" : "还没有关联的电脑"}</Copy>
          {deviceListStatus() !== "loading" ? <Copy size={13} muted class="text-center">{deviceListStatus() === "failed" ? "请点右上角刷新，再试一次。" : "在桌面端或 CLI 登录同一账号后，点刷新查看。"}</Copy> : null}
        </View> : <View>
          {p.state.devices.map(dev => {
            return <View class="border-b border-border">
              <View class="px-4 py-3.5 flex-row items-center justify-between gap-2">
                <View class="min-w-0 flex-1 gap-0.5">
                  <Copy bold size={15}>{dev.name}</Copy>
                  <Copy size={12} muted>{dev.platform} · {dev.summary}</Copy>
                </View>
                <View class={`rounded-full px-2.5 py-1 ${dev.online ? "bg-accent" : "bg-secondary"}`}>
                  <Copy size={11} bold class={dev.online ? "text-accent-foreground" : "text-muted-foreground"}>
                    {dev.presenceUnknown ? "状态待确认" : dev.online ? "● 在线" : "○ 离线"}
                  </Copy>
                </View>
              </View>
              {dev.online && dev.awarenessEnabled !== false ? <DeviceSessions deviceId={dev.id}/> : null}
            </View>;
          })}
        </View>}
      </View> : null}

      {segment() === "交付" ? <View>
        {!artifacts().length && !p.state.spaces.length ? <View class="px-6 py-16 items-center gap-1.5 border-b border-border">
          <Copy bold size={16}>还没有交付结果</Copy>
          <Copy size={13} muted class="text-center">任务完成后整理的简报与清单会保存在这里。</Copy>
        </View> : <View>
          {artifacts().map(artifact =>
            <View role="button" focusable onPress={() => navigation.push({ name: "artifact", id: artifact.id })}
              class="px-4 py-3.5 border-b border-border flex-row items-center justify-between gap-3 active:bg-secondary">
              <View class="min-w-0 flex-1 gap-0.5">
                <Copy size={11} bold class="text-obf-link">交付物 · 修订版 {artifact.revision}</Copy>
                <Copy bold size={15}>{artifact.title}</Copy>
                <Copy size={12} muted>来自「{conversationById(p.state, artifact.conversationId)?.title ?? "毕方"}」</Copy>
              </View>
              <Copy size={15} muted>›</Copy>
            </View>)}
        </View>}

        <LocalReminders/>
      </View> : null}
    </Scroll>
  </View>;
}

// ── Tab 3: 我的（X-style Profile & Clean Grouped Settings Navigation） ────────

function MeRow(p: { testID?: string; title: string; subtitle: string; value?: string; onPress: () => void }) {
  return <View role="button" focusable testID={p.testID} onPress={() => { hapticSelection(); p.onPress(); }}
    class="min-h-14 bg-secondary px-4 py-2.5 flex-row items-center justify-between gap-3 active:bg-secondary">
    <View class="min-w-0 flex-1 gap-0.5">
      <Copy bold size={15}>{p.title}</Copy>
      <Copy size={12} muted>{p.subtitle}</Copy>
    </View>
    <View class="flex-row items-center gap-1.5">
      {p.value ? <Copy size={13} muted>{p.value}</Copy> : null}
      <Copy size={16} muted>›</Copy>
    </View>
  </View>;
}

function MeTab(p: { state: State }) {
  const auth = () => authState();
  const cfg = () => modelConfig();
  const coat = () => BIFANG_COLORS.find(c => c.key === bifangColor()) ?? BIFANG_COLORS[0];
  const onlineCount = () => p.state.devices.filter(d => d.online).length;

  return <View class="flex-1 bg-background">
    <View class="px-4 pt-3 pb-2">
      <Copy bold size={22}>我的</Copy>
    </View>
    <Scroll class="flex-1" contentClass={isAvailable ? "pb-24" : "pb-10"}>
      <View class="px-4 py-5 border-b border-border flex-row items-center justify-between gap-3">
        <View class="flex-row items-center gap-3 min-w-0 flex-1">
          <BifangAvatar size={50} mood={auth().signedIn ? "idle" : "sleeping"}/>
          <View class="min-w-0 flex-1 gap-0.5">
            <Copy bold size={17}>{auth().signedIn ? (auth().login ?? "OpenBitFun 用户") : "未登录"}</Copy>
            <Copy size={13} muted>
              {auth().signedIn
                ? "已登录"
                : "登录后可同步电脑与消息"}
            </Copy>
          </View>
        </View>
        {!auth().signedIn ? <View role="button" focusable testID="me-open-login"
          onPress={() => { hapticSelection(); returnToWelcomeLogin(); }}
          class="h-9 items-center justify-center rounded-xl bg-primary px-4 active:opacity-85">
          <Copy size={13} bold class="text-primary-foreground">登录</Copy>
        </View> : null}
      </View>

      <View class="mx-4 mt-3 gap-px rounded-2xl overflow-hidden">
      <MeRow
        testID="me-row-account"
        title="账号与电脑"
        subtitle={auth().requiresDeviceAuthorization ? "重新授权以查看电脑" : auth().signedIn && deviceListStatus() !== "ready" ? "查看账号下的电脑" : auth().signedIn ? `${onlineCount()} 台电脑在线` : "登录账号并管理已连接电脑"}
        value={auth().signedIn ? "已登录" : "未登录"}
        onPress={() => navigation.push({ name: "settings_account" })}
      />
      <MeRow
        testID="me-row-model"
        title="模型"
        subtitle={cfg().ready ? (cfg().mode === "managed" ? (cfg().managedModel || "官方托管") : cfg().model) : "选择对话使用的模型"}
        value={cfg().ready ? "已就绪" : "未配置"}
        onPress={() => navigation.push({ name: "settings_model" })}
      />
      <MeRow
        testID="me-row-memory"
        title="记忆"
        subtitle="毕方记住的偏好与备忘"
        value={`${p.state.memories.length} 条`}
        onPress={() => navigation.push({ name: "settings_memory" })}
      />
      <MeRow
        testID="me-row-wardrobe"
        title="外观"
        subtitle={`${coat().name} · ${bifangFinish() === "plush" ? "3D 毛绒" : "3D 光滑"}`}
        onPress={() => navigation.push({ name: "settings_wardrobe" })}
      />
      <MeRow
        testID="me-row-notifications"
        title="通知与数据"
        subtitle={notificationPrefs().quietHoursEnabled ? "夜间免打扰已开启" : "提醒方式与本地缓存"}
        onPress={() => navigation.push({ name: "settings_notifications" })}
      />
      </View>
    </Scroll>
  </View>;
}

// ── Root 3-Tab Shell ─────────────────────────────────────────────────────────

export function Home() {
  const state = () => appState();
  const drawer = signal(false);
  const drafts = signal<Record<string, string>>({});
  const current = () => conversationById(state(), activeConversationId());
  const peer = () => tab() === "对话" && current()?.kind === "direct";
  const title = () => tab() === "对话" && current()?.kind !== "primary" ? current()?.title : "毕方";
  const unread = () => state().conversations.some(c => c.kind === "direct" && c.unreadCount > 0);
  function openDrawer() {
    Keyboard.dismiss();
    hapticSelection();
    drawer.set(true);
  }
  const tab = () => activeTab();
  const selectedIndex = () => TABS.indexOf(tab());
  const attention = () => attentionCount(state());

  const tabOffset = createAnimatedValue(0);
  let previousTab = selectedIndex();
  effect(() => {
    const next = selectedIndex();
    if (next !== previousTab && !reduceMotion()) {
      tabOffset.set(next > previousTab ? 14 : -14);
      void tabOffset.timing(0, { duration: 190, easing: "easeOut" });
    } else {
      tabOffset.set(0);
    }
    previousTab = next;
  });

  function switchTab(next: Tab) {
    if (next === tab()) return;
    hapticSelection();
    activeTab.set(next);
  }

  const drawerWidth = () => Math.min(360, Math.round(windowSize().width * 0.79));
  const headerHeight = signal(88);
  const tabBarHeight = signal(80);
  return <View class={isAvailable ? "flex-1 bg-muted" : "flex-1 bg-muted pb-[env(safe-area-inset-bottom)]"}>
    <View class="flex-1 bg-background overflow-hidden" style={{
      transform: drawer() ? `translateX(${drawerWidth()}px)` : "translateX(0px)",
      borderRadius: drawer() ? 28 : 0, transitionProperty: "transform, border-radius",
      transitionDuration: reduceMotion() ? 0 : 240, transitionTimingFunction: "ease-out",
    }}>
    <View class="flex-1" style={{ transform: [{ translateX: tabOffset }],
      paddingTop: tab() === "对话" ? 0 : safeArea().top + headerHeight(),
      paddingBottom: tab() === "对话" || keyboardFrame().height ? 0 : tabBarHeight(),
    }}>
      {tab() === "对话" ? <ChatTab headerHeight={headerHeight()} tabBarHeight={tabBarHeight()} state={state()} drafts={drafts()} setDraft={(id, value) => drafts.set({ ...drafts(), [id]: value })}/> : null}
      {tab() === "此刻" ? <NowTab state={state()}/> : null}
      {tab() === "我的" ? <MeTab state={state()}/> : null}
    </View>
    <View class="absolute left-0 right-0" style={{ top: safeArea().top, pointerEvents: "box-none" }}
      onLayout={e => headerHeight.set(e.bounds.size.height)}>
      <View class="px-4 flex-row items-start" style={{ pointerEvents: "box-none" }}>
        <Button testID="open-conversations" accessibilityLabel={unread() ? "会话，有未读消息" : "打开会话列表"}
          onPress={openDrawer} expanded={drawer()} hasPopup
          class="w-11 h-11 rounded-full bg-background items-center justify-center gap-1.5 active:opacity-60"
          style={{ glassEffect: "regular" }}>
          <View class="w-5 h-[2px] rounded-full bg-foreground"/>
          <View class="w-5 h-[2px] rounded-full bg-foreground"/>
          {unread() ? <View class="absolute top-1 right-1 h-2 w-2 rounded-full bg-obf-brand-dot"/> : null}
        </Button>
        <View class="flex-1 items-center min-w-0 pb-1" style={{ pointerEvents: "box-none" }}>
          {peer() ? <View class="w-11 h-11 rounded-full bg-secondary items-center justify-center"><Copy bold>{current()?.title.slice(0, 1)}</Copy></View>
            : <HeaderCompanion running={Boolean(activeTurnId())} visible={!drawer() && navigation.routes().length === 1}/>}
          <View class="rounded-lg bg-background px-1.5"><Copy size={13} bold lines={1}>{title()}</Copy></View>
        </View>
        <View class="w-11"/>
      </View>
    </View>
    {keyboardFrame().height > 0 ? null : <View class="absolute bottom-0 left-0 right-0"
      style={{ pointerEvents: "box-none" }} onLayout={e => tabBarHeight.set(e.bounds.size.height)}>
      {isAvailable ? <TabBar
      testID="main-tab-bar"
      selectedIndex={selectedIndex()}
      items={[
        { title: "对话", icon: "message.fill", badge: null },
        { title: "此刻", icon: "sparkles", badge: attention() > 0 ? String(attention()) : null },
        { title: "我的", icon: "person.crop.circle", badge: null }
      ]}
      onChange={({ index }) => switchTab(TABS[index] ?? "对话")}
    /> : <View role="tablist" class="flex-row border-t border-border bg-background px-2">
      {TABS.map(item =>
        <View role="tab" focusable testID={"tab-" + item} accessibilityState={{ selected: tab() === item }}
          onPress={() => switchTab(item)}
          class="min-h-14 flex-1 items-center justify-center gap-1">
          <Copy size={16} bold={tab() === item}>{item === "对话" ? "◉" : item === "此刻" ? "✦" : "○"}</Copy>
          <Copy size={12} bold={tab() === item} muted={tab() !== item}>{item}</Copy>
        </View>)}
    </View>}
    </View>}
    </View>
    <Sheet open={drawer()} side="left" accessibilityLabel="会话" onOpenChange={e => drawer.set(e.open)}
      popupClass="bg-muted" popupStyle={{ width: drawerWidth() }}
      backdropStyle={{ backgroundColor: "transparent" }}>
      <TopicsScreen close={() => drawer.set(false)}/>
    </Sheet>
  </View>;
}
