import {
  Clipboard,
  computed,
  effect,
  Image,
  Keyboard,
  keyboardFrame,
  List,
  openUrl,
  Picker,
  platform,
  safeArea,
  signal,
  untracked,
  View,
  type ListRef,
  type ScrollEvent,
  type ViewRef,
} from "nsh";
import { AlertDialog, Button } from "nsh/base";
import { ApprovalCard } from "./ApprovalCard";
import { DeliveryPreview } from "./DeliveryPreview";
import { GenUICard } from "./GenUICard";
import { HostCard } from "./HostCard";
import { MiniAppMessageCard } from "./MiniAppMessageCard";
import { ProposalCard } from "./ProposalCard";
import { RecoveryCard } from "./RecoveryCard";
import { RichText } from "./RichText";
import { TaskCard } from "./TaskCard";
import { chatRows, type ChatRow } from "../domain/hostChat";
import { hostSession } from "../runtime/host";
import { VoiceComposer } from "../ui/VoiceComposer";
import {
  arrayBufferToBase64,
  extractPublicHttpUrl,
  formatBytes,
  isReadableTextFile,
  MAX_ATTACHMENT_FILE_BYTES,
  MAX_IMAGE_ATTACHMENTS,
  MAX_IMAGE_FILE_BYTES,
} from "../domain/attachments";
import { pendingApprovals } from "../domain/attention";
import { latestMessages, proposalById, resolveDraftRecipient, taskById } from "../domain/model";
import { recoveryApproval } from "../domain/recovery";
import type { Message, State } from "../domain/types";
import type { WorldDialogueMode } from "../domain/world.ts";
import { navigation, openChat } from "../navigation";
import {
  activeConversationId,
  activeTurnFor,
  addChatAttachment,
  attachmentsFor,
  authState,
  cancelBifangTurn,
  cancelVoiceInput,
  changeMemory,
  chatDrafts,
  chatReadingPositions,
  chatReady,
  clearChatAttachments,
  clearDiscussion,
  directSendState,
  discussions,
  dispatch,
  hapticSelection,
  imagePreviews,
  markLiveImRead,
  memoryWrites,
  modelConfig,
  prepareDiscussion,
  previewEdits,
  recoveryItems,
  removeChatAttachment,
  removeChatReadingPosition,
  runtimeNotice,
  saveChatReadingPosition,
  sendToBifang,
  speechSource,
  speechState,
  startVoiceInput,
  stopVoiceInput,
  submitDirectDraft,
  usesHost,
  voiceDraft,
} from "../store";
import { Action, ControlIcon, Copy, MessageComposer } from "../ui";

const STARTER_PROMPTS = [
  { label: "看看电脑最近工作", prompt: "帮我看看电脑上最近正在进行的工作，列出值得先处理的。" },
  { label: "梳理今天要做的决定", prompt: "帮我梳理今天最需要做决定的几件事，按优先级列出来。" },
  { label: "30 分钟后提醒我", prompt: "30 分钟后提醒我复核今天的进度。" },
] as const;

