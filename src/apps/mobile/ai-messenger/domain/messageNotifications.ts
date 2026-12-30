import { COMMUNITY_REACTION_EMOJIS, parseCommunityEx, type CommunityChatMessage, type CommunityImIndexItem } from "./communityWorld.ts";
import { parseWorldProtocolMessage, type WorldProtocolKind } from "./worldProtocol.ts";

export type MessageKind = WorldProtocolKind | "assistant";
export type MessageSource = "community" | "direct";
export interface MessageTarget {
  source: MessageSource;
  space: string;
}
export const defaultPreferences = {
  system: false, preview: false, quiet: false, messages: true, mentions: true, assistants: true,
};
export type NotificationPreferences = typeof defaultPreferences;

export function readPreferences(raw: string | null): NotificationPreferences {
  const prefs = { ...defaultPreferences };
  try {
    const saved = JSON.parse(raw || "{}");
    for (const k of Object.keys(prefs) as (keyof NotificationPreferences)[]) {
      if (typeof saved?.[k] === "boolean") prefs[k] = saved[k];
    }
  } catch { /* Keep private defaults on malformed storage. */ }
  return prefs;
}

export function sameTarget(a: MessageTarget | null, b: MessageTarget): boolean {
  return a?.source === b.source && a.space === b.space;
}

export function deliveryFor(
  prefs: NotificationPreferences, alert: MessageTarget & { kind: MessageKind },
  active: boolean, visible: MessageTarget | null, granted: boolean,
) {
  const key = alert.kind === "mention" ? "mentions"
    : ["assistant", "relay", "relay_approval"].includes(alert.kind) ? "assistants" : "messages";
  if (prefs.quiet || !prefs[key] || (active && sameTarget(visible, alert))) return "none";
  if (active) return "banner";
  return prefs.system && granted ? "system" : "none";
}

export function systemContent(title: string, body: string, preview: boolean) {
  return preview
    ? { title: title.slice(0, 80), body: body.replace(/\s+/g, " ").trim().slice(0, 120) }
    : { title: "毕方", body: "你收到了一条新消息" };
}

// Independent of UI pagination and cache cursors. The first *live* index
// establishes a baseline, including conversations whose newest sequence is 0.
export class MessageCursor {
  private indexed = false;
  private newest = new Map<string, number>();
  private agents = new Set<string>();
  private agentTime: number | undefined;

  observeIndex(items: readonly CommunityImIndexItem[]) {
    for (const item of items) {
      const prior = this.newest.get(item.space);
      const initial = this.indexed ? 0 : item.newest;
      this.newest.set(item.space, Math.max(prior ?? initial, item.read));
    }
    this.indexed = true;
  }

  changed(item: CommunityImIndexItem) {
    return this.indexed && item.newest > Math.max(item.read, this.newest.get(item.space) ?? 0);
  }

  receive(space: string, newest: number, rows: readonly CommunityChatMessage[], read: number) {
    const floor = Math.max(read, this.newest.get(space) ?? (this.indexed ? 0 : newest));
    // A late history response must never move the notification cursor backwards.
    this.newest.set(space, Math.max(newest, floor));
    return rows.filter(row => row.seq > floor && row.seq <= newest && row.space === space);
  }

  // Assistant snapshots have their own IDs and fractional sequence numbers.
  receiveAgents(rows: readonly CommunityChatMessage[]) {
    const previous = this.agentTime;
    const fresh: CommunityChatMessage[] = [];
    let newest = previous ?? 0;
    for (const row of rows) {
      const time = Date.parse(row.time);
      if (!row.id || !Number.isFinite(time) || this.agents.has(row.id)) continue;
      if (previous !== undefined && time >= previous) fresh.push(row);
      newest = Math.max(newest, time);
      this.agents.add(row.id);
    }
    this.agentTime = newest;
    if (this.agents.size > 128) this.agents = new Set(rows.map(m => m.id));
    return fresh;
  }
}

export function communityEvent(row: CommunityChatMessage, userId: string, userName: string) {
  if (!userId || !row.id || !row.senderId || row.id.startsWith("optimistic:") || row.senderId === userId ||
      (parseCommunityEx(row.ex)?.kind === "emoji" && COMMUNITY_REACTION_EMOJIS.some(e => e === row.text.trim()))) return null;
  if (row.kind === "agent") return { kind: "assistant" as const, body: row.text };
  return parseWorldProtocolMessage({
    text: row.text, ex: row.ex, space: row.space, currentUserName: userName, currentUserId: userId,
  });
}

export interface PostedMessage extends MessageTarget {
  id: string;
  account: string;
  seq?: number;
}

export function readPosted(raw: string | null): PostedMessage[] {
  try {
    const rows = JSON.parse(raw || "[]");
    if (Array.isArray(rows)) return rows.filter(row =>
      typeof row?.id === "string" && /^bf-im-[a-z0-9-]+$/.test(row.id) &&
      typeof row.account === "string" && !!row.account &&
      typeof row.space === "string" && !!row.space &&
      (row.source === "community" || row.source === "direct") &&
      (row.seq === undefined || Number.isFinite(row.seq))).slice(-64);
  } catch { /* Ignore unrecognized records. */ }
  return [];
}

// Only IDs issued by this installation are routable, never arbitrary deep links.
export function resolvePress(rows: readonly PostedMessage[], id: string, accounts: Record<MessageSource, string>) {
  return rows.find(row => row.id === id && !!row.account && row.account === accounts[row.source]);
}
