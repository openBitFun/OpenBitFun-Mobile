import { Storage } from "nsh";
import { Agent, Auth, Calendar, Devices, Im, Memory, MiniApp, ModelSettings, Speech } from "bifang-native";
import type { HostCapabilityManifest, MiniAppRecord } from "../domain/miniapp";
import { defaultCapabilityManifest } from "../domain/miniapp";
import type { ConnectedDevice, MemoryItem, ReferencedMemory, RemoteSession, SpaceItem } from "../domain/types";

export interface CalendarEvent {
  id: string;
  title: string;
  startAt: number;
  endAt: number;
  allDay: boolean;
  location?: string | null;
  calendarTitle?: string | null;
}

export type ModelMode = "byo" | "managed";
export type ProviderFormat = "openai" | "anthropic" | "gemini" | "responses";

export interface PublicModelConfig {
  mode: ModelMode;
  providerFormat: ProviderFormat;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  maskedApiKey?: string | null;
  managedEndpoint: string;
  managedModel: string;
  hasManagedToken: boolean;
  ready: boolean;
  activeLabel: string;
  readinessHint: string;
}

export interface SaveModelSettingsInput {
  mode: ModelMode;
  providerFormat: ProviderFormat;
  baseUrl: string;
  model: string;
  apiKey?: string;
  managedEndpoint?: string;
  managedModel?: string;
  managedToken?: string;
}

export interface ConnectionCheckResponse {
  ok: boolean;
  message: string;
  latencyMs: number;
}

export interface ImageAttachmentInput {
  mimeType: string;
  dataBase64: string;
}

export interface SendMessageResult {
  turnId: string;
  messageId: string;
}

export interface RecoveryItem {
  conversationId: string;
  sessionId: string;
  turnId: string;
  reconciliationRequired: number;
  awaitingApproval: number;
  reconciliationCallId?: string | null;
  reconciliationToolName?: string | null;
  reconciliationJournalStatus?: string | null;
  recordedAt?: number | null;
  interruptedRead?: boolean;
}

export interface PublicAuthState {
  signedIn: boolean;
  relayUrl: string;
  connectionState: string;
  userId?: string | null;
  login?: string | null;
  deviceId?: string | null;
  deviceName?: string | null;
  requiresDeviceAuthorization?: boolean;
  retiredEndpointWarning?: string | null;
}

export interface AuthStartResponse {
  transactionId: string;
  transactionSecret: string;
  verificationUrl: string;
  userCode?: string | null;
  intervalSeconds: number;
  expiresInSeconds: number;
}

export interface AuthPollResponse {
  status: string;
  completed: boolean;
  message?: string | null;
}

export interface PublicConnectedDevice {
  id: string;
  name: string;
  platform: "macOS" | "Linux" | "Windows" | "电脑";
  online: boolean;
  presenceUnknown?: boolean;
  compatible: boolean;
  awarenessEnabled: boolean;

  summary: string;
}

export interface ProjectedRemoteSession {
  id: string;
  deviceId: string;
  workspaceName: string;
  title: string;
  status: RemoteSession["status"] | string;
  headline: string;
  recentSteps: string[];
  updatedLabel: string;
  agentType?: string;
  modelName?: string;
  parentSessionId?: string;
  relationshipKind?: string;
  updatedAt?: number;
}

export interface StoredImThread {
  threadId: string;
  peerUserId: string;
  peerLogin: string;
  peerDisplayName: string;
  lastSeq: number;
  readSeq: number;
  unreadCount: number;
  updatedAt: number;
}

export interface StoredImMessage {
  messageId: string;
  threadId: string;
  seq: number;
  clientMsgId: string;
  senderUserId: string;
  body: string;
  replyToId?: string | null;
  deliveryStatus: "delivered" | "queued_offline" | "failed";
  createdAt: number;
}

