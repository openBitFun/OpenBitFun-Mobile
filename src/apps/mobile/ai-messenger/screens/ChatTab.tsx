import { VoiceComposer } from "../ui/VoiceComposer";
import { HostCard } from "../components/HostCard";
import { chatRows, type ChatRow } from "../domain/hostChat";
import { hostSession } from "../runtime/host";
import { BifangGreeting } from "../components/BifangCompanion";
import { ServiceIcon } from "../components/ServiceIcon";
import { recoveryApproval } from "../domain/recovery";
import { RecoveryCard } from "../components/RecoveryCard";
import { RichText } from "../components/RichText";
import { Clipboard, computed, effect, Image, Keyboard, keyboardFrame, lifecycle, List, openUrl, Picker, platform, safeArea, signal, untracked, View, type ListRef, type ScrollEvent } from "nsh";
import { AlertDialog, Button } from "nsh/base";
import { discussions, prepareDiscussion, clearDiscussion, previewEdits, activeConversationId, activeTab, activeTurnFor, addChatAttachment, attachmentsFor, authState, cancelBifangTurn, chatDrafts, chatReadingPositions, changeMemory, clearChatAttachments, imagePreviews, memoryWrites, dispatch, hapticSelection, markLiveImRead, usesHost, chatReady, recoveryItems, removeChatAttachment, removeChatReadingPosition, runtimeNotice, saveChatReadingPosition, directSendState, cancelVoiceInput, speechSource, speechState, startVoiceInput, stopVoiceInput, submitDirectDraft, sendToBifang, voiceDraft } from "../store";
import { arrayBufferToBase64, extractPublicHttpUrl, formatBytes, isReadableTextFile, MAX_ATTACHMENT_FILE_BYTES, MAX_IMAGE_ATTACHMENTS, MAX_IMAGE_FILE_BYTES } from "../domain/attachments";
import { navigation, openChat } from "../navigation";
import { resolveDraftRecipient, latestMessages, proposalById, taskById } from "../domain/model";
import { pluginAuthRequired, pluginIntent, serviceState } from "../domain/plugins";
import { ApprovalCard } from "../components/ApprovalCard";
import { DeliveryPreview } from "../components/DeliveryPreview";
import { Action, androidGlass, ControlIcon, Copy, EdgeFade, hasAndroidGlass, MessageComposer } from "../ui";
import { ProposalCard } from "../components/ProposalCard";
import { TaskCard } from "../components/TaskCard";
import { GenUICard, GenUIStreamingCard } from "../components/GenUICard";
import { MiniAppMessageCard } from "../components/MiniAppMessageCard";
import type { Message, State } from "../domain/types";

const STARTER_PROMPTS = [
  { label: "看看电脑上最近的工作", prompt: "帮我看看电脑上最近正在进行的工作，列出值得先处理的。" },
  { label: "整理今天要做的决定", prompt: "帮我梳理今天最需要做决定的几件事，按优先级列出来。" },
  { label: "30 分钟后提醒我", prompt: "30 分钟后提醒我复核今天的进度。" },
] as const;

