import {
  Clipboard,
  computed,
  effect,
  Image,
  Keyboard,
  safeArea,
  keyboardFrame,
  lifecycle,
  List,
  openUrl,
  Picker,
  platform,
  Scroll,
  signal,
  token,
  View,
  windowSize,
  type ListRef,
} from "nsh";
import { Button, Input, NavPage, Sheet, Tab, Tabs } from "nsh/base";
import { arrayBufferToBase64, MAX_IMAGE_FILE_BYTES } from "../domain/attachments";
import {
  activeCommunityMilestone,
  buildCommunityChatRows,
  buildCommunityChatTimeline,
  buildThreadReplyRows,
  canRevokeCommunityMessage,
  DEFAULT_COMMUNITY_URL,
  dmSpaceForUser,
  formatCommunityQuoteReply,
  messagesWithAgents,
  pendingCommunityProposals,
  roleLabel,
  totalCommunityUnread,
  type CommunityChatDisplayRow,
  type CommunityChatMessage,
} from "../domain/communityWorld.ts";
import { MessageEmblem } from "../ui/IslandPortrait";
import { ImConnectionNotice, IslandAvatar, IslandConversations, IslandPostmark, UnreadCount } from "./IslandMessages";
import { BifangSprite } from "./BifangCompanion";
import { RichText } from "./RichText";
import { CommunityChatRow } from "./CommunityChatRow";
import { deriveHouseNumber, type RoomId, type VisitingCabinHost } from "../domain/world.ts";
import { avatarIdForCharacter } from "../domain/appearance.ts";
import { skinForUser } from "../domain/communityWorld.ts";
import { closeInAppAuthSession, inAppAuthSession } from "../screens/accountSignIn";
import {
  cancelCommunitySignIn,
  communityAvatarMap,
  communityBusy,
  communityChatDirectory,
  communityChatLoading,
  communityChatTransport,
  communityDrafts,
  communityCreatingIssue,
  communityDecidingProposalId,
  communityError,
  communityFilePreviewMap,
  communityImIndex,
  communityImPaused,
  loadCommunityIssues,
  communityLocalPersonas,
  communityMessagesBySpace,
  communityRestore,
  communityRevokeOffsetMs,
  communitySending,
  communitySnapshot,
  communityStatus,
  communitySyncing,
  communityThreadBroadcastByRoot,
  communityUploadingFile,
  communityVotingIssueId,
  decideCommunityIssueProposal,
  ensureCommunityFilePreview,
  hapticSelection,
  hapticSuccess,
  pollCommunitySignIn,
  refreshCommunityChat,
  refreshCommunitySnapshot,
  restoreCommunity,
  revokeCommunityChatMessage,
  enqueueCommunityText,
  takeUnconfirmedText,
  sendCommunityChatImage,
  setCommunityThreadBroadcast,
  signInCommunityLocal,
  signOutCommunity,
  startCommunitySignIn,
  submitCommunityIssue,
  toggleCommunityReaction,
  voteCommunityIssue,
} from "../store";
import { ControlIcon, Copy } from "../ui";

export type CommunityTabKey = "lobby" | "members" | "issues" | "roadmap";
type IssueCategory = "feature" | "bug" | "perf";

const LOCAL_DEV_URL = "http://127.0.0.1:4318";

const ISSUE_CATEGORIES: readonly { key: IssueCategory; label: string }[] = [
  { key: "feature", label: "功能建议" },
  { key: "bug", label: "缺陷" },
  { key: "perf", label: "性能" },
];