export interface ImSendResult {
  message: StoredImMessage;
  queuedOffline: boolean;
  notice?: string | null;
}

export interface ImOutboxFlushResult {
  delivered: number;
  remaining: number;
}

export type NativeEvent =
  | { type: "turn_started"; conversation_id: string; turn_id: string; message_id: string }
  | { type: "text_delta"; conversation_id: string; turn_id: string; message_id: string; delta: string }
  | { type: "thinking_delta"; conversation_id: string; turn_id: string; message_id: string; delta: string }
  | { type: "tool_started"; conversation_id: string; turn_id: string; tool_name: string; summary: string }
  | { type: "tool_finished"; conversation_id: string; turn_id: string; tool_name: string; outcome: string }
  | { type: "gen_ui_preview"; conversation_id: string; turn_id: string; tool_call_id: string; payload_json: string; fallback_text: string }
  | { type: "memory_proposed"; conversation_id: string; proposal_id: string; scope: MemoryItem["scope"]; text: string; source: string }
  | { type: "memory_saved"; conversation_id: string; memory_id: string; scope: MemoryItem["scope"]; text: string; source: string; scoped_to_conversation: boolean; updated?: boolean }
  | { type: "memory_forgotten"; conversation_id: string; memory_id: string }
  | { type: "memory_referenced"; conversation_id: string; memories: ReferencedMemory[] }
  | {
      type: "proposal_created";
      conversation_id: string;
      proposal_id: string;
      title: string;
      objective: string;
      suggested_target: "mobile" | "connected";
      resource?: string | null;
      operation?: "read" | "write" | "execute" | null;
      purpose?: string | null;
    }
  | {
      type: "artifact_published";
      conversation_id: string;
      artifact_id: string;
      space_id: string;
      title: string;
      kind: SpaceItem["kind"];
      summary: string;
      body: string;
      metric: string;
    }
  | { type: "outbound_draft_prepared"; conversation_id: string; recipient: string; body: string; note: string }
  | {
      type: "approval_requested";
      tool_call_id?: string | null;
      approval_id: string;
      conversation_id: string;
      turn_id: string;
      tool_name: string;
      device_id?: string | null;
      device_name?: string | null;
      resource: string;
      operation: string;
      purpose: string;
      arguments_preview: string;
      host_decision?: boolean | null;
      work_label?: string | null;
      expires_at: number;
    }
  | {
      type: "approval_resolved";
      approval_id: string;
      conversation_id: string;
      turn_id: string;
      status: "approved" | "denied" | "expired" | "cancelled";
      reason?: string | null;
    }
  | {
      type: "turn_finished";
      conversation_id: string;
      turn_id: string;
      message_id: string;
      status: "completed" | "cancelled" | "failed" | "unknown";
      text: string;
      error?: string | null;
    }
  | {
      type: "auth_updated";
      signed_in: boolean;
      login?: string | null;
      connection_state: string;
    }
  | { type: "device_list_unavailable" }
  | {
      type: "devices_updated";
      devices: PublicConnectedDevice[];
      sessions: ProjectedRemoteSession[];
    }
  | {
      type: "gen_ui_published";
      conversation_id: string;
      card_id: string;
      payload_json: string;
      fallback_text: string;
    }
  | {
      type: "mini_app_updated";
      conversation_id: string;
      app_id: string;
      title: string;
      description: string;
      kind: string;
      source_revision: number;
      candidate_revision: number;
      phase: "checking" | "repairing" | "ready" | "failed";
      repair_attempt: number;
      detail?: string | null;
      saved: boolean;
      can_revert: boolean;
    }
  | {
      type: "im_message_received";
      thread_id: string;
      message_id: string;
      seq: number;
      client_msg_id: string;
      sender_user_id: string;
      body: string;
      reply_to_id?: string | null;
      delivery_status: "delivered" | "queued_offline" | "failed";
      created_at: number;
    }
  | {
      type: "speech_state";
      session_id: number;
      active: boolean;
      transcript: string;
      is_final: boolean;
      error?: string | null;
    };

