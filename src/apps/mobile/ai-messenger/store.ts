import { imDisplaced, mergeCommunitySnapshot, recentDmUpdates, restoreInbox, type CachedInbox, type ChatDirectory } from "./domain/communityInbox.ts";
import {
  DEFAULT_COMMUNITY_URL,
  dmSpaceForUser,
  mergeCommunityChatMessages,
  mergeCommunityIntoWorldSnapshot,
  totalCommunityUnread,
  type CommunityChatMessage,
  type CommunityImIndexItem,
  type CommunitySnapshot,
  type CommunityStatus,
  type CommunityUser,
} from "./domain/communityWorld.ts";
import {
  encodeAssistantRelay,
  encodeWorldGuestbook,
  encodeWorldMail,
} from "./domain/worldProtocol.ts";
import {
  cancelCommunityLogin,
  clearCommunityInbox,
  createCommunityIssue,
  decideCommunityProposal,
  defaultCommunityStatus,
  fetchCommunityAvatar,
  fetchCommunityChatFilePreview,
  fetchCommunityImIndex,
  fetchCommunityMessages,
  fetchCommunitySnapshot,
  inviteCommunityLobbyAssistant,
  loadCommunityStatus,
  logoutCommunity,
  markCommunitySpaceRead,
  pollCommunityLogin,
  reconnectCommunityIm,
  revokeCommunityMessage,
  sendCommunityMessage,
  signInCommunityLocalPersona,
  startCommunityLogin,
  toggleCommunityIssueVote,
  uploadCommunityChatFile,
  type CommunityPersona,
} from "./runtime/communityBridge";
import { hostSession } from "./runtime/host";
import { needsDecision } from "./domain/recovery";
import { computed, lifecycle, platform, signal, Storage } from "nsh";
import {
  communityEvent, deliveryFor, MessageCursor, sameTarget, type MessageKind, type MessageSource, type MessageTarget,
} from "./domain/messageNotifications.ts";
import { remoteBound, remoteReceipt } from "./runtime/remotePush";
import { closePosted, notificationPermission, notificationPreferences, postMessage, visibleChat } from "./runtime/messageNotifications";
import { Haptics, isAvailable } from "nsh/mobile";
import { actionable } from "./domain/attention";
import { createCleanState, reduce, withoutChatRecords, type Action } from "./domain/model.ts";
import { composePromptWithAttachments, type StagedAttachment } from "./domain/attachments";
import { listMiniAppCatalog, type MiniAppOrientationMode, type MiniAppRecord, type MiniAppSummary } from "./domain/miniapp.ts";
import type { AttachmentRef, State } from "./domain/types.ts";
import {
  defaultPlayerCharacter,
  defaultWardrobe,
  type BifangColor,
  type BifangFinish,
  type BifangForm,
  type CompanionAvatarId,
  type CompanionModelSeries,
  type CompanionSkinOverride,
  type PlayerAvatarId,
  type PlayerCharacter,
} from "./domain/appearance";
import { chatReadingArchive, liveArchive, type ChatReadingPosition } from "./domain/personal-storage";
import {
  addGuestbookEntry,
  addMailboxNote,
  addWorldGoal,
  addWorldNote,
  boardNotes,
  type CabinCue,
  advanceWorldGoal,
  createDefaultWorldState,
  deleteWorldNote,
  deriveHouseNumber,
  markGuestbookRead,
  markMailboxRead,
  projectWorldSnapshot,
  recordWorldPet,
  recordWorldVisit,
  replyGuestbookEntry,
  setActiveRoom,
  setHouseMotto,
  setRoomTheme,
  setScenePreset,
  setTimeOverride,
  shouldPlayWakeUp,
  toggleWorldNote,
  worldArchive,
  type GuestbookEntry,
  type GuestbookStamp,
  type MailboxNote,
  type RoomId,
  type RoomTheme,
  type ScenePreset,
  type TimeOverride,
  type VisitingCabinHost,
  type WorldDialogueMode,
  type WorldNote,
  type WorldSnapshot,
  type WorldSpace,
  type WorldState,
} from "./domain/world.ts";
import {
  cancelAgentTurn,
  clearByoApiKey,
  decideAgentApproval,
  defaultPublicAuthState,
  defaultPublicModelConfig,
  deleteMiniAppNative,
  detachConversationMiniApps,
  flushImOutbox,
  forgetNativeMemory,
  listComputerSessions,
  listNativeMemories,
  loadMiniApps,
  loadModelConfig,
  markImThreadRead,
  markMiniAppOpenedNative,
  notifyAgentBackground,
  openImDirectThread,
  pollRelayLogin,
  pullImMessages,
  reconcileAgentRecovery,
  recoverAgentTurn,
  refreshRemoteDevices,
  requestMiniAppEditNative,
  resetMiniAppDataNative,
  restoreAuth,
  revertMiniAppRevisionNative,
  saveMiniAppStateNative,
  saveModelConfig,
  saveNativeMemory,
  saveRelayUrl,
  sendAgentMessage,
  sendImDirectMessage,
  setDeviceAwarenessEnabled,
  setMiniAppHideCoverPreviewNative,
  setMiniAppPinnedNative,
  setMiniAppSavedNative,
  setMiniAppShareNowDigestNative,
  submitMiniAppVerificationNative,
  signOutRelay,
  startNativeEventLoop,
  startRelayLogin,
  speechInputLevel,
  startSpeechInput,
  stopSpeechInput,
  syncImThreads,
  testModelConnection,
  toConnectedDevice,
  toRemoteSession,
  type AuthPollResponse,
  type AuthStartResponse,
  type ConnectionCheckResponse,
  type ImageAttachmentInput,
  type NativeEvent,
  type PublicAuthState,
  type PublicModelConfig,
  type RecoveryItem,
  type SaveModelSettingsInput,
  type StoredImMessage,
  type StoredImThread,
} from "./runtime/bridge";

export type Tab = "对话" | "此刻" | "我的";

export const worldDialogueMode = signal<WorldDialogueMode>("ambient");
export const activeTab = signal<Tab>("对话");
export const activeConversationId = signal<string>("primary");
// Keep drafts in memory across navigation without writing unsent text to the archive.
export const chatDrafts = signal<Record<string, string>>({});
export const chatAttachments = signal<Record<string, StagedAttachment[] | undefined>>({});
// Session-only data-URI cache for sent image thumbnails (keeps Storage lean).
export const imagePreviews = new Map<string, string>();

export interface SpeechSessionState {
  active: boolean;
  sessionId: number;
  startedAt: number | null;
  conversationId: string | null;
  baseDraft: string;
  transcript: string;
  error: string | null;
}

export const speechSource = {
  start: startSpeechInput,
  stop: stopSpeechInput,
  level: speechInputLevel,
};

const idleSpeech: SpeechSessionState = {
  active: false, sessionId: 0, startedAt: null, conversationId: null,
  baseDraft: "", transcript: "", error: null,
};
export const speechState = signal<SpeechSessionState>(idleSpeech);
let nextSpeechSession = 0;

function mergeVoiceDraft(base: string, transcript: string): string {
  const spoken = transcript.trim();
  if (!spoken) return base;
  const trimmedBase = base.trimEnd();
  if (!trimmedBase) return spoken;
  return trimmedBase + " " + spoken;
}

export function voiceDraft(): string {
  const current = speechState();
  return mergeVoiceDraft(current.baseDraft, current.transcript);
}

export async function startVoiceInput(conversationId: string): Promise<void> {
  if (speechState().active) return;
  const sessionId = ++nextSpeechSession;
  speechState.set({
    ...idleSpeech, sessionId, conversationId, active: true,
    baseDraft: chatDrafts()[conversationId] ?? "",
  });
  try {
    await speechSource.start(sessionId, "zh-CN");
    const current = speechState();
    if (current.sessionId === sessionId && current.startedAt === null) {
      speechState.set({ ...current, startedAt: Date.now() });
    }
  } catch (err) {
    if (speechState().sessionId !== sessionId) return;
    const error = err instanceof Error && err.message ? err.message : "听写未启动，请重试。";
    speechState.set({ ...idleSpeech, conversationId, error });
  }
}

// Partial results stay in the preview. Cancel leaves the original draft,
// attachments and discussion mode untouched, even after late iOS callbacks.
function finishVoiceInput(transcript: string, error?: string | null): void {
  const { conversationId, baseDraft } = speechState();
  if (conversationId && transcript.trim()) {
    chatDrafts.set({ ...chatDrafts(), [conversationId]: mergeVoiceDraft(baseDraft, transcript) });
  }
  speechState.set(error ? { ...idleSpeech, conversationId, error } : idleSpeech);
}

export function cancelVoiceInput(): void {
  if (speechState().active) speechSource.stop();
  speechState.set(idleSpeech);
}

export function stopVoiceInput(): void {
  const current = speechState();
  if (!current.active) {
    if (current.error) speechState.set(idleSpeech);
    return;
  }
  finishVoiceInput(speechSource.stop().trim() || current.transcript);
}

export function applySpeechEvent(ev: Extract<NativeEvent, { type: "speech_state" }>): void {
  const current = speechState();
  if (!current.active || ev.session_id !== current.sessionId) return;
  const transcript = ev.transcript.trim() || current.transcript;
  if (!ev.active || ev.is_final || ev.error) {
    finishVoiceInput(transcript, ev.error);
    return;
  }
  speechState.set({ ...current, startedAt: current.startedAt ?? Date.now(), transcript });
}

export function renameTopic(id: string, title: string): void {
  dispatch({ type: "rename_topic", id, title });
}

export function deleteTopic(id: string): void {
  if (speechState().conversationId === id) stopVoiceInput();
  const runningTurn = activeTurnFor(id);
  if (runningTurn) {
    void cancelAgentTurn(runningTurn).catch(() => {});
    clearActiveTurn(id, runningTurn);
  }
  clearChatAttachments(id);
  clearDiscussion(id);
  removeChatReadingPosition(id);
  if (chatDrafts()[id] !== undefined) {
    const next = { ...chatDrafts() };
    delete next[id];
    chatDrafts.set(next);
  }
  if (activeConversationId() === id) activeConversationId.set("primary");
  dispatch({ type: "delete_topic", id });
  void detachConversationMiniApps(id).then(() => refreshMiniApps()).catch(() => {});
}

export function attachmentsFor(conversationId: string): StagedAttachment[] {
  return chatAttachments()[conversationId] ?? [];
}

export function addChatAttachment(conversationId: string, item: StagedAttachment) {
  const current = chatAttachments()[conversationId] ?? [];
  if (current.length >= 4) return;
  if (current.some(existing => existing.id === item.id || (item.kind === "link" && existing.kind === "link" && existing.content === item.content))) {
    return;
  }
  chatAttachments.set({ ...chatAttachments(), [conversationId]: [...current, item] });
}

export function removeChatAttachment(conversationId: string, attachmentId: string) {
  const current = chatAttachments()[conversationId];
  if (!current?.length) return;
  const next = current.filter(item => item.id !== attachmentId);
  chatAttachments.set({ ...chatAttachments(), [conversationId]: next.length ? next : undefined });
}

export function clearChatAttachments(conversationId: string) {
  if (!chatAttachments()[conversationId]?.length) return;
  const next = { ...chatAttachments() };
  delete next[conversationId];
  chatAttachments.set(next);
}
// Scope follows the entire unsent message in its own topic. Never persist unsent text.
type DiscussionDraft = { before: string; prepared: string; previous?: DiscussionDraft };
export const discussions = signal<Record<string, DiscussionDraft | undefined>>({});

export function prepareDiscussion(id: string, text: string) {
  const before = chatDrafts()[id] ?? "";
  const prepared = before === text || before.endsWith("\n\n" + text) ? before : before ? before + "\n\n" + text : text;
  const previous = discussions()[id];
  if (previous && before === prepared) return;
  discussions.set({ ...discussions(), [id]: { before, prepared, previous } });
  chatDrafts.set({ ...chatDrafts(), [id]: prepared });
}

export function clearDiscussion(id: string, undo = false) {
  const current = discussions()[id];
  if (!current || (undo && chatDrafts()[id] !== current.prepared)) return;
  discussions.set({ ...discussions(), [id]: undo ? current.previous : undefined });
  if (undo) chatDrafts.set({ ...chatDrafts(), [id]: current.before });
}

export const chatReadingPositions = new Map<string, ChatReadingPosition>();
const readingArchive = chatReadingArchive(Storage, message => {
  if (message) archiveNotice.set(message);
  else if (archiveNotice() === "阅读位置未能恢复，将从最新消息打开。" ||
      archiveNotice() === "阅读位置尚未保存到本机。") archiveNotice.set(null);
});

export const directSendState = signal<Record<string, "sending" | "unknown" | "signedOut" | undefined>>({});
type Attempt = { text: string; clientId: string };
const directAttempts = new Map<string, Attempt & { original: string }>();
export function messageAttempt(text: string, previous?: Attempt): Attempt {
  return previous?.text === text ? previous : { text, clientId: "im-" + crypto.randomUUID() };
}
type PreviewEdit = { threadId?: string; attempt?: Attempt; body: string; status: "editing" | "sending" | "unknown" | "submitted" };
export const previewEdits = signal<Record<string, PreviewEdit | undefined>>({});
export const directTransport = { send: sendDirectImMessage, open: openImDirectThread, pull: pullImMessages, threads: syncImThreads };
let chatSession = 0;
function clearChatSession() {
  chatSession++;
  forgetNotifications("direct");
  hostSession.disconnect();
  stopVoiceInput();
  imagePreviews.clear();
  previewEdits.set({});
  directAttempts.clear();
  memoryWrites.set({});
  recoveryItems.set([]);
  recovering.set(null);
  recoveryFailed.set(null);
  directSendState.set({});
  chatDrafts.set({});
  chatAttachments.set({});
  discussions.set({});
  activeTurns.set({});
  genUiPreviews.set({});
  chatReadingPositions.clear();
  readingArchive.clear();
  approvalFeedback.set({});
}