export function WorldDialogueLayer(p: {
  clock: number;
  state: State;
  mode: WorldDialogueMode;
  sheetOpen: boolean;
  onModeChange: (next: WorldDialogueMode) => void;
  onModelMissingPrompt: () => void;
  onOpenStudioModel: () => void;
  onOpenHub: () => void;
  onAssistantReply?: (text: string, celebrate?: boolean) => void;
}) {
  const selectedMessageId = signal<string | null>(null);
  const copiedMessageId = signal<string | null>(null);
  const menuThread = signal(activeConversationId());
  const attachMenuOpen = signal(false);
  const attachNotice = signal<string | null>(null);
  const expandedCitations = signal<Record<string, boolean>>({});
  const composerHeight = signal(66);
  const composerOpen = signal(false);
  const dismissedDeliveryId = signal<string | null>(null);
  const blockedDraft = signal<string | null>(null);
  let veilRef: ViewRef | undefined;
  let jumpToLatest = () => {};
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let wasListening = false;
  let initialReplySeeded = false;
  let lastSpokenReplyId: string | null = null;
  const seenFreshReplyId = signal<string | null>(null);

  const isIOS = platform.os === "ios";
  const glassPillClass = isIOS ? "bg-card/75" : "bg-card/85 border border-border/70";
  const glassPillStyle = isIOS ? { glassEffect: "regular" as const, overflow: "hidden" as const } : undefined;
  const bottomInset = () =>
    !p.sheetOpen && keyboardFrame().height > 0
      ? keyboardFrame().height + 6
      : Math.max(8, safeArea().bottom + 4);

  const conversation = () =>
    p.state.conversations.find(c => c.id === activeConversationId()) ?? p.state.conversations[0];
  const direct = () => conversation().kind === "direct";
  const threadId = computed(() => conversation().id);
  const remote = () => usesHost(threadId());
  const ready = () => chatReady(threadId());
  const interruptions = computed(() =>
    remote() ? [] : recoveryItems().filter(item => item.conversationId === threadId() && !direct()),
  );
  const messages = computed((): ChatRow[] => {
    if (remote()) return chatRows(hostSession.items());
    const history = latestMessages(p.state, threadId());
    if (!interruptions().length) return history;
    const approvals = interruptions().map(item => recoveryApproval(p.state, item));
    return history.filter(message => {
      if (message.liveApproval && approvals.includes(message.liveApproval)) return false;
      if (message.kind !== "text" || message.authorId !== "bifang" || message.text || !message.error) return true;
      return !interruptions().some(item => item.turnId === message.turnId);
    });
  });

  const liveApprovals = computed(() => pendingApprovals(p.state, p.clock));
  const draft = () => chatDrafts()[conversation().id] ?? "";
  const stagedAttachments = () => attachmentsFor(conversation().id);
  const showSetup = () =>
    !direct() && !ready() && blockedDraft() === conversation().id;
  const isStreamingHere = () => activeTurnFor(conversation().id) !== null;
  const showVeil = () => (!p.sheetOpen && keyboardFrame().height > 0) || p.mode === "veil";

  effect(() => {
    const id = activeConversationId();
    if (menuThread() !== id) {
      menuThread.set(id);
      selectedMessageId.set(null);
      attachMenuOpen.set(false);
      attachNotice.set(null);
      composerOpen.set(false);
      dismissedDeliveryId.set(null);
      initialReplySeeded = false;
      lastSpokenReplyId = null;
      seenFreshReplyId.set(null);
      if (speechState().active && speechState().conversationId !== id) stopVoiceInput();
    }
  });

  // Track latest assistant reply: speak short excerpt via Bifang's 3D bubble
  // and surface a single compact dismissible delivery chip instead of a chat wall.
  effect(() => {
    const list = messages();
    let latest: ChatRow | undefined;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].authorId !== "user" && list[i].kind !== "system") {
        latest = list[i];
        break;
      }
    }
    if (!initialReplySeeded) {
      initialReplySeeded = true;
      lastSpokenReplyId = latest && !latest.streaming ? latest.id : null;
      return;
    }
    if (!latest || latest.streaming) return;
    if (latest.id !== lastSpokenReplyId) {
      lastSpokenReplyId = latest.id;
      seenFreshReplyId.set(latest.id);
      dismissedDeliveryId.set(null);
      const celebrate = latest.kind === "miniapp" || latest.kind === "artifact";
      let snippet = "";
      if (latest.kind === "miniapp" && latest.miniAppCard) {
        snippet = `小应用「${latest.miniAppCard.title}」好啦，点下面卡片就能打开～`;
      } else if (latest.kind === "artifact") {
        snippet = "交付物整理好啦，点一下就能查看～";
      } else if (latest.text?.trim()) {
        const clean = latest.text.replace(/\s+/g, " ").trim();
        snippet = clean.length > 52 ? clean.slice(0, 50) + "…" : clean;
      }
      if (snippet) p.onAssistantReply?.(snippet, celebrate);
    }
  });

  // Auto-open the temporary input bar once dictation produces a draft so users can review & send.
  effect(() => {
    const id = threadId();
    const listening = speechState().active && speechState().conversationId === id;
    if (wasListening && !listening && (chatDrafts()[id] ?? "").trim().length > 0) {
      composerOpen.set(true);
    }
    wasListening = listening;
  });

  effect(() => {
    const thread = conversation();
    if (!thread.unreadCount) return;
    if (
      thread.isLiveIm &&
      thread.lastServerSeq &&
      !messages().some(message => message.serverSeq === thread.lastServerSeq)
    ) {
      return;
    }
    dispatch({ type: "mark_read", conversationId: thread.id });
    if (authState().signedIn && thread.isLiveIm && thread.lastServerSeq) {
      markLiveImRead(thread.id, thread.lastServerSeq);
    }
  });

  function switchMode(next: WorldDialogueMode) {
    veilRef?.animateLayout({ type: "spring", stiffness: 360, damping: 32 });
    p.onModeChange(next);
  }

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

  async function copyAssistantText(message: Message) {
    if (!message.text.trim()) return;
    hapticSelection();
    await Clipboard.writeText(message.text).catch(() => {});
    copiedMessageId.set(message.id);
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      if (copiedMessageId() === message.id) copiedMessageId.set(null);
    }, 1600);
  }

  function findSourceUserMessage(message: Message): Message | undefined {
    if (message.sourceMessageId) {
      const linked = p.state.messages.find(item =>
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

  function regenerateReply(message: Message) {
    if (remote() || direct() || isStreamingHere() || !modelConfig().ready) return;
    const source = findSourceUserMessage(message);
    if (!source) return;
    hapticSelection();
    jumpToLatest();
    void sendToBifang(message.conversationId, source.text, !!source.discussionOnly);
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
    if (!direct() && !ready()) {
      blockedDraft.set(id);
      Keyboard.dismiss();
      if (p.mode === "clean") switchMode("ambient");
      p.onModelMissingPrompt();
      return;
    }
    if (p.mode === "clean") switchMode("ambient");
    jumpToLatest();
    selectedMessageId.set(null);
    attachMenuOpen.set(false);
    attachNotice.set(null);

    if (direct()) {
      if (directSendState()[id] === "unknown") {
        const account = authState().userId;
        const peer = conversation().peerUserId;
        const result = await AlertDialog.show({
          title: "确认发送这条消息？",
          description: "上一次发送的消息可能已发出，请先核对会话。",
          actions: [{ id: "cancel", label: "取消", role: "cancel" }, { id: "send", label: "确认发送" }],
        });
        if (
          result.action !== "send" ||
          threadId() !== id ||
          draft().trim() !== text ||
          account !== authState().userId ||
          peer !== conversation().peerUserId ||
          directSendState()[id] !== "unknown"
        ) {
          return;
        }
      }
      void submitDirectDraft(id);
      return;
    }

    const discussionOnly = !!discussions()[id];
    editDraft("");
    clearChatAttachments(id);
    if (!showVeil()) composerOpen.set(false);
    await sendToBifang(id, text, discussionOnly, staged);
    if (usesHost(id)) requestAnimationFrame(() => requestAnimationFrame(() => {
      if (id === threadId() && usesHost(id)) jumpToLatest();
    }));
  }

  function replyRecovery(message: Message) {
    const uncertain = message.replyFailure === "unknown";
    const source = message.replyFailure === "start" ? message : p.state.messages.find(item =>
      item.id === message.sourceMessageId && item.conversationId === message.conversationId && item.authorId === "user");
    const prompt = source?.text;
    const included = () => draft() === prompt || draft().endsWith("\n\n" + prompt);
    return <View class="w-full max-w-[356px] rounded-2xl border border-border bg-card/90 px-4 py-3 gap-1.5">
      <View class="flex-row items-center gap-2">
        <ControlIcon name="alert" size={16} tone="warning"/>
        <Copy size={14} bold>{uncertain ? "操作结果待核对" : message.replyFailure === "start"
          ? "未能确认发送状态" : message.text ? "回复中断" : "暂时没有收到回复"}</Copy>
      </View>
      <Copy size={13} muted lines={3}>{uncertain
        ? "请先核对操作是否已完成，避免重复执行。"
        : "请检查网络和模型设置" + (message.requestModel ? " · " + message.requestModel : "")}</Copy>
      {!uncertain ? <View class="flex-row flex-wrap gap-3 pt-0.5">
        {prompt ? <Button testID="reply-edit" disabled={included()} class="min-h-10 justify-center active:opacity-60"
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
          navigation.push({ name: "settings_model" });
        }} class="min-h-10 justify-center active:opacity-60">
          <Copy size={14} bold class="text-obf-link">模型设置</Copy>
        </Button>
      </View> : null}
    </View>;
  }

  function renderFullMessage(message: ChatRow) {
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
    const mine = message.authorId === "user";
    const linkedTask = message.taskId ? taskById(p.state, message.taskId) : undefined;
    const linkedProposal = () => message.proposalId ? proposalById(p.state, message.proposalId) : undefined;
    if (message.kind === "proposal" && linkedProposal()) {
      return <ProposalCard state={p.state} proposal={linkedProposal()!}/>;
    }

    if (message.kind === "system") {
      return <View class="items-center py-1">
        <View class="max-w-[92%] rounded-full bg-secondary/85 px-3.5 py-1.5 gap-1">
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
        <View class="w-full max-w-[356px] rounded-2xl border border-border bg-card/90 p-4 gap-3">
          <View class="flex-row items-center gap-2">
            <View class="h-7 w-7 rounded-lg bg-accent items-center justify-center">
              <ControlIcon name="memory" size={15} tone="accent"/>
            </View>
            <Copy size={13} bold class="text-obf-link">记忆提议 · {prop.scope}</Copy>
          </View>
          <View class="rounded-xl bg-secondary/80 px-3.5 py-2.5">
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
        <View class="w-full max-w-[356px] rounded-2xl border border-border bg-card/90 p-4 gap-2.5">
          <View class="flex-row items-center justify-between gap-2">
            <Copy size={13} bold class={edit()?.status === "unknown" ? "text-obf-warning-ink" : "text-obf-link"}>
              给 {sug.recipient} · {edit()?.status === "unknown" ? "发送结果待核对" : edit()?.status === "sending" ? "发送中" : edit()?.status === "submitted" ? "已提交" : edit() ? "已编辑草稿" : "草稿"}
            </Copy>
          </View>
          <View testID={"draft-body-" + message.id} class="rounded-xl bg-secondary/80 px-3.5 py-2.5">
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
    const isAssistantProse = !direct() && !mine && message.kind === "text";
    const memoSaved = () => p.state.memories.some(m => m.id === "memo-" + message.id);
    const previous = () => p.state.proposals.find(t => t.id === "proposal-from-" + message.id &&
      t.conversationId === message.conversationId && t.status !== "dismissed");
    const saved = () => {
      const id = message.taskId || previous()?.taskId;
      return id ? p.state.tasks.find(task => task.id === id && task.status === "draft" && task.conversationId === message.conversationId) : undefined;
    };

    return <View class={mine ? "items-end gap-1.5" : "items-start gap-1.5"}>
      {message.discussionOnly ? <View class="rounded-full bg-secondary/85 px-2.5 py-0.5"><Copy muted size={11} bold>仅讨论</Copy></View> : null}
      {!message.replyFailure || message.text ? (isAssistantProse ? <View class="w-full py-1 px-0.5 gap-2">
        {message.toolNote ? <View class="self-start flex-row items-center gap-1.5 rounded-full bg-accent/90 px-3 py-1">
          <View class="h-1.5 w-1.5 rounded-full bg-obf-link"/>
          <Copy size={12} bold class="text-accent-foreground">{message.toolNote}</Copy>
        </View> : null}
        {message.text ? <View role={!message.streaming ? "button" : undefined} focusable={!message.streaming}
          testID={!message.streaming ? "assistant-reply-" + message.id : undefined}
          onPress={!message.streaming ? () => toggleMessage(message.id) : undefined}
          onLongPress={!message.streaming ? () => selectedMessageId.set(message.id) : undefined}>
          <RichText text={message.text} compact bodySize={16}/>
        </View>
          : message.streaming && !message.toolNote ? <View class="flex-row items-center gap-2 py-1">
            <View class="h-2 w-2 rounded-full bg-obf-brand-dot"/>
            <Copy size={15} muted>正在回复…</Copy>
          </View> : null}
        {message.savedMemories?.length ? <View class="pt-1 gap-1.5">
          {message.savedMemories.map(note => {
            const exists = () => p.state.memories.some(m => m.id === note.id);
            const busy = () => memoryWrites()[note.id] === "pending";
            return <View class="rounded-2xl border border-border bg-card/90 px-3 py-2 flex-row items-center gap-2">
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
            class="self-start min-h-9 rounded-full bg-secondary/85 px-3 flex-row items-center gap-1.5 active:opacity-70">
            <ControlIcon name="memory" size={13} tone="link"/>
            <Copy size={12} bold class="text-obf-link">
              {expandedCitations()[message.id] ? "收起记忆参考" : `参考了 ${message.referencedMemories.length} 条记忆 ›`}
            </Copy>
          </Button>
          {expandedCitations()[message.id] ? <View class="rounded-2xl border border-border bg-card/90 p-3 gap-2">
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
        {!message.streaming && message.text && selectedMessageId() === message.id ? <View class="flex-row items-center gap-2 pt-0.5">
          <Button testID={"copy-reply-" + message.id} accessibilityLabel="复制回复"
            onPress={() => void copyAssistantText(message)}
            class="min-h-10 px-3.5 rounded-full bg-card border border-border flex-row items-center gap-1.5 active:bg-secondary">
            <ControlIcon name={copiedMessageId() === message.id ? "check" : "copy"} size={14} tone={copiedMessageId() === message.id ? "link" : "muted"}/>
            <Copy size={13} muted={copiedMessageId() !== message.id} bold={copiedMessageId() === message.id}
              class={copiedMessageId() === message.id ? "text-obf-link" : ""}>
              {copiedMessageId() === message.id ? "已复制" : "复制全文"}
            </Copy>
          </Button>
          {!isStreamingHere() && modelConfig().ready && findSourceUserMessage(message) ? <Button testID={"regen-reply-" + message.id} accessibilityLabel="重新回答"
            onPress={() => { selectedMessageId.set(null); regenerateReply(message); }}
            class="min-h-10 px-3.5 rounded-full bg-card border border-border flex-row items-center gap-1.5 active:bg-secondary">
            <ControlIcon name="refresh" size={14} tone="link"/>
            <Copy size={13} bold class="text-obf-link">重新回答</Copy>
          </Button> : null}
        </View> : null}
      </View> : <View role={hasActions ? "button" : undefined} focusable={hasActions}
        testID={hasActions ? "message-actions-" + message.id : undefined}
        onPress={hasActions ? () => toggleMessage(message.id) : undefined}
        onLongPress={hasActions ? () => selectedMessageId.set(message.id) : undefined}
        class={`max-w-[85%] px-4 py-2.5 gap-1.5 ${mine
          ? "rounded-[20px] rounded-br-[6px] bg-accent"
          : "rounded-[20px] rounded-bl-[6px] bg-card/90 border border-border"}`}>
        {message.toolNote ? <Copy size={11} bold class="text-obf-link">{message.toolNote}</Copy> : null}
        {message.attachments?.length ? <View class="gap-1.5">
          {message.attachments.filter(att => att.kind === "image" && imagePreviews.has(att.id)).length ? <View class="flex-row flex-wrap gap-1.5">
            {message.attachments.filter(att => att.kind === "image" && imagePreviews.has(att.id)).map(att =>
              <Image src={imagePreviews.get(att.id)!} style={{ objectFit: "cover" }}
                class="w-40 h-40 rounded-2xl border border-border"/>)}
          </View> : null}
          {message.attachments.filter(att => att.kind !== "image" || !imagePreviews.has(att.id)).length ? <View class="flex-row flex-wrap gap-1.5">
            {message.attachments.filter(att => att.kind !== "image" || !imagePreviews.has(att.id)).map(att => <View class="rounded-xl bg-card border border-border px-2.5 py-1 flex-row items-center gap-1.5">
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
        testID="quote-to-draft" class="min-h-11 justify-center rounded-full border border-border bg-card px-4 active:opacity-60"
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
        class="min-h-11 flex-row items-center gap-1 rounded-full bg-card border border-border px-3.5 active:opacity-60">
        <Copy size={13} bold class="text-obf-link">{saved()?.archivedAt !== undefined ? "查看已收起的草稿" : "查看草稿"} ›</Copy>
      </Button> : null}
      {editable && selectedMessageId() === message.id ? <View class="flex-row gap-2">
        <View role="button" focusable class="min-h-11 justify-center rounded-full bg-card border border-border px-3.5 active:opacity-60"
          disabled={memoryWrites()["memo-" + message.id] === "pending"} onPress={() => memoSaved() ? p.onOpenHub() : void saveMemo(message)}>
          <Copy size={13} muted>{memoSaved() ? "已留作备忘" : memoryWrites()["memo-" + message.id] === "failed" ? "重试保存" : "留作备忘"}</Copy>
        </View>
        {!previous() && !saved() ? <Button testID={"save-message-" + message.id}
          onPress={() => saveMessageDraft(message)} class="min-h-11 justify-center rounded-full bg-card border border-border px-3.5 active:opacity-60">
          <Copy size={13} bold class="text-obf-link">存为草稿</Copy>
        </Button> : null}
      </View> : null}
    </View>;
  }

  function historyVeilForThread(id: string) {
    const saved = chatReadingPositions.get(id);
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
    let openingAtEnd = initialIndex < 0;
    let sequence = 0;

    function followLatest() {
      sequence++;
      readingAfter.set(null);
      removeChatReadingPosition(id);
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
      const request = ++sequence;
      void list.measureScrollPosition().then(position => {
        if (request !== sequence || !position) return;
        const first = items[position.index];
        if (first) saveChatReadingPosition(id, { firstId: first.id, offset: position.offset, lastId });
      });
    }

    let swipeStartY = 0;
    const threadLabel = () => (conversation().kind === "primary" ? "与毕方对话" : conversation().title);

    return <View
      ref={node => { veilRef = node; }}
      testID="world-dialogue-veil"
      class="absolute left-0 right-0 bottom-0 rounded-t-[30px] overflow-hidden bg-background/80 border-t border-border/60"
      style={{
        top: safeArea().top + 56,
        backdropFilter: "blur(24px)",
      }}>
      {/* Swipe-down dismissible frosted veil header */}
      <View
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={e => { swipeStartY = e.pageY; }}
        onResponderRelease={e => {
          if (e.pageY - swipeStartY > 36) {
            Keyboard.dismiss();
            switchMode("ambient");
          }
        }}
        class="px-4 pt-2.5 pb-2 border-b border-border/40 gap-1.5">
        <View class="items-center">
          <View class="h-1 w-10 rounded-full bg-border"/>
        </View>
        <View class="flex-row items-center justify-between gap-2">
          <Button
            testID="veil-switch-thread"
            onPress={() => { Keyboard.dismiss(); p.onOpenHub(); }}
            class="min-h-8 flex-row items-center gap-1.5 px-2 rounded-full active:bg-secondary/60">
            <ControlIcon name={conversation().kind === "topic" ? "topic" : "chat"} size={15} tone="link"/>
            <Copy size={14} bold>{threadLabel()}</Copy>
            <ControlIcon name="down" size={14} tone="muted"/>
          </Button>
          <Button
            testID="veil-collapse"
            accessibilityLabel="收起对话遮罩"
            onPress={() => {
              Keyboard.dismiss();
              switchMode("ambient");
            }}
            class="min-h-8 rounded-full bg-secondary/80 px-3 flex-row items-center gap-1 active:opacity-70">
            <Copy size={12} bold muted>收起</Copy>
            <ControlIcon name="down" size={13} tone="muted"/>
          </Button>
        </View>
      </View>

      <List testID="chat-history" class="flex-1" contentClass="px-4 gap-3"
        contentStyle={{
          paddingTop: 14,
          paddingBottom: composerHeight() + bottomInset() + 18,
        }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        each={messages()}
        keyExtractor={item => item.id}
        estimatedItemSize={54}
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
              requestAnimationFrame(() => requestAnimationFrame(() => {
                if (!openingAtEnd || id !== threadId()) return;
                openingAtEnd = false;
                list?.scrollToEnd({ animated: false });
              }));
            }
          }
        }}
        onScrollDragStart={() => { openingAtEnd = false; }}
        onScroll={remember}
        header={() => <View>
          {!messages().length ? (direct() ? <View class="items-center py-8">
            <View class="rounded-full bg-card/85 border border-border px-4 py-2">
              <Copy size={14} muted>{"和" + conversation().title + "的私聊"}</Copy>
            </View>
          </View> : !ready() ? <View class="my-3 rounded-3xl border border-border bg-card/90 p-5 gap-3">
            <View class="flex-row items-center gap-2">
              <View class="h-8 w-8 rounded-xl bg-accent items-center justify-center">
                <ControlIcon name="cpu" size={17} tone="accent"/>
              </View>
              <Copy size={16} bold>{authState().signedIn ? "选择模型即可开始自由对话" : "连接模型后解锁对话能力"}</Copy>
            </View>
            <Copy size={14} muted>
              {authState().signedIn
                ? "账号已登录，在工作台选好模型即可对话。"
                : "现在是基础陪伴模式，你可以随时在房间互动、记便签与种目标；去工作室连接模型后就能自由聊天与远程协助。"}
            </Copy>
            <View role="button" focusable testID="empty-configure-model"
              onPress={() => { Keyboard.dismiss(); navigation.push({ name: "model_setup" }); }}
              class="self-start min-h-10 rounded-full bg-primary px-5 justify-center active:opacity-80">
              <Copy size={13} bold class="text-primary-foreground">连接模型 ›</Copy>
            </View>
          </View> : <View class="py-6 gap-4">
            <View class="items-center gap-1.5 px-4">
              <Copy size={19} bold>今天想聊点什么？</Copy>
              <Copy size={13} muted class="text-center">直接说出你的目标，需要查电脑或发消息前都会先确认。</Copy>
            </View>
            <View class="gap-2">
              {STARTER_PROMPTS.map(starter => <Button
                onPress={() => { hapticSelection(); editDraft(starter.prompt); }}
                class="min-h-11 rounded-2xl border border-border bg-card/85 px-4 py-2.5 flex-row items-center justify-between gap-2 active:bg-secondary">
                <Copy size={14} class="min-w-0 flex-1">{starter.label}</Copy>
                <ControlIcon name="chevron" size={16} tone="muted"/>
              </Button>)}
            </View>
          </View>) : null}
        </View>}
        footer={() => <View class="gap-2.5">
          {interruptions().map(item =>
            <RecoveryCard item={item}/>)}
        </View>}>
        {item => <View>{renderFullMessage(item())}</View>}
      </List>

      {readingAfter() ? <View class="absolute left-0 right-0 items-center"
        style={{ bottom: bottomInset() + composerHeight() + 10, pointerEvents: "box-none" }}>
        <Button testID="chat-latest" onPress={() => jumpToLatest()}
          class={`h-9 px-4 rounded-full items-center justify-center active:opacity-70 ${glassPillClass}`}
          style={glassPillStyle}>
          <Copy size={12} bold class="text-obf-link">{updates() ? updates() + " 条新消息 ↓" : "回到最新 ↓"}</Copy>
        </Button>
      </View> : null}
    </View>;
  }

  function composerForThread(id: string) {
    const status = () => directSendState()[id];
    const listeningHere = () => speechState().active && speechState().conversationId === id;
    const speechErrorHere = () => !speechState().active && speechState().conversationId === id ? speechState().error : null;

    return <View class="gap-1.5" style={{ pointerEvents: "box-none" }}
      onLayout={e => composerHeight.set(Math.max(58, Math.round(e.bounds.size.height)))}>
      {showSetup() ? <View class={`rounded-2xl px-3.5 py-2.5 flex-row items-center justify-between gap-2.5 ${glassPillClass}`} style={glassPillStyle}>
        <Copy size={12} class="flex-1">
          毕方目前处于基础陪伴模式。前往工作室连接模型后，即可解锁自由对话与远程协作。
        </Copy>
        <Button testID="configure-model-from-world"
          onPress={() => {
            blockedDraft.set(null);
            p.onOpenStudioModel();
          }}
          class="min-h-8 rounded-full bg-primary px-3 justify-center active:opacity-80">
          <Copy size={12} bold class="text-primary-foreground">去连接模型 ›</Copy>
        </Button>
        <Button onPress={() => blockedDraft.set(null)} class="min-h-8 px-1.5 justify-center">
          <Copy size={12} muted>收起</Copy>
        </Button>
      </View> : null}

      {runtimeNotice() && !showSetup() ? <View class="rounded-2xl bg-obf-warning/95 px-3.5 py-2 flex-row items-center justify-between gap-2">
        <Copy size={12} class="text-obf-warning-ink flex-1">{runtimeNotice()}</Copy>
        <Button onPress={() => runtimeNotice.set(null)} class="min-h-8 px-1.5 justify-center">
          <Copy size={12} bold class="text-obf-warning-ink">关闭</Copy>
        </Button>
      </View> : null}

      {status() ? <View class={`px-3 py-1.5 rounded-xl ${glassPillClass}`} style={glassPillStyle}>
        <Copy size={12} muted>{status() === "sending" ? "正在发送…" : status() === "signedOut"
          ? "请先登录，消息尚未发送。" : "未能确认发送结果，请先核对会话，避免重复发送。"}</Copy>
      </View> : null}

      {!direct() && listeningHere() ? <View testID="speech-listening-bar" class={`px-3.5 min-h-11 rounded-2xl flex-row items-center justify-between gap-2 ${glassPillClass}`} style={glassPillStyle}>
        <View class="flex-row items-center gap-2 flex-1 min-w-0">
          <View class="h-2.5 w-2.5 rounded-full bg-destructive"/>
          <Copy size={13} bold lines={1} class="flex-1">正在聆听，说完点停止（不会自动发送）</Copy>
        </View>
        <Button testID="speech-stop" onPress={() => { hapticSelection(); stopVoiceInput(); }}
          class="min-h-8 px-3 rounded-full bg-secondary justify-center active:opacity-70">
          <Copy size={12} bold>停止</Copy>
        </Button>
      </View> : null}

      {!direct() && speechErrorHere() ? <View class="px-3 py-2 rounded-2xl bg-obf-warning/95 flex-row items-center justify-between gap-2">
        <Copy size={12} class="text-obf-warning-ink flex-1">{speechErrorHere()}</Copy>
        {speechErrorHere()?.includes("权限") ? <Button class="min-h-8 px-1.5 justify-center"
          onPress={() => void openUrl("app-settings:").catch(() => {})}>
          <Copy size={12} bold class="text-obf-link">去设置</Copy>
        </Button> : null}
        <Button onPress={cancelVoiceInput} class="min-h-8 px-1.5 justify-center">
          <Copy size={12} bold class="text-obf-warning-ink">关闭</Copy>
        </Button>
      </View> : null}

      {!direct() && discussions()[id] ? <View class={`px-3 min-h-10 rounded-2xl flex-row items-center gap-2 ${glassPillClass}`} style={glassPillStyle}>
        <View class="min-w-0 flex-1"><Copy size={12} muted>本次仅讨论，不访问电脑或执行操作</Copy></View>
        {discussions()[id]?.prepared === chatDrafts()[id] ? <Button testID="discussion-undo"
          class="min-h-9 min-w-10 items-center justify-center active:opacity-60"
          onPress={() => clearDiscussion(id, true)}><Copy size={13} bold class="text-obf-link">撤销</Copy></Button> : null}
      </View> : null}

      {!direct() && attachNotice() ? <View class="px-3 py-2 rounded-2xl bg-obf-warning/95 flex-row items-center justify-between gap-2">
        <Copy size={12} class="text-obf-warning-ink flex-1">{attachNotice()}</Copy>
        <Button onPress={() => attachNotice.set(null)} class="min-h-8 px-1 justify-center">
          <Copy size={12} bold class="text-obf-warning-ink">关闭</Copy>
        </Button>
      </View> : null}

      {!direct() && stagedAttachments().length ? <View class="flex-row flex-wrap gap-1.5">
        {stagedAttachments().map(att => <View class={`flex-row items-center gap-1.5 ${att.kind === "image" && att.localUri ? "rounded-2xl p-1.5" : "rounded-full pl-3 pr-1.5 py-1"} ${glassPillClass}`} style={glassPillStyle}>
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
          class={`min-h-10 rounded-2xl px-3.5 flex-row items-center gap-1.5 active:opacity-80 ${glassPillClass}`}
          style={glassPillStyle}>
          <ControlIcon name="image" size={14} tone="link"/>
          <Copy size={13} bold>图片</Copy>
        </Button>
        <Button testID="attach-file" onPress={() => void pickDocument(id)}
          class={`min-h-10 rounded-2xl px-3.5 flex-row items-center gap-1.5 active:opacity-80 ${glassPillClass}`}
          style={glassPillStyle}>
          <ControlIcon name="paperclip" size={14} tone="link"/>
          <Copy size={13} bold>文档</Copy>
        </Button>
        <Button testID="attach-clipboard-link" onPress={() => void pasteLinkFromClipboard(id)}
          class={`min-h-10 rounded-2xl px-3.5 flex-row items-center gap-1.5 active:opacity-80 ${glassPillClass}`}
          style={glassPillStyle}>
          <ControlIcon name="link" size={14} tone="link"/>
          <Copy size={13} bold>链接</Copy>
        </Button>
        <Button testID="world-new-task" onPress={() => {
          attachMenuOpen.set(false);
          Keyboard.dismiss();
          navigation.push({ name: "new_task", conversationId: id });
        }}
          class={`min-h-10 rounded-2xl px-3.5 flex-row items-center gap-1.5 active:opacity-80 ${glassPillClass}`}
          style={glassPillStyle}>
          <ControlIcon name="now" size={14} tone="link"/>
          <Copy size={13} bold>新建委托</Copy>
        </Button>
      </View> : null}

      <MessageComposer
        expandedDraft={!!discussions()[id] && !keyboardFrame().height}
        sending={status() === "sending"}
        canSend={!direct() && stagedAttachments().length > 0}
        inputID="chat-message-input"
        value={chatDrafts()[id] ?? ""}
        recipient={direct() ? conversation().title : "毕方"}
        onChange={value => {
          if (threadId() !== id) return;
          if (p.mode === "clean" && value) switchMode("ambient");
          editDraft(value);
        }}
        onSend={() => { if (threadId() === id) void send(); }}
        onStop={isStreamingHere() ? () => void cancelBifangTurn(id) : undefined}
        leadingAction={!direct() ? <Button testID="chat-attach" accessibilityLabel="更多操作与附件"
          expanded={attachMenuOpen()}
          onPress={() => {
            hapticSelection();
            attachNotice.set(null);
            attachMenuOpen.set(!attachMenuOpen());
          }}
          class="h-11 w-11 items-center justify-center rounded-full active:bg-secondary/60">
          <ControlIcon name={attachMenuOpen() ? "close" : "plus"} size={19} tone={attachMenuOpen() ? "link" : "default"}/>
        </Button> : null}
        onVoice={isIOS && !direct() && !isStreamingHere() ? () => {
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
      />
    </View>;
  }

  const latestDelivery = computed((): ChatRow | null => {
    const freshId = seenFreshReplyId();
    if (!freshId || dismissedDeliveryId() === freshId) return null;
    return messages().find(m => m.id === freshId && !m.streaming) ?? null;
  });

  const deliveryLabel = (msg: ChatRow): string => {
    if (msg.kind === "miniapp" && msg.miniAppCard) {
      return `小应用已就绪 · ${msg.miniAppCard.title}`;
    }
    if (msg.kind === "artifact") return "新交付物 · 点击查看";
    if (msg.kind === "task") return "任务已更新 · 点击查看";
    if (msg.replyFailure) return "上次回复中断 · 点击查看";
    const clean = (msg.text ?? "").replace(/\s+/g, " ").trim();
    return clean ? (clean.length > 24 ? clean.slice(0, 22) + "…" : clean) : "新回复 · 点击展开";
  };

  const listeningNow = () => speechState().active && speechState().conversationId === threadId();
  const hasSpeechErrorNow = () =>
    !speechState().active && speechState().conversationId === threadId() && !!speechState().error;
  const showTemporaryComposer = () =>
    composerOpen() || showSetup() || hasSpeechErrorNow() || !!discussions()[threadId()] || stagedAttachments().length > 0;
  const dockBottom = () => Math.max(14, safeArea().bottom + 6);
  const unreadTotal = () => p.state.conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0);

  return <View class="absolute inset-0" style={{ pointerEvents: "box-none" }}>
    {/* Full-height translucent frosted veil ONLY when user explicitly opens Dialogue Log or focuses keyboard */}
    {showVeil() ? historyVeilForThread(threadId()) : null}

    {/* Spatial-first floating chips above the minimal dock (no permanent chat wall or frosted bottom slab) */}
    {!showVeil() ? <View class="absolute left-0 right-0 px-4 gap-2 items-center" style={{
      bottom: showTemporaryComposer() || listeningNow() ? bottomInset() + composerHeight() + 10 : dockBottom() + 56,
      pointerEvents: "box-none",
    }}>
      {/* Urgent live approval chip */}
      {liveApprovals().length > 0 ? <Button
        testID="world-chip-approval"
        onPress={() => { hapticSelection(); switchMode("veil"); }}
        class={`min-h-9 rounded-full px-3.5 flex-row items-center gap-1.5 border border-obf-warning-ink/30 active:opacity-80 ${isIOS ? "bg-obf-warning/85" : "bg-obf-warning"}`}
        style={glassPillStyle}>
        <ControlIcon name="shield" size={14} tone="warning"/>
        <Copy size={12} bold class="text-obf-warning-ink">
          有 {liveApprovals().length} 项操作待确认 · 去审批 ›
        </Copy>
      </Button> : null}

      {/* Live thinking pill or single dismissible delivery chip */}
      {isStreamingHere() ? <View
        testID="world-chip-thinking"
        class={`min-h-9 rounded-full px-3.5 flex-row items-center gap-2 ${glassPillClass}`}
        style={glassPillStyle}>
        <View class="h-2 w-2 rounded-full bg-obf-brand-dot"/>
        <Copy size={12} muted>毕方正在思考…</Copy>
      </View> : latestDelivery() ? <View
        testID="world-chip-delivery"
        class={`max-w-[92%] min-h-9 rounded-full pl-3.5 pr-1 flex-row items-center gap-1 ${glassPillClass}`}
        style={glassPillStyle}>
        <Button
          onPress={() => {
            hapticSelection();
            const d = latestDelivery();
            if (d) dismissedDeliveryId.set(d.id);
            switchMode("veil");
          }}
          class="min-h-9 flex-row items-center gap-1.5 active:opacity-75">
          <ControlIcon name={latestDelivery()!.kind === "miniapp" ? "apps" : "chat"} size={13} tone="link"/>
          <Copy size={12} bold lines={1} class="max-w-[210px]">{deliveryLabel(latestDelivery()!)}</Copy>
          <ControlIcon name="chevron" size={12} tone="muted"/>
        </Button>
        <Button
          accessibilityLabel="关闭提示"
          onPress={() => {
            hapticSelection();
            dismissedDeliveryId.set(latestDelivery()!.id);
          }}
          class="h-7 w-7 rounded-full items-center justify-center active:opacity-60">
          <ControlIcon name="close" size={12} tone="muted"/>
        </Button>
      </View> : null}
    </View> : null}

    {/* Bottom control: full composer in veil/on-demand/listening, else ultra-minimal floating Liquid Glass dock */}
    {showVeil() ? (
      <View class="absolute left-0 right-0 px-3.5" style={{ bottom: bottomInset(), pointerEvents: "box-none" }}>
        {composerForThread(threadId())}
      </View>
    ) : listeningNow() ? (
      <View class="absolute left-0 right-0 px-3.5" style={{ bottom: bottomInset(), pointerEvents: "box-none" }}>
        <VoiceComposer
          value={voiceDraft()}
          startedAt={speechState().startedAt}
          readLevel={speechSource.level}
          onCancel={() => { hapticSelection(); cancelVoiceInput(); }}
          onFinish={() => { hapticSelection(); stopVoiceInput(); }}
        />
      </View>
    ) : showTemporaryComposer() ? (
      <View class="absolute left-0 right-0 px-3.5 gap-1.5" style={{ bottom: bottomInset(), pointerEvents: "box-none" }}>
        <View class="flex-row justify-end">
          <Button
            testID="world-composer-collapse"
            accessibilityLabel="收起输入框"
            onPress={() => {
              hapticSelection();
              Keyboard.dismiss();
              blockedDraft.set(null);
              attachMenuOpen.set(false);
              composerOpen.set(false);
            }}
            class={`min-h-7 rounded-full px-2.5 flex-row items-center gap-1 active:opacity-70 ${glassPillClass}`}
            style={glassPillStyle}>
            <Copy size={11} muted>收起</Copy>
            <ControlIcon name="down" size={11} tone="muted"/>
          </Button>
        </View>
        {composerForThread(threadId())}
      </View>
    ) : (
      <View class="absolute left-0 right-0 items-center" style={{ bottom: dockBottom(), pointerEvents: "box-none" }}>
        <View
          testID="world-spatial-dock"
          class={`h-12 rounded-full px-1.5 flex-row items-center gap-1 ${glassPillClass}`}
          style={{
            ...(glassPillStyle ?? {}),
            boxShadow: "0 10px 28px rgba(0,0,0,0.16)",
          }}>
          {isIOS && !direct() ? (
            <Button
              testID="world-dock-voice"
              accessibilityLabel="语音对话"
              onPress={() => {
                hapticSelection();
                attachMenuOpen.set(false);
                attachNotice.set(null);
                void startVoiceInput(threadId());
              }}
              class="h-9 w-9 rounded-full bg-primary items-center justify-center active:opacity-80">
              <ControlIcon name="mic" size={17} tone="inverted"/>
            </Button>
          ) : null}
          <Button
            testID="world-dock-input"
            accessibilityLabel="对毕方说一句"
            onPress={() => {
              hapticSelection();
              composerOpen.set(true);
            }}
            class="h-9 rounded-full px-3.5 flex-row items-center gap-1.5 active:bg-secondary/60">
            <Copy size={13} bold>说一句</Copy>
          </Button>
          <View class="w-[1px] h-4 bg-border/60"/>
          <Button
            testID="world-dock-log"
            accessibilityLabel="对话记录"
            onPress={() => {
              hapticSelection();
              switchMode("veil");
            }}
            class="h-9 w-9 rounded-full items-center justify-center active:bg-secondary/60">
            <View style={{ position: "relative" }}>
              <ControlIcon name="chat" size={17}/>
              {unreadTotal() > 0 || seenFreshReplyId() && dismissedDeliveryId() !== seenFreshReplyId() ? (
                <View
                  class="h-2 w-2 rounded-full bg-obf-brand-dot"
                  style={{ position: "absolute", top: -2, right: -3 }}
                />
              ) : null}
            </View>
          </Button>
        </View>
      </View>
    )}
  </View>;
}