export interface SequencedNativeEvent {
  seq: number;
  event: NativeEvent;
}

export const defaultPublicModelConfig: PublicModelConfig = {
  mode: "byo",
  providerFormat: "openai",
  baseUrl: "https://api.openai.com/v1",
  model: "gpt-4.1-mini",
  hasApiKey: false,
  maskedApiKey: null,
  managedEndpoint: "https://api.openbitfun.com/v1",
  managedModel: "bifang-default",
  hasManagedToken: false,
  ready: false,
  activeLabel: "BYO · gpt-4.1-mini",
  readinessHint: "尚未配置模型，可在「我的毕方」中设置自有模型 (BYO) 或官方托管通道",
};

export const defaultPublicAuthState: PublicAuthState = {
  signedIn: false,
  relayUrl: "https://remote.openbitfun.com/relay?v=1.0.10",
  connectionState: "disconnected",
  userId: null,
  login: null,
  deviceId: null,
  deviceName: null,
  retiredEndpointWarning: null,
};

export function toConnectedDevice(d: PublicConnectedDevice): ConnectedDevice {
  return {
    id: d.id,
    name: d.name,
    platform: d.platform,
    online: d.online,
    presenceUnknown: d.presenceUnknown,
    summary: d.summary,
    awarenessEnabled: d.awarenessEnabled,

    compatible: d.compatible,
  };
}

function toRemoteSessionStatus(raw: string): RemoteSession["status"] {
  switch (raw) {
    case "running":
    case "awaiting_approval":
    case "completed":
    case "failed":
    case "idle":
    case "offline":
      return raw;
    default:
      return "idle";
  }
}

export function toRemoteSession(s: ProjectedRemoteSession): RemoteSession {
  return {
    id: s.id,
    deviceId: s.deviceId,
    workspaceName: s.workspaceName,
    title: s.title,
    status: toRemoteSessionStatus(s.status),
    headline: s.headline,
    recentSteps: s.recentSteps,
    updatedLabel: s.updatedLabel,
    ...(s.agentType ? { agentType: s.agentType } : {}),
    ...(s.modelName ? { modelName: s.modelName } : {}),
    ...(s.parentSessionId ? { parentSessionId: s.parentSessionId } : {}),
    ...(s.relationshipKind ? { relationshipKind: s.relationshipKind } : {}),
    ...(typeof s.updatedAt === "number" ? { updatedAt: s.updatedAt } : {}),
  };
}

export async function restoreAuth(): Promise<PublicAuthState> {
  const raw = await Auth.restore();
  return JSON.parse(raw) as PublicAuthState;
}

export async function startRelayLogin(relayUrl?: string): Promise<AuthStartResponse> {
  const raw = await Auth.startLogin(relayUrl ?? null);
  return JSON.parse(raw) as AuthStartResponse;
}

export async function pollRelayLogin(transactionId: string, transactionSecret: string): Promise<AuthPollResponse> {
  const raw = await Auth.pollLogin(transactionId, transactionSecret);
  return JSON.parse(raw) as AuthPollResponse;
}

export async function saveRelayUrl(relayUrl: string): Promise<PublicAuthState> {
  const raw = await Auth.setRelayUrl(relayUrl);
  return JSON.parse(raw) as PublicAuthState;
}

export async function signOutRelay(): Promise<PublicAuthState> {
  const raw = await Auth.signOut();
  return JSON.parse(raw) as PublicAuthState;
}

export async function listComputerSessions(deviceId: string): Promise<RemoteSession[]> {
  const raw = await Devices.listSessions(deviceId);
  return (JSON.parse(raw) as ProjectedRemoteSession[]).map(toRemoteSession);
}