export const appState = signal<State>(createCleanState());
export const archiveReady = signal(false);
export const nativeBootReady = signal(false);
export const skippedLogin = signal(false);
export const archiveNotice = signal<string | null>(null);
export const focusedCardId = signal<string>("");
export const hopPulse = signal<number>(0);

export const modelConfig = signal<PublicModelConfig>(defaultPublicModelConfig);
export const usesHost = (id: string) => id === "primary" && hostSession.remote();
export const chatReady = (id: string) => usesHost(id) ? !!hostSession.latest()?.chat?.model : modelConfig().ready;
export const deviceListStatus = signal<"loading" | "ready" | "failed">("loading");
export const authState = signal<PublicAuthState>(defaultPublicAuthState);
export const pendingLogin = signal<AuthStartResponse | null>(null);
export const activeTurns = signal<Record<string, string | undefined>>({});
export interface GenUiPreviewState {
  messageId: string;
  conversationId: string;
  turnId: string;
  toolCallId: string;
  payloadJson: string;
  fallbackText: string;
}
/** Ephemeral streamed UI, keyed by the assistant message. Never persisted in appState. */
export const genUiPreviews = signal<Record<string, GenUiPreviewState | undefined>>({});
export function activeTurnFor(conversationId: string): string | null {
  return activeTurns()[conversationId] ?? (usesHost(conversationId) ? hostSession.running() ?? null : null);
}
export function anyActiveTurn(): boolean {
  return !!hostSession.running() || Object.values(activeTurns()).some(Boolean);
}
export const activeTurnId = () => activeTurnFor(activeConversationId());
export const activeTurnConversationId = () => (activeTurnId() ? activeConversationId() : null);
function setActiveTurn(conversationId: string, turnId: string) {
  activeTurns.set({ ...activeTurns(), [conversationId]: turnId });
}
function clearActiveTurn(conversationId: string, turnId?: string) {
  const current = activeTurns();
  if (!current[conversationId] || (turnId && current[conversationId] !== turnId)) return;
  const next = { ...current };
  delete next[conversationId];
  activeTurns.set(next);
}
export const runtimeNotice = signal<string | null>(null);
export const recovering = signal<RecoveryItem | null>(null);
export const recoveryFailed = signal<RecoveryItem | null>(null);
export const reminderRevision = signal(0);
export const calendarRevision = signal(0);
export const recoveryItems = signal<RecoveryItem[]>([]);
const wardrobe = signal(defaultWardrobe);
export const bifangColor = () => wardrobe().color;
export const bifangFinish = () => wardrobe().finish;
export const bifangForm = (): BifangForm => wardrobe().form ?? "mascot";
export const bifangAvatar = (): CompanionAvatarId => wardrobe().avatar ?? "bifang";
export const bifangSeries = (): CompanionModelSeries => "plush";
export const playerAvatar = (): PlayerAvatarId => wardrobe().playerAvatar ?? "female-b";
export const playerCharacter = (): PlayerCharacter => wardrobe().playerCharacter ?? defaultPlayerCharacter;
export const avatarCreated = (): boolean => wardrobe().avatarCreated === true;
export const companionSkins = (): Record<string, CompanionSkinOverride> => wardrobe().companionSkins ?? {};
export const companionSkinFor = (agentId: string): CompanionSkinOverride | undefined => wardrobe().companionSkins?.[agentId];
export const wardrobeBounce = signal<number>(0);

export const worldState = signal<WorldState>(createDefaultWorldState());
// Ephemeral edges only. Restoring an archive must never replay a delivery.
let cabinSequence = 0;
export const cabinCue = signal<(CabinCue & { noteId?: string }) | null>(null);
export const worldGreetingDue = signal<boolean>(false);

const turnMessages = new Map<string, string>();
let eventLoopStarted = false;

const archive = liveArchive(Storage, message => archiveNotice.set(message));
const worldStoreArchive = worldArchive(Storage, message => {
  if (message) archiveNotice.set(message);
});
// Start the protected local read alongside the personal archives. Neither
// the network nor the desktop relay gates the first frame.
queueMicrotask(() => { void restoreCommunity(); });
void Promise.all([archive.load(), readingArchive.load(), worldStoreArchive.load()]).then(([saved, readingPositions, savedWorld]) => {
  for (const [threadId, position] of readingPositions) chatReadingPositions.set(threadId, position);
  if (saved) {
    wardrobe.set(saved.appearance);
    appState.set(reduce(saved.state, { type: "clear_stale_streaming" }));
  }
  const baseWorld = savedWorld ?? createDefaultWorldState();
  if (shouldPlayWakeUp(baseWorld, Date.now())) {
    worldGreetingDue.set(true);
  }
  const recorded = recordWorldVisit(baseWorld, Date.now());
  worldState.set(recorded);
  archiveReady.set(true);
  worldStoreArchive.save(recorded);
  void initNativeRuntime();
});

async function initNativeRuntime() {
  try {
    const [cfg, auth, memories, recovery] = await Promise.all([
      loadModelConfig().catch(() => defaultPublicModelConfig),
      restoreAuth().catch(() => defaultPublicAuthState),
      platform.os === "web" ? null : listNativeMemories().catch(() => null),
      reconcileAgentRecovery().catch(() => []),
    ]);
    modelConfig.set(cfg);
    authState.set(auth);
    if (!auth.signedIn || auth.requiresDeviceAuthorization) {
      dispatch({ type: "sync_remote_devices", devices: [], sessions: [], now: Date.now() });
    }
    if (memories && (memories.length || appState().memories.length)) {
      dispatch({ type: "sync_memories", memories });
    }
    recoveryItems.set(recovery);
    if (!eventLoopStarted) {
      eventLoopStarted = true;
      startNativeEventLoop(handleNativeEvent);
    }
    if (auth.signedIn) {
      void syncLiveImState();
      if (!auth.requiresDeviceAuthorization) {
        void refreshAccountDevices().catch(() => {});
      }
    }
    void refreshMiniApps();
  } catch {
    // Keep local mode functional if native runtime is unavailable (e.g. Web).
    void refreshMiniApps();
  } finally {
    nativeBootReady.set(true);
  }
}

export function skipWelcomeLogin() {
  skippedLogin.set(true);
}

function handleNativeEvent(ev: NativeEvent) {
  const now = Date.now();
  switch (ev.type) {
    case "turn_started":
      turnMessages.set(ev.turn_id, ev.message_id);
      setActiveTurn(ev.conversation_id, ev.turn_id);
      dispatch({
        type: "stream_start",
        conversationId: ev.conversation_id,
        turnId: ev.turn_id,
        messageId: ev.message_id,
        now,
      });
      return;
    case "text_delta":
      dispatch({ type: "stream_text_delta", messageId: ev.message_id, delta: ev.delta });
      return;
    case "thinking_delta":
      // Reasoning deltas never enter the chat view or its local archive.
      return;
    case "tool_started": {
      const msgId = turnMessages.get(ev.turn_id);
      if (msgId) dispatch({ type: "stream_tool_note", messageId: msgId, note: ev.summary });
      return;
    }
    case "tool_finished": {
      if (ev.tool_name === "schedule_reminder") reminderRevision.set(reminderRevision() + 1);
      if (ev.tool_name === "calendar_create_event") calendarRevision.set(calendarRevision() + 1);
      const msgId = turnMessages.get(ev.turn_id);
      if (msgId) dispatch({ type: "stream_tool_note", messageId: msgId, note: undefined });
      return;
    }
    case "gen_ui_preview": {
      const msgId = turnMessages.get(ev.turn_id);
      if (!msgId) return;
      const current = genUiPreviews();
      const previewKey = msgId + ":" + ev.tool_call_id;
      if (!ev.payload_json) {
        const next = { ...current };
        delete next[previewKey];
        genUiPreviews.set(next);
      } else {
        genUiPreviews.set({ ...current, [previewKey]: {
          messageId: msgId, conversationId: ev.conversation_id, turnId: ev.turn_id, toolCallId: ev.tool_call_id,
          payloadJson: ev.payload_json, fallbackText: ev.fallback_text,
        }});
      }
      return;
    }
    case "memory_referenced":
      dispatch({
        type: "attach_memory_references",
        conversationId: ev.conversation_id,
        memories: ev.memories,
      });
      return;
    case "memory_proposed":
      dispatch({
        type: "propose_memory",
        conversationId: ev.conversation_id,
        proposalId: ev.proposal_id,
        scope: ev.scope,
        text: ev.text,
        source: ev.source,
        now,
      });
      return;
    case "memory_saved":
      dispatch({
        type: "record_saved_memory",
        conversationId: ev.conversation_id,
        id: ev.memory_id,
        scope: ev.scope,
        text: ev.text,
        source: ev.source,
        scopedToConversation: ev.scoped_to_conversation,
        updated: ev.updated,
      });
      return;
    case "memory_forgotten":
      dispatch({ type: "forget_memory", memoryId: ev.memory_id });
      return;
    case "proposal_created":
      dispatch({
        type: "propose_task",
        id: ev.proposal_id,
        conversationId: ev.conversation_id,
        title: ev.title,
        objective: ev.objective,
        suggestedTarget: ev.suggested_target,
        approval: ev.suggested_target === "connected"
          ? {
              resource: ev.resource ?? "已连接主机",
              operation: ev.operation ?? "read",
              purpose: ev.purpose ?? ev.objective,
              ttlMs: 30 * 60 * 1000,
            }
          : undefined,
        now,
      });
      return;
    case "artifact_published":
      dispatch({
        type: "publish_space_artifact",
        conversationId: ev.conversation_id,
        artifactId: ev.artifact_id,
        spaceId: ev.space_id,
        title: ev.title,
        kind: ev.kind,
        summary: ev.summary,
        body: ev.body,
        metric: ev.metric,
        now,
      });
      return;
    case "outbound_draft_prepared":
      dispatch({
        type: "suggest_outbound_draft",
        conversationId: ev.conversation_id,
        recipient: ev.recipient,
        body: ev.body,
        note: ev.note || undefined,
        now,
      });
      return;
    case "approval_requested":
      dispatch({
        type: "live_approval_requested",
        toolCallId: ev.tool_call_id ?? undefined,
        conversationId: ev.conversation_id,
        approvalId: ev.approval_id,
        turnId: ev.turn_id,
        toolName: ev.tool_name,
        deviceId: ev.device_id ?? undefined,
        deviceName: ev.device_name ?? undefined,
        resource: ev.resource,
        operation: ev.operation,
        purpose: ev.purpose,
        argumentsPreview: ev.arguments_preview,
        hostDecision: ev.host_decision ?? undefined,
        workLabel: ev.work_label ?? undefined,
        expiresAt: ev.expires_at,
        now,
      });
      return;
    case "approval_resolved":
      clearApprovalFeedback(ev.approval_id);
      dispatch({
        type: "live_approval_resolved",
        approvalId: ev.approval_id,
        status: ev.status,
        reason: ev.reason ?? undefined,
      });
      return;
    case "turn_finished":
      {
        const msgId = ev.message_id;
        const next = { ...genUiPreviews() };
        for (const key of Object.keys(next)) if (next[key]?.messageId === msgId) delete next[key];
        genUiPreviews.set(next);
      }
      turnMessages.delete(ev.turn_id);
      clearActiveTurn(ev.conversation_id, ev.turn_id);
      dispatch({
        type: "stream_finish",
        messageId: ev.message_id,
        status: ev.status,
        text: ev.text,
      });
      return;
    case "auth_updated":
      if (authState().signedIn && !ev.signed_in) { clearChatSession(); deviceAccess.set({}); }
      authState.set({
        ...authState(),
        signedIn: ev.signed_in,
        login: ev.login ?? null,
        connectionState: ev.connection_state,
      });
      void refreshModelConfig();
      void refreshNativeMemories();
      if (ev.signed_in) {
        if (ev.connection_state === "connected") {
          void flushImOutbox().catch(() => {});
          void syncLiveImState();
        }
      }
      return;
    case "device_list_unavailable":
      if (authState().signedIn) deviceListStatus.set("failed");
      return;
    case "devices_updated":
      if (authState().signedIn) {
        deviceListStatus.set("ready");
        dispatch({
          type: "sync_remote_devices",
          devices: withSavedAccess(ev.devices.map(toConnectedDevice)),
          sessions: ev.sessions.map(toRemoteSession),
          preserveSessions: ev.sessions.length === 0,
          now,
        });
      }
      return;
    case "gen_ui_published":
      dispatch({
        type: "publish_genui_card",
        conversationId: ev.conversation_id,
        cardId: ev.card_id,
        payloadJson: ev.payload_json,
        fallbackText: ev.fallback_text,
        now,
      });
      return;
    case "mini_app_updated": {
      const targetConv = appState().conversations.some(c => c.id === ev.conversation_id)
        ? ev.conversation_id
        : "primary";
      dispatch({
        type: "upsert_miniapp_card",
        conversationId: targetConv,
        appId: ev.app_id,
        title: ev.title,
        description: ev.description,
        revision: ev.phase === "ready" ? ev.source_revision : ev.candidate_revision,
        phase: ev.phase,
        repairAttempt: ev.repair_attempt,
        detail: ev.detail ?? undefined,
        now,
      });
      void refreshMiniApps();
      if (ev.phase === "checking") {
        pendingMiniAppVerification.set({ appId: ev.app_id, candidateRevision: ev.candidate_revision });
      } else if (ev.phase === "ready") {
        const pending = pendingMiniAppVerification();
        if (pending && pending.appId === ev.app_id && pending.candidateRevision <= ev.candidate_revision) {
          pendingMiniAppVerification.set(null);
        }
        const serials = miniAppReloadSerials();
        miniAppReloadSerials.set({ ...serials, [ev.app_id]: (serials[ev.app_id] ?? 0) + 1 });
        if (ev.source_revision > 1) {
          miniAppEditNotice.set({
            appId: ev.app_id,
            message: ev.detail || `已更新到第 ${ev.source_revision} 版`,
            canRevert: ev.can_revert,
          });
        }
      } else if (ev.phase === "failed") {
        const pending = pendingMiniAppVerification();
        if (pending && pending.appId === ev.app_id) {
          pendingMiniAppVerification.set(null);
        }
        if (ev.detail) {
          miniAppEditNotice.set({
            appId: ev.app_id,
            message: ev.detail,
            canRevert: false,
          });
        }
      }
      return;
    }
    case "im_message_received": {
      const myUid = authState().userId ?? "user";
      if (!authState().signedIn) return;
      const before = appState().conversations.find(t => t.id === ev.thread_id);
      dispatch({
        type: "receive_live_im_message",
        threadId: ev.thread_id,
        messageId: ev.message_id,
        clientMsgId: ev.client_msg_id,
        seq: ev.seq,
        authorId: ev.sender_user_id,
        body: ev.body,
        replyToId: ev.reply_to_id ?? undefined,
        deliveryStatus: ev.delivery_status,
        createdAt: ev.created_at,
        isMine: ev.sender_user_id === myUid || ev.sender_user_id === "user",
      });
      if (!before && ev.sender_user_id !== myUid && ev.sender_user_id !== "user") {
        // A peer can initiate a brand new thread. Require server membership
        // before creating a route, and never notify for the rest of the pull.
        const current = currentImSession();
        void syncLiveImState().then(() => {
          if (!current()) return;
          const thread = appState().conversations.find(t => t.id === ev.thread_id);
          if (!thread?.unreadCount || thread.peerUserId !== ev.sender_user_id) return;
          pushPhoneAlert({ source: "direct", space: ev.thread_id, id: ev.message_id, kind: "dm",
            title: thread.title + " 发来私信", body: ev.body, createdAt: ev.created_at, seq: ev.seq });
        });
      }
      const after = appState().conversations.find(t => t.id === ev.thread_id);
      if (after && before && after.unreadCount > before.unreadCount) {
        pushPhoneAlert({ source: "direct", space: ev.thread_id, id: ev.message_id, kind: "dm",
          title: after.title + " 发来私信", body: ev.body, createdAt: ev.created_at, seq: ev.seq });
      }
      return;
    }
    case "speech_state":
      applySpeechEvent(ev);
      return;
    default:
      return;
  }
}