function formatSyncAge(fetchedAt: number): string {
  const sec = Math.max(0, Math.floor((Date.now() - fetchedAt) / 1000));
  if (sec < 10) return "刚刚同步";
  if (sec < 60) return `${sec} 秒前`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} 分钟前`;
  return `${Math.floor(min / 60)} 小时前`;
}

function issueStatusLabel(status: string): string {
  const s = status.toLowerCase();
  if (s === "open") return "待处理";
  if (s === "in_progress" || s === "doing" || s === "developing") return "进行中";
  if (s === "closed" || s === "done" || s === "released") return "已完成";
  return status;
}

function milestoneStateLabel(state: string): string {
  const s = state.toLowerCase();
  if (s === "in_progress" || s === "active" || s === "进行中") return "进行中";
  if (s === "released" || s === "published" || s === "closed" || s === "已发布") return "已发布";
  return "规划中";
}

function digestKindLabel(kind: string): string {
  if (kind === "bug") return "问题";
  if (kind === "feature" || kind === "suggestion") return "建议";
  if (kind === "praise") return "好评";
  return "反馈";
}

export function CommunitySheet(p: {
  open: boolean;
  embedded?: boolean;
  nativePage?: boolean;
  bottomInset?: number;
  initialTab?: CommunityTabKey;
  tab?: CommunityTabKey;
  chatSpace?: string;
  onTabChange?: (tab: CommunityTabKey) => void;
  onChatSpaceChange?: (space: string) => void;
  onClose: () => void;
  onBackToList?: () => void;
  onConnected?: (speech: string) => void;
  onMessageSent?: (speech: string) => void;
  onLocateAgent?: (agentId: string, room: RoomId) => void;
  onVisitCabin?: (host: VisitingCabinHost) => void;
}) {
  const urlDraft = signal(communityStatus().baseUrl || DEFAULT_COMMUNITY_URL);
  const localTab = signal<CommunityTabKey>(p.initialTab ?? "members");
  const localChatSpace = signal<string>(p.chatSpace ?? "lobby");

  const showSpaces = signal(false);
  const showServer = signal(false);

  const ownerId = computed(() => communityChatDirectory()?.currentUserId ?? communityStatus().currentUserId);
  let draftOwner = ownerId();
  const chatComposing = signal(false);
  const chatInputHeight = signal(38);
  const selectedMessageId = signal<string | null>(null);
  const copiedMessageId = signal<string | null>(null);
  const replyTarget = signal<{ senderName: string; text: string } | null>(null);
  const activeThreadRootId = signal<string | null>(null);
  const stagedImage = signal<{ name: string; mimeType: string; dataBase64: string; localUri: string } | null>(null);
  const mentionPickerOpen = signal(false);
  const reading = signal<string | null>(null);
  const lightboxImage = signal<{ uri: string; name: string } | null>(null);
  const memberFilter = signal<"all" | "online">("all");
  const expandedIssueId = signal<string | null>(null);
  const pollIntervalSec = signal(3);
  let copyResetTimer: ReturnType<typeof setTimeout> | undefined;

  // Inline issue composer (standalone or converted from a lobby message)
  const issueFormOpen = signal(false);
  const issueCategory = signal<IssueCategory>("feature");
  const issueTitleDraft = signal("");
  const issueTextDraft = signal("");
  const issueSourceMsgId = signal<string | null>(null);
  const issueSourceExcerpt = signal<string | null>(null);

  let chatListRef: ListRef | undefined;

  const activeTab = (): CommunityTabKey => p.tab ?? localTab();
  const activeSpace = (): string => p.chatSpace ?? localChatSpace();
  const draftKey = computed(() => activeThreadRootId() ? JSON.stringify([activeSpace(), activeThreadRootId()]) : activeSpace());
  const chatDraft = () => communityDrafts()[draftKey()] ?? "";
  function setChatDraft(text: string, key = draftKey()) {
    const drafts = { ...communityDrafts() };
    if (text) drafts[key] = text;
    else delete drafts[key];
    communityDrafts.set(drafts);
  }
  const isConnected = computed(() => communityStatus().connected && communitySnapshot() !== null);
  const activeMessages = computed<CommunityChatMessage[]>(() => {
    const sp = activeSpace();
    const imRows = communityMessagesBySpace()[sp] ?? [];
    return messagesWithAgents(imRows, communityChatDirectory(), sp);
  });
  const timelineData = computed(() =>
    buildCommunityChatTimeline(activeMessages(), communityChatDirectory()?.currentUserId ?? ""),
  );
  const activeThreadEntry = computed(() => {
    const rootId = activeThreadRootId();
    if (!rootId) return null;
    return timelineData().byId.get(rootId) ?? null;
  });
  const chatRows = computed<CommunityChatDisplayRow[]>(() => {
    const threadEntry = activeThreadEntry();
    const myId = communityChatDirectory()?.currentUserId ?? "";
    if (threadEntry) {
      const parentRow: CommunityChatDisplayRow = {
        message: threadEntry.message,
        showTimeDivider: true,
        timeDividerLabel: "讨论串主消息",
        groupStart: true,
        groupEnd: true,
        reactions: threadEntry.reactions,
        replies: [],
        replyCount: 0,
        lastReplyTime: null,
        threadBacklink: null,
      };
      const replyRows = buildThreadReplyRows(threadEntry.replies, Date.now(), timelineData().reactionsById);
      return threadEntry.missing ? replyRows : [parentRow, ...replyRows];
    }
    return buildCommunityChatRows(activeMessages(), Date.now(), myId);
  });

  const maxHeight = () => Math.round(windowSize().height * 0.80);
  const kbHeight = () => Math.max(0, keyboardFrame().height);
  const isIOS = platform.os === "ios";
  const isLobbyTab = () => activeTab() === "lobby";
  const im = () => p.embedded && isLobbyTab();
  const showingCache = () => communityImPaused() || (!!im() && !communitySnapshot() && !!communityChatDirectory());
  const showDirectory = () => im() && showSpaces();
  const otherUnread = computed(() => communityImIndex().reduce((count, item) =>
    item.space !== activeSpace() && (item.space.startsWith("dm:") || item.space === "lobby") && item.newest > item.read
      ? count + item.newest - item.read : count, 0));
  const scrollHeight = () => Math.max(140, maxHeight() - (isLobbyTab() ? 286 : 162) - kbHeight());

  function scrollChatToEnd(animated = false) {
    requestAnimationFrame(() => {
      chatListRef?.scrollToEnd({ animated });
    });
  }

  function setActiveTab(next: CommunityTabKey) {
    showSpaces.set(false);
    if (p.onTabChange) p.onTabChange(next);
    else {
      localTab.set(next);
      if (next === "lobby") void refreshCommunityChat(activeSpace(), { markAsRead: true, silent: true });
    }
    if (next === "lobby") scrollChatToEnd(false);
  }

  // Reset transient composer controls as well as drafts on account changes.
  effect(() => {
    const owner = ownerId();
    if (draftOwner === owner) return;
    draftOwner = owner;
    communityDrafts.set({});
    queueMicrotask(() => {
      if (draftOwner !== owner) return;
      stagedImage.set(null);
      replyTarget.set(null);
      setThread(null);
      selectedMessageId.set(null);
      lightboxImage.set(null);
      reading.set(null);
      showSpaces.set(false);
    });
  });

  function setActiveSpace(space: string) {
    showSpaces.set(false);
    if (space === activeSpace() && !activeThreadRootId()) return;
    selectedMessageId.set(null);
    replyTarget.set(null);
    setThread(null);
    stagedImage.set(null);
    mentionPickerOpen.set(false);
    lightboxImage.set(null);
    if (p.onChatSpaceChange) p.onChatSpaceChange(space);
    else {
      localChatSpace.set(space);
      void refreshCommunityChat(space, { markAsRead: true, silent: false });
    }
    scrollChatToEnd(false);
  }

  function openMentionInLobby(name: string) {
    hapticSelection();
    if (activeSpace() !== "lobby") {
      setActiveSpace("lobby");
    }
    setChatDraft(`@${name} `);
    setActiveTab("lobby");
  }

  function openDirectMessage(userId: string) {
    const sp = dmSpaceForUser(userId);
    setActiveSpace(sp);
    setActiveTab("lobby");
  }

  function resetIssueForm() {
    issueFormOpen.set(false);
    issueCategory.set("feature");
    issueTitleDraft.set("");
    issueTextDraft.set("");
    issueSourceMsgId.set(null);
    issueSourceExcerpt.set(null);
  }

  function openIssueFromLobbyMessage(messageId: string, text: string) {
    const trimmed = text.replace(/\s+/g, " ").trim();
    issueCategory.set("feature");
    issueTitleDraft.set(trimmed.slice(0, 40));
    issueTextDraft.set(text.trim());
    issueSourceMsgId.set(messageId);
    issueSourceExcerpt.set(trimmed.slice(0, 48));
    issueFormOpen.set(true);
    setActiveTab("issues");
  }

  async function handleSubmitIssue() {
    const title = issueTitleDraft().trim();
    const text = issueTextDraft().trim();
    if (!title || !text) return;
    hapticSelection();
    const s = communitySnapshot();
    const activeMs = s ? activeCommunityMilestone(s) : null;
    const created = await submitCommunityIssue({
      title,
      text,
      category: issueCategory(),
      milestoneId: activeMs?.id,
      sourceMessageId: issueSourceMsgId() ?? undefined,
    });
    if (created) {
      hapticSuccess();
      resetIssueForm();
      p.onMessageSent?.("新议题已同步到小岛待办墙～");
    }
  }

  async function handleDecideProposal(issueId: string, proposalId: string, approve: boolean) {
    hapticSelection();
    const ok = await decideCommunityIssueProposal(issueId, proposalId, approve);
    if (ok) {
      hapticSuccess();
      p.onMessageSent?.(approve ? "已确认方案并写入决定记录～" : "已退回提案，等待重新整理");
    }
  }

  function handleClose() {
    expandedIssueId.set(null);
    selectedMessageId.set(null);
    replyTarget.set(null);
    setThread(null);
    stagedImage.set(null);
    mentionPickerOpen.set(false);
    lightboxImage.set(null);
    p.onClose();
  }

  async function handlePickImage() {
    hapticSelection();
    try {
      const picked = await Picker.pickImages({
        multiple: false,
        maxDimension: 1280,
        quality: 0.78,
        format: "compatible",
      });
      if (!picked.length) return;
      const item = picked[0]!;
      if (item.file.size > MAX_IMAGE_FILE_BYTES) {
        communityError.set("图片超过 2 MB，请换一张小一点的图重试");
        return;
      }
      const rawMime = (item.file.type || "").toLowerCase();
      const mimeType =
        rawMime === "image/png" || rawMime === "image/webp" || rawMime === "image/gif"
          ? rawMime
          : "image/jpeg";
      const dataBase64 = arrayBufferToBase64(await item.file.arrayBuffer());
      stagedImage.set({
        name: item.file.name || `photo-${Date.now()}.${mimeType === "image/png" ? "png" : "jpg"}`,
        mimeType,
        dataBase64,
        localUri: `data:${mimeType};base64,${dataBase64}`,
      });
    } catch {
      communityError.set("未能打开相册，请稍后重试");
    }
  }

  function setThread(rootId: string | null) {
    chatComposing.set(false);
    chatInputHeight.set(38);
    activeThreadRootId.set(rootId);
  }

  // Marked text belongs to the native input. Give each conversation and
  // thread a fresh input and discard late events from the previous one.
  function inputForDraft(key: string, owner: string | null) {
    let pending: string | undefined;
    const active = () => key === draftKey() && owner === ownerId();
    return <Input testID="community-chat-input" value={communityDrafts()[key] ?? ""}
      multiline submitBehavior="newline"
      placeholder={activeThreadRootId() ? "回复讨论串…" : chatSpaceInfo().isDm ? "发送私信…"
        : chatSpaceInfo().isIssueSpace ? "参与讨论…" : "和大家聊聊…"}
      onSubmit={() => { if (active()) void handleSendChat(); }}
      onChange={({ value }) => {
        if (!active()) return;
        if (chatComposing()) pending = value;
        else setChatDraft(value, key);
      }}
      onCompositionChange={({ composing }) => {
        if (!active()) return;
        if (!composing && pending !== undefined) {
          setChatDraft(pending, key);
          pending = undefined;
        }
        chatComposing.set(composing);
      }}
      onContentSizeChange={({ size }) => {
        if (active()) chatInputHeight.set(Math.min(108, Math.max(38, size.height)));
      }}
      class="flex-1 min-w-0 px-1.5 text-im-ink"
      style={{ placeholderColor: token("im-muted"), fontSize: 16, lineHeight: 21, height: chatInputHeight(), paddingTop: 9 }}/>;
  }

  async function handleSendChat() {
    if (chatComposing() || communityUploadingFile() || communitySending()) return;
    const key = draftKey();
    const draft = chatDraft();
    const owner = draftOwner;
    const rawText = draft.trim();
    const img = stagedImage();
    if (!rawText && !img) return;
    hapticSelection();
    const sp = activeSpace();
    const rootId = activeThreadRootId();
    const target = replyTarget();
    const broadcast = rootId ? !!communityThreadBroadcastByRoot()[rootId] : false;
    const ex = rootId ? `obf:1:${broadcast ? "both" : "thread"}:${rootId}` : undefined;
    const outgoing = target && !rootId
      ? formatCommunityQuoteReply(target.senderName, target.text, rawText)
      : rawText;

    function clearSubmittedDraft() {
      const unchanged = communityDrafts()[key] === draft;
      if (unchanged) setChatDraft("", key);
      if (activeSpace() !== sp || activeThreadRootId() !== rootId) return;
      if (unchanged) {
        chatInputHeight.set(38);
      }
      if (stagedImage() === img) stagedImage.set(null);
      if (replyTarget() === target) replyTarget.set(null);
      selectedMessageId.set(null);
      mentionPickerOpen.set(false);
      // The user may be reading much older messages. Jump straight to the
      // local bubble and never scroll them again when the server responds.
      scrollChatToEnd(false);
    }

    const receipt = img
      ? sendCommunityChatImage(sp, {
          name: img.name, mimeType: img.mimeType,
          dataBase64: img.dataBase64, caption: outgoing, ex,
        })
      : enqueueCommunityText(sp, outgoing, ex);
    if (!receipt) return;
    if (!img) clearSubmittedDraft();
    const ok = await receipt;
    if (!ok || draftOwner !== owner) return;
    if (img) clearSubmittedDraft();
    if (!p.open || activeSpace() !== sp || activeThreadRootId() !== rootId) return;
    hapticSuccess();
    if (sp === "lobby" && !rootId) p.onMessageSent?.("消息已发到社区大厅～");
  }

  function handleCopyMessage(id: string, text: string) {
    hapticSelection();
    void Clipboard.writeText(text).catch(() => {});
    copiedMessageId.set(id);
    if (copyResetTimer) clearTimeout(copyResetTimer);
    copyResetTimer = setTimeout(() => {
      copiedMessageId.set(null);
      copyResetTimer = undefined;
    }, 1500);
  }

  // A previous official session expired. Only reconnect when the user
  // visits the community, with the normal, cancellable GitHub browser.
  effect(() => {
    if (!p.open || lifecycle() !== "active" || platform.os === "web" || inAppAuthSession()) return;
    if (communityRestore() !== "ready" || !communityStatus().reconnect || communityBusy()) return;
    queueMicrotask(() => {
      if (p.open && lifecycle() === "active" && communityStatus().reconnect && !inAppAuthSession()) {
        void handleStartSignIn(true);
      }
    });
  });

  async function checkAuthorization() {
    const res = await pollCommunitySignIn();
    if (res.status === "authenticated") {
      closeInAppAuthSession();
      hapticSuccess();
      p.onConnected?.("已接入 OpenBitFun 社区，伙伴们正在登岛～");
    } else if (res.status === "denied" || res.status === "expired") {
      closeInAppAuthSession();
    }
  }

  effect(() => {
    if (!p.open || lifecycle() !== "active" || !communityStatus().pendingAuth) return;
    // Also check immediately when returning from the external browser.
    queueMicrotask(() => { void checkAuthorization(); });
    const timer = setInterval(() => void checkAuthorization(), Math.max(2, pollIntervalSec()) * 1000);
    return () => clearInterval(timer);
  });

  effect(() => {
    if (p.open && activeTab() === "issues" && communitySnapshot()?.issuesDeferred) {
      queueMicrotask(() => { void loadCommunityIssues(); });
    }
  });

  // Fast 2.5s incremental sync while actively viewing a chat room
  effect(() => {
    if (!p.open || !isConnected() || communityImPaused() || !isLobbyTab() || showDirectory() || lifecycle() !== "active") return;
    const sp = activeSpace();
    if (p.onBackToList) queueMicrotask(() => {
      if (p.open && isLobbyTab() && activeSpace() === sp) void communityChatTransport.refresh(sp, true);
    });
    const timer = setInterval(() => {
      void communityChatTransport.refresh(sp, { markAsRead: true, silent: true });
    }, 2500);
    return () => clearInterval(timer);
  });

  async function handleStartSignIn(reconnect = false) {
    if (!reconnect) hapticSelection();
    const res = await startCommunitySignIn(reconnect ? DEFAULT_COMMUNITY_URL : urlDraft());
    if (!res) return;
    if (res.mode === "github") {
      if (!p.open || (reconnect && (lifecycle() !== "active" || inAppAuthSession()))) {
        await cancelCommunitySignIn();
        return;
      }
      pollIntervalSec.set(res.intervalSeconds);
      if (platform.os === "web") {
        void openUrl(res.url);
        return;
      }
      inAppAuthSession.set({
        url: res.url,
        onCallback: () => {
          closeInAppAuthSession();
          void checkAuthorization();
        },
        onDismiss: () => {
          closeInAppAuthSession();
          void cancelCommunitySignIn();
        },
      });
    }
  }

  async function handleLocalPersona(baseUrl: string, personaId: string) {
    hapticSelection();
    const ok = await signInCommunityLocal(baseUrl, personaId);
    if (ok) {
      hapticSuccess();
      p.onConnected?.("已接入本机社区，伙伴们正在登岛～");
    }
  }

  async function handleRefresh() {
    hapticSelection();
    await refreshCommunitySnapshot({ issues: activeTab() === "issues" });
    if (activeTab() === "lobby") {
      await refreshCommunityChat(activeSpace(), { markAsRead: true, silent: false, forceFull: true });
      scrollChatToEnd(true);
    }
  }

  async function handleSignOut() {
    hapticSelection();
    closeInAppAuthSession();
    resetIssueForm();
    await signOutCommunity();
  }

  const headerSubtitle = () => {
    const s = communitySnapshot();
    if (communityRestore() !== "ready" || (communityStatus().connected && !s)) return "正在恢复社区连接";
    if (!isConnected() || !s) return "连接社区后，在线伙伴、议题与路线图将同步到小岛";
    const role = roleLabel(s.admin ? "admin" : s.developer ? "developer" : "member");
    return `${s.currentUserName}（${role}）· ${communityBusy() ? "同步中…" : formatSyncAge(s.fetchedAt)}`;
  };

  const tabItems = () => {
    const s = communitySnapshot();
    const onlineCount = s ? s.users.filter(u => u.online && !u.removed).length : 0;
    const totalUnread = totalCommunityUnread(communityImIndex().filter(item => item.space === "lobby"));
    const pendingCount = s?.admin ? pendingCommunityProposals(s).length : 0;
    return [
      { key: "lobby" as CommunityTabKey, label: totalUnread > 0 ? `大厅 (${totalUnread})` : "大厅", alert: false },
      { key: "members" as CommunityTabKey, label: `伙伴 (${onlineCount})`, alert: false },
      {
        key: "issues" as CommunityTabKey,
        label: pendingCount > 0 ? `议题 (${pendingCount}待审)` : s?.issuesDeferred ? "议题" : `议题 (${s?.issues.length ?? 0})`,
        alert: pendingCount > 0,
      },
      { key: "roadmap" as CommunityTabKey, label: "路线图", alert: false },
    ];
  };

  const chatSpaceInfo = () => {
    const s = communitySnapshot();
    const sp = activeSpace();
    const isDm = sp.startsWith("dm:");
    const dmPeerId = isDm ? sp.slice(3) : null;
    const dmPeer = dmPeerId ? communityChatDirectory()?.users.find(u => u.id === dmPeerId) : undefined;
    const issueSpace = !isDm && sp !== "lobby" && s ? s.issues.find(i => i.id === sp) : undefined;
    return { sp, isDm, dmPeerId, dmPeer, issueSpace, isIssueSpace: !!issueSpace };
  };

  function chatHeading() {
    const info = chatSpaceInfo();
    const thread = activeThreadRootId();
    const name = info.dmPeer?.name || info.dmPeerId || "社区伙伴";
    const title = thread ? "讨论串" : info.isDm ? name : info.issueSpace?.title || "社区大厅";
    const online = communitySnapshot()?.users.filter(u => u.online && !u.removed).length ?? 0;
    const detail = showingCache() ? "本地记录" : thread ? `${activeThreadEntry()?.replies.length ?? 0} 条回复`
      : info.isDm ? (info.dmPeer?.online ? "在线" : "离线") : info.isIssueSpace ? "议题讨论"
      : communityChatLoading() ? "同步中…" : `${online} 人在线`;
    return { info, thread, name, title, detail, online };
  }

  function chatHeader() {
    const { info, thread, name, title, detail, online } = chatHeading();
    const back = thread || info.isDm || info.isIssueSpace || p.onBackToList;
    return <View class="flex-row items-center gap-2.5 pr-3 pl-1.5 bg-im-surface border-b border-im-line min-h-16">
      {back ? (
        <Button testID="im-chat-back" accessibilityLabel={thread ? "返回会话" : p.onBackToList ? "返回消息" : "返回大厅"}
          class="h-11 w-11 justify-center items-center active:opacity-60"
          onPress={() => {
            hapticSelection();
            if (thread) {
              setThread(null);
              scrollChatToEnd(false);
            } else if (p.onBackToList) p.onBackToList();
            else setActiveSpace("lobby");
          }}>
          <ControlIcon name="back" size={21}/>
        </Button>
      ) : <IslandPostmark width={98}/>}
      {p.onBackToList && info.sp === "lobby" && !thread ? <MessageEmblem kind="lobby" size={40}/> : null}
      {info.isDm && !thread ? <IslandAvatar name={name} size={40} id={info.sp}
        avatar={info.dmPeer?.avatarVersion ? communityAvatarMap()[info.dmPeer.avatarVersion] : null}/> : null}
      <View class="flex-1 min-w-0 gap-0.5">
        <Copy size={17} bold lines={1} class="text-im-ink">{title}</Copy>
        <View class="flex-row items-center gap-1.5">
          {!thread && !info.isIssueSpace && (info.isDm ? info.dmPeer?.online : online > 0) ?
            <View class="h-[7px] w-[7px] rounded-full bg-[#23BC85]"/> : null}
          <Copy size={12} class="text-im-muted">{detail}</Copy>
        </View>
      </View>
      {p.onBackToList ? (
        info.sp === "lobby" && !thread ? <Button testID="im-lobby-members" accessibilityLabel="查看社区成员"
          onPress={() => { hapticSelection(); Keyboard.dismiss(); setActiveTab("members"); }}
          class="w-11 h-11 items-center justify-center active:opacity-60">
          <ControlIcon name="people" size={23}/>
        </Button> : null
      ) : <Button testID="im-spaces" accessibilityLabel="切换会话" onPress={() => {
        hapticSelection();
        Keyboard.dismiss();
        showSpaces.set(true);
      }} class="min-h-11 flex-row items-center gap-1.5 px-1 active:opacity-65">
        <ControlIcon name="chat" size={18} tone="link"/>
        <Copy size={14} bold class="text-obf-link">会话</Copy>
        {otherUnread() > 0 ? <UnreadCount count={otherUnread()}/> : null}
      </Button>}
    </View>;
  }

  function senderNameForId(id: string): string {
    const u = communityChatDirectory()?.users.find(x => x.id === id);
    if (u?.name) return u.name;
    if (id.startsWith("bot") || id.startsWith("agent")) return "社区助理";
    return id || "成员";
  }

  function renderChatRow(row: CommunityChatDisplayRow) {
    const m = row.message;
    const s = communitySnapshot();
    const sp = activeSpace();
    const info = chatSpaceInfo();
    const inThread = !!activeThreadRootId();
    const directory = communityChatDirectory();
    const user = directory?.users.find(u => u.id === m.senderId);
    const mine = m.senderId === directory?.currentUserId;
    const senderName = user?.name || (m.kind === "agent" ? "社区助理" : m.senderId);
    const avatarUri = () => user?.avatarVersion ? (communityAvatarMap()[user.avatarVersion] ?? null) : null;
    const canConvertToIssue = !info.isDm && !info.isIssueSpace && !mine && !!s?.developer && m.id.startsWith("im-");
    const canDmSender = !!s && !info.isDm && !mine && m.kind !== "agent" && !!m.senderId;
    const canRevoke = !!s && canRevokeCommunityMessage(m, s.currentUserId, Date.now(), communityRevokeOffsetMs());
    const canOpenThread = m.id.startsWith("im-") || /^[a-f0-9]{32}$/.test(m.id);
    const linkedIssueId = s?.imIssues?.[m.id] ?? null;

    return <CommunityChatRow
      row={row}
      mine={mine}
      cached={showingCache()}
      isDm={info.isDm}
      senderName={senderName}
      senderRole={user?.role ?? null}
      avatarUri={avatarUri()}
      baseUrl={directory?.baseUrl || DEFAULT_COMMUNITY_URL}
      filePreviews={communityFilePreviewMap()}
      inThread={inThread}
      senderNameForId={senderNameForId}
      linkedIssueId={linkedIssueId}
      selected={selectedMessageId() === m.id}
      copied={copiedMessageId() === m.id}
      canConvertToIssue={canConvertToIssue}
      canDmSender={canDmSender}
      canRevoke={canRevoke}
      onEditUnconfirmed={() => {
        if (chatComposing() || chatDraft() || stagedImage() || replyTarget()) {
          communityError.set("请先处理输入框中的草稿，再重新编辑这条消息。");
          return;
        }
        const text = takeUnconfirmedText(sp, m.id);
        if (!text) return;
        setChatDraft(text);
        communityError.set(null);
      }}
      onToggleSelect={() => {
        hapticSelection();
        selectedMessageId.set(selectedMessageId() === m.id ? null : m.id);
      }}
      onReply={() => {
        hapticSelection();
        selectedMessageId.set(null);
        if (!inThread && canOpenThread) {
          setThread(m.id);
          replyTarget.set(null);
          scrollChatToEnd(false);
        } else {
          replyTarget.set({ senderName: mine ? "我" : senderName, text: m.text });
        }
      }}
      onRead={text => { Keyboard.dismiss(); reading.set(text); }}
      onCopy={() => handleCopyMessage(m.id, m.text)}
      onDm={() => {
        hapticSelection();
        selectedMessageId.set(null);
        openDirectMessage(m.senderId);
      }}
      onConvertToIssue={() => {
        hapticSelection();
        selectedMessageId.set(null);
        openIssueFromLobbyMessage(m.id, m.text);
      }}
      onRevoke={() => {
        hapticSelection();
        selectedMessageId.set(null);
        void revokeCommunityChatMessage(sp, m.id);
      }}
      onReact={(symbol, existingId) => {
        hapticSelection();
        selectedMessageId.set(null);
        if (isConnected()) void toggleCommunityReaction(sp, m.id, symbol, existingId);
      }}
      onOpenThread={() => {
        hapticSelection();
        selectedMessageId.set(null);
        const targetRoot = row.threadBacklink?.rootId ?? m.id;
        setThread(targetRoot);
        scrollChatToEnd(false);
      }}
      onPreviewImage={(uri, name) => {
        hapticSelection();
        lightboxImage.set({ uri, name });
      }}
      onEnsureFilePreview={(fileId, name) => {
        if (isConnected()) ensureCommunityFilePreview(fileId, name);
      }}
      onOpenUrl={url => {
        void openUrl(url);
      }}
    />;
  }

  function savedPreview() {
    const { preview, previewAt } = communityStatus();
    if (!preview || !previewAt) return null;
    return <View testID="community-saved-preview" class="w-full rounded-2xl border border-border bg-card px-4 py-3 gap-2">
      <View class="flex-row items-center justify-between gap-2">
        <View class="flex-1"><Copy size={14} bold lines={1}>{preview.name}</Copy></View>
        <Copy size={11} muted>{`上次同步 · ${formatSyncAge(previewAt)}`}</Copy>
      </View>
      {preview.members.length ? <View class="gap-1">
        <Copy size={11} muted>社区成员</Copy>
        <Copy size={13} lines={2}>{preview.members.join("  ·  ")}</Copy>
      </View> : null}
      {preview.milestones.length ? <View class="gap-1">
        <Copy size={11} muted>里程碑</Copy>
        <Copy size={13} lines={2}>{preview.milestones.join("  ·  ")}</Copy>
      </View> : null}
      {preview.issues.length ? <View class="gap-1">
        <Copy size={11} muted>议题</Copy>
        {preview.issues.map(title => <Copy size={13} lines={1}>{title}</Copy>)}
      </View> : null}
    </View>;
  }

  const innerContent = () => (p.open || p.embedded) ? <View testID="community-sheet" class={p.embedded ? "flex-1 min-h-0" : "pt-3 pb-[env(safe-area-inset-bottom)]"} style={{ position: "relative" }}>
      {!p.embedded ? <View class="items-center pb-2">
        <View class="h-1 w-10 rounded-full bg-border"/>
      </View> : null}

      {!p.embedded ? <View class="flex-row items-center justify-between px-5 pb-3 border-b border-border/50 gap-2">
        <View class="gap-0.5 flex-1 min-w-0">
          <Copy bold size={18} lines={1}>OpenBitFun 社区</Copy>
          <Copy size={12} muted lines={1}>{headerSubtitle()}</Copy>
        </View>
        <View class="flex-row items-center gap-1.5">
          {isConnected() ? <Button
            testID="community-refresh-button"
            accessibilityLabel="刷新社区状态"
            onPress={() => void handleRefresh()}
            class="h-9 w-9 rounded-full bg-secondary/80 items-center justify-center active:opacity-60">
            <ControlIcon name="refresh" size={16} tone="muted"/>
          </Button> : null}
          <Button
            testID="community-sheet-close"
            accessibilityLabel="关闭"
            onPress={handleClose}
            class="h-9 w-9 rounded-full bg-secondary/80 items-center justify-center active:opacity-60">
            <ControlIcon name="close" size={16} tone="muted"/>
          </Button>
        </View>
      </View> : null}

      {isConnected() || showingCache() ? (
        <View class={p.embedded ? "flex-1 min-h-0" : "gap-0"}>
          {!im() ? <View class="px-5 pt-3 pb-2">
            <Tabs class="flex-row rounded-[15px] bg-im-field p-1 gap-1"
              indicatorClass="inset-y-1 rounded-xl bg-im-surface shadow-sm">
              {tabItems().map(t => {
                const selected = () => activeTab() === t.key;
                return <Tab selected={selected()} testID={"community-tab-" + t.key}
                  onPress={() => { hapticSelection(); setActiveTab(t.key); }}
                  class="flex-1 min-h-9 rounded-xl flex-row gap-1 items-center justify-center active:opacity-75">
                  {t.alert ? <View class="h-1.5 w-1.5 rounded-full bg-obf-warning-ink"/> : null}
                  <Copy size={13} bold={selected()} class={selected() ? "text-im-tint" : "text-im-muted"} lines={1}>{t.label}</Copy>
                </Tab>;
              })}
            </Tabs>
          </View> : null}

          {communityError() && !showingCache() ? (
            <View class="mx-5 mb-2 rounded-2xl bg-obf-warning px-3.5 py-2 flex-row items-center gap-2">
              <ControlIcon name="shield" size={14} tone="warning"/>
              <Copy size={12} class="text-obf-warning-ink flex-1" lines={2}>{communityError()}</Copy>
            </View>
          ) : null}

          {showDirectory() ? (
            <IslandConversations onBack={() => { Keyboard.dismiss(); showSpaces.set(false); }}
              onSelect={space => { hapticSelection(); Keyboard.dismiss(); setActiveSpace(space); }}/>
          ) : isLobbyTab() ? (
            <View class={p.embedded ? "flex-1 min-h-0" : "gap-0"}>
              {p.nativePage ? null : p.embedded ? chatHeader() : <View class="px-5 pb-2 border-b border-border/40 gap-2">
                {(() => {
                  const info = chatSpaceInfo();
                  const s = communitySnapshot();
                  const unreadDmItems = communityImIndex().filter(
                    it => it.space.startsWith("dm:") && it.newest > it.read,
                  );
                  return <View class="gap-2">
                    <View class="flex-row items-center justify-between gap-2">
                      {activeThreadRootId() ? (
                        <Button
                          onPress={() => {
                            hapticSelection();
                            setThread(null);
                            scrollChatToEnd(false);
                          }}
                          class="flex-row items-center gap-1 rounded-full bg-secondary px-3 py-1 active:opacity-75">
                          <Copy size={12} bold class="text-obf-link">‹ 返回会话</Copy>
                        </Button>
                      ) : info.isDm || info.isIssueSpace ? (
                        <Button
                          onPress={() => { hapticSelection(); setActiveSpace("lobby"); }}
                          class="flex-row items-center gap-1 rounded-full bg-secondary px-3 py-1 active:opacity-75">
                          <Copy size={12} bold class="text-obf-link">‹ 返回大厅</Copy>
                        </Button>
                      ) : (
                        <Copy size={12} bold muted>社区大厅 · 实时同步</Copy>
                      )}
                      <Copy
                        size={12}
                        bold={!!activeThreadRootId() || info.isDm || info.isIssueSpace}
                        muted={!activeThreadRootId() && !info.isDm && !info.isIssueSpace}
                        lines={1}
                        class="flex-1 text-right">
                        {activeThreadRootId()
                          ? `讨论串 · ${activeThreadEntry()?.replies.length ?? 0} 条回复`
                          : info.isDm
                            ? `与 ${info.dmPeer?.name || info.dmPeerId} 私信`
                            : info.isIssueSpace
                              ? `议题讨论 ${info.issueSpace!.number ? `#${info.issueSpace!.number} ` : ""}${info.issueSpace!.title}`
                              : communityChatLoading()
                                ? "同步中…"
                                : `${activeMessages().length} 条记录`}
                      </Copy>
                    </View>
                    {!info.isDm && !info.isIssueSpace && unreadDmItems.length > 0 ? (
                      <View class="flex-row flex-wrap gap-1.5">
                        {unreadDmItems.map(it => {
                          const uid = it.space.slice(3);
                          const peerName = s?.users.find(u => u.id === uid)?.name || uid;
                          const cnt = it.newest - it.read;
                          return <Button
                            onPress={() => { hapticSelection(); setActiveSpace(it.space); }}
                            class="rounded-full bg-accent/60 border border-primary/40 px-2.5 py-1 active:opacity-75">
                            <Copy size={11} bold>{`私信 · ${peerName} (${cnt})`}</Copy>
                          </Button>;
                        })}
                      </View>
                    ) : null}
                  </View>;
                })()}
              </View>}

              {/* A recycled cell receives a new row getter value. Read it inside
                  JSX so the bubble and its actions belong to the current message. */}
              <List
                testID="community-chat-list"
                ref={node => { chatListRef = node; }}
                class={p.embedded ? "flex-1 min-h-0 bg-im-paper" : "bg-secondary/45"}
                style={p.embedded ? undefined : { height: scrollHeight() }}
                contentClass="px-4 pt-1 pb-5"
                each={chatRows()}
                keyExtractor={item => item.message.id}
                estimatedItemSize={76}
                initialScrollAtEnd={true}
                maintainVisibleContentPosition={{ autoscrollToBottomThreshold: 60 }}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="interactive"
                header={() => {
                  if (activeMessages().length > 0) return null;
                  const info = chatSpaceInfo();
                  return <View class="px-4 py-8 items-center gap-2">
                    <BifangSprite size={72} mood="awaiting"/>
                    <Copy size={14} muted>
                      {communityChatLoading()
                        ? "正在拉取消息…"
                        : info.isDm
                          ? `开始和 ${info.dmPeer?.name || info.dmPeerId} 的私信对话吧`
                          : info.isIssueSpace
                            ? "这个议题还没有讨论，发第一条想法吧"
                            : "大厅暂时很安静，发第一句打个招呼吧～"}
                    </Copy>
                  </View>;
                }}>
                {row => <>{renderChatRow(row())}</>}
              </List>

              {/* Cached messages can be read before the server verifies this login. */}
              {showingCache() ? <View testID="im-cached-chat" class="items-center pt-3 bg-im-paper"
                style={{ paddingBottom: Math.max(16, safeArea().bottom) }}>
                {communityImPaused() ? <ImConnectionNotice/> : communityError() && !communitySyncing() ?
                  <Button testID="im-retry-history" onPress={() => void refreshCommunitySnapshot()}
                    class="min-h-11 px-4 rounded-full justify-center bg-im-bubble active:opacity-70">
                    <Copy size={14} class="text-im-tint">连接暂不可用，轻点重试</Copy>
                  </Button> : <Copy size={14} class="text-im-muted">正在同步最新消息…</Copy>}
              </View> : <View
                class="px-3.5 pt-2 bg-im-paper"
                style={{ paddingBottom: kbHeight() > 0 ? kbHeight() + 8 : p.embedded ? Math.max(12, safeArea().bottom) : 12 }}>
                {activeThreadRootId() ? (() => {
                  const rootId = activeThreadRootId()!;
                  const broadcast = !!communityThreadBroadcastByRoot()[rootId];
                  const isDm = chatSpaceInfo().isDm;
                  return <View class="mb-2 flex-row items-center justify-between gap-2">
                    <Copy size={11} muted>正在讨论串中回复</Copy>
                    <Button
                      onPress={() => {
                        hapticSelection();
                        setCommunityThreadBroadcast(rootId, !broadcast);
                      }}
                      class={`rounded-full px-2.5 py-1 border flex-row items-center gap-1.5 active:opacity-75 ${
                        broadcast ? "bg-accent border-primary/50" : "bg-secondary/70 border-border/60"
                      }`}>
                      <View class={`h-2 w-2 rounded-full ${broadcast ? "bg-primary" : "bg-border"}`}/>
                      <Copy size={10} bold={broadcast} muted={!broadcast}>
                        {isDm ? "同时发送到会话" : "同时发送到群聊"}
                      </Copy>
                    </Button>
                  </View>;
                })() : null}

                {replyTarget() && !activeThreadRootId() ? (
                  <View class="mb-2 flex-row items-stretch rounded-2xl bg-secondary/80 px-2.5 py-1.5 gap-2">
                    <View class="w-[3px] rounded-full bg-obf-link/80"/>
                    <View class="flex-1 min-w-0">
                      <Copy size={11} bold class="text-obf-link" lines={1}>
                        {`回复 @${replyTarget()!.senderName}`}
                      </Copy>
                      <Copy size={11} muted lines={1}>
                        {replyTarget()!.text.replace(/\s+/g, " ").trim()}
                      </Copy>
                    </View>
                    <Button
                      accessibilityLabel="取消回复"
                      onPress={() => { hapticSelection(); replyTarget.set(null); }}
                      class="h-6 w-6 self-center rounded-full bg-card items-center justify-center active:opacity-60">
                      <ControlIcon name="close" size={12} tone="muted"/>
                    </Button>
                  </View>
                ) : null}

                {stagedImage() ? (
                  <View class="mb-2 rounded-2xl bg-secondary/70 border border-border/60 p-2 flex-row items-center gap-2.5">
                    <View class="h-11 w-11 rounded-xl overflow-hidden border border-border/50">
                      <Image src={stagedImage()!.localUri} style={{ width: 44, height: 44, objectFit: "cover" }}/>
                    </View>
                    <View class="flex-1 min-w-0">
                      <Copy size={12} bold lines={1}>{stagedImage()!.name}</Copy>
                      <Copy size={10} muted>{communityUploadingFile() ? "正在上传…" : "发送时随消息附上"}</Copy>
                    </View>
                    <Button
                      accessibilityLabel="移除图片"
                      onPress={() => { hapticSelection(); stagedImage.set(null); }}
                      class="h-6 w-6 rounded-full bg-card items-center justify-center active:opacity-60">
                      <ControlIcon name="close" size={12} tone="muted"/>
                    </Button>
                  </View>
                ) : null}

                {mentionPickerOpen() && !chatSpaceInfo().isDm ? (() => {
                  const s = communitySnapshot();
                  const peers = (s?.users ?? []).filter(u => !u.removed && u.id !== s?.currentUserId);
                  const connectedAssistants = peers.filter(u => u.connected);
                  return <Scroll horizontal class="mb-2 max-h-10">
                    <View class="flex-row items-center gap-1.5 pb-1">
                      {connectedAssistants.map(u => (
                        <Button
                          onPress={() => {
                            hapticSelection();
                            const cur = chatDraft();
                            setChatDraft(`${cur}${cur && !cur.endsWith(" ") ? " " : ""}@${u.name}的助理 `);
                            mentionPickerOpen.set(false);
                          }}
                          class="rounded-full bg-accent border border-primary/40 px-2.5 py-1 flex-row items-center gap-1 active:opacity-75">
                          <ControlIcon name="now" size={11} tone="link"/>
                          <Copy size={11} bold class="text-obf-link">{`${u.name}的助理`}</Copy>
                        </Button>
                      ))}
                      {peers.map(u => (
                        <Button
                          onPress={() => {
                            hapticSelection();
                            const cur = chatDraft();
                            setChatDraft(`${cur}${cur && !cur.endsWith(" ") ? " " : ""}@${u.name} `);
                            mentionPickerOpen.set(false);
                          }}
                          class="rounded-full bg-card border border-border/70 px-2.5 py-1 flex-row items-center gap-1 active:opacity-75">
                          <View class={`h-1.5 w-1.5 rounded-full ${u.online ? "bg-obf-success" : "bg-border"}`}/>
                          <Copy size={11}>{u.name}</Copy>
                        </Button>
                      ))}
                    </View>
                  </Scroll>;
                })() : null}

                <View
                  class={`rounded-[26px] bg-im-bubble pl-1.5 pr-1.5 py-1 flex-row ${chatInputHeight() > 40 ? "items-end" : "items-center"}`}>
                  <Button
                    testID="community-chat-image-pick"
                    accessibilityLabel="添加图片"
                    disabled={communityUploadingFile()}
                    onPress={() => void handlePickImage()}
                    class={`h-11 w-11 rounded-full items-center justify-center active:opacity-60 ${
                      chatInputHeight() > 40 ? "mb-1" : ""
                    }`}>
                    <ControlIcon name="image" size={23} tone="tint"/>
                  </Button>
                  {!chatSpaceInfo().isDm ? (
                    <Button
                      testID="community-chat-mention"
                      accessibilityLabel="提及成员或助理"
                      onPress={() => {
                        hapticSelection();
                        mentionPickerOpen.set(!mentionPickerOpen());
                      }}
                      class={`h-11 w-11 rounded-full items-center justify-center active:opacity-60 ${
                        chatInputHeight() > 40 ? "mb-1" : ""
                      } ${
                        mentionPickerOpen() ? "bg-accent" : ""
                      }`}>
                      <Copy size={21} bold class="text-im-tint">@</Copy>
                    </Button>
                  ) : null}
                  {inputForDraft(draftKey(), ownerId())}
                  <Button
                    testID="community-chat-send"
                    accessibilityLabel="发送消息"
                    disabled={communitySending() || communityUploadingFile() || chatComposing() || (!chatDraft().trim() && !stagedImage())}
                    onPress={() => void handleSendChat()}
                    class={`h-11 w-11 items-center justify-center active:opacity-80 disabled:opacity-50 ${
                      chatInputHeight() > 40 ? "mb-0.5" : ""
                    }`}>
                    <View class="h-10 w-10 rounded-full bg-im-tint items-center justify-center">
                      <ControlIcon name="send" size={22} inverted/>
                    </View>
                  </Button>
                </View>
              </View>}
            </View>
          ) : (
            <Scroll class={p.embedded ? "flex-1" : ""} style={p.embedded ? undefined : { height: scrollHeight(), maxHeight: scrollHeight() }}
              contentClass="px-5 py-3 gap-3" contentStyle={{ paddingBottom: 24 + (p.bottomInset ?? 0) }}>
              {(() => {
                const s = communitySnapshot();
                if (!s) return null;
                if (activeTab() === "members") {
                  const allUsers = [...s.users].filter(u => !u.removed).sort((a, b) => Number(b.online) - Number(a.online));
                  const onlineUsers = allUsers.filter(u => u.online);
                  const visibleUsers = memberFilter() === "online" ? onlineUsers : allUsers;
                  const connectedPeers = allUsers.filter(u => u.connected);
                  const avatars = communityAvatarMap();
                  const onIslandIds = new Set(
                    s.users.filter(u => u.online && !u.removed && u.id !== s.currentUserId).slice(0, 4).map(u => u.id),
                  );
                  const pinnedAnn = s.announcements.find(a => a.pinned);
                  return <View class="gap-2.5">
                    {pinnedAnn ? (
                      <View class="rounded-2xl border border-primary/35 bg-accent/45 p-3 gap-1">
                        <Copy size={12} bold lines={1}>{`置顶公告 · ${pinnedAnn.title}`}</Copy>
                        {pinnedAnn.body ? <Copy size={11} muted lines={2}>{pinnedAnn.body}</Copy> : null}
                      </View>
                    ) : null}

                    <View class="flex-row items-center justify-between">
                      <Copy size={16} bold class="text-im-ink">社区成员</Copy>
                      <View class="flex-row gap-1">
                        {(["all", "online"] as const).map(filter => {
                          const selected = () => memberFilter() === filter;
                          return <Button testID={"im-members-" + filter} accessibilityState={{ selected: selected() }}
                            onPress={() => { hapticSelection(); memberFilter.set(filter); }}
                            class="min-h-11 justify-center active:opacity-70">
                            <View class={selected() ? "bg-im-pinned rounded-full py-1.5 px-3" : "py-1.5 px-3"}>
                              <Copy size={13} bold={selected()} class={selected() ? "text-im-tint" : "text-im-muted"}>
                                {filter === "all" ? "全部 " + allUsers.length : "在线 " + onlineUsers.length}
                              </Copy>
                            </View>
                          </Button>;
                        })}
                      </View>
                    </View>
                    <View>
                      {visibleUsers.map(u => {
                        const self = u.id === s.currentUserId;
                        const onIsland = onIslandIds.has(u.id);
                        const room: RoomId = u.connected ? "studio" : "cabin";
                        const avatar = u.avatarVersion ? avatars[u.avatarVersion] : undefined;
                        return <View class="flex-row items-center gap-1">
                          <Button testID={"im-member-" + u.id} disabled={self}
                            accessibilityLabel={self ? u.name + "（我）" : "给" + u.name + "发私信"}
                            onPress={() => { hapticSelection(); openDirectMessage(u.id); }}
                            class="flex-row py-3 items-center gap-3 min-w-0 flex-1 active:opacity-65">
                            <View class="relative">
                              <IslandAvatar size={44} id={dmSpaceForUser(u.id)} name={u.name} avatar={avatar}/>
                              {u.online ? <View class="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-im-surface bg-[#23BC85]"/> : null}
                            </View>
                            <View class="min-w-0 flex-1 gap-1">
                              <Copy size={16} bold class="text-im-ink" lines={1}>{self ? u.name + "（我）" : u.name}</Copy>
                              <Copy size={12} class="text-im-muted" lines={1}>
                                {roleLabel(u.role) + (u.online ? " · 在线" : " · 离线") + (u.connected ? " · 助理已连接" : "")}
                              </Copy>
                            </View>
                          </Button>
                          {onIsland && p.onLocateAgent ? (
                            <Button class="min-h-11 px-1.5 justify-center active:opacity-70"
                              accessibilityLabel={"在岛上找到" + u.name}
                              onPress={() => { hapticSelection(); p.onLocateAgent?.("community:" + u.id, room); }}>
                              <Copy size={12} class="text-im-muted">{room === "studio" ? "工作室" : "小屋"}</Copy>
                            </Button>
                          ) : null}
                          {!self && p.onVisitCabin ? (
                            <Button accessibilityLabel={"去" + u.name + "的小屋串门"}
                              onPress={() => {
                                hapticSelection();
                                p.onVisitCabin?.({
                                  userId: u.id, name: u.name, houseNumber: deriveHouseNumber(u.id),
                                  online: u.online, avatar: avatarIdForCharacter(skinForUser(u)),
                                });
                              }}
                              class="h-11 w-11 items-center justify-center active:opacity-70">
                              <ControlIcon name="home" size={21} tone="subtle"/>
                            </Button>
                          ) : null}
                          {!self ? <Button onPress={() => { hapticSelection(); openDirectMessage(u.id); }}
                            class="min-h-11 justify-center active:opacity-70">
                            <View class="rounded-full bg-im-pinned px-3.5 py-1.5">
                              <Copy size={13} bold class="text-im-tint">私信</Copy>
                            </View>
                          </Button> : null}
                          <View class="absolute left-14 bottom-0 right-0 bg-im-line" style={{ height: 0.5 }}/>
                        </View>;
                      })}
                    </View>

                    <Button
                      onPress={() => {
                        hapticSelection();
                        if (p.onLocateAgent) p.onLocateAgent("community:staff", "cabin");
                      }}
                      class="rounded-2xl bg-im-pinned p-3.5 gap-1 active:opacity-75">
                      <View class="flex-row items-center justify-between gap-2">
                        <Copy size={13} bold>社区场务</Copy>
                        <View class="flex-row items-center gap-1.5">
                          <Copy size={11} class="text-obf-link">
                            {s.lobbyDigest.enabled ? "自动整理中" : "手动模式"}
                          </Copy>
                          {p.onLocateAgent ? <Copy size={11} muted>小屋 ›</Copy> : null}
                        </View>
                      </View>
                      <Copy size={12} muted>
                        {`问题 ${s.lobbyDigest.bugCount} · 建议 ${s.lobbyDigest.featureCount} · 好评 ${s.lobbyDigest.praiseCount}`}
                      </Copy>
                    </Button>

                    {s.assistant?.connected ? (
                      <View class="rounded-2xl border border-border/70 bg-card/85 p-3.5 flex-row items-center justify-between">
                        <View class="gap-0.5">
                          <Copy size={13} bold>我的个人助理</Copy>
                          <Copy size={11} muted>{s.assistant.provider || "本机 ACP 已连接"}</Copy>
                        </View>
                        <View class="rounded-full bg-secondary px-2.5 py-1 flex-row items-center gap-1.5">
                          <View class="h-1.5 w-1.5 rounded-full bg-obf-success"/>
                          <Copy size={11} bold>在线</Copy>
                        </View>
                      </View>
                    ) : null}

                    {connectedPeers.length > 0 ? (
                      <View class="gap-1.5">
                        <Copy size={11} bold muted class="px-1">成员助理</Copy>
                        {connectedPeers.map(u => (
                          <Button
                            onPress={() => openMentionInLobby(`${u.name}的助理`)}
                            class="rounded-2xl bg-im-surface px-1.5 py-2.5 flex-row items-center justify-between gap-2 active:opacity-75">
                            <View class="flex-row items-center gap-2.5 flex-1 min-w-0">
                              <View class="h-9 w-9 rounded-full bg-im-pinned items-center justify-center">
                                <ControlIcon name="now" size={14} tone="link"/>
                              </View>
                              <View class="flex-1 min-w-0">
                                <Copy size={13} bold lines={1}>{`${u.name}的助理`}</Copy>
                                <Copy size={10} muted lines={1}>在大厅提及助理</Copy>
                              </View>
                            </View>
                            <View class="rounded-full bg-secondary px-2.5 py-1">
                              <Copy size={10} bold class="text-obf-link">@ 提及</Copy>
                            </View>
                          </Button>
                        ))}
                      </View>
                    ) : null}

                    <Button
                      testID="community-logout-button"
                      disabled={communityBusy()}
                      onPress={() => void handleSignOut()}
                      class="mt-2 min-h-10 rounded-full border border-border/70 bg-card/80 items-center justify-center active:opacity-75">
                      <Copy size={12} muted>退出社区连接</Copy>
                    </Button>
                  </View>;
                }

                if (activeTab() === "issues") {
                  return <View class="gap-2.5">
                    {s.developer ? (
                      issueFormOpen() ? (
                        <View class="rounded-2xl border border-primary/45 bg-card/95 p-3.5 gap-2.5">
                          <View class="flex-row items-center justify-between gap-2">
                            <Copy size={13} bold>{issueSourceMsgId() ? "从大厅消息转议题" : "新建议题"}</Copy>
                            <Button
                              onPress={() => { hapticSelection(); resetIssueForm(); }}
                              class="px-2 py-1 rounded-full bg-secondary active:opacity-70">
                              <Copy size={11} muted>取消</Copy>
                            </Button>
                          </View>

                          {issueSourceExcerpt() ? (
                            <View class="rounded-xl bg-accent/45 px-2.5 py-1.5">
                              <Copy size={11} muted lines={1}>{`来源消息：${issueSourceExcerpt()}`}</Copy>
                            </View>
                          ) : null}

                          <View class="flex-row gap-1.5">
                            {ISSUE_CATEGORIES.map(c => {
                              const active = () => issueCategory() === c.key;
                              return <Button
                                onPress={() => { hapticSelection(); issueCategory.set(c.key); }}
                                class={`px-3 py-1 rounded-full border active:opacity-75 ${
                                  active() ? "bg-accent border-primary" : "bg-secondary/70 border-border/60"
                                }`}>
                                <Copy size={11} bold={active()} muted={!active()}>{c.label}</Copy>
                              </Button>;
                            })}
                          </View>

                          <Input
                            testID="community-issue-title"
                            value={issueTitleDraft()}
                            placeholder="议题标题（简洁描述问题或建议）"
                            onChange={({ value }) => issueTitleDraft.set(value)}
                            class="min-h-10 rounded-xl border border-border bg-background px-3 text-foreground"
                          />
                          <Input
                            testID="community-issue-text"
                            value={issueTextDraft()}
                            placeholder="补充背景、复现步骤或期望效果…"
                            onChange={({ value }) => issueTextDraft.set(value)}
                            class="min-h-12 rounded-xl border border-border bg-background px-3 text-foreground"
                          />

                          <Button
                            testID="community-issue-submit"
                            disabled={communityCreatingIssue() || !issueTitleDraft().trim() || !issueTextDraft().trim()}
                            onPress={() => void handleSubmitIssue()}
                            class="min-h-10 rounded-xl bg-primary items-center justify-center active:opacity-80 disabled:opacity-45">
                            <Copy size={13} bold class="text-primary-foreground">
                              {communityCreatingIssue() ? "正在提交…" : "提交议题"}
                            </Copy>
                          </Button>
                        </View>
                      ) : (
                        <Button
                          testID="community-issue-new-button"
                          onPress={() => { hapticSelection(); issueFormOpen.set(true); }}
                          class="min-h-10 rounded-2xl border border-primary/40 bg-accent/50 items-center justify-center active:opacity-75">
                          <Copy size={12} bold class="text-obf-link">+ 新建议题</Copy>
                        </Button>
                      )
                    ) : null}

                    {s.digestItems.length > 0 ? (
                      <View class="rounded-2xl border border-border/70 bg-card/85 p-3.5 gap-2">
                        <Copy size={12} bold muted>近 24 小时场务摘要</Copy>
                        {s.digestItems.map(item => (
                          <View class="flex-row items-center justify-between gap-2">
                            <Copy size={12} class="flex-1" lines={1}>
                              {`[${digestKindLabel(item.kind)}] ${item.title}`}
                            </Copy>
                            <Copy size={11} muted>{`${item.mentions} 次`}</Copy>
                          </View>
                        ))}
                      </View>
                    ) : null}

                    {s.issues.length === 0 ? (
                      <View class="rounded-2xl border border-border/50 bg-card/60 p-4">
                        <Copy size={12} muted>{s.issuesDeferred
                          ? communityError() ? "暂时无法同步议题，请刷新重试" : "正在同步议题…"
                          : "当前没有开放的社区议题（普通成员仅展示公开信息）。"}</Copy>
                      </View>
                    ) : s.issues.map(issue => {
                      const expanded = () => expandedIssueId() === issue.id;
                      const ms = issue.milestoneId ? s.milestones.find(m => m.id === issue.milestoneId) : undefined;
                      const assignee = issue.assigneeId ? s.users.find(u => u.id === issue.assigneeId) : undefined;
                      const ownerLabel = assignee?.name || issue.owner || null;
                      const proposal = issue.proposal ?? null;
                      return <Button
                        onPress={() => {
                          hapticSelection();
                          expandedIssueId.set(expanded() ? null : issue.id);
                        }}
                        class={`rounded-2xl border px-3.5 py-2.5 gap-1.5 active:opacity-80 ${
                          expanded() ? "border-primary/50 bg-accent/40" : "border-border/70 bg-card/80"
                        }`}>
                        <View class="flex-row items-center justify-between gap-2">
                          <Copy size={13} bold lines={2} class="flex-1">
                            {issue.number ? `#${issue.number} ${issue.title}` : issue.title}
                          </Copy>
                          <Button
                            accessibilityLabel={issue.myVoted ? "取消投票" : "投票支持"}
                            disabled={communityVotingIssueId() === issue.id}
                            onPress={() => {
                              hapticSelection();
                              void voteCommunityIssue(issue.id);
                            }}
                            class={`min-h-7 px-2.5 rounded-full border items-center justify-center active:opacity-75 disabled:opacity-50 ${
                              issue.myVoted ? "bg-accent border-primary" : "bg-secondary/80 border-border/70"
                            }`}>
                            <Copy size={11} bold={issue.myVoted} class={issue.myVoted ? "text-obf-link" : ""}>
                              {`▲ ${issue.votes}`}
                            </Copy>
                          </Button>
                        </View>
                        <View class="flex-row items-center gap-2 flex-wrap">
                          <Copy size={11} muted>{issueStatusLabel(issue.status)}</Copy>
                          {proposal ? (
                            <View class="rounded-full bg-obf-warning px-2 py-0.5">
                              <Copy size={10} bold class="text-obf-warning-ink">待审提案</Copy>
                            </View>
                          ) : null}
                          {issue.mentions > 0 ? <Copy size={11} class="text-obf-link">{`${issue.mentions} 次提及`}</Copy> : null}
                        </View>
                        {expanded() ? (
                          <View class="pt-2 mt-1 border-t border-border/50 gap-2.5">
                            <View class="gap-0.5">
                              {ms ? <Copy size={11} muted>{`里程碑：${ms.version ? `${ms.version} · ${ms.title}` : ms.title}`}</Copy> : null}
                              {ownerLabel ? <Copy size={11} muted>{`负责人：${ownerLabel}`}</Copy> : null}
                              {!ms && !ownerLabel && !proposal ? <Copy size={11} muted>暂无更多关联信息</Copy> : null}
                            </View>

                            {proposal ? (
                              <View class="rounded-xl border border-obf-warning-ink/30 bg-obf-warning/60 p-3 gap-2">
                                <Copy size={12} bold class="text-obf-warning-ink">{`待审方案 · ${proposal.title}`}</Copy>
                                {proposal.checks.length > 0 ? (
                                  <View class="gap-0.5">
                                    {proposal.checks.map(chk => (
                                      <Copy size={11} class="text-obf-warning-ink">{`• ${chk}`}</Copy>
                                    ))}
                                  </View>
                                ) : null}
                                {s.admin ? (
                                  <View class="flex-row gap-2 pt-0.5">
                                    <Button
                                      disabled={communityDecidingProposalId() === proposal.id}
                                      onPress={() => void handleDecideProposal(issue.id, proposal.id, false)}
                                      class="flex-1 min-h-8 rounded-full bg-card border border-border/70 items-center justify-center active:opacity-75 disabled:opacity-50">
                                      <Copy size={11} muted>退回重整</Copy>
                                    </Button>
                                    <Button
                                      disabled={communityDecidingProposalId() === proposal.id}
                                      onPress={() => void handleDecideProposal(issue.id, proposal.id, true)}
                                      class="flex-1 min-h-8 rounded-full bg-primary items-center justify-center active:opacity-80 disabled:opacity-50">
                                      <Copy size={11} bold class="text-primary-foreground">确认方案</Copy>
                                    </Button>
                                  </View>
                                ) : null}
                              </View>
                            ) : null}

                            <View class="flex-row flex-wrap gap-2">
                              {s.developer ? (
                                <Button
                                  onPress={() => {
                                    hapticSelection();
                                    setActiveSpace(issue.id);
                                    setActiveTab("lobby");
                                  }}
                                  class="min-h-8 px-3 rounded-full bg-accent border border-primary/40 justify-center active:opacity-75">
                                  <Copy size={11} bold class="text-obf-link">进入讨论</Copy>
                                </Button>
                              ) : null}
                              {issue.number && s.repo ? (
                                <Button
                                  onPress={() => {
                                    hapticSelection();
                                    void openUrl(`https://github.com/${s.repo}/issues/${issue.number}`);
                                  }}
                                  class="min-h-8 px-3 rounded-full bg-card border border-border/70 justify-center active:opacity-75">
                                  <Copy size={11} bold class="text-obf-link">在 GitHub 查看</Copy>
                                </Button>
                              ) : null}
                            </View>
                          </View>
                        ) : null}
                      </Button>;
                    })}
                  </View>;
                }

                const activeMs = activeCommunityMilestone(s);
                return <View class="gap-3">
                  {activeMs ? (
                    <View class="rounded-2xl border border-primary/40 bg-accent/50 p-3.5 gap-2">
                      <View class="flex-row items-center justify-between">
                        <Copy size={13} bold>{`当前目标树 · ${activeMs.version || activeMs.title}`}</Copy>
                        <Copy size={11} bold class="text-obf-link">
                          {activeMs.issueCount > 0 ? `${activeMs.closedCount}/${activeMs.issueCount}` : milestoneStateLabel(activeMs.state)}
                        </Copy>
                      </View>
                      {activeMs.issueCount > 0 ? (
                        <View class="h-2 rounded-full bg-secondary overflow-hidden">
                          <View
                            class="h-2 rounded-full bg-obf-link"
                            style={{ width: `${Math.round((activeMs.closedCount / activeMs.issueCount) * 100)}%` }}
                          />
                        </View>
                      ) : null}
                    </View>
                  ) : null}

                  {s.milestones.map(ms => (
                    <View class="rounded-2xl border border-border/70 bg-card/80 p-3.5 gap-1.5">
                      <View class="flex-row items-center justify-between gap-2">
                        <Copy size={14} bold class="flex-1" lines={1}>
                          {ms.version ? `${ms.version} · ${ms.title}` : ms.title}
                        </Copy>
                        <Copy size={11} muted>{milestoneStateLabel(ms.state)}</Copy>
                      </View>
                      {ms.issueCount > 0 ? (
                        <Copy size={11} muted>{`完成 ${ms.closedCount}/${ms.issueCount}`}</Copy>
                      ) : ms.targetDate ? (
                        <Copy size={11} muted>{ms.targetDate}</Copy>
                      ) : null}
                    </View>
                  ))}

                  {s.announcements.length > 0 ? (
                    <View class="gap-2">
                      <Copy size={12} bold muted>社区公告</Copy>
                      {s.announcements.map(ann => (
                        <View class="rounded-2xl border border-border/60 bg-card/75 p-3 gap-1">
                          <Copy size={13} bold lines={1}>{ann.pinned ? `置顶 · ${ann.title}` : ann.title}</Copy>
                          {ann.body ? <Copy size={12} muted lines={3}>{ann.body}</Copy> : null}
                        </View>
                      ))}
                    </View>
                  ) : null}

                  <Button
                    testID="community-logout-button"
                    disabled={communityBusy()}
                    onPress={() => void handleSignOut()}
                    class="mt-2 min-h-10 rounded-full border border-border/70 bg-card/80 items-center justify-center active:opacity-75">
                    <Copy size={12} muted>退出社区连接</Copy>
                  </Button>
                </View>;
              })()}
            </Scroll>
          )}
        </View>
      ) : communityRestore() !== "ready" || communityStatus().connected ? (
        <Scroll testID="community-restoring" style={{ maxHeight: maxHeight() - 88 }} contentClass="px-5 py-5 pb-8 gap-3 items-center">
          {savedPreview()}
          <Copy size={14} bold>
            {communityRestore() === "unavailable" ? "暂时无法读取登录状态"
              : communityError() ? "正在等待网络恢复" : "正在同步社区…"}
          </Copy>
          {communityRestore() === "unavailable" || communityError() ? (
            <Button testID="community-retry" disabled={communitySyncing()}
              onPress={() => void (communityRestore() === "unavailable" ? restoreCommunity() : refreshCommunitySnapshot())}
              class="min-h-10 rounded-full bg-secondary px-5 items-center justify-center active:opacity-70">
              <Copy size={13} bold>{communitySyncing() ? "同步中…" : "重试"}</Copy>
            </Button>
          ) : null}
          {communityStatus().connected && communityError() ? (
            <Button disabled={communityBusy()} onPress={() => void handleSignOut()}
              class="min-h-10 justify-center active:opacity-70">
              <Copy size={12} muted>退出社区连接</Copy>
            </Button>
          ) : null}
        </Scroll>
      ) : (
        <Scroll class={p.embedded ? "flex-1 bg-im-surface" : ""}
          style={p.embedded ? undefined : { maxHeight: maxHeight() - 88 }} contentClass="px-5 py-4 gap-4" contentStyle={{ paddingBottom: 32 + (p.bottomInset ?? 0) }}>
          {p.embedded && !showServer() ? (
            <View class="items-center pt-10 pb-4 gap-2">
              <IslandPostmark width={238}/>
              <Copy size={23} bold class="mt-4 text-im-ink">小岛社区</Copy>
              <Copy size={15} class="text-im-muted text-center">和伙伴聊聊天，参与讨论，一起建设小岛。</Copy>
            </View>
          ) : null}
          {communityError() ? (
            <View class="rounded-2xl bg-obf-warning px-3.5 py-2.5 flex-row items-center gap-2">
              <ControlIcon name="shield" size={15} tone="warning"/>
              <Copy size={12} class="text-obf-warning-ink flex-1" lines={3}>{communityError()}</Copy>
            </View>
          ) : null}

          <View class="gap-4">
            {!p.embedded || showServer() ? <View class="rounded-2xl border border-border/70 bg-card/85 p-4 gap-3">
              <View class="gap-1">
                <Copy size={14} bold>社区站点地址</Copy>
                <Copy size={12} muted>可选择官方站点，也可以填入自己的社区地址。</Copy>
              </View>
              <Input
                testID="community-url-input"
                value={urlDraft()}
                placeholder={DEFAULT_COMMUNITY_URL}
                onChange={({ value }) => urlDraft.set(value)}
                class="min-h-11 rounded-xl border border-border bg-background px-3 text-foreground"
              />
              <View class="flex-row gap-2">
                <Button
                  testID="community-preset-preview"
                  onPress={() => { hapticSelection(); urlDraft.set(DEFAULT_COMMUNITY_URL); }}
                  class={`flex-1 min-h-9 rounded-full border items-center justify-center active:opacity-75 ${
                    urlDraft().trim().startsWith(DEFAULT_COMMUNITY_URL)
                      ? "border-primary bg-accent/60"
                      : "border-border bg-secondary/70"
                  }`}>
                  <Copy size={12} bold={urlDraft().trim().startsWith(DEFAULT_COMMUNITY_URL)}>官方预览</Copy>
                </Button>
                <Button
                  testID="community-preset-local"
                  onPress={() => { hapticSelection(); urlDraft.set(LOCAL_DEV_URL); }}
                  class={`flex-1 min-h-9 rounded-full border items-center justify-center active:opacity-75 ${
                    urlDraft().trim().startsWith(LOCAL_DEV_URL)
                      ? "border-primary bg-accent/60"
                      : "border-border bg-secondary/70"
                  }`}>
                  <Copy size={12} bold={urlDraft().trim().startsWith(LOCAL_DEV_URL)}>本机联调</Copy>
                </Button>
              </View>
            </View> : null}

            {communityLocalPersonas() ? (
              <View class="rounded-2xl border border-border/70 bg-card/85 p-4 gap-2.5">
                <Copy size={13} bold>选择本机测试身份</Copy>
                <View class="gap-2">
                  {communityLocalPersonas()!.personas.map(persona => (
                    <Button
                      onPress={() => void handleLocalPersona(communityLocalPersonas()!.baseUrl, persona.id)}
                      class="min-h-11 rounded-xl border border-border bg-background px-3.5 flex-row items-center justify-between active:opacity-75">
                      <Copy size={14} bold>{persona.name}</Copy>
                      <Copy size={12} muted>{roleLabel(persona.role)}</Copy>
                    </Button>
                  ))}
                </View>
              </View>
            ) : (
              <Button
                testID="community-github-login"
                disabled={communityBusy() || communityStatus().pendingAuth}
                onPress={() => void handleStartSignIn()}
                class="min-h-12 rounded-full bg-im-tint items-center justify-center active:opacity-80 disabled:opacity-50">
                <Copy size={15} bold class="text-im-surface">
                  {communityBusy()
                    ? "正在连接…"
                    : communityStatus().pendingAuth
                      ? "等待 GitHub 授权完成…"
                      : urlDraft().trim() === DEFAULT_COMMUNITY_URL ? "使用 GitHub 登录社区" : "连接社区"}
                </Copy>
              </Button>
            )}

            {communityStatus().pendingAuth ? (
              <Button
                onPress={() => { closeInAppAuthSession(); void cancelCommunitySignIn(); }}
                class="min-h-10 rounded-full bg-secondary/80 items-center justify-center active:opacity-75">
                <Copy size={13} muted>取消本次登录</Copy>
              </Button>
            ) : null}

            {p.embedded ? <Button testID="im-server-options" onPress={() => showServer.set(!showServer())}
              class="min-h-11 flex-row items-center justify-center gap-1 active:opacity-60">
              <Copy muted size={13} lines={1}>{showServer() ? "收起站点设置" : urlDraft().trim() === DEFAULT_COMMUNITY_URL ? "切换社区站点" : urlDraft()}</Copy>
              <ControlIcon name={showServer() ? "up" : "down"} size={14} tone="muted"/>
            </Button> : (
              <Copy size={13} muted>登录后可与伙伴私聊、参与议题，一起跟进小岛的更新。</Copy>
            )}
          </View>
        </Scroll>
      )}

      <Sheet open={!!reading()} side="bottom" accessibilityLabel="助理回复"
        popupClass="rounded-t-[28px] bg-im-surface" backdropClass="bg-black/30"
        onOpenChange={({ open }) => { if (!open) reading.set(null); }}>
        <View style={{ height: windowSize().height * 0.84 }}>
          <View class="self-center w-9 h-1 mt-2 rounded-full bg-im-muted/30"/>
          <View class="flex-row items-center pl-5 pr-2 gap-2 min-h-14 border-b border-im-line">
            <BifangSprite size={32}/>
            <Copy bold size={17} class="flex-1 text-im-ink">社区助理</Copy>
            <Button testID="im-close-reader" accessibilityLabel="关闭全文" onPress={() => reading.set(null)}
              class="h-11 w-11 items-center justify-center active:opacity-60">
              <ControlIcon name="close" size={20}/>
            </Button>
          </View>
          <Scroll class="flex-1" contentClass="px-6 pt-4" contentStyle={{ paddingBottom: 28 + safeArea().bottom }}>
            <RichText text={reading() ?? ""}/>
          </Scroll>
        </View>
      </Sheet>

      {lightboxImage() ? (
        <View
          testID="community-image-lightbox"
          class="bg-foreground/90 p-5 items-center justify-center gap-3"
          style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }}>
          <View class="w-full flex-row items-center justify-between gap-2">
            <Copy size={13} bold class="text-primary-foreground flex-1 min-w-0" lines={1}>
              {lightboxImage()!.name}
            </Copy>
            <Button
              accessibilityLabel="关闭图片预览"
              onPress={() => { hapticSelection(); lightboxImage.set(null); }}
              class="h-8 px-3 rounded-full bg-card items-center justify-center active:opacity-75">
              <Copy size={12} bold>关闭</Copy>
            </Button>
          </View>
          <View class="w-full rounded-2xl overflow-hidden bg-background/10 items-center justify-center">
            <Image
              src={lightboxImage()!.uri}
              style={{ width: "100%", height: 380, objectFit: "contain" }}
            />
          </View>
        </View>
      ) : null}
    </View> : null;

  if (p.nativePage) return <NavPage title={chatHeading().title} headerShadowVisible={false}
    hidesBottomBarWhenPushed onDismiss={p.onBackToList} popOnSwipe={!activeThreadRootId()}
    headerClass="bg-im-surface text-im-ink tint-im-ink"
    headerTitle={isConnected() || showingCache() ? <View class="items-center justify-center h-11" style={{ maxWidth: windowSize().width - 156 }}>
      <Copy bold size={16} lines={1} class="text-im-ink">{chatHeading().title}</Copy>
      <Copy size={12} lines={1} class="text-im-muted">{chatHeading().detail}</Copy>
    </View> : undefined}
    headerLeft={activeThreadRootId() ? <Button accessibilityLabel="返回会话"
      class="h-11 w-11 items-center justify-center"
      onPress={() => { setThread(null); scrollChatToEnd(false); }}>
      <ControlIcon name="back" size={24}/>
    </Button> : undefined}
    headerRight={isConnected() && activeSpace() === "lobby" && !activeThreadRootId() ?
      <Button testID="im-lobby-members" accessibilityLabel="查看社区成员"
        onPress={() => { Keyboard.dismiss(); setActiveTab("members"); }}
        class="w-11 h-11 items-center justify-center">
        <ControlIcon name="people" size={23}/>
      </Button> : undefined}>
    {innerContent()}
  </NavPage>;
  if (p.embedded) return innerContent();

  return <Sheet
    open={p.open}
    side="bottom"
    closeOnSwipe
    closeOnBackdropPress
    accessibilityLabel="OpenBitFun 社区"
    onOpenChange={e => { if (!e.open) handleClose(); }}
    popupClass={`rounded-t-[30px] border-t border-border/60 ${isIOS ? "bg-background/90" : "bg-background"}`}
    popupStyle={{ maxHeight: maxHeight(), backdropFilter: "blur(24px)" }}
    backdropClass="bg-foreground/20">
    {innerContent()}
  </Sheet>;
}