export async function refreshRemoteDevices(): Promise<{
  devices: ConnectedDevice[];
  sessions: RemoteSession[];
}> {
  const raw = await Devices.refresh();
  const parsed = JSON.parse(raw) as {
    devices: PublicConnectedDevice[];
    sessions: ProjectedRemoteSession[];
  };
  return {
    devices: parsed.devices.map(toConnectedDevice),
    sessions: parsed.sessions.map(toRemoteSession),
  };
}

export async function setDeviceAwarenessEnabled(deviceId: string, enabled: boolean): Promise<void> {
  const raw = await Devices.setAwarenessEnabled(deviceId, enabled);
  if (raw !== String(enabled)) throw new Error("未能确认访问设置");
}

export async function syncImThreads(): Promise<StoredImThread[]> {
  const raw = await Im.syncThreads();
  return JSON.parse(raw) as StoredImThread[];
}

export async function openImDirectThread(peerHandle: string): Promise<StoredImThread> {
  const raw = await Im.openThread(peerHandle);
  return JSON.parse(raw) as StoredImThread;
}

export async function pullImMessages(threadId: string, afterSeq?: number): Promise<StoredImMessage[]> {
  const raw = await Im.pullMessages(threadId, afterSeq ?? null);
  return JSON.parse(raw) as StoredImMessage[];
}

export async function sendImDirectMessage(
  threadId: string,
  body: string,
  replyToId?: string,
  clientMsgId?: string,
): Promise<ImSendResult> {
  const raw = await Im.sendMessage(threadId, body, replyToId ?? null, clientMsgId ?? null);
  return JSON.parse(raw) as ImSendResult;
}

export async function flushImOutbox(): Promise<ImOutboxFlushResult> {
  const raw = await Im.flushOutbox();
  return JSON.parse(raw) as ImOutboxFlushResult;
}

export async function markImThreadRead(threadId: string, readSeq: number): Promise<void> {
  await Im.markRead(threadId, readSeq);
}

export async function loadModelConfig(): Promise<PublicModelConfig> {
  const raw = await ModelSettings.getConfig();
  return JSON.parse(raw) as PublicModelConfig;
}

export async function saveModelConfig(input: SaveModelSettingsInput): Promise<PublicModelConfig> {
  const raw = await ModelSettings.saveConfig(JSON.stringify(input));
  return JSON.parse(raw) as PublicModelConfig;
}

export async function clearByoApiKey(): Promise<PublicModelConfig> {
  const raw = await ModelSettings.clearApiKey();
  return JSON.parse(raw) as PublicModelConfig;
}

export async function testModelConnection(): Promise<ConnectionCheckResponse> {
  const raw = await ModelSettings.testConnection();
  return JSON.parse(raw) as ConnectionCheckResponse;
}

export async function sendAgentMessage(
  conversationId: string,
  text: string,
  discussionOnly = false,
  images: readonly ImageAttachmentInput[] = [],
): Promise<SendMessageResult> {
  const raw = images.length
    ? await Agent.sendMessageWithImages(conversationId, text, JSON.stringify(images), discussionOnly)
    : discussionOnly
      ? await Agent.discussMessage(conversationId, text)
      : await Agent.sendMessage(conversationId, text);
  return JSON.parse(raw) as SendMessageResult;
}

export async function cancelAgentTurn(turnId: string): Promise<boolean> {
  return Agent.cancelTurn(turnId);
}

export async function decideAgentApproval(approvalId: string, decision: "approve" | "deny"): Promise<void> {
  return Agent.decideApproval(approvalId, decision);
}

export async function reconcileAgentRecovery(): Promise<RecoveryItem[]> {
  const raw = await Agent.reconcileRecovery();
  return JSON.parse(raw) as RecoveryItem[];
}

export async function recoverAgentTurn(
  item: RecoveryItem,
  resolution?: "mark_succeeded" | "mark_failed",
): Promise<SendMessageResult> {
  const raw = await Agent.recoverTurn(item.conversationId, item.turnId, item.sessionId, item.reconciliationCallId ?? null, resolution ?? null);
  return JSON.parse(raw) as SendMessageResult;
}