export function dispatch(action: Action) {
  if (!archiveReady()) return;
  const previous = appState();
  const next = reduce(previous, action);
  if (next === previous) return;
  void archive.save(next, wardrobe());
  appState.set(next);
  if (action.type === "stream_finish" && action.status === "completed") {
    const reply = next.messages.find(m => m.id === action.messageId);
    if (reply?.text) pushPhoneAlert({ source: "direct", space: reply.conversationId, id: reply.id,
      kind: "assistant", title: "毕方回复了你", body: reply.text, createdAt: Date.now() });
  }
  if (next.artifacts.length > previous.artifacts.length) {
    cabinCue.set({ seq: ++cabinSequence, kind: "deliver" });
  }
  if (action.type === "receive_live_im_message" && action.isMine && action.deliveryStatus !== "failed") {
    const attempt = directAttempts.get(action.threadId);
    if (attempt && attempt.clientId === action.clientMsgId && attempt.text === action.body) {
      settleDirectAttempt(action.threadId, attempt.original);
    }
    for (const [key, edit] of Object.entries(previewEdits())) {
      if (edit?.status !== "unknown" || edit.attempt?.clientId !== action.clientMsgId ||
          edit.attempt.text !== action.body || edit.threadId !== action.threadId) continue;
      previewEdits.set({ ...previewEdits(), [key]: { ...edit,
        status: edit.body.trim() === action.body ? "submitted" : "editing" } });
    }
  }
}

type MemoryChange = Extract<Action, { type: "add_memory" | "update_memory" | "forget_memory" | "decide_memory_proposal" }>;
export const memoryPersistence = { save: saveNativeMemory, forget: forgetNativeMemory };
export const memoryWrites = signal<Record<string, "pending" | "failed" | undefined>>({});

// Commit the UI and archive only after native acknowledgement. Reapply the
// action to current state so intervening chat updates survive the await.
export async function changeMemory(action: MemoryChange): Promise<boolean> {
  const state = appState();
  const message = action.type === "decide_memory_proposal"
    ? state.messages.find(m => m.id === action.messageId) : undefined;
  const id = action.type === "forget_memory" ? action.memoryId
    : action.type === "add_memory" || action.type === "update_memory" ? action.id : message?.memoryProposal?.id;
  if (!id || !archiveReady() || memoryWrites()[id] === "pending") return false;
  const next = reduce(state, action);
  if (next === state) return false;
  const session = chatSession;
  memoryWrites.set({ ...memoryWrites(), [id]: "pending" });
  try {
    if (platform.os !== "web") {
      if (action.type === "forget_memory") {
        await memoryPersistence.forget(id);
      } else if (action.type === "update_memory") {
        const item = next.memories.find(m => m.id === id);
        if (!item) throw new Error("Missing memory");
        await memoryPersistence.save(item, item.conversationId ?? "");
      } else if (action.type === "add_memory" || action.decision === "accept") {
        const item = next.memories.find(m => m.id === id);
        if (!item) throw new Error("Missing memory");
        await memoryPersistence.save(item, action.type === "add_memory" ? action.conversationId ?? "" : message!.conversationId);
      }
    }
    if (session !== chatSession) return false;
    dispatch(action.type === "forget_memory" || platform.os === "web" ? action : { ...action, nativeConfirmed: true });
    const remaining = { ...memoryWrites() };
    delete remaining[id];
    memoryWrites.set(remaining);
    return true;
  } catch {
    if (session === chatSession) {
      const writes = { ...memoryWrites() };
      // Manual drafts own their retry state and may be discarded on leaving settings.
      if (action.type === "add_memory" && action.conversationId === null) delete writes[id];
      else writes[id] = "failed";
      memoryWrites.set(writes);
    }
    return false;
  }
}

const startingRequests = signal(0);

export async function sendToBifang(
  conversationId: string,
  text: string,
  discussionOnly = false,
  attachments: readonly StagedAttachment[] = [],
): Promise<void> {
  if (speechState().active && speechState().conversationId === conversationId) {
    stopVoiceInput();
  }
  if (usesHost(conversationId)) {
    if (attachments.length || text.length > 16000 || !text.trim()) {
      runtimeNotice.set("远端对话支持 1 到 16000 个字符的文字，暂不支持附件。");
      return;
    }
    return hostSession.chat(text);
  }
  const cfg = modelConfig();
  const model = cfg.mode === "managed" ? "托管模型" : cfg.model;
  const previous = appState();
  const images: ImageAttachmentInput[] = [];
  for (const item of attachments) {
    if (item.kind === "image" && item.mimeType && item.dataBase64) {
      images.push({ mimeType: item.mimeType, dataBase64: item.dataBase64 });
      imagePreviews.set(item.id, item.localUri ?? `data:${item.mimeType};base64,${item.dataBase64}`);
    }
  }
  const attachmentRefs: AttachmentRef[] | undefined = attachments.length
    ? attachments.map(({ id, kind, name, size, preview }) => ({
        id,
        kind,
        name,
        ...(size !== undefined ? { size } : {}),
        ...(preview !== undefined ? { preview } : {}),
      }))
    : undefined;
  const promptText = composePromptWithAttachments(text, attachments);
  dispatch({ type: "send_message", conversationId, authorId: "user", text, discussionOnly, attachments: attachmentRefs, now: Date.now() });
  const request = appState().messages.at(-1);
  if (!request || previous === appState() || request.conversationId !== conversationId || request.authorId !== "user") return;
  let result;
  startingRequests.set(startingRequests() + 1);
  try {
    result = await sendAgentMessage(conversationId, promptText, discussionOnly, images);
  } catch {
    dispatch({ type: "request_start_failed", conversationId, requestId: request.id, model });
    return;
  } finally {
    startingRequests.set(startingRequests() - 1);
  }
  if (!appState().messages.includes(request)) return;
  dispatch({ type: "stream_start", conversationId, turnId: result.turnId, messageId: result.messageId,
    requestId: request.id, model, now: Date.now() });
  if (!appState().messages.some(item => item.id === result.messageId && item.streaming)) return;
  turnMessages.set(result.turnId, result.messageId);
  setActiveTurn(conversationId, result.turnId);
}

export async function cancelBifangTurn(conversationId = activeConversationId()): Promise<void> {
  const turnId = activeTurnFor(conversationId);
  if (!turnId) return;
  if (usesHost(conversationId) && hostSession.running() === turnId) return hostSession.cancel();
  await cancelAgentTurn(turnId).catch(() => {});
}

// Shared by the chat and 此刻. Only a native resolution changes the outcome.
export const approvalFeedback = signal<Record<string, "submitting" | "failed">>({});

function clearApprovalFeedback(id: string) {
  const next = { ...approvalFeedback() };
  delete next[id];
  approvalFeedback.set(next);
}

export async function decideLiveApproval(approvalId: string, decision: "approve" | "deny"): Promise<void> {
  const request = appState().messages.find(item => item.liveApproval?.approvalId === approvalId)?.liveApproval;
  if (!actionable(request, Date.now()) || approvalFeedback()[approvalId] === "submitting") return;
  if (decision === "approve" && accessBlock(request.deviceId)) return;
  if (decision === "approve" && request.toolName === "remote_decide_host_permission" && typeof request.hostDecision !== "boolean") return;
  approvalFeedback.set({ ...approvalFeedback(), [approvalId]: "submitting" });
  try {
    await decideAgentApproval(approvalId, decision);
  } catch {
    if (approvalFeedback()[approvalId] === "submitting") {
      approvalFeedback.set({ ...approvalFeedback(), [approvalId]: "failed" });
    }
  }
}

export async function recoverInterruptedTurn(
  item: RecoveryItem,
  resolution?: "mark_succeeded" | "mark_failed",
): Promise<void> {
  if (recovering() || activeTurnFor(item.conversationId) || !recoveryItems().includes(item) ||
      item.conversationId !== activeConversationId() || needsDecision(item) !== !!resolution) return;
  recovering.set(item);
  recoveryFailed.set(null);
  try {
    const res = await recoverAgentTurn(item, resolution);
    if (recovering() !== item) return;
    recoveryItems.set(recoveryItems().filter(r => r !== item));
    dispatch({ type: "stream_start", conversationId: item.conversationId, turnId: res.turnId,
      messageId: res.messageId, now: Date.now() });
    if (!appState().messages.some(m => m.id === res.messageId && m.streaming)) return;
    turnMessages.set(res.turnId, res.messageId);
    setActiveTurn(item.conversationId, res.turnId);
  } catch {
    if (recovering() === item) recoveryFailed.set(item);
  } finally {
    if (recovering() === item) recovering.set(null);
  }
}

export async function handleAppBackgrounded(): Promise<void> {
  stopVoiceInput();
  dismissPhoneBanner();
  const prefs = notificationPreferences();
  if (prefs.system && !prefs.quiet && notificationPermission() === "granted" &&
      communityStatus().connected && !communityImPaused()) void refreshCommunitySnapshot({ silent: true });
  updateWorldState(current => recordWorldVisit(current, Date.now()));
  await Promise.all([flushChatReadingPositions(), worldStoreArchive.flush()]);
  await notifyAgentBackground().catch(() => {});
}

export function saveChatReadingPosition(threadId: string, position: ChatReadingPosition): void {
  chatReadingPositions.delete(threadId);
  chatReadingPositions.set(threadId, position);
  readingArchive.save(threadId, position);
}

export function removeChatReadingPosition(threadId: string): void {
  chatReadingPositions.delete(threadId);
  readingArchive.remove(threadId);
}

export async function flushChatReadingPositions(): Promise<void> {
  await readingArchive.flush();
}

async function refreshNativeMemories() {
  if (platform.os === "web") return;
  const session = chatSession;
  const memories = await listNativeMemories().catch(() => null);
  if (session !== chatSession || !memories) return;
  dispatch({ type: "sync_memories", memories });
}

async function refreshModelConfig() {
  const before = modelConfig();
  const account = authState();
  try {
    const updated = await loadModelConfig();
    if (modelConfig() === before && authState() === account) modelConfig.set(updated);
  } catch {
    if (!account.signedIn && authState() === account && modelConfig() === before && before.mode === "managed") {
      modelConfig.set({ ...before, ready: false, hasManagedToken: false });
    }
  }
}

export async function saveModelSettings(input: SaveModelSettingsInput): Promise<PublicModelConfig> {
  const updated = await saveModelConfig(input);
  modelConfig.set(updated);
  return updated;
}

export async function clearModelApiKey(): Promise<PublicModelConfig> {
  const updated = await clearByoApiKey();
  modelConfig.set(updated);
  return updated;
}

export async function checkModelConnection(): Promise<ConnectionCheckResponse> {
  return testModelConnection();
}

export async function beginRelaySignIn(relayUrl?: string): Promise<AuthStartResponse> {
  const started = await startRelayLogin(relayUrl);
  pendingLogin.set(started);
  return started;
}

let activePoll: { transactionId: string; result: Promise<AuthPollResponse> } | null = null;

export async function pollActiveLogin(): Promise<AuthPollResponse> {
  const current = pendingLogin();
  if (!current) return { status: "idle", completed: false };
  if (activePoll?.transactionId === current.transactionId) return activePoll.result;
  const result = finishLoginPoll(current);
  activePoll = { transactionId: current.transactionId, result };
  try {
    return await result;
  } finally {
    if (activePoll?.result === result) activePoll = null;
  }
}

