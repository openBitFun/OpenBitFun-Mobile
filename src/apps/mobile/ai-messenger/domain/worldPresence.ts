import type { CommunitySnapshot } from "./communityWorld.ts";
import { deriveHouseNumber, type RoomId, type WorldSpace } from "./world.ts";

export interface PeerPresence {
  userId: string;
  name: string;
  space: WorldSpace;
  zone: RoomId;
  phoneRaised: boolean;
  houseNumber: string;
  online: boolean;
  statusText: string;
  updatedAt: number;
}

export interface SelfPresence {
  space: WorldSpace;
  zone: RoomId;
  phoneRaised: boolean;
  visitingHostId: string | null;
  updatedAt: number;
}

export interface WorldPresenceTransport {
  publishSelf(presence: SelfPresence): void;
  subscribePeers(listener: (peers: Record<string, PeerPresence>) => void): () => void;
  receiveRemote(peer: PeerPresence): void;
  snapshot(): Record<string, PeerPresence>;
}

const RECENT_PHONE_WINDOW_MS = 90_000;

export function resolvePeerPresences(
  snapshot: CommunitySnapshot | null,
  latestQuotes: Record<string, { text: string; createdAt?: number }>,
  now: number,
): Record<string, PeerPresence> {
  const out: Record<string, PeerPresence> = {};
  if (!snapshot) return out;
  for (const user of snapshot.users) {
    if (user.removed) continue;
    const quote = latestQuotes[user.id];
    const recentChat = !!(quote?.createdAt && now - quote.createdAt <= RECENT_PHONE_WINDOW_MS);
    const space: WorldSpace = user.online ? "island" : "cabin";
    const zone: RoomId = user.connected ? "studio" : user.online ? "garden" : "cabin";
    const phoneRaised = user.online && (recentChat || !!user.connected);
    out[user.id] = {
      userId: user.id,
      name: user.name,
      space,
      zone,
      phoneRaised,
      houseNumber: deriveHouseNumber(user.id),
      online: user.online,
      statusText: phoneRaised
        ? "正在看手机"
        : user.connected
          ? "助理协作中"
          : user.online
            ? "在海岛溜达"
            : "在小屋休息",
      updatedAt: quote?.createdAt ?? now,
    };
  }
  return out;
}

export function createLocalPresenceTransport(): WorldPresenceTransport {
  let peers: Record<string, PeerPresence> = {};
  const listeners = new Set<(next: Record<string, PeerPresence>) => void>();

  return {
    publishSelf(_presence: SelfPresence) {
      // Ready to plug into WebSocket/SSE relay without polluting lobby chat.
    },
    subscribePeers(listener) {
      listeners.add(listener);
      listener(peers);
      return () => {
        listeners.delete(listener);
      };
    },
    receiveRemote(peer) {
      peers = { ...peers, [peer.userId]: peer };
      for (const listener of listeners) listener(peers);
    },
    snapshot() {
      return peers;
    },
  };
}