export async function notifyAgentBackground(): Promise<number> {
  return Agent.onBackground();
}

export async function listNativeMemories(): Promise<MemoryItem[]> {
  const raw = await Memory.list();
  const rows = JSON.parse(raw) as Array<{ id: string; scope: MemoryItem["scope"]; text: string; source: string; conversationId?: string | null }>;
  return rows.map(row => ({ id: row.id, scope: row.scope, text: row.text, source: row.source, conversationId: row.conversationId ?? undefined }));
}

export function calendarPermission(): string {
  try {
    return Calendar.permission();
  } catch {
    return "unsupported";
  }
}

export function upcomingCalendarEvents(startMs: number, endMs: number): CalendarEvent[] {
  try {
    return JSON.parse(Calendar.upcoming(startMs, endMs)) as CalendarEvent[];
  } catch {
    return [];
  }
}

export function speechPermission(): string {
  try {
    return Speech.permission();
  } catch {
    return "unsupported";
  }
}

export function speechInputLevel(): number {
  return Speech.level();
}

export async function startSpeechInput(sessionId: number, locale = "zh-CN"): Promise<void> {
  await Speech.start(sessionId, locale);
}

export function stopSpeechInput(): string {
  try {
    return Speech.stop();
  } catch {
    return "";
  }
}

export async function saveNativeMemory(item: MemoryItem, conversationId: string): Promise<void> {
  await Memory.save(item.scope, item.text, item.source, item.id, conversationId);
}

export async function forgetNativeMemory(memoryId: string): Promise<void> {
  await Memory.forget(memoryId);
}

export function startNativeEventLoop(onEvent: (ev: NativeEvent) => void): () => void {
  let stopped = false;
  let lastSeq = 0;

  async function loop() {
    while (!stopped) {
      try {
        const raw = await Agent.nextEvents(lastSeq, 15_000);
        if (stopped) return;
        const batch = JSON.parse(raw) as SequencedNativeEvent[];
        for (const item of batch) {
          if (item.seq > lastSeq) {
            lastSeq = item.seq;
            onEvent(item.event);
          }
        }
      } catch {
        if (stopped) return;
        await new Promise(resolve => setTimeout(resolve, 1200));
      }
    }
  }

  void loop();
  return () => {
    stopped = true;
  };
}

function webMiniAppKvKey(appId: string, key: string): string {
  return `openbitfun.miniapp.kv.${appId}.${key}`;
}

const webMiniAppMetaKey = "openbitfun.miniapp.records.v1";

async function readWebMiniApps(): Promise<MiniAppRecord[]> {
  try {
    const raw = await Storage.getItem(webMiniAppMetaKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MiniAppRecord[]) : [];
  } catch {
    return [];
  }
}

async function writeWebMiniApps(records: MiniAppRecord[]): Promise<void> {
  try {
    await Storage.setItem(webMiniAppMetaKey, JSON.stringify(records));
  } catch {
    // Ignore storage quota failures in web fallback.
  }
}

async function upsertWebBuiltinRecord(id: string, mutate: (record: MiniAppRecord) => void): Promise<MiniAppRecord | null> {
  const now = Date.now();
  const records = await readWebMiniApps();
  let target = records.find(item => item.id === id);
  if (!target && id.startsWith("builtin-")) {
    target = {
      id,
      kind: "builtin",
      title: id,
      description: "",
      source: "",
      sourceRevision: 1,
      stateJson: "{}",
      stateRevision: 0,
      saved: true,
      savedOrder: now,
      pinnedToNow: false,
      hideCoverPreview: false,
      createdAt: now,
      updatedAt: now,
      lastOpenedAt: null,
    };
    records.push(target);
  }
  if (!target) return null;
  mutate(target);
  target.updatedAt = now;
  await writeWebMiniApps(records);
  return target;
}