async function finishLoginPoll(current: AuthStartResponse): Promise<AuthPollResponse> {
  const polled = await pollRelayLogin(current.transactionId, current.transactionSecret);
  if (pendingLogin()?.transactionId !== current.transactionId) return { status: "idle", completed: false };
  if (polled.completed) {
    pendingLogin.set(null);
    const refreshedAuth = await restoreAuth().catch(() => authState());
    authState.set(refreshedAuth);
    await refreshModelConfig();
    void refreshNativeMemories();
  } else if (polled.status !== "pending") {
    pendingLogin.set(null);
  }
  return polled;
}

export function cancelActiveLogin() {
  pendingLogin.set(null);
}

export async function updateRelayUrl(relayUrl: string): Promise<PublicAuthState> {
  const updated = await saveRelayUrl(relayUrl);
  authState.set(updated);
  return updated;
}

export async function signOutAccount(): Promise<PublicAuthState> {
  pendingLogin.set(null);
  const updated = await signOutRelay();
  clearChatSession();
  deviceAccess.set({});
  deviceListStatus.set("loading");
  authState.set(updated);
  dispatch({ type: "sync_remote_devices", devices: [], sessions: [], now: Date.now() });
  await refreshModelConfig();
  await refreshNativeMemories();
  if (!modelConfig().ready) {
    skippedLogin.set(false);
  }
  return updated;
}

export function computerPresence(device: State["devices"][number]) {
  if (deviceListStatus() === "loading") return "确认中";
  if (deviceListStatus() !== "ready" || device.presenceUnknown) return "状态待确认";
  return device.online ? "在线" : "离线";
}

export const deviceSource = { refresh: refreshRemoteDevices, save: setDeviceAwarenessEnabled };

type Access = { saving?: boolean; failed?: boolean; saved?: boolean };
const deviceAccess = signal<Record<string, Access | undefined>>({});
function accessKey(id: string) {
  const auth = authState();
  return JSON.stringify([auth.relayUrl, auth.userId, id]);
}

export function accessState(id: string) {
  return deviceAccess()[accessKey(id)];
}

export function accessBlock(id?: string) {
  if (!id) return;
  if (accessState(id)?.saving) return "正在保存电脑访问设置…";
  if (accessState(id)?.saved === false || appState().devices.find(d => d.id === id)?.awarenessEnabled === false)
    return "已暂停访问这台电脑。恢复访问后才能允许本次操作。";
}

// Directory responses can predate a local save. Presence still belongs to the directory.
function withSavedAccess(devices: State["devices"]) {
  return devices.map(d => {
    const saved = accessState(d.id)?.saved;
    return saved === undefined ? d : { ...d, awarenessEnabled: saved };
  });
}

export async function refreshAccountDevices(): Promise<void> {
  const account = accessKey("");
  deviceListStatus.set("loading");
  try {
    const { devices, sessions } = await deviceSource.refresh();
    if (!authState().signedIn || accessKey("") !== account) return;
    dispatch({
      type: "sync_remote_devices",
      devices: withSavedAccess(devices),
      sessions,
      preserveSessions: sessions.length === 0,
      now: Date.now(),
    });
    deviceListStatus.set("ready");
  } catch (error) {
    if (authState().signedIn && accessKey("") === account) deviceListStatus.set("failed");
    throw error;
  }
}

let worldSessionSyncInFlight = false;

export async function syncWorldRemoteSessions(): Promise<void> {
  const auth = authState();
  if (worldSessionSyncInFlight || !auth.signedIn || auth.requiresDeviceAuthorization || deviceListStatus() !== "ready") {
    return;
  }
  const account = accessKey("");
  const eligible = appState().devices.filter(
    device => device.online && device.awarenessEnabled !== false && device.compatible !== false,
  );
  if (!eligible.length) return;
  worldSessionSyncInFlight = true;
  try {
    await Promise.all(
      eligible.map(async device => {
        try {
          const sessions = await listComputerSessions(device.id);
          const currentAuth = authState();
          const currentDevice = appState().devices.find(item => item.id === device.id);
          if (
            !currentAuth.signedIn ||
            currentAuth.requiresDeviceAuthorization ||
            accessKey("") !== account ||
            !currentDevice ||
            !currentDevice.online ||
            currentDevice.awarenessEnabled === false ||
            accessState(device.id)?.saved === false
          ) {
            return;
          }
          dispatch({
            type: "sync_remote_sessions",
            deviceId: device.id,
            sessions,
            now: Date.now(),
          });
        } catch {
          // Transient host disconnects or unsupported streams must not crash the world view.
        }
      }),
    );
  } finally {
    worldSessionSyncInFlight = false;
  }
}

export async function toggleDeviceAwareness(deviceId: string, enabled: boolean): Promise<void> {
  const auth = authState();
  const device = appState().devices.find(d => d.id === deviceId);
  const previous = accessState(deviceId);
  if (!auth.signedIn || auth.requiresDeviceAuthorization || !device ||
      previous?.saving || (device.awarenessEnabled !== false) === enabled) return;
  const key = accessKey(deviceId);
  const request = { saving: true, saved: previous?.saved };
  deviceAccess.set({ ...deviceAccess(), [key]: request });
  const current = () => authState().signedIn && accessKey(deviceId) === key && deviceAccess()[key] === request;
  try {
    await deviceSource.save(deviceId, enabled);
  } catch {
    if (current()) deviceAccess.set({ ...deviceAccess(), [key]: { saved: previous?.saved, failed: true } });
    return;
  }
  if (!current()) return;
  dispatch({ type: "device_access_saved", deviceId, enabled });
  deviceAccess.set({ ...deviceAccess(), [key]: { saved: enabled } });
  hapticSuccess();
}

function applyImMessage(msg: StoredImMessage) {
  const myUid = authState().userId ?? "user";
  dispatch({
    type: "receive_live_im_message",
    threadId: msg.threadId,
    messageId: msg.messageId,
    clientMsgId: msg.clientMsgId,
    seq: msg.seq,
    authorId: msg.senderUserId,
    body: msg.body,
    replyToId: msg.replyToId ?? undefined,
    deliveryStatus: msg.deliveryStatus,
    createdAt: msg.createdAt,
    isMine: msg.senderUserId === myUid || msg.senderUserId === "user",
  });
}

function currentImSession() {
  const session = chatSession;
  const owner = authState().userId;
  return () => session === chatSession && authState().signedIn && authState().userId === owner;
}

export async function syncLiveImState(): Promise<void> {
  const current = currentImSession();
  if (!current()) return;
  try {
    const threads = await directTransport.threads();
    for (const t of threads) {
      if (!current()) return;
      dispatch({
        type: "upsert_live_im_thread",
        threadId: t.threadId,
        peerUserId: t.peerUserId,
        peerDisplayName: t.peerDisplayName,
        peerLogin: t.peerLogin,
        unreadCount: t.unreadCount,
        lastServerSeq: t.lastSeq,
      });
      const msgs = await directTransport.pull(t.threadId).catch(() => []);
      if (!current()) return;
      for (const m of msgs) if (m.threadId === t.threadId) applyImMessage(m);
    }
  } catch {
    // Non-fatal if Relay IM extension is not yet deployed on target server.
  }
}

export async function openDirectContact(peerHandle: string): Promise<StoredImThread> {
  const current = currentImSession();
  if (!current()) throw new Error("Not signed in");
  const thread = await directTransport.open(peerHandle);
  if (!current()) throw new Error("Account changed");
  const msgs = await directTransport.pull(thread.threadId).catch(() => []);
  if (!current()) throw new Error("Account changed");
  dispatch({
    type: "upsert_live_im_thread",
    threadId: thread.threadId,
    peerUserId: thread.peerUserId,
    peerDisplayName: thread.peerDisplayName,
    peerLogin: thread.peerLogin,
    unreadCount: thread.unreadCount,
    lastServerSeq: thread.lastSeq,
  });
  for (const m of msgs) if (m.threadId === thread.threadId) applyImMessage(m);
  return thread;
}

export async function sendDirectImMessage(
  threadId: string,
  body: string,
  replyToId?: string,
  clientId?: string,
): Promise<void> {
  const session = chatSession;
  const user = authState().userId;
  const res = await sendImDirectMessage(threadId, body, replyToId, clientId);
  if (session !== chatSession || user !== authState().userId || res.message.threadId !== threadId) {
    throw new Error("Conversation changed");
  }
  applyImMessage(res.message);
  if (res.message.deliveryStatus === "failed") throw new Error("Delivery failed");
  if (res.notice && !res.queuedOffline) runtimeNotice.set(res.notice);
}

function settleDirectAttempt(id: string, original: string) {
  directAttempts.delete(id);
  if (chatDrafts()[id] === original) chatDrafts.set({ ...chatDrafts(), [id]: "" });
  directSendState.set({ ...directSendState(), [id]: undefined });
}

export async function submitDirectDraft(id: string) {
  const original = chatDrafts()[id];
  if (!original?.trim() || directSendState()[id] === "sending") return;
  const session = chatSession;
  if (!authState().signedIn) {
    directSendState.set({ ...directSendState(), [id]: "signedOut" });
    return;
  }
  directSendState.set({ ...directSendState(), [id]: "sending" });
  try {
    const attempt = { ...messageAttempt(original.trim(), directAttempts.get(id)), original };
    directAttempts.set(id, attempt);
    await directTransport.send(id, attempt.text, undefined, attempt.clientId);
    if (session === chatSession && directAttempts.get(id)?.clientId === attempt.clientId) settleDirectAttempt(id, original);
  } catch {
    if (session === chatSession && directAttempts.get(id)?.original === original) directSendState.set({ ...directSendState(), [id]: "unknown" });
  }
}

export async function flushDirectImOutbox(): Promise<void> {
  const res = await flushImOutbox();
  if (res.delivered > 0) {
    runtimeNotice.set(`已补发 ${res.delivered} 条离线暂存的站内消息。`);
  }
}

export function markLiveImRead(threadId: string, readSeq: number) {
  if (readSeq > 0) void markImThreadRead(threadId, readSeq).catch(() => {});
}

export function setBifangColor(color: BifangColor) {
  if (!archiveReady() || bifangColor() === color) return;
  wardrobe.set({ ...wardrobe(), color });
  void archive.save(appState(), wardrobe());
  wardrobeBounce.set(wardrobeBounce() + 1);
  if (isAvailable) Haptics.impact("light");
}

export function setBifangFinish(finish: BifangFinish) {
  if (!archiveReady() || bifangFinish() === finish) return;
  wardrobe.set({ ...wardrobe(), finish });
  void archive.save(appState(), wardrobe());
  wardrobeBounce.set(wardrobeBounce() + 1);
  if (isAvailable) Haptics.selection();
}

export function setBifangForm(form: BifangForm) {
  if (!archiveReady() || bifangForm() === form) return;
  wardrobe.set({ ...wardrobe(), form });
  void archive.save(appState(), wardrobe());
  wardrobeBounce.set(wardrobeBounce() + 1);
  if (isAvailable) Haptics.selection();
}

export function setBifangAvatar(avatar: CompanionAvatarId) {
  if (!archiveReady() || bifangAvatar() === avatar) return;
  wardrobe.set({ ...wardrobe(), avatar });
  void archive.save(appState(), wardrobe());
  wardrobeBounce.set(wardrobeBounce() + 1);
  if (isAvailable) Haptics.impact("light");
}

export function setPlayerAvatar(playerAvatarId: PlayerAvatarId) {
  if (!archiveReady() || playerAvatar() === playerAvatarId) return;
  wardrobe.set({ ...wardrobe(), playerAvatar: playerAvatarId });
  void archive.save(appState(), wardrobe());
  if (isAvailable) Haptics.selection();
}

export function setPlayerCharacter(patch: Partial<PlayerCharacter>) {
  if (!archiveReady()) return;
  const next: PlayerCharacter = { ...playerCharacter(), ...patch };
  wardrobe.set({ ...wardrobe(), playerCharacter: next });
  void archive.save(appState(), wardrobe());
  if (isAvailable) Haptics.selection();
}

export function completeAvatarCreation() {
  if (!archiveReady()) return;
  wardrobe.set({
    ...wardrobe(),
    playerCharacter: playerCharacter(),
    avatarCreated: true,
  });
  void archive.save(appState(), wardrobe());
  if (isAvailable) Haptics.impact("medium");
}

export function setBifangSeries(series: CompanionModelSeries) {
  if (!archiveReady() || bifangSeries() === series) return;
  const nextAvatar = series === "chibi" && bifangAvatar() === "bifang" ? "whale" : bifangAvatar();
  wardrobe.set({ ...wardrobe(), series, avatar: nextAvatar });
  void archive.save(appState(), wardrobe());
  wardrobeBounce.set(wardrobeBounce() + 1);
  if (isAvailable) Haptics.selection();
}

export function setCompanionSkin(agentId: string, avatar: CompanionAvatarId, series: CompanionModelSeries) {
  if (!archiveReady() || !agentId) return;
  const nextMap: Record<string, CompanionSkinOverride> = {
    ...(wardrobe().companionSkins ?? {}),
    [agentId]: { avatar, series },
  };
  wardrobe.set({ ...wardrobe(), companionSkins: nextMap });
  void archive.save(appState(), wardrobe());
  wardrobeBounce.set(wardrobeBounce() + 1);
  if (isAvailable) Haptics.selection();
}

export function hopBifangToCard(cardId: string) {
  focusedCardId.set(cardId);
  hopPulse.set(hopPulse() + 1);
  if (isAvailable) Haptics.impact("medium");
}

