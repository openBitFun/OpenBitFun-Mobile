import {
  buildCommunityChatTimeline, dmSpaceForUser, islandMessageExcerpt, isPublicLobbySpeech, messagesWithAgents,
  parseCommunityEx, recentLobbySpeech, type CommunityChatMessage, type CommunityImIndexItem, type CommunitySnapshot,
} from "./communityWorld.ts";
import { richTextPreview } from "./markdown.ts";
import type { NotificationPreferences } from "./messageNotifications.ts";
import { detectMentionForUser } from "./worldProtocol.ts";

export const ISLAND_SPEECH_MS = 90_000;
export interface IslandPeerBadge { unread: number; mentioned: boolean }
export interface IslandSpeech { id: string; text: string; createdAt: number }

export function islandPeerActivity(
  snapshot: CommunitySnapshot | null, lobby: readonly CommunityChatMessage[],
  index: readonly CommunityImIndexItem[], prefs: NotificationPreferences, now: number,
) {
  // The scene never needs the DM histories, only read cursors.
  const speech: Record<string, IslandSpeech> = Object.create(null);
  const badges: Record<string, IslandPeerBadge> = Object.create(null);
  if (!snapshot) return { speech, badges };
  const peers = new Set(snapshot.users.filter(u => !u.removed && u.id !== snapshot.currentUserId).map(u => u.id));
  const cursors = new Map(index.map(row => [row.space, row]));
  const latest = recentLobbySpeech(lobby, now, ISLAND_SPEECH_MS, snapshot.baseUrl);
  for (const id of peers) {
    const quote = latest.get(id);
    if (quote) speech[id] = quote;
    const dm = cursors.get(dmSpaceForUser(id));
    if (!prefs.quiet && prefs.messages && dm && dm.newest > dm.read) {
      badges[id] = { unread: dm.newest - dm.read, mentioned: false };
    }
  }
  const room = cursors.get("lobby");
  if (room && !prefs.quiet && prefs.mentions && room.newest > room.read) {
    for (const row of lobby) {
      if (!peers.has(row.senderId) || row.seq <= room.read || row.seq > room.newest || !isPublicLobbySpeech(row)) continue;
      if (detectMentionForUser(row.text, snapshot.currentUserName, snapshot.currentUserId)) {
        badges[row.senderId] = { unread: badges[row.senderId]?.unread ?? 0, mentioned: true };
      }
    }
  }
  return { speech, badges };
}

export function islandChatTitle(snapshot: CommunitySnapshot | null, space: string) {
  if (!snapshot) return null;
  if (space === "lobby") return "社区大厅";
  const peer = snapshot.users.find(u => !u.removed && u.id !== snapshot.currentUserId && dmSpaceForUser(u.id) === space);
  return peer ? "私信 · " + (peer.name || peer.id) : null;
}

export function appendIslandMention(draft: string, name: string) {
  const tag = "@" + name.trim();
  if (draft.trimEnd().endsWith(tag)) return draft.trimEnd() + " ";
  return draft + (draft && !/\s$/.test(draft) ? " " : "") + tag + " ";
}

export function islandChatRows(messages: CommunityChatMessage[], snapshot: CommunitySnapshot, space: string) {
  const history = messagesWithAgents(messages, snapshot, space).filter(m => m.space === space);
  const { topLevel } = buildCommunityChatTimeline(history, snapshot.currentUserId);
  const names = new Map(snapshot.users.map(u => [u.id, u.name]));
  return topLevel.filter(({ missing, message: m }) => !missing && (!m.ex ||
    parseCommunityEx(m.ex)?.kind === "both" || (space.startsWith("dm:") && m.ex.startsWith("bf:1:"))))
    .map(({ message: m, reactions, replies }) => {
      const agent = m.kind === "agent";
      const mine = !agent && m.senderId === snapshot.currentUserId;
      const name = agent ? "社区助理" : names.get(m.senderId) || m.senderId;
      const excerpt = islandMessageExcerpt(m.text, snapshot.baseUrl);
      const stable = !m.delivery && !m.id.startsWith("optimistic:");
      const like = reactions.find(r => r.symbol === "👍");
      return {
        id: m.id, name, mine, agent, stable, delivery: m.delivery,
        body: agent ? richTextPreview(excerpt).summary : excerpt,
        replyCount: replies.length, likes: like?.count ?? 0, myLike: like?.myMessageId,
        canLike: stable && !!parseCommunityEx("obf:1:emoji:" + m.id),
      };
    });
}

type MarkerBox = { left: number; top: number; width: number; height: number };
type Marker = { id: string; x: number; y: number; speech: boolean; badge: boolean };

// Aerial view can project a whole meeting table onto a few points. Keep active
// conversations closest to their residents and move idle labels out of the way.
export function placeIslandMarkers(markers: Marker[], width: number, height: number, ratio: number) {
  const placed: MarkerBox[] = [];
  const positions: Record<string, MarkerBox> = Object.create(null);
  const priority = (m: Marker) => Number(m.speech) * 2 + Number(m.badge);
  const visible = markers.filter(m => m.x > 0.04 && m.x < 0.96 && m.y > 0.08 && m.y < ratio - 0.08);
  for (const m of visible.sort((a, b) => priority(b) - priority(a))) {
    const w = m.speech || m.badge ? 140 : 96;
    const h = m.speech ? 70 : 34;
    const left = Math.round(Math.max(8, Math.min(width - w - 8, m.x * width - w / 2)));
    const top = Math.round(Math.max(64, m.y * height - h));
    const candidates = [{ left, top }];
    for (const box of placed) {
      candidates.push({ left, top: box.top - h - 3 }, { left: box.left - w - 3, top },
        { left: box.left + box.width + 3, top });
    }
    let cost = Infinity;
    for (const c of candidates) {
      if (c.left < 8 || c.left + w > width - 8 || c.top < 56) continue;
      const distance = (c.left - left) ** 2 + (c.top - top) ** 2;
      if (distance >= cost || placed.some(b => c.left < b.left + b.width && c.left + w > b.left &&
          c.top < b.top + b.height && c.top + h > b.top)) continue;
      cost = distance;
      positions[m.id] = { ...c, width: w, height: h };
    }
    if (positions[m.id]) placed.push(positions[m.id]!);
  }
  return positions;
}