export async function loadMiniApps(): Promise<MiniAppRecord[]> {
  try {
    const raw = await MiniApp.list();
    const parsed = JSON.parse(raw) as MiniAppRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return readWebMiniApps();
  }
}

export async function setMiniAppPinnedNative(id: string, pinned: boolean): Promise<MiniAppRecord | null> {
  try {
    const raw = await MiniApp.setPinned(id, pinned);
    return JSON.parse(raw) as MiniAppRecord | null;
  } catch (err) {
    if (String(err).includes("web_unsupported")) {
      return upsertWebBuiltinRecord(id, rec => { rec.pinnedToNow = pinned; });
    }
    throw err;
  }
}

export async function setMiniAppHideCoverPreviewNative(id: string, hide: boolean): Promise<MiniAppRecord | null> {
  try {
    const raw = await MiniApp.setHideCoverPreview(id, hide);
    return JSON.parse(raw) as MiniAppRecord | null;
  } catch (err) {
    if (String(err).includes("web_unsupported")) {
      return upsertWebBuiltinRecord(id, rec => { rec.hideCoverPreview = hide; });
    }
    throw err;
  }
}

export async function setMiniAppShareNowDigestNative(id: string, enabled: boolean): Promise<MiniAppRecord | null> {
  try {
    const raw = await MiniApp.setShareNowDigest(id, enabled);
    return JSON.parse(raw) as MiniAppRecord | null;
  } catch (err) {
    if (String(err).includes("web_unsupported")) {
      return upsertWebBuiltinRecord(id, rec => { rec.shareNowDigest = enabled; });
    }
    throw err;
  }
}

export async function listMiniAppCalendarReceiptsNative(appId: string): Promise<Record<string, unknown>[]> {
  try {
    const raw = await MiniApp.calendarReceipts(appId);
    const list = JSON.parse(raw) as string[];
    if (!Array.isArray(list)) return [];
    const parsed: Record<string, unknown>[] = [];
    for (const item of list) {
      try {
        const obj = JSON.parse(item);
        if (obj && typeof obj === "object" && !Array.isArray(obj)) {
          parsed.push(obj as Record<string, unknown>);
        }
      } catch { /* ignore malformed entry */ }
    }
    return parsed;
  } catch {
    return [];
  }
}

export async function saveMiniAppCalendarReceiptNative(appId: string, paramsJson: string): Promise<void> {
  try {
    await MiniApp.saveCalendarReceipt(appId, paramsJson);
  } catch {
    // Ignore on web fallback.
  }
}