export function chatClearBlocker() {
  if (recovering() || recoveryItems().some(item => appState().conversations.some(thread => thread.kind !== "direct" && thread.id === item.conversationId))) return "请先在「此刻」核对中断的操作。";
  if (anyActiveTurn() || startingRequests() || appState().messages.some(m => m.streaming || actionable(m.liveApproval, Date.now())))
    return "请等毕方处理完当前请求，或先在对话中停止。";
  if (communitySending() || communityUploadingFile() || textQueues.size > 0 || Object.values(directSendState()).includes("sending") ||
      Object.values(previewEdits()).some(edit => edit?.status === "sending") ||
      Object.values(memoryWrites()).includes("pending")) return "请等发送或保存完成后再清除。";
  return "";
}

export function clearLocalChatCache() {
  if (chatClearBlocker()) return;
  const fresh = withoutChatRecords(appState());
  if (platform.os !== "web") {
    resetCommunityInbox();
    const snap = communitySnapshot();
    if (snap) communitySnapshot.set({ ...snap, lobbyAgentMessages: [], dmAgentMessages: [] });
    void clearCommunityInbox().catch(() => communityError.set("社区消息缓存清除失败，请重试"));
  }
  clearChatSession();
  void archive.save(fresh, wardrobe());
  cabinCue.set(null);
  appState.set(fresh);
  activeConversationId.set("primary");
  focusedCardId.set("");
  hopPulse.set(hopPulse() + 1);
}

export function hapticSelection() {
  if (isAvailable) Haptics.selection();
}

export function hapticImpact() {
  if (isAvailable) Haptics.impact("medium");
}

export function hapticSuccess() {
  if (isAvailable) Haptics.notification("success");
}

export type MiniAppGalleryMode = "grid" | "deck";

const MINIAPP_GALLERY_MODE_KEY = "openbitfun.miniapp.gallery_mode";
const MINIAPP_DECK_FOCUS_KEY = "openbitfun.miniapp.deck_focus";

export const miniAppGalleryMode = signal<MiniAppGalleryMode>("deck");
export const miniAppDeckFocusedId = signal<string | null>(null);
export const miniAppOrientation = signal<MiniAppOrientationMode>("auto");

export function setMiniAppOrientation(mode: MiniAppOrientationMode): void {
  miniAppOrientation.set(mode);
}

void Storage.getItem(MINIAPP_GALLERY_MODE_KEY)
  .then(raw => {
    if (raw === "grid" || raw === "deck") miniAppGalleryMode.set(raw);
  })
  .catch(() => {});

void Storage.getItem(MINIAPP_DECK_FOCUS_KEY)
  .then(raw => {
    if (typeof raw === "string" && raw.trim()) miniAppDeckFocusedId.set(raw.trim());
  })
  .catch(() => {});

export function setMiniAppGalleryMode(mode: MiniAppGalleryMode): void {
  miniAppGalleryMode.set(mode);
  void Storage.setItem(MINIAPP_GALLERY_MODE_KEY, mode).catch(() => {});
}

export function setMiniAppDeckFocusedId(id: string | null): void {
  miniAppDeckFocusedId.set(id);
  if (id) {
    void Storage.setItem(MINIAPP_DECK_FOCUS_KEY, id).catch(() => {});
  } else {
    void Storage.removeItem(MINIAPP_DECK_FOCUS_KEY).catch(() => {});
  }
}

export const miniAppRecords = signal<MiniAppRecord[]>([]);
export const miniAppReloadSerials = signal<Record<string, number>>({});
export const pendingMiniAppVerification = signal<{ appId: string; candidateRevision: number } | null>(null);
export const miniAppEditNotice = signal<{ appId: string; message: string; canRevert?: boolean } | null>(null);
export const miniAppEditingIds = signal<Record<string, boolean>>({});

function upsertMiniAppRecordLocally(updated: MiniAppRecord) {
  const existing = miniAppRecords();
  const idx = existing.findIndex(item => item.id === updated.id);
  if (idx >= 0) {
    const next = existing.slice();
    next[idx] = updated;
    miniAppRecords.set(next);
  } else {
    miniAppRecords.set([...existing, updated]);
  }
}

export const miniAppCatalog = computed<MiniAppSummary[]>(() => listMiniAppCatalog(miniAppRecords()));

export const pinnedMiniApps = computed<MiniAppSummary[]>(() =>
  miniAppCatalog().filter(item => item.pinnedToNow),
);

export const recentMiniApps = computed<MiniAppSummary[]>(() =>
  miniAppCatalog()
    .filter(item => typeof item.lastOpenedAt === "number" && item.lastOpenedAt > 0)
    .slice()
    .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0)),
);

export async function refreshMiniApps(): Promise<void> {
  try {
    const records = await loadMiniApps();
    miniAppRecords.set(records);
  } catch {
    // Ignore read errors during boot/fallback.
  }
}

export async function toggleMiniAppPinned(id: string): Promise<void> {
  const current = miniAppCatalog().find(item => item.id === id);
  if (!current) return;
  hapticSelection();
  try {
    const updated = await setMiniAppPinnedNative(id, !current.pinnedToNow);
    if (updated) {
      upsertMiniAppRecordLocally(updated);
    } else {
      await refreshMiniApps();
    }
  } catch {
    await refreshMiniApps();
  }
}

export async function toggleMiniAppHideCoverPreview(id: string): Promise<void> {
  const current = miniAppCatalog().find(item => item.id === id);
  if (!current) return;
  hapticSelection();
  try {
    const updated = await setMiniAppHideCoverPreviewNative(id, !current.hideCoverPreview);
    if (updated) {
      upsertMiniAppRecordLocally(updated);
    } else {
      await refreshMiniApps();
    }
  } catch {
    await refreshMiniApps();
  }
}

export async function toggleMiniAppShareNowDigest(id: string): Promise<void> {
  const current = miniAppCatalog().find(item => item.id === id);
  if (!current || current.kind === "builtin") return;
  hapticSelection();
  try {
    const updated = await setMiniAppShareNowDigestNative(id, !current.shareNowDigest);
    if (updated) {
      upsertMiniAppRecordLocally(updated);
    } else {
      await refreshMiniApps();
    }
  } catch {
    await refreshMiniApps();
  }
}

export async function markMiniAppOpened(id: string): Promise<void> {
  try {
    await markMiniAppOpenedNative(id);
    await refreshMiniApps();
  } catch {
    // Best effort open timestamp.
  }
}

export async function resetMiniAppData(id: string): Promise<void> {
  await resetMiniAppDataNative(id);
  await refreshMiniApps();
  const current = miniAppReloadSerials();
  miniAppReloadSerials.set({ ...current, [id]: (current[id] ?? 0) + 1 });
  hapticSuccess();
}

export async function toggleMiniAppSaved(id: string): Promise<void> {
  const record = miniAppRecords().find(item => item.id === id);
  if (!record || record.kind === "builtin") return;
  hapticSelection();
  try {
    const updated = await setMiniAppSavedNative(id, !record.saved);
    if (updated) upsertMiniAppRecordLocally(updated);
    else await refreshMiniApps();
  } catch {
    await refreshMiniApps();
  }
}

export async function saveMiniAppState(
  id: string,
  sourceRevision: number,
  baseStateRevision: number,
  stateJson: string,
): Promise<void> {
  const updated = await saveMiniAppStateNative(id, sourceRevision, baseStateRevision, stateJson);
  if (!updated) throw new Error("找不到小应用");
  upsertMiniAppRecordLocally(updated);
  if ((updated.kind === "native_water" || updated.kind === "native_ui") && (updated.sourceRevision !== sourceRevision ||
      updated.stateRevision !== baseStateRevision + 1 || updated.stateJson !== stateJson)) {
    throw new Error("小应用数据已更新，请重试");
  }
}

export async function revertMiniAppRevision(id: string): Promise<void> {
  hapticSelection();
  const updated = await revertMiniAppRevisionNative(id);
  if (updated) {
    upsertMiniAppRecordLocally(updated);
    const current = miniAppReloadSerials();
    miniAppReloadSerials.set({ ...current, [id]: (current[id] ?? 0) + 1 });
    miniAppEditNotice.set({ appId: id, message: "已撤销上次修改并保留当前数据", canRevert: false });
    hapticSuccess();
  }
}

export async function deleteMiniApp(id: string): Promise<boolean> {
  const ok = await deleteMiniAppNative(id);
  if (ok) {
    miniAppRecords.set(miniAppRecords().filter(item => item.id !== id));
    hapticSuccess();
  }
  return ok;
}

export async function completeMiniAppVerification(
  appId: string,
  candidateRevision: number,
  checksJson: string,
  mergedSource?: string,
): Promise<void> {
  try {
    const updated = await submitMiniAppVerificationNative(appId, candidateRevision, checksJson, mergedSource);
    if (updated) upsertMiniAppRecordLocally(updated);
  } finally {
    const current = pendingMiniAppVerification();
    if (current && current.appId === appId && current.candidateRevision === candidateRevision) {
      pendingMiniAppVerification.set(null);
    }
  }
}

export async function requestMiniAppEdit(appId: string, instruction: string): Promise<void> {
  const trimmed = instruction.trim();
  if (!trimmed) return;
  const record = miniAppRecords().find(item => item.id === appId);
  const fallbackConv = appState().conversations.some(c => c.id === activeConversationId() && c.kind !== "direct")
    ? activeConversationId()
    : "primary";
  const targetConv = record?.conversationId && appState().conversations.some(c => c.id === record.conversationId)
    ? record.conversationId
    : fallbackConv;
  miniAppEditNotice.set(null);
  miniAppEditingIds.set({ ...miniAppEditingIds(), [appId]: true });
  try {
    dispatch({
      type: "send_message",
      conversationId: targetConv,
      authorId: "user",
      text: `修改小应用「${record?.title ?? "小应用"}」：${trimmed}`,
      now: Date.now(),
    });
    const res = await requestMiniAppEditNative(appId, trimmed, targetConv);
    turnMessages.set(res.turnId, res.messageId);
    setActiveTurn(targetConv, res.turnId);
    dispatch({
      type: "stream_start",
      conversationId: targetConv,
      turnId: res.turnId,
      messageId: res.messageId,
      now: Date.now(),
    });
  } catch (err) {
    const message = err instanceof Error && err.message ? err.message : "未能发起修改请求";
    miniAppEditNotice.set({ appId, message, canRevert: false });
    throw err;
  } finally {
    miniAppEditingIds.set({ ...miniAppEditingIds(), [appId]: false });
  }
}

function updateWorldState(updater: (current: WorldState) => WorldState): WorldState {
  const next = updater(worldState());
  worldState.set(next);
  worldStoreArchive.save(next);
  return next;
}

export function setWorldDialogueMode(next: WorldDialogueMode) {
  hapticSelection();
  worldDialogueMode.set(next);
}

export function changeActiveRoom(room: RoomId) {
  updateWorldState(current => setActiveRoom(current, room));
  hapticSelection();
}

export function addNote(text: string, color: WorldNote["color"] = "amber", due?: string) {
  updateWorldState(current => addWorldNote(current, text, color, Date.now(), due));
  hapticSuccess();
}

export function toggleNote(id: string) {
  const notes = boardNotes(worldState()).filter(n => !n.done);
  const slot = notes.findIndex(n => n.id === id);
  updateWorldState(current => toggleWorldNote(current, id));
  if (slot >= 0 && cabinCue()?.kind !== "deliver") {
    cabinCue.set({ seq: ++cabinSequence, kind: "check", noteId: id, color: notes[slot].color, slot: slot % 8 });
  } else if (cabinCue()?.noteId === id) {
    cabinCue.set(null);
  }
  hapticSelection();
}

export function removeNote(id: string) {
  if (cabinCue()?.noteId === id) cabinCue.set(null);
  updateWorldState(current => deleteWorldNote(current, id));
  hapticSelection();
}

export function addGoal(title: string, maxSteps = 4) {
  updateWorldState(current => addWorldGoal(current, title, maxSteps, Date.now()));
  hapticSuccess();
}

export function stepGoal(id: string) {
  updateWorldState(current => advanceWorldGoal(current, id, Date.now()));
  hapticSuccess();
}

export function changeRoomTheme(theme: RoomTheme) {
  updateWorldState(current => setRoomTheme(current, theme));
  hapticSelection();
}

export function changeScenePreset(preset: ScenePreset) {
  updateWorldState(current => setScenePreset(current, preset));
  hapticSelection();
}

export function changeTimeOverride(override: TimeOverride) {
  updateWorldState(current => setTimeOverride(current, override));
  hapticSelection();
}

export const worldSpace = signal<WorldSpace>("cabin");

export function setWorldSpace(space: WorldSpace) {
  if (worldSpace() === space) return;
  worldSpace.set(space);
  hapticSelection();
}

export function currentHousePlate() {
  const snap = communitySnapshot();
  const auth = authState();
  const seed = snap?.currentUserId || auth.userId || "default-cabin";
  const ownerName = snap?.currentUserName || "我";
  return {
    number: deriveHouseNumber(seed),
    ownerName,
    motto: worldState().houseMotto || "吹着海风发发呆，有事敲门找我呀",
  };
}

export function unreadMailboxCount(): number {
  const localUnread = (worldState().mailboxNotes ?? []).filter(n => !n.read).length;
  const dmUnread = communityImIndex().filter(i => i.space.startsWith("dm:") && i.newest > i.read).length;
  return localUnread + dmUnread;
}

export function unreadGuestbookCount(): number {
  return (worldState().guestbook ?? []).filter(g => !g.read).length;
}

export function updateHouseMotto(motto: string) {
  updateWorldState(current => setHouseMotto(current, motto));
  hapticSuccess();
}

export function postGuestbookEntry(authorName: string, stamp: GuestbookStamp, message: string) {
  updateWorldState(current => addGuestbookEntry(current, authorName, stamp, message, Date.now()));
  hapticSuccess();
}

