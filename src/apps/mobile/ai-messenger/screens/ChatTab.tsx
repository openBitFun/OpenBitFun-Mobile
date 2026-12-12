import { effect, Image, Keyboard, keyboardFrame, safeArea, Scroll, signal, View } from "nsh";
import { Button } from "nsh/base";
import { activeConversationId, activeTab, activeTurnConversationId, activeTurnId, authState, cancelBifangTurn, decideLiveApproval, dispatch, hapticImpact, hapticSelection, markLiveImRead, modelConfig, recoverInterruptedTurn, recoveryItems, runtimeNotice, sendDirectImMessage, sendToBifang } from "../store";
import { navigation, openChat } from "../navigation";
import { resolveDraftRecipient, latestMessages, proposalById, taskById } from "../domain/model";
import { companionPresence } from "../domain/attention";
import { ART } from "../assets";
import { ControlIcon, Copy, MessageComposer } from "../ui";
import { ProposalCard } from "../components/ProposalCard";
import { TaskCard } from "../components/TaskCard";
import { GenUICard } from "../components/GenUICard";
import type { Message, State } from "../domain/types";

export function ChatTab(p: { headerHeight: number; tabBarHeight: number; state: State; drafts: Record<string, string>; setDraft: (id: string, value: string) => void }) {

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
      <MessageComposer inputID="chat-message-input" value={draft()} recipient={direct() ? conversation().title : "毕方"}
        onChange={editDraft} onSend={send} onStop={isStreamingHere() ? () => void cancelBifangTurn() : undefined}
        leadingAction={!direct() ? <Button testID="chat-new-task" accessibilityLabel="发起委托任务"
          onPress={() => { Keyboard.dismiss(); navigation.push({ name: "new_task", conversationId: conversation().id }); }}
          class="h-11 w-11 items-center justify-center rounded-full active:bg-secondary">
          <ControlIcon name="plus"/>
        </Button> : null}/>
    </View>
  </View>;
}
