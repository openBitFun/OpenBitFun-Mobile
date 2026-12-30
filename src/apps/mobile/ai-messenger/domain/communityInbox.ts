import type {
  CommunityChatMessage, CommunityImIndexItem, CommunitySnapshot, CommunityStatus,
} from "./communityWorld.ts";

// The native store has already checked the origin, login and age. A directory
// is sufficient to draw a chat but cannot authorize actions in the world.
export type ChatDirectory = Pick<CommunitySnapshot,
  "baseUrl" | "currentUserId" | "currentUserName" | "users" | "lobbyAgentMessages" | "dmAgentMessages">;

export type CachedInbox = {
  currentUserId: string;
  currentUserName: string;
  names: Record<string, string>;
  avatarVersions?: Record<string, string>;
  avatars?: Record<string, string>;
  lobbyAgentMessages: CommunityChatMessage[];
  dmAgentMessages?: CommunityChatMessage[];
  index: CommunityImIndexItem[];
  messages: Record<string, CommunityChatMessage[]>;
};

export function restoreInbox(status: CommunityStatus, cache?: CachedInbox | null) {
  if (!status.connected || !cache?.currentUserId ||
    (status.currentUserId && status.currentUserId !== cache.currentUserId)) return null;
  const directory: ChatDirectory = {
    baseUrl: status.baseUrl, currentUserId: cache.currentUserId, currentUserName: cache.currentUserName,
    users: Object.entries(cache.names).map(([id, name]) => ({
      id, name, avatarVersion: cache.avatarVersions?.[id], role: "member", online: false, connected: false, removed: false,
    })),
    lobbyAgentMessages: cache.lobbyAgentMessages, dmAgentMessages: cache.dmAgentMessages,
  };
  return { directory, index: cache.index, messages: cache.messages, avatars: cache.avatars ?? {} };
}

// A compact lobby response intentionally omits most issue workspaces. Only
// reuse details from the same account and access level until its next visit.
export function mergeCommunitySnapshot(previous: CommunitySnapshot | null, next: CommunitySnapshot): CommunitySnapshot {
  if (!next.issuesDeferred || !previous || next.baseUrl !== previous.baseUrl ||
      next.currentUserId !== previous.currentUserId || next.developer !== previous.developer ||
      next.admin !== previous.admin) return next;
  return {
    ...next,
    issues: previous.issues,
    digestItems: previous.digestItems,
    issuesDeferred: !!previous.issuesDeferred || previous.version !== next.version,
  };
}

export function imDisplaced(error: unknown) {
  return String(error).includes("im_kicked:");
}

// A cold start revalidates recently opened DMs even if their sequence hasn't
// moved (a revocation need not advance it). Other polls only fetch changed DMs.
export function recentDmUpdates(
  index: readonly CommunityImIndexItem[], cursors: Readonly<Record<string, number>>,
  users: CommunitySnapshot["users"], owner: string,
  changed: (item: CommunityImIndexItem) => boolean = () => false,
) {
  const peers = new Set(users.filter(u => !u.removed && u.id !== owner).map(u => "dm:" + u.id));
  return index.filter(item => peers.has(item.space) && item.newest > 0)
    .sort((a, b) => b.time - a.time)
    .filter((item, i) => (i < 3 && item.newest !== cursors[item.space]) || changed(item))
    .slice(0, 6).map(item => item.space);
}