export function replyToGuestbookEntry(entryId: string, reply: string) {
  updateWorldState(current => replyGuestbookEntry(current, entryId, reply, Date.now()));
  hapticSuccess();
}

export function markAllGuestbookRead() {
  updateWorldState(current => markGuestbookRead(current));
  hapticSelection();
}

export function addLocalMailboxNote(fromName: string, body: string, kind: MailboxNote["kind"] = "note") {
  updateWorldState(current => addMailboxNote(current, fromName, body, kind, Date.now()));
  hapticSuccess();
}

export function markAllMailboxRead() {
  updateWorldState(current => markMailboxRead(current));
  hapticSelection();
}

export type PhoneTabKey = "assistant" | "im" | "inbox" | "community" | "now" | "me";

export interface PhoneAlert extends MessageTarget {
  id: string;
  kind: MessageKind;
  title: string;
  body: string;
  seq?: number;
  createdAt: number;
  read: boolean;
}

export const activePhoneBanner = signal<PhoneAlert | null>(null);
export const phoneInboxAlerts = signal<PhoneAlert[]>([]);
let bannerTimer: ReturnType<typeof setTimeout> | undefined;
let communityCursor = new MessageCursor();

export function messageAccount(source: MessageSource) {
  if (source === "direct") {
    const auth = authState();
    if (!auth.signedIn) return "local";
    return auth.userId ? JSON.stringify([auth.relayUrl.split(/[?#]/)[0], auth.userId]) : "";
  }
  const status = communityStatus();
  const id = status.currentUserId || communityChatDirectory()?.currentUserId;
  return status.connected && id ? JSON.stringify([status.baseUrl.split(/[?#]/)[0], id]) : "";
}

export function dismissPhoneBanner() {
  if (bannerTimer) clearTimeout(bannerTimer);
  bannerTimer = undefined;
  activePhoneBanner.set(null);
}

function forgetNotifications(source: MessageSource) {
  if (activePhoneBanner()?.source === source) dismissPhoneBanner();
  phoneInboxAlerts.set(phoneInboxAlerts().filter(a => a.source !== source));
  closePosted(row => row.source === source);
}

export function acknowledgeMessages(target: MessageTarget, through?: number) {
  const matches = (a: MessageTarget & { seq?: number }) => sameTarget(a, target) &&
    (through === undefined || (a.seq !== undefined && a.seq <= through));
  const banner = activePhoneBanner();
  if (banner && matches(banner)) dismissPhoneBanner();
  const alerts = phoneInboxAlerts();
  if (target.source === "community" && through === undefined) {
    const snap = communitySnapshot();
    const agents = target.space === "lobby" ? snap?.lobbyAgentMessages : snap?.dmAgentMessages;
    for (const row of (agents || []).filter(row => row.space === target.space).slice(-16)) {
      remoteReceipt(communityStatus().currentUserId || "", "im:" + row.id, true);
    }
    for (const row of alerts) {
      if (!row.read && matches(row)) remoteReceipt(communityStatus().currentUserId || "", row.id, true);
    }
  }
  if (alerts.some(a => !a.read && matches(a))) {
    phoneInboxAlerts.set(alerts.map(a => matches(a) ? { ...a, read: true } : a));
  }
  closePosted(matches);
}

export function markInboxRead() {
  hapticSelection();
  updateWorldState(current => markMailboxRead(markGuestbookRead(current)));
  dismissPhoneBanner();
  phoneInboxAlerts.set(phoneInboxAlerts().map(a => (a.read ? a : { ...a, read: true })));
  closePosted(() => true);
}

export function pushPhoneAlert(input: Omit<PhoneAlert, "read">) {
  const account = messageAccount(input.source);
  if (!account || phoneInboxAlerts().some(a => a.source === input.source && a.id === input.id && a.space === input.space)) return;
  const active = lifecycle() === "active";
  if (active && input.source === "community") {
    remoteReceipt(communityStatus().currentUserId || "", input.id, sameTarget(visibleChat(), input));
  }
  if (active && sameTarget(visibleChat(), input)) return;
  const alert: PhoneAlert = { ...input, read: false };
  phoneInboxAlerts.set([alert, ...phoneInboxAlerts()].slice(0, 40));
  const mode = deliveryFor(notificationPreferences(), alert, active, visibleChat(), notificationPermission() === "granted");
  if (mode === "banner") {
    dismissPhoneBanner();
    activePhoneBanner.set(alert);
    bannerTimer = setTimeout(dismissPhoneBanner, 5500);
    if (isAvailable) Haptics.impact("light");
  } else if (mode === "system") {
    if (input.source === "community" && remoteBound(communityStatus().currentUserId || "")) return;
    postMessage(alert, account, () => messageAccount(alert.source) === account && phoneInboxAlerts().includes(alert), totalPhoneBadgeCount);
  }
}

function receiveCommunityAlerts(rows: readonly CommunityChatMessage[]) {
  if (communityImPaused()) return;
  const status = communityStatus();
  const directory = communityChatDirectory();
  for (const msg of rows) {
    const event = communityEvent(msg, status.currentUserId || directory?.currentUserId || "",
      status.currentUserName || directory?.currentUserName || "");
    if (!event) continue;
    const { kind, body } = event;
    const sender = directory?.users.find(u => u.id === msg.senderId)?.name || "社区伙伴";
    const createdAt = Date.parse(msg.time) || Date.now();
    const title = {
      dm: sender + " 发来私信", mention: sender + " @了你", assistant: msg.space === "lobby" ? "大厅助理发来新消息" : sender + " 的助理回复了你",
      relay: sender + " 托助理转告", relay_approval: sender + " 发起助理请示",
      mail: sender + " 投递了信箱纸条", guestbook: sender + " 在留言本签了名",
    }[kind];
    // The world copy is a second view of the same IM, never a second badge.
    const id = "im:" + msg.id;
    if (kind === "guestbook") {
      updateWorldState(w => addGuestbookEntry(w, sender, event.stamp ?? "flower", body, createdAt, id));
    } else if (kind === "mail" || kind === "relay" || kind === "relay_approval") {
      updateWorldState(w => addMailboxNote(w, kind === "mail" ? sender : sender + " 的助理", body,
        kind === "mail" ? "note" : "relay", createdAt, id));
    }
    pushPhoneAlert({ source: "community", space: msg.space, id, kind, title, body, createdAt,
      seq: kind === "assistant" ? undefined : msg.seq });
  }
}

export function unreadPhoneNotifications(): number {
  const entries = [...(worldState().guestbook ?? []), ...(worldState().mailboxNotes ?? [])];
  const unread = entries.filter(n => !n.read);
  return unread.length + phoneInboxAlerts().filter(a => !a.read && !unread.some(n => n.id === a.id)).length;
}

export function unreadMessengerCount(): number {
  const threads = appState().conversations.reduce((n, thread) => n + thread.unreadCount, 0);
  const local = [...(worldState().guestbook ?? []), ...(worldState().mailboxNotes ?? [])]
    .filter(n => !n.read && !n.id.startsWith("im:")).length;
  const agents = phoneInboxAlerts().filter(a => !a.read && a.source === "community" && a.kind === "assistant").length;
  return totalCommunityUnread(communityImIndex()) + threads + local + agents;
}

export function totalPhoneBadgeCount(): number {
  const approvalCount = appState().approvals.filter(a => a.status === "pending").length;
  return unreadMessengerCount() + approvalCount;
}

export async function sendWorldRelay(
  peerUserId: string,
  body: string,
  needsApproval = false,
): Promise<boolean> {
  const encoded = encodeAssistantRelay(body, needsApproval);
  return await sendCommunityChat(dmSpaceForUser(peerUserId), encoded.text, { ex: encoded.ex });
}

export async function sendWorldMailboxLetter(peerUserId: string, body: string): Promise<boolean> {
  const encoded = encodeWorldMail(body);
  return await sendCommunityChat(dmSpaceForUser(peerUserId), encoded.text, { ex: encoded.ex });
}

export const visitingHost = signal<VisitingCabinHost | null>(null);
export const friendGuestbooks = signal<Record<string, GuestbookEntry[]>>({});

export function enterFriendCabin(host: VisitingCabinHost) {
  visitingHost.set(host);
  setWorldSpace("cabin");
  hapticSelection();
}

export function leaveFriendCabin() {
  visitingHost.set(null);
  hapticSelection();
}

export async function sendFriendGuestbookEntry(
  host: VisitingCabinHost,
  stamp: GuestbookStamp,
  body: string,
): Promise<boolean> {
  const clean = body.trim();
  if (!clean) return false;
  const entry: GuestbookEntry = {
    id: `fgb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    authorName: currentHousePlate().ownerName,
    stamp,
    message: clean,
    createdAt: Date.now(),
    read: true,
  };
  const existing = friendGuestbooks()[host.userId] ?? [];
  friendGuestbooks.set({ ...friendGuestbooks(), [host.userId]: [entry, ...existing] });
  if (communityStatus().connected) {
    const encoded = encodeWorldGuestbook(stamp, clean);
    await sendCommunityChat(dmSpaceForUser(host.userId), encoded.text, { ex: encoded.ex }).catch(() => false);
  }
  return true;
}

export function petBifangInWorld() {
  updateWorldState(current => recordWorldPet(current));
  hopPulse.set(hopPulse() + 1);
  hapticImpact();
}

export function worldDeviceDirectory() {
  const auth = authState();
  return auth.signedIn && auth.userId && !auth.requiresDeviceAuthorization ? deviceListStatus() : "failed";
}

export const communityStatus = signal<CommunityStatus>(defaultCommunityStatus);
export const communitySnapshot = signal<CommunitySnapshot | null>(null);
const cachedDirectory = signal<ChatDirectory | null>(null);
export const communityChatDirectory = computed(() => communitySnapshot() ?? cachedDirectory());
export const communityBusy = signal(false);
export const communityRestore = signal<"loading" | "ready" | "unavailable">(platform.os === "web" ? "ready" : "loading");
export const communitySyncing = signal(false);
export const communityImState = signal<"ready" | "offline" | "elsewhere" | "connecting">("ready");
export const communityImPaused = computed(() => communityImState() === "elsewhere" || communityImState() === "connecting");
export const communityInboxLoading = signal(false);
let communitySession = 0;
let communitySync: Promise<CommunitySnapshot | null> | null = null;
let communityPolling = false;
let reconnectAttempted = false;
export const communityError = signal<string | null>(null);
export const communityLocalPersonas = signal<{ baseUrl: string; personas: CommunityPersona[] } | null>(null);
export const communityImIndex = signal<CommunityImIndexItem[]>([]);
// Session-only text drafts stay with the space when the list replaces a chat.
export const communityDrafts = signal<Record<string, string>>({});
export function setCommunityDraft(key: string, text: string) {
  const drafts = { ...communityDrafts() };
  if (text) drafts[key] = text;
  else delete drafts[key];
  communityDrafts.set(drafts);
}
export const communityMessagesBySpace = signal<Record<string, CommunityChatMessage[]>>({});
export const communityNewestSeqBySpace = signal<Record<string, number>>({});
export const communityChatLoading = signal(false);
export const communitySending = signal(false);
export const communityVotingIssueId = signal<string | null>(null);
export const communityCreatingIssue = signal(false);
export const communityDecidingProposalId = signal<string | null>(null);
export const communityRevokeOffsetMs = signal<number>(120_000);
export const communityAvatarMap = signal<Record<string, string>>({});
export const communityFilePreviewMap = signal<Record<string, string>>({});
export const communityThreadBroadcastByRoot = signal<Record<string, boolean>>({});
export const communityUploadingFile = signal(false);

const inFlightAvatars = new Set<string>();
const inFlightFilePreviews = new Set<string>();

function resetCommunityInbox() {
  communityCursor = new MessageCursor();
  forgetNotifications("community");
  updateWorldState(w => ({
    ...w, mailboxNotes: w.mailboxNotes?.filter(n => !n.id.startsWith("im:")),
    guestbook: w.guestbook?.filter(n => !n.id.startsWith("im:")),
  }));
  cachedDirectory.set(null);
  communityImIndex.set([]);
  communityMessagesBySpace.set({});
  communityDrafts.set({});
  communityNewestSeqBySpace.set({});
  inFlightChatSpaces.clear();
  pendingIndex = null;
  communityChatLoading.set(false);
}

function clearCommunityStateData(): void {
  communitySession++;
  communitySync = null;
  communitySyncing.set(false);
  communityImState.set("ready");
  communityInboxLoading.set(false);
  communitySnapshot.set(null);
  resetCommunityInbox();
  textQueues.clear();
  communityRevokeOffsetMs.set(120_000);
  communityAvatarMap.set({});
  communityFilePreviewMap.set({});
  communityThreadBroadcastByRoot.set({});
  inFlightAvatars.clear();
  inFlightFilePreviews.clear();
}

export function setCommunityThreadBroadcast(rootId: string, value: boolean): void {
  communityThreadBroadcastByRoot.set({
    ...communityThreadBroadcastByRoot(),
    [rootId]: value,
  });
}

export function ensureCommunityAvatars(users: readonly CommunityUser[]): void {
  if (platform.os === "web" || !communityStatus().connected) return;
  const cached = communityAvatarMap();
  const versions: string[] = [];
  for (const u of users) {
    const v = u.avatarVersion?.trim();
    if (!v || cached[v] || inFlightAvatars.has(v)) continue;
    inFlightAvatars.add(v);
    versions.push(v);
  }
  if (versions.length === 0) return;
  const session = communitySession;
  // Display avatars in small batches so one slow profile cannot hold up the entire directory.
  void (async () => {
    for (let i = 0; i < versions.length && session === communitySession; i += 3) {
      const batch = versions.slice(i, i + 3);
      const updates: Record<string, string> = {};
      await Promise.all(batch.map(async v => {
        const uri = await fetchCommunityAvatar(v).catch(() => null);
        if (uri) updates[v] = uri;
      }));
      if (session !== communitySession) return;
      for (const v of batch) inFlightAvatars.delete(v);
      if (Object.keys(updates).length > 0) {
        communityAvatarMap.set({ ...communityAvatarMap(), ...updates });
      }
    }
  })();
}

export function ensureCommunityFilePreview(fileId: string, name: string): void {
  if (platform.os === "web" || !communityStatus().connected) return;
  if (!fileId || !name) return;
  if (communityFilePreviewMap()[fileId] || inFlightFilePreviews.has(fileId)) return;
  inFlightFilePreviews.add(fileId);
  void (async () => {
    try {
      const uri = await fetchCommunityChatFilePreview(fileId, name);
      if (uri && communityStatus().connected) {
        communityFilePreviewMap.set({ ...communityFilePreviewMap(), [fileId]: uri });
      }
    } catch {
      // Leave graceful fallback link card on error
    } finally {
      inFlightFilePreviews.delete(fileId);
    }
  })();
}

const inFlightChatSpaces = new Map<string, { markAsRead: boolean }>();
let pendingIndex: Promise<boolean> | null = null;

// A new connection can suspend another active client. This is only called
// from an explicit confirmation, never on a timer or a failed request.
export async function moveCommunityImHere() {
  if (communityImState() !== "elsewhere" || !communityStatus().connected) return;
  const session = communitySession;
  communityImState.set("connecting");
  try {
    if (!await reconnectCommunityIm()) throw new Error("无法切换消息连接");
    if (session !== communitySession) return;
    inFlightChatSpaces.clear();
    communityChatLoading.set(false);
    pendingIndex = null;
    communityNewestSeqBySpace.set({});
    communityImState.set("ready");
    if (communitySync) await communitySync;
    if (session === communitySession) await refreshCommunitySnapshot();
  } catch {
    if (session !== communitySession) return;
    communityImState.set("elsewhere");
    communityError.set("暂时无法切换消息连接，请稍后重试");
  }
}

// The index is shared by all spaces. Publish it independently so slow history
// requests don't delay the inbox, and a failed poll keeps the last good counts.
function refreshImIndex() {
  if (communityImPaused()) return Promise.resolve(false);
  if (pendingIndex) return pendingIndex;
  const request: Promise<boolean> = fetchCommunityImIndex().then(items => {
    if (pendingIndex !== request || communityImPaused()) return false;
    communityCursor.observeIndex(items);
    const previous = communityImIndex();
    if (!sameImIndex(previous, items)) {
      communityImIndex.set(items);
      for (const item of items) {
        if (item.read > 0 && item.read !== previous.find(old => old.space === item.space)?.read) {
          acknowledgeMessages({ source: "community", space: item.space }, item.read);
        }
      }
    }
    if (communityImState() === "offline") communityImState.set("ready");
    return true;
  }).catch(err => {
    if (pendingIndex === request && !communityImPaused()) {
      communityImState.set(imDisplaced(err) ? "elsewhere" : "offline");
    }
    return false;
  }).finally(() => {
    if (pendingIndex === request) pendingIndex = null;
  });
  pendingIndex = request;
  return request;
}

function sameChatList(a: readonly CommunityChatMessage[], b: readonly CommunityChatMessage[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((m, i) => m.id === b[i]!.id && m.seq === b[i]!.seq &&
    m.senderId === b[i]!.senderId && m.kind === b[i]!.kind &&
    m.text === b[i]!.text && m.ex === b[i]!.ex && m.time === b[i]!.time);
}

function sameImIndex(a: readonly CommunityImIndexItem[], b: readonly CommunityImIndexItem[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    if (x.space !== y.space || x.newest !== y.newest || x.read !== y.read || x.time !== y.time) return false;
  }
  return true;
}

export async function refreshCommunityChat(
  space = "lobby",
  options: boolean | { markAsRead?: boolean; silent?: boolean; forceFull?: boolean; historyOnly?: boolean } = false,
): Promise<void> {
  if (platform.os === "web" || !communityStatus().connected || communityImPaused()) return;
  const session = communitySession;
  const opts = typeof options === "boolean" ? { markAsRead: options, silent: false, forceFull: false } : options;
  const existingRequest = inFlightChatSpaces.get(space);
  if (existingRequest) {
    // A user can open a chat while the inbox is prefetching it.
    if (opts.markAsRead) existingRequest.markAsRead = true;
    return;
  }
  const request = { markAsRead: !!opts.markAsRead };
  const prevList = communityMessagesBySpace()[space] ?? [];
  const prevSeq = communityNewestSeqBySpace()[space] ?? 0;
  const shouldSpin = !opts.silent && prevList.length === 0;
  inFlightChatSpaces.set(space, request);
  if (shouldSpin) communityChatLoading.set(true);
  try {
    let after = !opts.forceFull && prevList.length > 0 && prevSeq > 0 ? prevSeq : undefined;
    const index = opts.historyOnly ? pendingIndex : refreshImIndex();
    let res = await fetchCommunityMessages(space, undefined, after).catch(err => {
      if (after === undefined || !String(err).includes("invalid_cursor:") ||
          inFlightChatSpaces.get(space) !== request) throw err;
      after = undefined;
      return fetchCommunityMessages(space);
    });
    if (session !== communitySession || inFlightChatSpaces.get(space) !== request) return;
    if (typeof res.revokeBefore === "number" && Number.isFinite(res.revokeBefore)) {
      communityRevokeOffsetMs.set(Math.max(0, Date.now() - res.revokeBefore));
    }
    const full = after === undefined || res.newest < prevSeq;
    if (after !== undefined && full) {
      res = await fetchCommunityMessages(space, undefined, undefined);
      if (session !== communitySession || inFlightChatSpaces.get(space) !== request) return;
    }
    if (full || res.messages.length) {
      const latest = communityMessagesBySpace()[space] ?? [];
      const merged = mergeCommunityChatMessages(latest, res.messages, 100, full);
      if (!sameChatList(latest, merged)) {
        communityMessagesBySpace.set({ ...communityMessagesBySpace(), [space]: merged });
      }
    }
    // An incremental history page ends at most 60 messages after its cursor.
    // Never notify or mark read through a page we have not received.
    const through = Math.min(res.end, res.newest);
    if (through !== communityNewestSeqBySpace()[space]) {
      communityNewestSeqBySpace.set({
        ...communityNewestSeqBySpace(),
        [space]: through,
      });
    }
    // Publish history first. Notification classification waits for read receipts,
    // including on full refreshes, with no delay to the visible list.
    await index;
    if (session !== communitySession || inFlightChatSpaces.get(space) !== request || communityImPaused()) return;
    const existing = communityImIndex().find(it => it.space === space);
    receiveCommunityAlerts(communityCursor.receive(space, through, res.messages, existing?.read ?? 0));
    if (request.markAsRead && through > 0 && lifecycle() === "active" &&
        sameTarget(visibleChat(), { source: "community", space })) {
      if ((!existing || existing.read < through) && await markCommunitySpaceRead(space, through)) {
        if (session !== communitySession || inFlightChatSpaces.get(space) !== request) return;
        const items = communityImIndex();
        const current = items.find(it => it.space === space);
        communityImIndex.set(current
          ? items.map(it => it.space === space ? { ...it, newest: Math.max(it.newest, res.newest), read: Math.max(it.read, through) } : it)
          : [...items, { space, newest: res.newest, read: through, time: Date.now() }]);
      }
    }
  } catch (err) {
    if (session !== communitySession || inFlightChatSpaces.get(space) !== request || communityImPaused()) return;
    if (imDisplaced(err)) {
      communityImState.set("elsewhere");
    } else if (!opts.silent) {
      communityError.set(err instanceof Error ? err.message : String(err));
    }
  } finally {
    if (inFlightChatSpaces.get(space) === request) {
      inFlightChatSpaces.delete(space);
      if (shouldSpin) communityChatLoading.set(false);
    }
  }
}

// A slow WebSocket handshake should never block the composer. Serialize only
// the network calls for the same conversation, so consecutive taps keep order.
export const communityChatTransport = {
  send: sendCommunityMessage,
  revoke: revokeCommunityMessage,
  refresh: refreshCommunityChat,
};
const textQueues = new Map<string, Promise<boolean>>();
let nextLocalText = 0;

function updateLocalText(space: string, id: string, patch: Partial<CommunityChatMessage> | null) {
  const all = communityMessagesBySpace();
  const rows = all[space];
  if (!rows?.some(m => m.id === id)) return; // History may have won the race.
  communityMessagesBySpace.set({
    ...all,
    [space]: patch ? rows.map(m => m.id === id ? { ...m, ...patch } : m) : rows.filter(m => m.id !== id),
  });
}

export function takeUnconfirmedText(space: string, id: string) {
  const row = communityMessagesBySpace()[space]?.find(m => m.id === id && m.delivery === "unconfirmed");
  if (!row || row.senderId !== communityStatus().currentUserId) return;
  updateLocalText(space, id, null);
  return row.text;
}

// A cached message can precede the first live cursor. Keep outgoing messages
// after that history without using its sequence for incremental requests.
function latestConfirmedSeq(space: string) {
  return communityNewestSeqBySpace()[space] ??
    communityMessagesBySpace()[space]?.reduce((latest, row) =>
      row.id.startsWith("optimistic:") ? latest : Math.max(row.seq, latest), 0) ?? 0;
}

export function enqueueCommunityText(space: string, text: string, ex?: string): Promise<boolean> | null {
  const trimmed = text.trim();
  const { currentUserId, connected, baseUrl } = communityStatus();
  const senderId = currentUserId ?? "";
  if (!connected || !senderId || !trimmed || communityUploadingFile() || communityImPaused()) return null;
  const session = communitySession;
  const current = () => session === communitySession && communityStatus().connected &&
    communityStatus().currentUserId === senderId && communityStatus().baseUrl === baseUrl;
  const id = "optimistic:local-" + (++nextLocalText);
  const previous = textQueues.get(space);
  const all = communityMessagesBySpace();
  const message: CommunityChatMessage = {
    id, space, senderId, text: trimmed, ex, time: new Date().toISOString(),
    seq: latestConfirmedSeq(space) + 0.5,
    delivery: previous ? "queued" : "sending",
  };
  communityError.set(null);
  communityMessagesBySpace.set({ ...all, [space]: [...(all[space] ?? []), message] });

  async function deliver() {
    if (!current()) return false;
    if (previous) {
      updateLocalText(space, id, {
        delivery: "sending", time: new Date().toISOString(),
        seq: latestConfirmedSeq(space) + 0.5,
      });
    }
    try {
      const sent = await communityChatTransport.send(space, trimmed, ex);
      if (!current()) return false;
      if (!sent.ok) throw new Error("社区未确认发送");
      updateLocalText(space, id, { delivery: "sent", time: new Date(sent.time).toISOString() });
      void reconcileCommunitySend(message, session);
      return true;
    } catch (err) {
      if (!current()) return false;
      // An acknowledgement can be lost even after successful delivery.
      // Check history, never automatically submit the same text twice.
      if (communityMessagesBySpace()[space]?.some(m => m.id === id)) {
        updateLocalText(space, id, { delivery: "unconfirmed" });
        if (imDisplaced(err)) communityImState.set("elsewhere");
        else communityError.set(err instanceof Error ? err.message : String(err));
        void communityChatTransport.refresh(space, { markAsRead: true, silent: true });
      }
      return false;
    }
  }

  const result = (previous ?? Promise.resolve()).then(deliver);
  textQueues.set(space, result);
  void result.then(() => {
    if (textQueues.get(space) === result) textQueues.delete(space);
  });
  return result;
}

async function reconcileCommunitySend(message: CommunityChatMessage, session: number) {
  const { space, text, senderId, ex } = message;
  const current = () => session === communitySession && communityStatus().connected &&
    communityStatus().currentUserId === senderId;
  const shouldInvite = space === "lobby" && !ex?.startsWith("obf:1:emoji:") &&
    (/@[^\n]+的助[手理]/.test(text) || /^obf:1:(?:both|thread):[a-f0-9]{32}$/.test(ex ?? ""));
  const needsHistory = () => current() && (shouldInvite ||
    communityMessagesBySpace()[space]?.some(m => m.id === message.id));
  if (!needsHistory()) return;
  await communityChatTransport.refresh(space, { markAsRead: true, silent: true });
  if (!needsHistory()) return;
  setTimeout(async () => {
    if (!needsHistory()) return;
    await communityChatTransport.refresh(space, { markAsRead: true, silent: true });
    if (!current() || !shouldInvite) return;
    const list = communityMessagesBySpace()[space] ?? [];
    const matched = [...list].reverse().find(
      m => m.id.startsWith("im-") && m.senderId === senderId && m.text.trim() === text && (m.ex || "") === (ex || ""),
    );
    if (matched) {
      await inviteCommunityLobbyAssistant(matched.id).catch(() => {});
      if (current()) void refreshCommunitySnapshot();
    }
  }, 700);
}

export async function sendCommunityChat(
  space: string,
  text: string,
  options?: { ex?: string },
): Promise<boolean> {
  const trimmed = text.trim();
  if (!trimmed || communitySending() || communityImPaused()) return false;
  const ex = options?.ex?.trim() || undefined;
  const session = communitySession;
  const startSeq = latestConfirmedSeq(space);
  communitySending.set(true);
  communityError.set(null);
  try {
    const sent = await communityChatTransport.send(space, trimmed, ex);
    if (session !== communitySession) return false;
    if (!sent.ok) throw new Error("社区未确认发送");
    const prev = communityMessagesBySpace()[space] ?? [];
    const myUserId = communityStatus().currentUserId ?? "";
    const optimistic: CommunityChatMessage = {
      delivery: "sent",
      id: `optimistic:${sent.clientMsgId}`,
      space,
      seq: startSeq + 0.5,
      senderId: myUserId,
      time: new Date(sent.time).toISOString(),
      text: sent.text,
      ex: sent.ex ?? ex ?? null,
    };
    // For uploads and reactions the poll can precede the send receipt.
    const echoed = prev.some(m => !m.id.startsWith("optimistic:") && m.seq > startSeq &&
      m.senderId === myUserId && m.text === optimistic.text && (m.ex || "") === (optimistic.ex || ""));
    if (!echoed) {
      communityMessagesBySpace.set({ ...communityMessagesBySpace(), [space]: [...prev, optimistic] });
    }
    void reconcileCommunitySend(optimistic, session);
    return true;
  } catch (err) {
    if (session !== communitySession) return false;
    if (imDisplaced(err)) communityImState.set("elsewhere");
    else communityError.set(err instanceof Error ? err.message : String(err));
    return false;
  } finally {
    communitySending.set(false);
  }
}

export async function toggleCommunityReaction(
  space: string,
  targetMessageId: string,
  symbol: string,
  existingMyReactionId?: string | null,
): Promise<boolean> {
  if (existingMyReactionId) {
    return await revokeCommunityChatMessage(space, existingMyReactionId);
  }
  return await sendCommunityChat(space, symbol, { ex: `obf:1:emoji:${targetMessageId}` });
}

export async function sendCommunityChatImage(
  space: string,
  params: { name: string; mimeType: string; dataBase64: string; caption?: string; ex?: string },
): Promise<boolean> {
  if (communityUploadingFile() || communitySending()) return false;
  communityUploadingFile.set(true);
  communityError.set(null);
  try {
    const uploaded = await uploadCommunityChatFile(space, params.name, params.dataBase64);
    const localUri = `data:${params.mimeType};base64,${params.dataBase64}`;
    communityFilePreviewMap.set({
      ...communityFilePreviewMap(),
      [uploaded.id]: localUri,
    });
    const cap = params.caption?.trim() ?? "";
    const outgoing = cap ? `${cap}\n${uploaded.url}` : uploaded.url;
    return await sendCommunityChat(space, outgoing, { ex: params.ex });
  } catch (err) {
    communityError.set(err instanceof Error ? err.message : String(err));
    return false;
  } finally {
    communityUploadingFile.set(false);
  }
}

export async function revokeCommunityChatMessage(space: string, messageId: string): Promise<boolean> {
  const session = communitySession;
  communityError.set(null);
  try {
    const ok = await communityChatTransport.revoke(space, messageId);
    if (session !== communitySession || !ok) return false;
    const prev = communityMessagesBySpace()[space] ?? [];
    communityMessagesBySpace.set({
      ...communityMessagesBySpace(),
      [space]: prev.filter(m => m.id !== messageId),
    });
    await communityChatTransport.refresh(space, false);
    return true;
  } catch (err) {
    if (session !== communitySession) return false;
    communityError.set(err instanceof Error ? err.message : String(err));
    return false;
  }
}

export async function voteCommunityIssue(issueId: string): Promise<boolean> {
  const snap = communitySnapshot();
  if (!snap || communityVotingIssueId() === issueId) return false;
  communityVotingIssueId.set(issueId);
  communityError.set(null);
  const prevIssues = snap.issues;
  communitySnapshot.set({
    ...snap,
    issues: snap.issues.map(iss =>
      iss.id === issueId
        ? { ...iss, myVoted: !iss.myVoted, votes: Math.max(0, iss.votes + (iss.myVoted ? -1 : 1)) }
        : iss,
    ),
  });
  try {
    await toggleCommunityIssueVote(issueId);
    await refreshCommunitySnapshot({ issues: true });
    return true;
  } catch (err) {
    const cur = communitySnapshot();
    if (cur) communitySnapshot.set({ ...cur, issues: prevIssues });
    communityError.set(err instanceof Error ? err.message : String(err));
    return false;
  } finally {
    communityVotingIssueId.set(null);
  }
}

export async function submitCommunityIssue(params: {
  title: string;
  text: string;
  category?: string;
  milestoneId?: string;
  sourceMessageId?: string;
}): Promise<string | null> {
  if (communityCreatingIssue()) return null;
  communityCreatingIssue.set(true);
  communityError.set(null);
  try {
    const res = await createCommunityIssue(params);
    await refreshCommunitySnapshot({ issues: true });
    return res.id ?? "created";
  } catch (err) {
    communityError.set(err instanceof Error ? err.message : String(err));
    return null;
  } finally {
    communityCreatingIssue.set(false);
  }
}

export async function decideCommunityIssueProposal(
  issueId: string,
  proposalId: string,
  approve: boolean,
): Promise<boolean> {
  if (communityDecidingProposalId() === proposalId) return false;
  communityDecidingProposalId.set(proposalId);
  communityError.set(null);
  try {
    await decideCommunityProposal(issueId, proposalId, approve);
    await refreshCommunitySnapshot({ issues: true });
    return true;
  } catch (err) {
    communityError.set(err instanceof Error ? err.message : String(err));
    return false;
  } finally {
    communityDecidingProposalId.set(null);
  }
}

export function hydrateCommunityInbox(status: CommunityStatus, cache?: CachedInbox | null) {
  const saved = restoreInbox(status, cache);
  if (!saved || communitySnapshot()) return;
  communityAvatarMap.set(saved.avatars);
  cachedDirectory.set(saved.directory);
  communityMessagesBySpace.set(saved.messages);
  communityImIndex.set(saved.index);
  // Deliberately don't restore incremental cursors. The first server page
  // replaces the cached tail, including messages revoked while we were away.
}

export async function restoreCommunity(): Promise<void> {
  if (platform.os === "web") return;
  const session = communitySession;
  communityRestore.set("loading");
  try {
    const { cachedInbox, ...status } = await loadCommunityStatus();
    if (session !== communitySession) return;
    communityStatus.set(status);
    hydrateCommunityInbox(status, cachedInbox);
    communityRestore.set("ready");
    if (status.connected) void refreshCommunitySnapshot();
  } catch {
    if (session === communitySession) communityRestore.set("unavailable");
  }
}

export async function loadCommunityIssues() {
  const session = communitySession;
  if (communitySync) await communitySync;
  if (session === communitySession && communitySnapshot()?.issuesDeferred) {
    await refreshCommunitySnapshot({ issues: true });
  }
}

export async function refreshCommunitySnapshot(options?: { silent?: boolean; issues?: boolean }): Promise<CommunitySnapshot | null> {
  if (platform.os === "web" || !communityStatus().connected) return null;
  // The boot, foreground and manual refresh paths can fire together.
  if (communitySync) {
    if (!options?.issues) return communitySync;
    const session = communitySession;
    const result = await communitySync;
    if (session !== communitySession || !result) return null;
    if (communitySync) return communitySync;
    if (!result.issuesDeferred) return result;
  }
  const sync = syncCommunitySession(communitySession, options?.silent, options?.issues);
  communitySync = sync;
  communitySyncing.set(true);
  try {
    return await sync;
  } finally {
    if (communitySync === sync) {
      communitySync = null;
      communitySyncing.set(false);
    }
  }
}

async function syncInbox(session: number, state: Promise<CommunitySnapshot>) {
  if (communityImPaused()) return;
  const initial = !communitySnapshot();
  if (initial) communityInboxLoading.set(true);
  try {
    const index = refreshImIndex();
    const lobby = refreshCommunityChat("lobby", { silent: true, historyOnly: true });
    const recent = index.then(async ok => {
      if (!ok || session !== communitySession) return;
      const current = communityChatDirectory() ?? await state.catch(() => null);
      if (!current || session !== communitySession) return;
      const spaces = recentDmUpdates(communityImIndex(), communityNewestSeqBySpace(), current.users, current.currentUserId,
        item => communityCursor.changed(item));
      await Promise.all(spaces.map(space =>
        refreshCommunityChat(space, { silent: true, historyOnly: true, forceFull: true })));
    });
    await Promise.all([lobby, recent]);
  } finally {
    if (initial && session === communitySession) communityInboxLoading.set(false);
  }
}

async function syncCommunitySession(session: number, silent = false, issues = false): Promise<CommunitySnapshot | null> {
  try {
    const state = fetchCommunitySnapshot(issues);
    if (!issues) void syncInbox(session, state);
    const received = await state;
    const snap = mergeCommunitySnapshot(communitySnapshot(), received);
    if (session !== communitySession) return null;
    if (communityChatDirectory() && communityChatDirectory()?.currentUserId !== snap.currentUserId) {
      resetCommunityInbox();
    }
    reconnectAttempted = false;
    communitySnapshot.set(snap);
    cachedDirectory.set(null);
    communityError.set(null);
    communityStatus.set({
      connected: true,
      baseUrl: snap.baseUrl,
      currentUserId: snap.currentUserId,
      currentUserName: snap.currentUserName,
      developer: snap.developer,
      pendingAuth: false,
    });
    const agents = [...(snap.lobbyAgentMessages ?? []), ...(snap.dmAgentMessages ?? [])];
    receiveCommunityAlerts(communityCursor.receiveAgents(agents).sort((a, b) => Date.parse(a.time) - Date.parse(b.time)));
    ensureCommunityAvatars(snap.users);
    return snap;
  } catch (err) {
    if (session !== communitySession) return null;
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("unauthorized:")) {
      const { baseUrl } = communityStatus();
      clearCommunityStateData();
      communityStatus.set({
        ...defaultCommunityStatus,
        baseUrl,
        reconnect: !reconnectAttempted && baseUrl === DEFAULT_COMMUNITY_URL,
      });
      communityError.set(msg.replace(/^.*unauthorized:\s*/, ""));
    } else if (!silent || !communitySnapshot()) {
      communityError.set(msg);
    }
    return null;
  }
}

export async function startCommunitySignIn(baseUrl?: string) {
  if (communityBusy() || communityStatus().pendingAuth || communityStatus().connected) return null;
  reconnectAttempted = true;
  communityBusy.set(true);
  communityStatus.set({ ...communityStatus(), reconnect: false });
  communityError.set(null);
  communityLocalPersonas.set(null);
  try {
    const target = baseUrl?.trim() || DEFAULT_COMMUNITY_URL;
    const res = await startCommunityLogin(target);
    if (res.mode === "local") {
      communityLocalPersonas.set({ baseUrl: res.baseUrl, personas: res.personas });
      return res;
    }
    communityStatus.set({
      ...communityStatus(),
      baseUrl: res.baseUrl,
      pendingAuth: true,
    });
    return res;
  } catch (err) {
    communityError.set(err instanceof Error ? err.message : String(err));
    return null;
  } finally {
    communityBusy.set(false);
  }
}

export async function pollCommunitySignIn() {
  // Web navigation, foreground resume and the interval all observe the
  // same single-use authorization. Never consume it concurrently.
  if (communityPolling || !communityStatus().pendingAuth) return { status: "idle" as const };
  communityPolling = true;
  const session = communitySession;
  try {
    const res = await pollCommunityLogin();
    if (session !== communitySession) return { status: "idle" as const };
    if (res.status === "authenticated") {
      communityStatus.set({
        ...communityStatus(),
        connected: true,
        baseUrl: res.baseUrl ?? communityStatus().baseUrl,
        pendingAuth: false,
      });
      // Close the browser as soon as the session is saved. Loading the
      // island roster and chat can take longer than the authorization itself.
      void refreshCommunitySnapshot();
    } else if (res.status === "denied" || res.status === "expired" || res.status === "idle") {
      communityStatus.set({ ...communityStatus(), pendingAuth: false });
      communityError.set(res.message ?? "社区授权未完成，请重试");
    }
    return res;
  } catch (err) {
    if (session === communitySession) communityError.set(err instanceof Error ? err.message : String(err));
    return { status: "pending" as const };
  } finally {
    communityPolling = false;
  }
}

export async function signInCommunityLocal(baseUrl: string, personaId: string): Promise<boolean> {
  communityBusy.set(true);
  communityError.set(null);
  try {
    const res = await signInCommunityLocalPersona(baseUrl, personaId);
    if (res.status === "authenticated") {
      communityLocalPersonas.set(null);
      communityStatus.set({
        ...communityStatus(),
        connected: true,
        baseUrl: res.baseUrl ?? baseUrl,
        pendingAuth: false,
      });
      await refreshCommunitySnapshot();
      return true;
    }
    return false;
  } catch (err) {
    communityError.set(err instanceof Error ? err.message : String(err));
    return false;
  } finally {
    communityBusy.set(false);
  }
}

export async function cancelCommunitySignIn(): Promise<void> {
  communitySession++;
  communityLocalPersonas.set(null);
  communityStatus.set({ ...communityStatus(), pendingAuth: false, reconnect: false });
  await cancelCommunityLogin();
}

export async function signOutCommunity(): Promise<void> {
  communityBusy.set(true);
  try {
    clearCommunityStateData();
    communityLocalPersonas.set(null);
    communityError.set(null);
    communityStatus.set({
      ...defaultCommunityStatus,
      baseUrl: communityStatus().baseUrl,
    });
    await logoutCommunity();
  } finally {
    communityBusy.set(false);
  }
}

export function currentWorldSnapshot(now = Date.now(), cartridge?: WorldSnapshot["workstation"]["cartridge"]): WorldSnapshot {
  const base = projectWorldSnapshot({
    directory: worldDeviceDirectory(),
    cartridge,
    state: appState(),
    wardrobe: wardrobe(),
    modelReady: modelConfig().ready,
    activeTurn: anyActiveTurn(),
    world: worldState(),
    now,
  });
  return mergeCommunityIntoWorldSnapshot(base, communitySnapshot(), now, {
    imIndex: communityImIndex(),
    companionSkins: companionSkins(),
  });
}
