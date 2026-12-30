import { Community } from "bifang-native";
import type { CachedInbox } from "../domain/communityInbox.ts";
import {
  DEFAULT_COMMUNITY_URL,
  type CommunityChatMessage,
  type CommunityImIndexItem,
  type CommunitySnapshot,
  type CommunityStatus,
} from "../domain/communityWorld.ts";

export interface CommunityPersona {
  id: string;
  name: string;
  role: string;
}

export type CommunityLoginStartResult =
  | {
      mode: "github";
      baseUrl: string;
      url: string;
      intervalSeconds: number;
    }
  | {
      mode: "local";
      baseUrl: string;
      personas: CommunityPersona[];
    };

export interface CommunityPollResult {
  status: "idle" | "pending" | "authenticated" | "denied" | "expired";
  baseUrl?: string;
  message?: string;
}

export const defaultCommunityStatus: CommunityStatus = {
  connected: false,
  baseUrl: DEFAULT_COMMUNITY_URL,
  currentUserId: null,
  currentUserName: null,
  developer: false,
  pendingAuth: false,
};

export async function loadCommunityStatus() {
  return JSON.parse(await Community.status()) as CommunityStatus & { cachedInbox?: CachedInbox | null };
}

export async function clearCommunityInbox() {
  await Community.clearInbox();
}

export async function startCommunityLogin(baseUrl?: string): Promise<CommunityLoginStartResult> {
  const raw = await Community.startLogin(baseUrl?.trim() ? baseUrl.trim() : undefined);
  return JSON.parse(raw) as CommunityLoginStartResult;
}

export async function pollCommunityLogin(): Promise<CommunityPollResult> {
  const raw = await Community.pollLogin();
  return JSON.parse(raw) as CommunityPollResult;
}

export async function signInCommunityLocalPersona(
  baseUrl: string,
  personaId: string,
): Promise<CommunityPollResult> {
  const raw = await Community.localLogin(baseUrl, personaId);
  return JSON.parse(raw) as CommunityPollResult;
}

export async function cancelCommunityLogin(): Promise<void> {
  await Community.cancelLogin().catch(() => false);
}

export async function fetchCommunitySnapshot(includeIssues = false): Promise<CommunitySnapshot> {
  const raw = await Community.fetchSnapshot(includeIssues);
  return JSON.parse(raw) as CommunitySnapshot;
}

export async function logoutCommunity(): Promise<void> {
  await Community.logout().catch(() => false);
}

export interface CommunityMessagesResponse {
  space: string;
  newest: number;
  begin: number;
  end: number;
  revokeBefore?: number | null;
  messages: CommunityChatMessage[];
}

export async function reconnectCommunityIm() {
  return await Community.reconnectIm();
}

export async function fetchCommunityImIndex(): Promise<CommunityImIndexItem[]> {
  const parsed = JSON.parse(await Community.fetchImIndex()) as { items?: CommunityImIndexItem[] };
  if (!Array.isArray(parsed.items)) throw new Error("社区会话列表缺失");
  return parsed.items;
}

export async function fetchCommunityMessages(
  space: string,
  before?: number,
  after?: number,
): Promise<CommunityMessagesResponse> {
  const raw = await Community.fetchMessages(space, before, after);
  return JSON.parse(raw) as CommunityMessagesResponse;
}

export async function markCommunitySpaceRead(space: string, seq: number): Promise<boolean> {
  if (seq <= 0) return true;
  return await Community.markRead(space, seq).catch(() => false);
}

export async function sendCommunityMessage(
  space: string,
  text: string,
  ex?: string,
): Promise<{ ok: boolean; clientMsgId: string; space: string; text: string; time: number; ex?: string | null }> {
  const raw = await Community.sendMessage(space, text, ex);
  return JSON.parse(raw) as { ok: boolean; clientMsgId: string; space: string; text: string; time: number; ex?: string | null };
}

export async function fetchCommunityAvatar(version: string): Promise<string> {
  return await Community.fetchAvatar(version);
}

export async function fetchCommunityChatFilePreview(fileId: string, name: string): Promise<string> {
  return await Community.fetchChatFilePreview(fileId, name);
}

export async function uploadCommunityChatFile(
  space: string,
  name: string,
  dataBase64: string,
): Promise<{ id: string; name: string; url: string }> {
  const raw = await Community.uploadChatFile(space, name, dataBase64);
  return JSON.parse(raw) as { id: string; name: string; url: string };
}

export async function inviteCommunityLobbyAssistant(messageId: string): Promise<void> {
  await Community.inviteLobbyAssistant(messageId);
}

export async function revokeCommunityMessage(space: string, messageId: string): Promise<boolean> {
  return await Community.revokeMessage(space, messageId);
}

export async function toggleCommunityIssueVote(issueId: string): Promise<boolean> {
  return await Community.toggleIssueVote(issueId);
}

export async function createCommunityIssue(params: {
  title: string;
  text: string;
  category?: string;
  milestoneId?: string;
  sourceMessageId?: string;
}): Promise<{ id?: string }> {
  const raw = await Community.createIssue(
    params.title,
    params.text,
    params.category,
    params.milestoneId,
    params.sourceMessageId,
  );
  return JSON.parse(raw) as { id?: string };
}

export async function decideCommunityProposal(
  issueId: string,
  proposalId: string,
  approve: boolean,
): Promise<boolean> {
  return await Community.decideProposal(issueId, proposalId, approve);
}