export async function searchMiniAppImagesNative(query: string): Promise<string[]> {
  try {
    const raw = await MiniApp.searchImages(query);
    const parsed = JSON.parse(raw) as string[];
    return Array.isArray(parsed) ? parsed.filter(item => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export async function createCalendarEventNative(
  title: string,
  startMs: number,
  endMs: number,
  location?: string,
  notes?: string,
): Promise<CalendarEvent> {
  const raw = await Calendar.createEvent(title, startMs, endMs, location ?? null, notes ?? null);
  return JSON.parse(raw) as CalendarEvent;
}

export async function updateCalendarEventNative(
  eventId: string,
  title?: string,
  startMs?: number,
  endMs?: number,
  location?: string,
  notes?: string,
): Promise<CalendarEvent> {
  const raw = await Calendar.updateEvent(
    eventId,
    title ?? null,
    startMs ?? null,
    endMs ?? null,
    location ?? null,
    notes ?? null,
  );
  return JSON.parse(raw) as CalendarEvent;
}

export async function deleteCalendarEventNative(eventId: string): Promise<boolean> {
  return Calendar.deleteEvent(eventId);
}

export async function markMiniAppOpenedNative(id: string): Promise<void> {
  try {
    await MiniApp.markOpened(id);
  } catch {
    await upsertWebBuiltinRecord(id, rec => { rec.lastOpenedAt = Date.now(); });
  }
}

export async function resetMiniAppDataNative(id: string): Promise<void> {
  try {
    await MiniApp.resetData(id);
  } catch (err) {
    if (String(err).includes("web_unsupported")) {
      try {
        const prefix = `openbitfun.miniapp.kv.${id}.`;
        const allKeys = await Storage.keys();
        for (const k of allKeys) {
          if (k.startsWith(prefix)) await Storage.removeItem(k);
        }
      } catch { /* ignore */ }
      await upsertWebBuiltinRecord(id, rec => {
        rec.stateJson = "{}";
        rec.stateRevision += 1;
      });
      return;
    }
    throw err;
  }
}

export async function detachConversationMiniApps(conversationId: string): Promise<void> {
  try {
    await MiniApp.detachConversation(conversationId);
  } catch {
    // Ignore when running on web fallback without SQLite.
  }
}

export async function builtinMiniAppKvGet(appId: string, key: string): Promise<unknown> {
  try {
    const raw = await MiniApp.builtinKvGet(appId, key);
    return JSON.parse(raw);
  } catch (err) {
    if (String(err).includes("web_unsupported")) {
      try {
        const raw = await Storage.getItem(webMiniAppKvKey(appId, key));
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    }
    throw err;
  }
}

export async function builtinMiniAppKvSet(appId: string, key: string, valueJson: string): Promise<void> {
  try {
    await MiniApp.builtinKvSet(appId, key, valueJson);
  } catch (err) {
    if (String(err).includes("web_unsupported")) {
      try {
        await Storage.setItem(webMiniAppKvKey(appId, key), valueJson);
      } catch { /* ignore */ }
      return;
    }
    throw err;
  }
}

export function getMiniAppCapabilities(platformOs: string): HostCapabilityManifest {
  try {
    return JSON.parse(MiniApp.capabilities()) as HostCapabilityManifest;
  } catch {
    return defaultCapabilityManifest(platformOs);
  }
}

export async function getMiniAppNative(id: string): Promise<MiniAppRecord | null> {
  try {
    const raw = await MiniApp.get(id);
    return JSON.parse(raw) as MiniAppRecord | null;
  } catch {
    return null;
  }
}

export async function setMiniAppSavedNative(id: string, saved: boolean): Promise<MiniAppRecord | null> {
  const raw = await MiniApp.setSaved(id, saved);
  return JSON.parse(raw) as MiniAppRecord | null;
}

export async function saveMiniAppStateNative(
  id: string,
  sourceRevision: number,
  baseStateRevision: number,
  stateJson: string,
): Promise<MiniAppRecord | null> {
  const raw = await MiniApp.saveState(id, sourceRevision, baseStateRevision, stateJson);
  return JSON.parse(raw) as MiniAppRecord | null;
}

export async function revertMiniAppRevisionNative(id: string): Promise<MiniAppRecord | null> {
  const raw = await MiniApp.revertRevision(id);
  return JSON.parse(raw) as MiniAppRecord | null;
}

export async function deleteMiniAppNative(id: string): Promise<boolean> {
  return MiniApp.deleteApp(id);
}

export async function submitMiniAppVerificationNative(
  id: string,
  candidateRevision: number,
  checksJson: string,
  mergedSource?: string,
): Promise<MiniAppRecord | null> {
  const raw = await MiniApp.submitVerification(id, candidateRevision, checksJson, mergedSource ?? null);
  return JSON.parse(raw) as MiniAppRecord | null;
}

export async function requestMiniAppEditNative(
  appId: string,
  instruction: string,
  conversationId?: string,
): Promise<SendMessageResult> {
  const raw = await MiniApp.requestEdit(appId, instruction, conversationId ?? null);
  return JSON.parse(raw) as SendMessageResult;
}