export function ChatTab(p: { embedded?: boolean; clock: number; headerHeight: number; tabBarHeight: number; state: State }) {

  const selectedMessageId = signal<string | null>(null);
  const menuThread = signal(activeConversationId());
  const attachMenuOpen = signal(false);
  const attachNotice = signal<string | null>(null);
  const expandedCitations = signal<Record<string, boolean>>({});
  const composerHeight = signal(68);
  const topInset = () => p.embedded ? 0 : safeArea().top + p.headerHeight;
  const bottomInset = () => keyboardFrame().height || p.tabBarHeight;
  let jumpToLatest = () => {};
  let dragVersion = 0;

  const conversation = () => p.state.conversations.find(c => c.id === activeConversationId()) ?? p.state.conversations[0];
  const direct = () => conversation().kind === "direct";
  const threadId = computed(() => conversation().id);
  const remote = () => usesHost(threadId());
  const ready = () => chatReady(threadId());
  const interruptions = computed(() => remote() ? [] : recoveryItems().filter(item => item.conversationId === threadId() && !direct()));
  const messages = computed((): ChatRow[] => {
    if (remote()) return chatRows(hostSession.items());
    const history = latestMessages(p.state, threadId());
    if (!interruptions().length) return history;
    // The footer owns the matching receipt while it is unresolved. Keep all other history intact.
    const approvals = interruptions().map(item => recoveryApproval(p.state, item));
    return history.filter(message => {
      if (message.liveApproval && approvals.includes(message.liveApproval)) return false;
      if (message.kind !== "text" || message.authorId !== "bifang" || message.text || !message.error) return true;
      return !interruptions().some(item => item.turnId === message.turnId);
    });
  });
  const draft = () => chatDrafts()[conversation().id] ?? "";
  const stagedAttachments = () => attachmentsFor(conversation().id);
  const blockedDraft = signal<string | null>(null);
  const showSetup = () => !direct() && !ready() && blockedDraft() === conversation().id && (!!draft().trim() || stagedAttachments().length > 0);

  const isStreamingHere = () => activeTurnFor(conversation().id) !== null;

  effect(() => {
    const id = activeConversationId();
    if (menuThread() !== id) {
      menuThread.set(id);
      selectedMessageId.set(null);
      attachMenuOpen.set(false);
      attachNotice.set(null);
      if (speechState().active && speechState().conversationId !== id) stopVoiceInput();
    }
  });

  effect(() => {
    const thread = conversation();
    if (!thread.unreadCount || lifecycle() !== "active" || navigation.routes().length !== 1) return;
    // A snapshot can arrive before its history. Don't acknowledge an unseen message
    // if the pull is slow or fails while this chat is open.
    if (thread.isLiveIm && thread.lastServerSeq &&
        !messages().some(message => message.serverSeq === thread.lastServerSeq)) return;
    dispatch({ type: "mark_read", conversationId: thread.id });
    if (authState().signedIn && thread.isLiveIm && thread.lastServerSeq) {
      markLiveImRead(thread.id, thread.lastServerSeq);
    }
  });

  function toggleMessage(id: string) {
    hapticSelection();
    selectedMessageId.set(selectedMessageId() === id ? null : id);
  }

  async function saveMemo(message: Message) {
    if (message.conversationId !== conversation().id || direct() || message.authorId !== "user") return;
    const saved = await changeMemory({
      type: "add_memory",
      conversationId: message.conversationId,
      id: "memo-" + message.id,
      scope: "备忘",
      text: message.text,
      source: conversation().title + " · 备忘",
    });
    if (saved && selectedMessageId() === message.id) selectedMessageId.set(null);
  }

  function saveMessageDraft(message: Message) {
    if (message.conversationId !== threadId() || direct() || message.authorId !== "user") return;
    dispatch({ type: "save_message_draft", conversationId: message.conversationId, messageId: message.id, now: Date.now() });
    selectedMessageId.set(null);
    hapticSelection();
  }

  function editDraft(value: string) {
    chatDrafts.set({ ...chatDrafts(), [conversation().id]: value });
    if (!value.trim()) {
      blockedDraft.set(null);
      clearDiscussion(conversation().id);
    }
  }

  function findSourceUserMessage(message: Message): Message | undefined {
    if (message.sourceMessageId) {
      const linked = (remote() ? messages() : p.state.messages).find(item =>
        item.id === message.sourceMessageId && item.conversationId === message.conversationId && item.authorId === "user" && item.kind === "text");
      if (linked && linked.text.trim()) return linked;
    }
    const history = messages();
    const index = history.findIndex(item => item.id === message.id);
    for (let i = index - 1; i >= 0; i--) {
      const candidate = history[i];
      if (candidate.authorId === "user" && candidate.kind === "text" && candidate.text.trim()) return candidate;
    }
    return undefined;
  }

  async function pickImage(id: string) {
    attachNotice.set(null);
    const currentImages = attachmentsFor(id).filter(item => item.kind === "image").length;
    if (currentImages >= MAX_IMAGE_ATTACHMENTS) {
      attachNotice.set(`每次最多附带 ${MAX_IMAGE_ATTACHMENTS} 张图片。`);
      return;
    }
    try {
      const picked = await Picker.pickImages({ multiple: false, maxDimension: 1280, quality: 0.78, format: "compatible" });
      if (!picked.length || threadId() !== id) return;
      const item = picked[0];
      if (item.file.size > MAX_IMAGE_FILE_BYTES) {
        attachNotice.set("图片压缩后仍超过 2 MB，请换一张再试。");
        return;
      }
      const rawMime = (item.file.type || "").toLowerCase();
      const mimeType = rawMime === "image/png" || rawMime === "image/webp" || rawMime === "image/gif"
        ? rawMime : "image/jpeg";
      const dataBase64 = arrayBufferToBase64(await item.file.arrayBuffer());
      if (threadId() !== id) return;
      const dims = item.size?.width && item.size?.height ? `${item.size.width}×${item.size.height}` : "";
      const sizeText = formatBytes(item.file.size);
      const preview = [dims, sizeText].filter(Boolean).join(" · ");
      const localUri = `data:${mimeType};base64,${dataBase64}`;
      addChatAttachment(id, {
        id: "img-" + Date.now(),
        kind: "image",
        name: item.file.name || "图片.jpg",
        size: item.file.size,
        preview: preview || undefined,
        mimeType,
        dataBase64,
        localUri,
      });
      attachMenuOpen.set(false);
      hapticSelection();
    } catch {
      attachNotice.set("未能打开相册，请稍后重试。");
    }
  }

  async function pickDocument(id: string) {
    attachNotice.set(null);
    try {
      const picked = await Picker.pickFiles({ multiple: false, maxSize: MAX_ATTACHMENT_FILE_BYTES });
      if (!picked.length || threadId() !== id) return;
      const item = picked[0];
      if (item.status === "tooLarge" || !item.file) {
        attachNotice.set(`「${item.name}」超过 256 KB，暂不支持直接作为文本附件。`);
        return;
      }
      if (!isReadableTextFile(item.name, item.type)) {
        attachNotice.set(`「${item.name}」暂不支持直接解析正文，目前支持文本、Markdown、代码、JSON 和 CSV。`);
        return;
      }
      const content = await item.file.text();
      if (threadId() !== id) return;
      addChatAttachment(id, {
        id: "att-" + Date.now(),
        kind: "file",
        name: item.name,
        size: item.size,
        preview: formatBytes(item.size),
        content,
      });
      attachMenuOpen.set(false);
      hapticSelection();
    } catch {
      attachNotice.set("未能打开文件选择器，请稍后重试。");
    }
  }

  async function pasteLinkFromClipboard(id: string) {
    attachNotice.set(null);
    try {
      const raw = await Clipboard.readText();
      if (threadId() !== id) return;
      const url = extractPublicHttpUrl(raw);
      if (!url) {
        attachNotice.set("剪贴板里没有可用的 http/https 网页链接。");
        return;
      }
      const host = url.replace(/^https?:\/\//i, "").split("/")[0] || url;
      addChatAttachment(id, {
        id: "link-" + Date.now(),
        kind: "link",
        name: host,
        preview: url,
        content: url,
      });
      attachMenuOpen.set(false);
      hapticSelection();
    } catch {
      attachNotice.set("未能读取剪贴板，请直接粘贴链接到输入框。");
    }
  }

  async function send() {
    const text = draft().trim();
    const id = conversation().id;
    const staged = direct() ? [] : attachmentsFor(id);
    if (!text && !staged.length) return;
    if (remote() && (staged.length || text.length > 16000)) {
      attachNotice.set("远端对话支持最多 16000 个字符，暂不支持附件。");
      return;
    }
    if (remote() && !ready()) {
      navigation.push({ name: "settings_plugins", setupHost: true });
      return;
    }
    if (!direct() && !ready()) {
      jumpToLatest();
      blockedDraft.set(id);
      return;
    }
    jumpToLatest();
    selectedMessageId.set(null);
    attachMenuOpen.set(false);
    attachNotice.set(null);

    if (direct()) {
      if (directSendState()[id] === "unknown") {
        const account = authState().userId;
        const peer = conversation().peerUserId;
        const result = await AlertDialog.show({
          title: "确认发送这条消息？", description: "上一次发送的消息可能已发出，请先核对会话。",
          actions: [{ id: "cancel", label: "取消", role: "cancel" }, { id: "send", label: "确认发送" }],
        });
        if (result.action !== "send" || threadId() !== id || draft().trim() !== text ||
            account !== authState().userId || peer !== conversation().peerUserId || directSendState()[id] !== "unknown") return;
      }
      void submitDirectDraft(id);
      return;
    }

    const discussionOnly = !!discussions()[id];
    editDraft("");
    clearChatAttachments(id);
    const drag = dragVersion;
    await sendToBifang(id, text, discussionOnly, staged);
    if (usesHost(id)) requestAnimationFrame(() => requestAnimationFrame(() => {
      if (drag === dragVersion && id === threadId() && usesHost(id)) jumpToLatest();
    }));
  }

  function replyRecovery(message: Message) {
    const uncertain = message.replyFailure === "unknown";
    const source = message.replyFailure === "start" ? message : p.state.messages.find(item =>
      item.id === message.sourceMessageId && item.conversationId === message.conversationId && item.authorId === "user");
    const prompt = remote() ? (message as ChatRow).hostItem?.turn?.message : source?.text;
    const included = () => draft() === prompt || draft().endsWith("\n\n" + prompt);
    return <View class="w-full max-w-[356px] rounded-[14px] bg-card px-4 py-3 gap-1.5">
      <View class="flex-row items-center gap-2">
        <ControlIcon name="alert" size={16} tone="warning"/>
        <Copy size={14} bold>{uncertain ? "操作结果待核对" : message.replyFailure === "start"
          ? "未能确认发送状态" : message.text ? "回复中断" : "暂时没有收到回复"}</Copy>
      </View>
      <Copy size={13} muted lines={3}>{uncertain
        ? "请先核对操作是否已完成，避免重复执行。"
        : "请检查网络和模型设置" + (message.requestModel ? " · " + message.requestModel : "")}</Copy>
      {!uncertain ? <View class="flex-row flex-wrap gap-3 pt-0.5">
        {prompt ? <Button testID="reply-edit" disabled={included()} class="min-h-11 justify-center active:opacity-60"
          onPress={() => {
            if (included() || message.conversationId !== threadId()) return;
            hapticSelection();
            if (source?.discussionOnly) prepareDiscussion(message.conversationId, prompt);
            else editDraft(draft() ? draft() + "\n\n" + prompt : prompt);
          }}>
          <Copy size={14} bold muted={included()} class={included() ? "" : "text-obf-link"}>
            {included() ? "已放入草稿" : draft() ? "追加到草稿" : "重新编辑"}
          </Copy>
        </Button> : null}
        <Button testID="reply-model-settings" onPress={() => {
          Keyboard.dismiss();
          navigation.push(remote() ? { name: "settings_plugins" } : { name: "settings_model" });
        }} class="min-h-11 justify-center active:opacity-60">
          <Copy size={14} bold class="text-obf-link">模型设置</Copy>
        </Button>
      </View> : null}
    </View>;
  }

  function renderMessage(message: ChatRow) {
    const item = message.hostItem;
    if (item?.job || item?.digest || item?.update) return <HostCard item={item}/>;
    if (message.streaming && item?.turn && hostSession.latest()?.chat?.concurrent) {
      const turn = item.turn;
      return <View class="flex-row gap-4 items-center px-1">
        <Copy size={14} muted>{turn.status === "queued" ? "等待回复" : "正在回复"}</Copy>
        <Button testID={"host-stop-" + turn.id} accessibilityLabel={"停止回复 " + turn.message.slice(0, 24)}
          class="min-h-11 justify-center" onPress={() => void hostSession.cancel(turn.id)}>
          <Copy size={14} class="text-obf-link">停止</Copy>
        </Button>
      </View>;
    }
    if (message.replyFailure === "unknown" && item?.turn) {
      const turn = item.turn;
      return <Button testID="host-resume" onPress={() => void hostSession.chat(turn.message, turn.id)}
        class="min-h-11 justify-center"><Copy size={14} class="text-obf-link">未收到回复，点此核对并继续</Copy></Button>;
    }
    const mine = message.authorId === "user";
    const linkedTask = message.taskId ? taskById(p.state, message.taskId) : undefined;
    const linkedProposal = () => message.proposalId ? proposalById(p.state, message.proposalId) : undefined;
    if (message.kind === "proposal" && linkedProposal()) {
      return <ProposalCard state={p.state} proposal={linkedProposal()!}/>;
    }

    if (message.kind === "system") {
      return <View class="items-center py-1">
        <View class="max-w-[92%] px-3.5 py-1.5 gap-1">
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
          <TaskCard state={p.state} task={taskById(p.state, linkedTask.id)!} onPress={() => navigation.push({ name: "task", id: linkedTask.id })}/>
        </View>
      </View>;
    }

    if (message.kind === "memory_proposal" && message.memoryProposal) {
      const prop = message.memoryProposal;
      const saved = () => p.state.memories.some(m => m.id === prop.id);
      const busy = () => memoryWrites()[prop.id] === "pending";
      function decide(decision: "accept" | "dismiss") {
        hapticSelection();
        void changeMemory({ type: "decide_memory_proposal", messageId: message.id, decision });
      }
      return <View class="items-start w-full">
        <View class="w-full max-w-[356px] rounded-[14px] bg-card p-4 gap-3">
          <View class="flex-row items-center gap-2">
            <View class="h-7 w-7 rounded-lg bg-accent items-center justify-center">
              <ControlIcon name="memory" size={15} tone="accent"/>
            </View>
            <Copy size={13} bold class="text-obf-link">记忆提议 · {prop.scope}</Copy>
          </View>
          <View class="rounded-xl bg-secondary px-3.5 py-2.5">
            <Copy size={15}>{prop.text}</Copy>
          </View>
          {prop.status === "pending" ? <View class="gap-2">
            <Copy size={12} muted>仅用于当前对话</Copy>
            {memoryWrites()[prop.id] === "failed" ? <Copy size={13} class="text-obf-warning-ink">保存失败，请重试。</Copy> : null}
            <View class="flex-row gap-2">
              <Action grow variant="quiet" title="不用" disabled={busy()} onPress={() => decide("dismiss")}/>
              <Action grow variant="primary" title={busy() ? "保存中…" : "在此会话记住"} disabled={busy()} onPress={() => decide("accept")}/>
            </View>
          </View> : <Copy size={13} muted>{prop.status === "dismissed" ? "已忽略" :
            saved() ? "已记住，仅用于当前对话" : "这条记忆已删除"}</Copy>}
        </View>
      </View>;
    }

    if (message.kind === "outbound_draft" && message.outboundDraft) {
      const sug = message.outboundDraft;
      const matchedThread = resolveDraftRecipient(p.state.conversations, sug.recipient);
      const accountId = authState().userId;
      const editKey = JSON.stringify([accountId, matchedThread?.id, matchedThread?.peerUserId, message.id]);
      const edit = () => previewEdits()[editKey];
      return <View class="items-start w-full">
        <View class="w-full max-w-[356px] rounded-[14px] bg-card p-4 gap-2.5">
          <View class="flex-row items-center justify-between gap-2">
            <Copy size={13} bold class={edit()?.status === "unknown" ? "text-obf-warning-ink" : "text-obf-link"}>
              给 {sug.recipient} · {edit()?.status === "unknown" ? "发送结果待核对" : edit()?.status === "sending" ? "发送中" : edit()?.status === "submitted" ? "已提交" : edit() ? "已编辑草稿" : "草稿"}
            </Copy>
          </View>
          <View testID={"draft-body-" + message.id} class="rounded-xl bg-secondary px-3.5 py-2.5">
            <Copy size={15}>{edit()?.body ?? sug.body}</Copy>
          </View>
          {sug.note ? <Copy size={12} muted>仅自己可见 · {sug.note}</Copy> : null}
          {matchedThread?.peerUserId && accountId ? <View role="button" focusable
            onPress={() => edit()?.status === "submitted" ? openChat(matchedThread.id) : navigation.push({
              name: "outbound_preview",
              draft: { kind: "direct_im", editKey, login: matchedThread.peerLogin, threadId: matchedThread.id, recipient: matchedThread.title, requestedRecipient: sug.recipient, peerUserId: matchedThread.peerUserId!, accountId, initialText: sug.body },
            })}
            class="self-start min-h-11 justify-center rounded-full bg-primary px-4 mt-0.5 active:opacity-80">
            <Copy size={14} bold class="text-primary-foreground">{edit()?.status === "submitted" ? "查看会话" : edit()?.status === "unknown" ? "核对发送结果" : "编辑并预览发送"}</Copy>
          </View> : <Copy size={12} muted>{accountId ? "请用联系人的完整账号核对收件人。" : "登录并关联联系人后可发送。"}</Copy>}
        </View>
      </View>;
    }

    if (message.kind === "live_approval" && message.liveApproval) {
      return <ApprovalCard request={message.liveApproval} clock={p.clock}/>;
    }

    if (message.kind === "genui" && message.genUiCard) {
      return <View class="items-start w-full">
        <GenUICard
          conversationId={conversation().id}
          cardId={message.genUiCard.cardId}
          payloadJson={message.genUiCard.payloadJson}
          fallbackText={message.genUiCard.fallbackText}
          checklistState={message.genUiCard.checklistState}
        />
      </View>;
    }

    if (message.kind === "miniapp" && message.miniAppCard) {
      return <View class="items-start w-full">
        <MiniAppMessageCard conversationId={conversation().id} card={message.miniAppCard}/>
      </View>;
    }

    if (message.kind === "artifact" && message.artifactId) {
      const item = p.state.artifacts.find(a => a.id === message.artifactId && a.conversationId === message.conversationId);
      if (item) return <View class="items-start w-full"><DeliveryPreview state={p.state} item={item} inChat/></View>;
    }
    const editable = !message.hostItem && !direct() && mine && message.kind === "text";
    const liveImQuotable = direct() && !mine && message.kind === "text";
    const hasActions = editable || liveImQuotable;
    // Work summaries are assistant-authored prose with a distinct domain kind.
    // Keep them on the same rich-text surface as ordinary assistant replies so
    // they do not fall through to a user-style bubble.
    const isAssistantProse = !direct() && !mine && (message.kind === "text" || message.kind === "work_summary");
    const reviewId = isAssistantProse && item?.turn?.reviewId;
    const review = reviewId && hostSession.job(reviewId);
    const source = isAssistantProse ? findSourceUserMessage(message) : undefined;
    const pluginProvider = source ? pluginIntent(source.text) : null;
    const showPluginLogin = !!pluginProvider && pluginAuthRequired(message.text) && !serviceState(hostSession.latest(), pluginProvider).connected && !message.streaming;
    const memoSaved = () => p.state.memories.some(m => m.id === "memo-" + message.id);
    const previous = () => p.state.proposals.find(t => t.id === "proposal-from-" + message.id &&
      t.conversationId === message.conversationId && t.status !== "dismissed");
    const saved = () => {
      const id = message.taskId || previous()?.taskId;
      return id ? p.state.tasks.find(task => task.id === id && task.status === "draft" && task.conversationId === message.conversationId) : undefined;
    };
    return <View class={mine ? "items-end gap-1.5" : "items-start gap-1.5"}>
      {message.discussionOnly ? <View class="px-1 py-0.5"><Copy muted size={11} bold>仅讨论</Copy></View> : null}
      {!message.replyFailure || message.text ? (isAssistantProse ? <View class="w-full py-1.5 px-1 gap-2">
        {message.replyContext ? <Copy size={13} muted lines={1}>{"回复「" + message.replyContext + "」"}</Copy> : null}
        {message.toolNote ? <View class="self-start flex-row items-center gap-1.5 px-1 py-1">
          <View class="h-1.5 w-1.5 rounded-full bg-obf-link"/>
          <Copy size={12} bold class="text-accent-foreground">{message.toolNote}</Copy>
        </View> : null}
        {message.streaming ? <GenUIStreamingCard messageId={message.id}/> : null}
        {message.text ? <View testID={!message.streaming ? "assistant-reply-" + message.id : undefined}>
          <RichText text={message.text} compact bodySize={16}/>
        </View>
          : message.streaming && !message.toolNote ? <View class="flex-row items-center gap-2 py-1">
            <View class="h-2 w-2 rounded-full bg-obf-brand-dot"/>
            <Copy size={15} muted>正在回复…</Copy>
          </View> : null}
        {review && review.kind === "pr" && review.status === "draft" && review.body ? <Button
          testID={"chat-review-" + review.id} class="self-start min-h-11 flex-row items-center gap-1 active:opacity-60"
          onPress={() => navigation.push({ name: "code_task", id: review.id, session: hostSession })}>
          <Copy size={15} class="text-obf-link">查看审阅意见</Copy>
          <ControlIcon name="chevron" tone="link" size={15}/>
        </Button> : null}
        {showPluginLogin && pluginProvider ? <View testID="agent-plugin-login-card" class="mt-2 border-t border-border pt-3 flex-row gap-3">
          <ServiceIcon service={pluginProvider}/>
          <View class="min-w-0 flex-1 gap-1">
            <Copy size={16} bold>{pluginProvider === "github" ? "GitHub" : "Gmail"} 需要授权</Copy>
            <Copy size={14} muted>即时任务使用电脑上的登录状态。晨报和后台监控需要单独授权连接器。</Copy>
            <View class="flex-row flex-wrap gap-5">
              <Button testID="agent-plugin-login" onPress={() => {
                Keyboard.dismiss();
                navigation.push({ name: "settings_plugins" });
              }} class="min-h-11 justify-center active:opacity-60">
                <Copy size={15} class="text-obf-link">管理连接器</Copy>
              </Button>
              <Button onPress={() => {
                Keyboard.dismiss();
                navigation.push({ name: "settings_account" });
              }} class="min-h-11 justify-center active:opacity-60">
                <Copy size={15} class="text-obf-link">查看电脑</Copy>
              </Button>
            </View>
          </View>
        </View> : null}
        {message.savedMemories?.length ? <View class="pt-1 gap-1.5">
          {message.savedMemories.map(note => {
            const exists = () => p.state.memories.some(m => m.id === note.id);
            const busy = () => memoryWrites()[note.id] === "pending";
            return <View class="rounded-[14px] bg-card px-3 py-2 flex-row items-center gap-2">
              <ControlIcon name="memory" size={14} tone={exists() ? "link" : "muted"}/>
              <View class="min-w-0 flex-1 gap-0.5">
                <Copy size={12} bold={exists()} muted={!exists()} class={exists() ? "text-obf-link" : ""}>
                  {exists() ? `${note.updated ? "已更新记忆" : "已记住"} · ${note.scope}` : "已撤销记住"}
                </Copy>
                {exists() ? <Copy size={13} lines={2}>{note.text}</Copy> : null}
              </View>
              {exists() ? <View class="flex-row items-center gap-1">
                <Button testID={"saved-memory-edit-" + note.id}
                  onPress={() => { Keyboard.dismiss(); navigation.push({ name: "settings_memory" }); }}
                  class="min-h-9 px-2 justify-center rounded-xl active:bg-secondary">
                  <Copy size={12} bold class="text-obf-link">编辑</Copy>
                </Button>
                <Button testID={"saved-memory-undo-" + note.id} disabled={busy()}
                  onPress={() => { hapticSelection(); void changeMemory({ type: "forget_memory", memoryId: note.id }); }}
                  class="min-h-9 px-2 justify-center rounded-xl active:bg-secondary">
                  <Copy size={12} muted>{busy() ? "撤销中" : "撤销"}</Copy>
                </Button>
              </View> : null}
            </View>;
          })}
        </View> : null}
        {message.referencedMemories?.length ? <View class="pt-1 gap-1.5">
          <Button testID={"memory-citations-" + message.id}
            onPress={() => {
              hapticSelection();
              expandedCitations.set({ ...expandedCitations(), [message.id]: !expandedCitations()[message.id] });
            }}
            class="self-start min-h-9 rounded-full bg-secondary px-3 flex-row items-center gap-1.5 active:opacity-70">
            <ControlIcon name="memory" size={13} tone="link"/>
            <Copy size={12} bold class="text-obf-link">
              {expandedCitations()[message.id] ? "收起记忆参考" : `参考了 ${message.referencedMemories.length} 条记忆 ›`}
            </Copy>
          </Button>
          {expandedCitations()[message.id] ? <View class="rounded-[14px] bg-card p-3 gap-2">
            {message.referencedMemories.map(mem => <View class="flex-row items-start gap-2">
              <View class="rounded-full bg-secondary px-2 py-0.5 mt-0.5">
                <Copy size={10} bold muted>{mem.scope}</Copy>
              </View>
              <Copy size={13} class="min-w-0 flex-1">{mem.text}</Copy>
            </View>)}
            <Button onPress={() => { Keyboard.dismiss(); navigation.push({ name: "settings_memory" }); }}
              class="self-start min-h-9 justify-center active:opacity-60">
              <Copy size={12} bold class="text-obf-link">管理记忆 ›</Copy>
            </Button>
          </View> : null}
        </View> : null}
        {message.error ? <Copy size={12} class="text-obf-warning-ink">{message.turnId ? "上次回复已中断" : message.error}</Copy> : null}
      </View> : <View role={hasActions ? "button" : undefined} focusable={hasActions}
        testID={hasActions ? "message-actions-" + message.id : undefined}
        onPress={hasActions ? () => toggleMessage(message.id) : undefined}
        onLongPress={hasActions ? () => selectedMessageId.set(message.id) : undefined}
        class={`max-w-[85%] px-4 py-2.5 gap-1.5 ${mine
          ? "rounded-[19px] rounded-br-[6px] bg-im-pinned"
          : "rounded-[19px] rounded-bl-[6px] bg-im-bubble"}`}>
        {message.toolNote ? <Copy size={11} bold class="text-obf-link">{message.toolNote}</Copy> : null}
        {message.attachments?.length ? <View class="gap-1.5">
          {message.attachments.filter(att => att.kind === "image" && imagePreviews.has(att.id)).length ? <View class="flex-row flex-wrap gap-1.5">
            {message.attachments.filter(att => att.kind === "image" && imagePreviews.has(att.id)).map(att =>
              <Image src={imagePreviews.get(att.id)!} style={{ objectFit: "cover" }}
                class="w-40 h-40 rounded-2xl border border-border"/>)}
          </View> : null}
          {message.attachments.filter(att => att.kind !== "image" || !imagePreviews.has(att.id)).length ? <View class="flex-row flex-wrap gap-1.5">
            {message.attachments.filter(att => att.kind !== "image" || !imagePreviews.has(att.id)).map(att => <View class="rounded-xl bg-card px-2.5 py-1 flex-row items-center gap-1.5">
              <ControlIcon name={att.kind === "link" ? "link" : att.kind === "image" ? "image" : "paperclip"} size={13} tone="link"/>
              <Copy size={12} bold lines={1}>{att.name}</Copy>
              {att.preview ? <Copy size={11} muted>{att.preview}</Copy> : null}
            </View>)}
          </View> : null}
        </View> : null}
        {message.text ? <Copy size={16} class={mine ? "text-accent-foreground" : ""}>{message.text}</Copy>
          : message.streaming && !message.toolNote ? <Copy muted>正在回复…</Copy> : null}
        {message.deliveryStatus === "queued_offline" ? <Copy size={12} class={mine ? "text-accent-foreground" : "text-obf-warning-ink"}>待发送 · 重新连接后自动重试</Copy> : null}
        {mine && message.deliveryStatus === "failed" ? <Copy size={12} class="text-destructive">发送失败</Copy> : null}
        {message.error ? <Copy size={12} class="text-obf-warning-ink">{message.turnId ? "上次回复已中断" : message.error}</Copy> : null}
      </View>) : null}
      {!direct() && message.replyFailure ? replyRecovery(message) : null}
      {liveImQuotable && selectedMessageId() === message.id ? <View role="button" focusable
        testID="quote-to-draft" class="min-h-11 justify-center rounded-xl bg-card px-4 active:opacity-60"
        onPress={() => {
          if (!direct() || message.conversationId !== threadId()) return;
          const quoted = `帮我私下核对${conversation().title}发来的这条消息（不要回写给对方）：「${message.text}」`;
          const current = chatDrafts().primary ?? "";
          if (current !== quoted && !current.endsWith("\n\n" + quoted)) {
            chatDrafts.set({ ...chatDrafts(), primary: current ? current + "\n\n" + quoted : quoted });
          }
          selectedMessageId.set(null);
          Keyboard.dismiss();
          openChat("primary");
        }}>
        <Copy size={14} bold class="text-obf-link">引用到毕方对话草稿 ›</Copy>
      </View> : null}
      {editable && saved() ? <Button testID={"saved-message-" + message.id}
        onPress={() => { const task = saved(); if (task) navigation.push({ name: "task", id: task.id }); }}
        class="min-h-11 flex-row items-center gap-1 rounded-full bg-card px-3.5 active:opacity-60">
        <Copy size={13} bold class="text-obf-link">{saved()?.archivedAt !== undefined ? "查看已收起的草稿" : "查看草稿"} ›</Copy>
      </Button> : null}
      {editable && selectedMessageId() === message.id ? <View class="flex-row gap-2">
        <View role="button" focusable class="min-h-11 justify-center rounded-full bg-card px-3.5 active:opacity-60"
          disabled={memoryWrites()["memo-" + message.id] === "pending"} onPress={() => memoSaved() ? activeTab.set("此刻") : void saveMemo(message)}>
          <Copy size={13} muted>{memoSaved() ? "已留作备忘" : memoryWrites()["memo-" + message.id] === "failed" ? "重试保存" : "留作备忘"}</Copy>
        </View>
        {!previous() && !saved() ? <Button testID={"save-message-" + message.id}
          onPress={() => saveMessageDraft(message)} class="min-h-11 justify-center rounded-full bg-card px-3.5 active:opacity-60">
          <Copy size={13} bold class="text-obf-link">存为草稿</Copy>
        </Button> : null}
      </View> : null}

    </View>;
  }

  // A new list per thread gives each conversation its own initial scroll position.
  function historyForThread(id: string) {
    const saved = remote() ? undefined : chatReadingPositions.get(id);
    const savedFirstIndex = saved ? untracked(messages).findIndex(message => message.id === saved.firstId) : -1;
    const savedLastIndex = saved ? untracked(messages).findIndex(message => message.id === saved.lastId) : -1;
    const initialIndex = savedFirstIndex >= 0 ? savedFirstIndex : savedLastIndex;
    const readingAfter = signal(initialIndex >= 0 && saved ? saved.lastId : null);
    const updates = computed(() => {
      const last = readingAfter();
      if (!last) return 0;
      const index = messages().findIndex(message => message.id === last);
      return index < 0 ? 0 : messages().length - index - 1;
    });
    let list: ListRef | undefined;
    let restored = false;
    // Measurement and header resizing can emit scroll events before the first gesture.
    let openingAtEnd = initialIndex < 0;
    let sequence = 0;

    function followLatest() {
      sequence++;
      readingAfter.set(null);
      if (!remote()) removeChatReadingPosition(id);
    }

    jumpToLatest = () => {
      followLatest();
      list?.scrollToEnd({ animated: false });
    };

    function remember(event: ScrollEvent) {
      if (!list || id !== threadId() || !restored) return;
      const distance = event.contentSize.height - event.size.height - event.offset.y;
      if (openingAtEnd) {
        if (distance > 2) list.scrollToEnd({ animated: false });
        return;
      }
      if (distance <= 2) {
        followLatest();
        return;
      }
      const items = messages();
      if (!items.length) return;
      const lastId = readingAfter() ?? items[items.length - 1].id;
      readingAfter.set(lastId);
      if (remote()) return;
      const request = ++sequence;
      void list.measureScrollPosition().then(position => {
        if (request !== sequence || !position) return;
        const first = items[position.index];
        if (first) saveChatReadingPosition(id, { firstId: first.id, offset: position.offset, lastId });
      });
    }

    // Leave the actual viewport clear of the growing draft and dictation
    // controls, so scrolling cannot place a message behind the input.
    const insetComposer = () => remote() || platform.os === "ios";
    return <View class="flex-1">
      <List testID="chat-history" class="flex-1 overflow-hidden"
        style={{ marginTop: remote() ? topInset() : 0,
          marginBottom: insetComposer() ? composerHeight() + bottomInset() : 0 }}
        contentStyle={{
          paddingHorizontal: 16,
          paddingTop: remote() ? 12 : topInset() + 12,
          paddingBottom: remote() ? 4 : insetComposer() ? 12 : composerHeight() + bottomInset() + 12,
        }}
        keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
        each={messages()} keyExtractor={item => item.id} estimatedItemSize={54}
        initialScrollAtEnd={initialIndex < 0}
        initialScrollIndex={initialIndex >= 0 ? initialIndex : undefined}
        maintainVisibleContentPosition={{ autoscrollToBottomThreshold: 2 }}
        ref={node => { list = node; }}
        onLayout={() => {
          if (restored || !list) return;
          restored = true;
          if (saved && initialIndex >= 0) {
            const restoredMessage = untracked(messages)[initialIndex];
            list.scrollToIndex({ index: initialIndex, viewOffset: restoredMessage.id === saved.firstId ? -saved.offset : 0, animated: false });
            if (savedFirstIndex < 0 || savedLastIndex < 0) saveChatReadingPosition(id, {
              firstId: restoredMessage.id,
              offset: savedFirstIndex < 0 ? 0 : saved.offset,
              lastId: savedLastIndex < 0 ? restoredMessage.id : saved.lastId,
            });
          } else {
            if (saved) removeChatReadingPosition(id);
            if (openingAtEnd) {
              list.scrollToEnd({ animated: false });
              // Release after the initial header and row measurements, even without a drag
              // (e.g. accessibility scrolling). A gesture always wins immediately.
              requestAnimationFrame(() => requestAnimationFrame(() => {
                if (!openingAtEnd || id !== threadId()) return;
                openingAtEnd = false;
                list?.scrollToEnd({ animated: false });
              }));
            }
          }
        }}
        onScrollDragStart={() => { dragVersion++; openingAtEnd = false; }}
        onScroll={remember}
        header={() => <View>
          {remote() && hostSession.older() ? <Button testID="chat-older" disabled={hostSession.syncing()}
            onPress={() => void hostSession.syncHistory(hostSession.older()!)} class="items-center min-h-11 justify-center">
            <Copy size={13} muted>加载更早的消息</Copy>
          </Button> : null}
          {!messages().length ? (direct() ? <View class="items-center py-8">
            <Copy size={14} muted>{"和" + conversation().title + "的私聊"}</Copy>
          </View> : remote() ? <View class="items-center py-10 gap-3">
            <Copy size={18} bold>{ready() ? "今天想聊点什么？" : "需要重新连接主机"}</Copy>
            <Copy size={14} muted>{ready() ? "对话保存在主机上。GitHub 动态和晨报也会出现在这里。" : "重新连接后可以继续上次的对话。"}</Copy>
            {!ready() ? <Action title="重新连接" onPress={() => navigation.push({ name: "settings_plugins", setupHost: true })}/> : null}
          </View> : !ready() ? <View class={keyboardFrame().height ? "items-center px-4 py-4 gap-2" : "items-center px-4 py-10 gap-2.5"}>
            {!keyboardFrame().height ? <BifangGreeting mood="sleeping"/> : null}
            <Copy size={22} bold class="text-center text-im-ink">唤醒毕方</Copy>
            <Copy size={15} class="text-center text-im-muted">{authState().signedIn
              ? "选择托管模型，或使用自己的密钥开始对话。"
              : "连接模型后就能聊天，也可以先写下草稿。"}</Copy>
            <Button testID="empty-configure-model" onPress={() => navigation.push({ name: "model_setup" })}
              class="mt-4 min-h-12 rounded-full bg-im-tint px-9 justify-center active:opacity-80">
              <Copy size={16} bold class="text-im-surface">连接模型</Copy>
            </Button>
            <Button testID="chat-connect-host" onPress={() => navigation.push({ name: "settings_plugins", setupHost: true })}
              class="min-h-11 flex-row items-center gap-2 justify-center active:opacity-70">
              <ControlIcon name="laptop" size={18} tone="tint"/>
              <Copy size={15} class="text-im-tint">连接远端毕方</Copy></Button>
          </View> : <View class="py-6 gap-4">
            <View class="items-center gap-1.5 px-4">
              {!keyboardFrame().height ? <BifangGreeting mood="idle"/> : null}
              <Copy size={21} bold class="text-im-ink">今天想聊点什么？</Copy>
              <Copy size={13} muted class="text-center">直接说出你的目标，需要查电脑或发消息前都会先确认。</Copy>
            </View>
            <View class="rounded-[14px] bg-card ios:bg-grouped-row overflow-hidden">
              {STARTER_PROMPTS.map((starter, index) => <Button
                onPress={() => { hapticSelection(); editDraft(starter.prompt); }}
                class="min-h-12 px-4 py-2.5 flex-row items-center justify-between gap-2 active:bg-secondary">
                {index ? <View class="absolute left-4 top-0 right-0 bg-separator" style={{ height: 0.5 }}/> : null}
                <Copy size={16} class="min-w-0 flex-1">{starter.label}</Copy>
                <ControlIcon name="chevron" size={16} tone="muted"/>
              </Button>)}
            </View>
          </View>) : null}
        </View>}
        footer={() => <View class="gap-2.5">
          {remote() && (hostSession.chatError() || hostSession.warning()) ? <Button class="min-h-11 justify-center"
            onPress={() => void hostSession.run(() => hostSession.refresh(0))}>
            <Copy size={14} muted>{hostSession.chatError() || hostSession.warning()}</Copy>
          </Button> : null}
          {interruptions().map(item =>
            <RecoveryCard item={item}/>)}

          {showSetup() || runtimeNotice() ? <View class="rounded-2xl bg-obf-warning px-4 py-3 flex-row items-center justify-between gap-2.5">
            <Copy size={13} class="text-obf-warning-ink flex-1">{showSetup() ? "尚未配置模型。草稿已保留，设置后可继续发送。" : runtimeNotice()}</Copy>
            {showSetup() ? <View role="button" focusable testID="configure-model-from-chat"
              onPress={() => navigation.push({ name: "model_setup" })} class="min-h-10 justify-center px-1.5">
              <Copy size={13} bold class="text-obf-link">去设置</Copy>
            </View> : null}
            <View role="button" focusable onPress={() => showSetup() ? blockedDraft.set(null) : runtimeNotice.set(null)}>
              <Copy size={13} bold class="text-obf-warning-ink">关闭</Copy>
            </View>
          </View> : null}
        </View>}>
        {item => <View style={{ paddingBottom: item().hostItem?.job || item().hostItem?.digest ? 18 : 12 }}>
          {renderMessage(item())}
        </View>}
      </List>
      {remote() && readingAfter() && !keyboardFrame().height ? <Button testID="chat-latest" accessibilityLabel="回到最新"
        class="absolute right-4 w-10 h-10 items-center justify-center rounded-full bg-card active:opacity-60"
        style={{ top: (p.embedded ? 0 : safeArea().top) + 4 }} onPress={() => jumpToLatest()}>
        <ControlIcon name="down" size={18} tone="link"/>
      </Button> : null}
      {!remote() && readingAfter() ? <View class="absolute left-0 right-0 items-center"
        style={{ bottom: bottomInset() + composerHeight() + (hasAndroidGlass ? 0 : 8),
          paddingVertical: hasAndroidGlass ? 8 : 0, pointerEvents: "box-none" }}>
        <Button testID="chat-latest" onPress={() => jumpToLatest()}
          class={`h-10 px-4 rounded-full items-center justify-center active:opacity-70 ${platform.os === "ios" || hasAndroidGlass ? "" : "border border-border bg-card"}`}
          style={platform.os === "ios" ? { glassEffect: "regular" } : androidGlass(true)}>
          <Copy size={13} bold class="text-obf-link">{updates() ? updates() + " 条新消息 ↓" : "回到最新 ↓"}</Copy>
        </Button>
      </View> : null}
    </View>;
  }

  // A native input can retain marked text even when its controlled value changes.
  // Mount it with the thread and ignore edits delivered after a switch.
  function composerForThread(id: string) {
    const status = () => directSendState()[id];
    const listeningHere = () => speechState().active && speechState().conversationId === id;
    const speechErrorHere = () => !speechState().active && speechState().conversationId === id ? speechState().error : null;
    const permissionHint = () => {
      const error = speechErrorHere();
      if (!error?.includes("权限")) return null;
      return error.includes("麦克风") ? "请在设置中允许使用麦克风" : "请在设置中允许语音识别";
    };
    return <View class="absolute left-0 right-0 px-4 py-2 gap-1.5"
      style={{ bottom: bottomInset(), pointerEvents: "box-none" }}
      onLayout={e => composerHeight.set(Math.max(60, Math.round(e.bounds.size.height)))}>
      {status() ? <View class="px-3 py-1.5 rounded-xl bg-secondary">
        <Copy size={13} muted>{status() === "sending" ? "正在发送…" : status() === "signedOut"
          ? "请先登录，消息尚未发送。" : "未能确认发送结果，请先核对会话，避免重复发送。"}</Copy>
      </View> : null}
      {!direct() && speechErrorHere() ? <View class="pl-3 flex-row items-center" accessibilityLiveRegion="polite">
        <Copy size={14} class="flex-1" muted>{permissionHint() || speechErrorHere()}</Copy>
        {permissionHint() ? <Button accessibilityLabel="打开系统设置" class="min-h-11 px-2 justify-center active:opacity-60"
          onPress={() => void openUrl("app-settings:").catch(() => {})}>
          <Copy size={14} class="text-obf-link">去设置</Copy>
        </Button> : null}
        <Button onPress={cancelVoiceInput} accessibilityLabel="关闭听写提示"
          class="h-11 w-11 items-center justify-center active:opacity-60">
          <ControlIcon name="close" size={20} tone="muted"/>
        </Button>
      </View> : null}
      {!direct() && discussions()[id] ? <View class="px-3 min-h-11 rounded-2xl bg-secondary border border-border flex-row items-center gap-2">
        <View class="min-w-0 flex-1"><Copy size={13} muted>本次仅讨论，不访问电脑或执行操作</Copy></View>
        {discussions()[id]?.prepared === chatDrafts()[id] ? <Button testID="discussion-undo"
          class="min-h-11 min-w-11 items-center justify-center active:opacity-60"
          onPress={() => clearDiscussion(id, true)}><Copy size={14} bold class="text-obf-link">撤销</Copy></Button> : null}
      </View> : null}
      {!direct() && attachNotice() ? <View class="px-3 py-2 rounded-2xl bg-obf-warning flex-row items-center justify-between gap-2">
        <Copy size={12} class="text-obf-warning-ink flex-1">{attachNotice()}</Copy>
        <Button onPress={() => attachNotice.set(null)} class="min-h-8 px-1 justify-center">
          <Copy size={12} bold class="text-obf-warning-ink">关闭</Copy>
        </Button>
      </View> : null}
      {!direct() && attachmentsFor(id).length ? <View class="flex-row flex-wrap gap-1.5">
        {attachmentsFor(id).map(att => <View class={`bg-card flex-row items-center gap-1.5 ${att.kind === "image" && att.localUri ? "rounded-2xl p-1.5 pr-1.5" : "rounded-full pl-3 pr-1.5 py-1"}`}>
          {att.kind === "image" && att.localUri ? <Image src={att.localUri} style={{ objectFit: "cover" }} class="w-10 h-10 rounded-xl"/>
            : <ControlIcon name={att.kind === "link" ? "link" : att.kind === "image" ? "image" : "paperclip"} size={13} tone="link"/>}
          <View class="max-w-[140px]">
            <Copy size={12} bold lines={1}>{att.name}</Copy>
            {att.preview ? <Copy size={10} muted lines={1}>{att.preview}</Copy> : null}
          </View>
          <Button testID={"remove-attachment-" + att.id} accessibilityLabel={"移除附件：" + att.name}
            onPress={() => { hapticSelection(); removeChatAttachment(id, att.id); }}
            class="h-7 w-7 rounded-full items-center justify-center active:bg-secondary">
            <ControlIcon name="close" size={12} tone="muted"/>
          </Button>
        </View>)}
      </View> : null}
      {!direct() && attachMenuOpen() ? <View class="flex-row flex-wrap gap-2">
        <Button testID="attach-image" onPress={() => void pickImage(id)}
          class="min-h-11 rounded-[14px] bg-card px-3.5 flex-row items-center gap-2 active:bg-secondary">
          <ControlIcon name="image" size={15} tone="link"/>
          <Copy size={13} bold>选择图片</Copy>
        </Button>
        <Button testID="attach-file" onPress={() => void pickDocument(id)}
          class="min-h-11 rounded-[14px] bg-card px-3.5 flex-row items-center gap-2 active:bg-secondary">
          <ControlIcon name="paperclip" size={15} tone="link"/>
          <Copy size={13} bold>选择文档</Copy>
        </Button>
        <Button testID="attach-clipboard-link" onPress={() => void pasteLinkFromClipboard(id)}
          class="min-h-11 rounded-[14px] bg-card px-3.5 flex-row items-center gap-2 active:bg-secondary">
          <ControlIcon name="link" size={15} tone="link"/>
          <Copy size={13} bold>粘贴链接</Copy>
        </Button>
        <Button testID="attach-create-miniapp" onPress={() => {
          hapticSelection();
          attachMenuOpen.set(false);
          const current = (chatDrafts()[id] ?? "").trim();
          if (!current) {
            editDraft("帮我做一个小应用：");
          } else if (!current.includes("小应用")) {
            editDraft(`帮我做一个小应用：${current}`);
          }
        }}
          class="min-h-11 rounded-[14px] bg-card px-3.5 flex-row items-center gap-2 active:bg-secondary">
          <ControlIcon name="apps" size={15} tone="link"/>
          <Copy size={13} bold>做个小应用</Copy>
        </Button>
      </View> : null}
      <MessageComposer expandedDraft={!!discussions()[id] && !keyboardFrame().height} sending={status() === "sending"}
        canSend={!direct() && attachmentsFor(id).length > 0}
        inputID="chat-message-input" value={chatDrafts()[id] ?? ""} recipient={direct() ? conversation().title : "毕方"}
        onChange={value => { if (threadId() === id) editDraft(value); }}
        onSend={() => { if (threadId() === id) void send(); }} onStop={isStreamingHere() && !(remote() && hostSession.latest()?.chat?.concurrent) ? () => void cancelBifangTurn(id) : undefined}
        leadingAction={!direct() ? <Button testID="chat-new-task" accessibilityLabel="委托毕方"
          onPress={() => { Keyboard.dismiss(); navigation.push({ name: "new_task", conversationId: id }); }}
          class="h-11 w-11 items-center justify-center rounded-full active:bg-secondary">
          <ControlIcon name="plus" size={23} tone="tint"/>
        </Button> : null}
        onVoice={platform.os === "ios" && !direct() && !isStreamingHere() ? () => {
          hapticSelection();
          Keyboard.dismiss();
          attachMenuOpen.set(false);
          attachNotice.set(null);
          void startVoiceInput(id);
        } : undefined}
        voicePreview={listeningHere() ? <VoiceComposer value={voiceDraft()} startedAt={speechState().startedAt}
          readLevel={speechSource.level}
          onCancel={() => { hapticSelection(); cancelVoiceInput(); }}
          onFinish={() => { hapticSelection(); stopVoiceInput(); }}/> : null}
        trailingAction={!direct() && !isStreamingHere() && !remote() ?
          <Button testID="chat-attach" accessibilityLabel="添加附件"
            expanded={attachMenuOpen()}
            onPress={() => { hapticSelection(); attachNotice.set(null); attachMenuOpen.set(!attachMenuOpen()); }}
            class={`h-11 w-11 items-center justify-center rounded-full active:bg-secondary ${attachMenuOpen() ? "bg-accent" : ""}`}>
            <ControlIcon name="paperclip" size={21} tone={attachMenuOpen() ? "accent" : "tint"}/>
          </Button> : null}/>
    </View>;
  }

  return <View class={p.embedded ? "flex-1 bg-im-paper" : "flex-1 bg-background"}>
    {historyForThread(threadId())}
    {!remote() && (!p.embedded || (platform.os !== "ios" && !hasAndroidGlass)) ? <EdgeFade edge="bottom" height={bottomInset() + composerHeight() + 26} solidStop={44}/> : null}
    {composerForThread(threadId())}
  </View>;
}
