import { needsDecision } from "./domain/recovery";
import { platform, signal, Storage } from "nsh";
import { Haptics, isAvailable } from "nsh/mobile";
import { actionable } from "./domain/attention";
import { createCleanState, reduce, withoutChatRecords, type Action } from "./domain/model.ts";
import { composePromptWithAttachments, type StagedAttachment } from "./domain/attachments";
import type { AttachmentRef, State } from "./domain/types.ts";
import { defaultWardrobe, type BifangColor, type BifangFinish } from "./domain/appearance";
import { chatReadingArchive, liveArchive, type ChatReadingPosition } from "./domain/personal-storage";
import {
  addWorldGoal,
  addWorldNote,
  boardNotes,
  type CabinCue,
  advanceWorldGoal,
  createDefaultWorldState,
  deleteWorldNote,
  projectWorldSnapshot,
  recordWorldPet,
  recordWorldVisit,
  setActiveRoom,
  setRoomTheme,
  setTimeOverride,
  shouldPlayWakeUp,
  toggleWorldNote,
  worldArchive,
  type RoomId,
  type RoomTheme,
  type StageDetent,
  type TimeOverride,
  type WorldDialogueMode,
  type WorldNote,
  type WorldSnapshot,
  type WorldState,
} from "./domain/world.ts";
import {
  cancelAgentTurn,
  clearByoApiKey,
  decideAgentApproval,
  defaultPublicAuthState,
  defaultPublicModelConfig,
  flushImOutbox,
  forgetNativeMemory,
  listNativeMemories,
  loadModelConfig,
  markImThreadRead,
  notifyAgentBackground,
  openImDirectThread,
  pollRelayLogin,
  pullImMessages,
  reconcileAgentRecovery,
  recoverAgentTurn,
  refreshRemoteDevices,
  restoreAuth,
  saveModelConfig,
  saveNativeMemory,
  saveRelayUrl,
  sendAgentMessage,
  sendImDirectMessage,
  setDeviceAwarenessEnabled,
  signOutRelay,
  startNativeEventLoop,
  startRelayLogin,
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

export const stageDetent = signal<StageDetent>("split");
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
  conversationId: string | null;
  baseDraft: string;
  transcript: string;
  error: string | null;
}

export const speechSource = {
  start: (locale?: string) => startSpeechInput(locale),
  stop: () => stopSpeechInput(),
};

export const speechState = signal<SpeechSessionState>({
  active: false,
  conversationId: null,
  baseDraft: "",
  transcript: "",
  error: null,
});

function mergeVoiceDraft(base: string, transcript: string): string {
  const spoken = transcript.trim();
  if (!spoken) return base;
  const trimmedBase = base.trimEnd();
  if (!trimmedBase) return spoken;
  return trimmedBase + " " + spoken;
}

export async function toggleVoiceInput(conversationId: string): Promise<void> {
  const current = speechState();
  if (current.active) {
    stopVoiceInput();
    return;
  }
  const baseDraft = chatDrafts()[conversationId] ?? "";
  speechState.set({
    active: true,
    conversationId,
    baseDraft,
    transcript: "",
    error: null,
  });
  try {
    await speechSource.start("zh-CN");
  } catch (err) {
    const message = err instanceof Error && err.message ? err.message : "未能启动语音输入，请检查麦克风与语音识别权限。";
    speechState.set({
      active: false,
      conversationId,
      baseDraft,
      transcript: "",
      error: message,
    });
  }
}

export function stopVoiceInput(): void {
  const current = speechState();
  if (!current.active) {
    if (current.error) speechState.set({ ...current, error: null });
    return;
  }
  const finalText = speechSource.stop();
  const transcript = finalText.trim() || current.transcript;
  if (current.conversationId && transcript) {
    chatDrafts.set({ ...chatDrafts(), [current.conversationId]: mergeVoiceDraft(current.baseDraft, transcript) });
  }
  speechState.set({
    active: false,
    conversationId: null,
    baseDraft: "",
    transcript: "",
    error: null,
  });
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
export const deviceListStatus = signal<"loading" | "ready" | "failed">("loading");
export const authState = signal<PublicAuthState>(defaultPublicAuthState);
export const pendingLogin = signal<AuthStartResponse | null>(null);
export const activeTurns = signal<Record<string, string | undefined>>({});
export function activeTurnFor(conversationId: string): string | null {
  return activeTurns()[conversationId] ?? null;
}
export function anyActiveTurn(): boolean {
  return Object.values(activeTurns()).some(Boolean);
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
  } catch {
    // Keep local mode functional if native runtime is unavailable (e.g. Web).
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
    case "im_message_received": {
      const myUid = authState().userId ?? "user";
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
      return;
    }
    case "speech_state": {
      const current = speechState();
      const targetConv = current.conversationId;
      if (targetConv && ev.transcript.trim()) {
        chatDrafts.set({
          ...chatDrafts(),
          [targetConv]: mergeVoiceDraft(current.baseDraft, ev.transcript),
        });
      }
      speechState.set({
        active: ev.active,
        conversationId: ev.active ? targetConv : (ev.error ? targetConv : null),
        baseDraft: ev.active ? current.baseDraft : "",
        transcript: ev.transcript,
        error: ev.error ?? null,
      });
      return;
    }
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
    dispatch({ type: "sync_remote_devices", devices: withSavedAccess(devices), sessions, now: Date.now() });
    deviceListStatus.set("ready");
  } catch (error) {
    if (authState().signedIn && accessKey("") === account) deviceListStatus.set("failed");
    throw error;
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

export function hopBifangToCard(cardId: string) {
  focusedCardId.set(cardId);
  hopPulse.set(hopPulse() + 1);
  if (isAvailable) Haptics.impact("medium");
}

export function chatClearBlocker() {
  if (recovering() || recoveryItems().some(item => appState().conversations.some(thread => thread.kind !== "direct" && thread.id === item.conversationId))) return "请先在「此刻」核对中断的操作。";
  if (anyActiveTurn() || startingRequests() || appState().messages.some(m => m.streaming || actionable(m.liveApproval, Date.now())))
    return "请等毕方处理完当前请求，或先在对话中停止。";
  if (Object.values(directSendState()).includes("sending") ||
      Object.values(previewEdits()).some(edit => edit?.status === "sending") ||
      Object.values(memoryWrites()).includes("pending")) return "请等发送或保存完成后再清除。";
  return "";
}

export function clearLocalChatCache() {
  if (chatClearBlocker()) return;
  const fresh = withoutChatRecords(appState());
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

function updateWorldState(updater: (current: WorldState) => WorldState): WorldState {
  const next = updater(worldState());
  worldState.set(next);
  worldStoreArchive.save(next);
  return next;
}

export function setStageDetent(next: StageDetent) {
  hapticSelection();
  stageDetent.set(next);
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

export function changeTimeOverride(override: TimeOverride) {
  updateWorldState(current => setTimeOverride(current, override));
  hapticSelection();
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

export function currentWorldSnapshot(now = Date.now(), cartridge?: WorldSnapshot["workstation"]["cartridge"]): WorldSnapshot {
  return projectWorldSnapshot({
    directory: worldDeviceDirectory(),
    cartridge,
    state: appState(),
    wardrobe: wardrobe(),
    modelReady: modelConfig().ready,
    activeTurn: anyActiveTurn(),
    world: worldState(),
    now,
  });
}
