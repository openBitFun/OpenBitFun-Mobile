import { characterKeyForAvatar, type CompanionSkinOverride } from "./appearance.ts";
import type { ChatDirectory } from "./communityInbox.ts";
import { richTextPreview } from "./markdown.ts";
import { parseWorldProtocolMessage } from "./worldProtocol.ts";
import type { RadioLight } from "./cabinStations.ts";
import type { WorldNote, WorldSnapshot } from "./world.ts";
import { selectActiveWorldRoster, type WorldAgentCharacter, type WorldAgentNpc } from "./worldAgents.ts";

export interface CommunityStatus {
  connected: boolean;
  baseUrl: string;
  currentUserId: string | null;
  currentUserName: string | null;
  developer: boolean;
  pendingAuth: boolean;
  reconnect?: boolean;
  previewAt?: number | null;
  preview?: {
    name: string;
    members: string[];
    milestones: string[];
    issues: string[];
  } | null;
}

export interface CommunityUser {
  id: string;
  name: string;
  role: "admin" | "developer" | "member" | "guest" | string;
  avatarVersion?: string | null;
  online: boolean;
  connected: boolean;
  removed: boolean;
}

export interface CommunityProposal {
  id: string;
  title: string;
  author: string | null;
  checks: string[];
}

export interface CommunityIssue {
  id: string;
  title: string;
  number: number | null;
  owner: string | null;
  assigneeId: string | null;
  votes: number;
  myVoted: boolean;
  status: string;
  milestoneId: string | null;
  mentions: number;
  proposal?: CommunityProposal | null;
}

export interface CommunityMilestone {
  id: string;
  version: string;
  title: string;
  state: string;
  targetDate: string | null;
  issueCount: number;
  closedCount: number;
}

export interface CommunityAnnouncement {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  createdAt: string | null;
}

export interface CommunityJob {
  id: string;
  space: string;
  state: string;
  permission: boolean;
  reason: string | null;
}

export interface CommunityDigestItem {
  kind: string;
  title: string;
  mentions: number;
}

export interface CommunitySnapshot {
  baseUrl: string;
  repo: string;
  version: number;
  fetchedAt: number;
  currentUserId: string;
  currentUserName: string;
  admin?: boolean;
  developer: boolean;
  users: CommunityUser[];
  issues: CommunityIssue[];
  issuesDeferred?: boolean;
  milestones: CommunityMilestone[];
  announcements: CommunityAnnouncement[];
  jobs: CommunityJob[];
  assistant: { connected: boolean; provider: string | null; here: boolean } | null;
  lobbyDigest: {
    enabled: boolean;
    lastRunAt: string | null;
    bugCount: number;
    featureCount: number;
    praiseCount: number;
    summary: string;
  };
  digestItems: CommunityDigestItem[];
  imIssues?: Record<string, string>;
  lobbyAgentMessages?: CommunityChatMessage[];
  dmAgentMessages?: CommunityChatMessage[];
}

export const DEFAULT_COMMUNITY_URL = "https://community.openbitfun.com";

export const COMMUNITY_REACTION_EMOJIS = [
  "👍", "❤️", "🔥", "🎉", "👀", "🚀", "🙌", "✅", "🤔", "😂", "👏", "🙏", "💡", "👋", "😊",
] as const;

export interface CommunityChatMessage {
  id: string;
  space: string;
  seq: number;
  senderId: string;
  time: string;
  text: string;
  ex?: string | null;
  kind?: "human" | "agent" | string;
  replyTo?: string | null;
  /** Local text only. Server rows never carry a delivery state. */
  delivery?: "queued" | "sending" | "sent" | "unconfirmed";
}

export interface CommunityReactionSummary {
  symbol: string;
  count: number;
  userIds: string[];
  myMessageId: string | null;
}

export interface CommunityChatImage {
  fileId: string;
  name: string;
  href: string;
}

export interface CommunityChatFile {
  fileId: string;
  name: string;
  href: string;
}

export interface CommunityChatLink {
  raw: string;
  href: string;
}

export interface CommunityThreadBacklink {
  rootId: string;
  senderId: string;
  excerpt: string;
}

export interface CommunityTimelineEntry {
  message: CommunityChatMessage;
  replies: CommunityChatMessage[];
  reactions: CommunityReactionSummary[];
  threadBacklink: CommunityThreadBacklink | null;
  missing?: boolean;
}

export function parseCommunityEx(
  ex?: string | null,
): { kind: "thread" | "both" | "emoji"; targetId: string } | null {
  if (!ex) return null;
  const m = /^obf:1:(thread|both|emoji):(im-[1-9]\d*-[a-f0-9]{24}|[a-f0-9]{32})$/.exec(ex.trim());
  if (!m) return null;
  return { kind: m[1] as "thread" | "both" | "emoji", targetId: m[2]! };
}

export function canRevokeCommunityMessage(
  msg: Pick<CommunityChatMessage, "id" | "senderId" | "time">,
  currentUserId: string,
  nowMs = Date.now(),
  revokeOffsetMs = 120_000,
): boolean {
  if (!currentUserId || msg.senderId !== currentUserId) return false;
  if (!msg.id.startsWith("im-") || msg.id.startsWith("optimistic:")) return false;
  const sentTs = Date.parse(msg.time);
  if (!Number.isFinite(sentTs)) return false;
  return sentTs + revokeOffsetMs > nowMs;
}

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|avif)$/i;
const CHAT_FILE_PATH_RE = /^\/api\/chat-files\/([a-f0-9]{32})$/;
const URL_TOKEN_RE = /https?:\/\/[^\s<>"']+|\/api\/chat-files\/[a-f0-9]{32}\?[^\s<>"']+/gi;

function trimTrailingPunctuation(raw: string): string {
  let out = raw;
  while (/[.,;:!?)]$/.test(out)) {
    out = out.slice(0, -1);
  }
  return out;
}

export function parseCommunityMessageSegments(
  text: string,
  baseUrl: string,
): {
  caption: string;
  images: CommunityChatImage[];
  files: CommunityChatFile[];
  links: CommunityChatLink[];
} {
  const images: CommunityChatImage[] = [];
  const files: CommunityChatFile[] = [];
  const links: CommunityChatLink[] = [];
  if (!text) return { caption: "", images, files, links };

  const normalizedBase = baseUrl.replace(/\/+$/, "");
  let baseOrigin = "";
  try {
    baseOrigin = new URL(normalizedBase).origin;
  } catch {
    baseOrigin = "";
  }

  let cursor = 0;
  let caption = "";
  for (const match of text.matchAll(URL_TOKEN_RE)) {
    const rawHit = match[0];
    const start = match.index ?? 0;
    const raw = trimTrailingPunctuation(rawHit);
    const trailing = rawHit.slice(raw.length);
    const end = start + rawHit.length;

    let resolved: URL | null = null;
    try {
      resolved = raw.startsWith("/") ? new URL(raw, normalizedBase) : new URL(raw);
    } catch {
      resolved = null;
    }
    if (!resolved) continue;

    const fileMatch = CHAT_FILE_PATH_RE.exec(resolved.pathname);
    const isSameOriginFile = Boolean(fileMatch && baseOrigin && resolved.origin === baseOrigin);
    if (isSameOriginFile && fileMatch) {
      const fileId = fileMatch[1]!;
      const name = resolved.searchParams.get("name")?.trim() || "";
      const previewFlag = resolved.searchParams.get("preview") === "true";
      if (name) {
        const cleanUrl = new URL(resolved.href);
        cleanUrl.searchParams.delete("preview");
        const href = cleanUrl.href;
        const atLineStart = start === 0 || text[start - 1] === "\n";
        let nextCursor = end;
        if (atLineStart && text[nextCursor] === "\n") nextCursor++;
        caption += text.slice(cursor, start) + trailing;
        cursor = nextCursor;
        if (IMAGE_EXT_RE.test(name) || previewFlag) {
          images.push({ fileId, name, href });
        } else {
          files.push({ fileId, name, href });
        }
        continue;
      }
    }

    links.push({ raw, href: resolved.href });
    caption += text.slice(cursor, end);
    cursor = end;
  }
  caption += text.slice(cursor);
  caption = caption
    .split(/\r?\n/)
    .map(line => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { caption, images, files, links };
}

export interface CommunityImIndexItem {
  space: string;
  newest: number;
  read: number;
  time: number;
}

export function dmSpaceForUser(userId: string): string {
  return `dm:${userId}`;
}

export interface CommunityChatDisplayRow {
  message: CommunityChatMessage;
  showTimeDivider: boolean;
  timeDividerLabel: string;
  groupStart: boolean;
  groupEnd: boolean;
  reactions: CommunityReactionSummary[];
  replies: CommunityChatMessage[];
  replyCount: number;
  lastReplyTime: string | null;
  threadBacklink: CommunityThreadBacklink | null;
}

export function parseCommunityQuote(raw: string): { quote: string | null; body: string } {
  const lines = raw.split(/\r?\n/);
  const quoted: string[] = [];
  let idx = 0;
  while (idx < lines.length && /^\s*>/.test(lines[idx]!)) {
    quoted.push(lines[idx]!.replace(/^\s*>\s?/, "").trim());
    idx++;
  }
  const rest = lines.slice(idx).join("\n").trim();
  if (quoted.length === 0 || !rest) {
    return { quote: null, body: raw };
  }
  return { quote: quoted.filter(Boolean).join(" "), body: rest };
}

export function formatCommunityQuoteReply(
  senderName: string,
  sourceText: string,
  replyBody: string,
): string {
  const excerpt = sourceText.replace(/\s+/g, " ").trim().slice(0, 72);
  return `> @${senderName} ${excerpt}\n${replyBody.trim()}`;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatCommunityDividerTime(iso: string, nowMs = Date.now()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  const now = new Date(nowMs);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dayDiff = Math.round((startOfToday - startOfTarget) / (24 * 60 * 60 * 1000));
  if (dayDiff === 0) return hm;
  if (dayDiff === 1) return `昨天 ${hm}`;
  return `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
}

const DIVIDER_GAP_MS = 5 * 60 * 1000;
const GROUP_GAP_MS = 3 * 60 * 1000;
const REACTION_SYMBOL_SET = new Set<string>(COMMUNITY_REACTION_EMOJIS);

function summarizeReactions(
  rawMap: Map<string, Map<string, string>>,
  currentUserId: string,
): CommunityReactionSummary[] {
  const out: CommunityReactionSummary[] = [];
  for (const [symbol, users] of rawMap.entries()) {
    if (users.size === 0) continue;
    out.push({
      symbol,
      count: users.size,
      userIds: [...users.keys()],
      myMessageId: currentUserId ? (users.get(currentUserId) ?? null) : null,
    });
  }
  return out;
}

export function buildCommunityChatTimeline(
  messages: readonly CommunityChatMessage[],
  currentUserId = "",
): {
  topLevel: CommunityTimelineEntry[];
  byId: Map<string, CommunityTimelineEntry>;
  reactionsById: Map<string, CommunityReactionSummary[]>;
} {
  type MutableEntry = {
    message: CommunityChatMessage;
    replies: CommunityChatMessage[];
    reactions: Map<string, Map<string, string>>;
    threadBacklink: CommunityThreadBacklink | null;
    rootId?: string;
    missing?: boolean;
    listed?: boolean;
  };

  const entries = new Map<string, MutableEntry>();
  const topLevelMut: MutableEntry[] = [];

  for (const msg of messages) {
    const isAgent = msg.kind === "agent";
    const parsedEx = parseCommunityEx(msg.ex);
    const isOptimistic = msg.id.startsWith("optimistic:");

    const validOrder = (() => {
      if (!parsedEx) return false;
      if (isAgent) return Boolean(msg.replyTo || parsedEx.targetId);
      if (isOptimistic || !parsedEx.targetId.startsWith("im-")) return true;
      const targetSeq = Number(parsedEx.targetId.split("-")[1]);
      return Number.isFinite(targetSeq) && targetSeq < msg.seq;
    })();

    const entry: MutableEntry = {
      message: msg,
      replies: [],
      reactions: new Map(),
      threadBacklink: null,
    };

    if (!parsedEx || !validOrder) {
      entries.set(msg.id, entry);
      topLevelMut.push(entry);
      continue;
    }

    let parent = entries.get(parsedEx.targetId);
    if (parsedEx.kind === "emoji" && REACTION_SYMBOL_SET.has(msg.text.trim())) {
      const symbol = msg.text.trim();
      if (!parent || parent.missing || (parent.message.kind !== "agent" && parent.message.kind !== "human" && parent.message.kind !== undefined)) {
        continue;
      }
      let users = parent.reactions.get(symbol);
      if (!users) {
        users = new Map();
        parent.reactions.set(symbol, users);
      }
      if (msg.senderId) users.set(msg.senderId, msg.id);
      continue;
    }

    entries.set(msg.id, entry);
    if (parsedEx.kind === "emoji" || parent?.rootId) {
      topLevelMut.push(entry);
      continue;
    }

    if (!parent) {
      parent = {
        message: {
          id: parsedEx.targetId,
          space: msg.space,
          seq: Math.max(0, Number(parsedEx.targetId.split("-")[1]) || 0),
          senderId: "",
          time: msg.time,
          text: "",
        },
        replies: [],
        reactions: new Map(),
        threadBacklink: null,
        missing: true,
        listed: false,
      };
      entries.set(parsedEx.targetId, parent);
    }

    entry.rootId = parent.message.id;
    parent.replies.push(msg);

    if (parsedEx.kind === "both") {
      entry.threadBacklink = {
        rootId: parent.message.id,
        senderId: parent.message.senderId,
        excerpt: parent.message.text.replace(/\s+/g, " ").trim().slice(0, 60),
      };
      topLevelMut.push(entry);
      continue;
    }

    if (parent.missing && !parent.listed) {
      parent.listed = true;
      topLevelMut.push(parent);
    }
  }

  const byId = new Map<string, CommunityTimelineEntry>();
  const reactionsById = new Map<string, CommunityReactionSummary[]>();
  for (const [id, mut] of entries.entries()) {
    const reactions = summarizeReactions(mut.reactions, currentUserId);
    reactionsById.set(id, reactions);
    byId.set(id, {
      message: mut.message,
      replies: mut.replies,
      reactions,
      threadBacklink: mut.threadBacklink,
      missing: mut.missing,
    });
  }

  const topLevel: CommunityTimelineEntry[] = topLevelMut
    .map(mut => byId.get(mut.message.id)!)
    .filter(Boolean);

  return { topLevel, byId, reactionsById };
}

export function buildCommunityChatRows(
  messages: readonly CommunityChatMessage[],
  nowMs = Date.now(),
  currentUserId = "",
): CommunityChatDisplayRow[] {
  const { topLevel } = buildCommunityChatTimeline(messages, currentUserId);
  const rows: CommunityChatDisplayRow[] = [];
  for (let i = 0; i < topLevel.length; i++) {
    const entry = topLevel[i]!;
    const m = entry.message;
    const prev = i > 0 ? topLevel[i - 1]!.message : null;
    const t = Date.parse(m.time);
    const prevT = prev ? Date.parse(prev.time) : NaN;
    const gap = Number.isFinite(t) && Number.isFinite(prevT) ? t - prevT : Infinity;
    const showTimeDivider = i === 0 || gap >= DIVIDER_GAP_MS;
    const groupStart = showTimeDivider || !prev || prev.senderId !== m.senderId || gap > GROUP_GAP_MS;
    const lastReply = entry.replies.length > 0 ? entry.replies[entry.replies.length - 1]! : null;
    rows.push({
      message: m,
      showTimeDivider,
      timeDividerLabel: showTimeDivider ? formatCommunityDividerTime(m.time, nowMs) : "",
      groupStart,
      groupEnd: true,
      reactions: entry.reactions,
      replies: entry.replies,
      replyCount: entry.replies.length,
      lastReplyTime: lastReply ? lastReply.time : null,
      threadBacklink: entry.threadBacklink,
    });
  }
  for (let i = 0; i < rows.length; i++) {
    const next = i + 1 < rows.length ? rows[i + 1]! : null;
    rows[i]!.groupEnd = !next || next.groupStart;
  }
  return rows;
}

export function buildThreadReplyRows(
  replies: readonly CommunityChatMessage[],
  nowMs = Date.now(),
  reactionsById?: Map<string, CommunityReactionSummary[]>,
): CommunityChatDisplayRow[] {
  const rows: CommunityChatDisplayRow[] = [];
  for (let i = 0; i < replies.length; i++) {
    const m = replies[i]!;
    const prev = i > 0 ? replies[i - 1]! : null;
    const t = Date.parse(m.time);
    const prevT = prev ? Date.parse(prev.time) : NaN;
    const gap = Number.isFinite(t) && Number.isFinite(prevT) ? t - prevT : Infinity;
    const showTimeDivider = i === 0 || gap >= DIVIDER_GAP_MS;
    const groupStart = showTimeDivider || !prev || prev.senderId !== m.senderId || gap > GROUP_GAP_MS;
    rows.push({
      message: m,
      showTimeDivider,
      timeDividerLabel: showTimeDivider ? formatCommunityDividerTime(m.time, nowMs) : "",
      groupStart,
      groupEnd: true,
      reactions: reactionsById?.get(m.id) ?? [],
      replies: [],
      replyCount: 0,
      lastReplyTime: null,
      threadBacklink: null,
    });
  }
  for (let i = 0; i < rows.length; i++) {
    const next = i + 1 < rows.length ? rows[i + 1]! : null;
    rows[i]!.groupEnd = !next || next.groupStart;
  }
  return rows;
}

export function pendingCommunityProposals(
  snapshot: CommunitySnapshot | null,
): Array<{ issue: CommunityIssue; proposal: CommunityProposal }> {
  if (!snapshot) return [];
  const out: Array<{ issue: CommunityIssue; proposal: CommunityProposal }> = [];
  for (const issue of snapshot.issues) {
    if (issue.proposal?.id) {
      out.push({ issue, proposal: issue.proposal });
    }
  }
  return out;
}

export function totalCommunityUnread(items: readonly CommunityImIndexItem[]): number {
  let sum = 0;
  for (const item of items) {
    if (item.space === "lobby" || item.space.startsWith("dm:")) {
      sum += Math.max(0, item.newest - item.read);
    }
  }
  return sum;
}

// The community snapshot carries assistant messages separately from the IM stream.
export function lobbyMessages(im: CommunityChatMessage[], agents: readonly CommunityChatMessage[] = []) {
  if (!agents.length) return im;
  const byId = new Map(im.map(m => [m.id, m]));
  for (const m of agents) if (!byId.has(m.id)) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) =>
    (Date.parse(a.time) || 0) - (Date.parse(b.time) || 0) || a.seq - b.seq);
}

export function messagesWithAgents(im: CommunityChatMessage[], snapshot: ChatDirectory | null, space: string) {
  const agents = space === "lobby" ? snapshot?.lobbyAgentMessages : snapshot?.dmAgentMessages?.filter(m => m.space === space);
  return lobbyMessages(im, agents);
}

// Include already-read conversations and partners with no history. Index
// entries can precede the first snapshot containing a new island resident.
export function communityConversations(
  snapshot: ChatDirectory,
  index: readonly CommunityImIndexItem[],
  messages: Readonly<Record<string, CommunityChatMessage[]>>,
) {
  const peers = new Map(snapshot.users.map(u => [u.id, u]));
  const items = new Map(index.map(i => [i.space, i]));
  const spaces = new Set(["lobby", ...items.keys(), ...Object.keys(messages)]);
  for (const user of snapshot.users) spaces.add(dmSpaceForUser(user.id));
  const conversations = [];
  for (const space of spaces) {
    const lobby = space === "lobby";
    if (!lobby && !space.startsWith("dm:")) continue;
    const id = space.slice(3);
    const peer = lobby ? undefined : peers.get(id);
    if (!lobby && (!id || id === snapshot.currentUserId || peer?.removed)) continue;
    const item = items.get(space);
    const history = messages[space] ?? [];
    const last = messagesWithAgents(history, snapshot, space).at(-1);
    const unread = item ? Math.max(0, item.newest - item.read) : 0;
    const time = Math.max(item?.time ?? 0, last ? Date.parse(last.time) || 0 : 0);
    let preview = "";
    // Agent sequence numbers are independent. A newer IM index still invalidates old excerpts.
    if (last && (!item || (last.kind === "agent"
      ? Date.parse(last.time) >= item.time : last.seq >= item.newest))) {
      const segments = parseCommunityMessageSegments(parseCommunityQuote(last.text).body, snapshot.baseUrl);
      // Some native text renderers lack color glyphs. Keep emoji-only
      // previews legible without altering the message body.
      const justEmoji = /^[\u{1F000}-\u{1FAFF}\u2600-\u27BF][\u{1F000}-\u{1FAFF}\u2600-\u27BF\uFE0F\u200D\s]*$/u.test(segments.caption);
      const text = parseCommunityEx(last.ex)?.kind === "emoji" ? "回应了一条消息"
        : justEmoji ? "[表情]" : segments.caption || (segments.images.length ? "[图片]" : segments.files.length ? "[文件]" : "[链接]");
      const from = last.senderId === snapshot.currentUserId ? "我" : last.kind === "agent" ? "社区助理"
        : lobby ? peers.get(last.senderId)?.name : "";
      preview = (from ? from + " · " : "") + (last.kind === "agent" ? richTextPreview(text).summary : text.replace(/\s+/g, " "));
    }
    conversations.push({
      space, peer, unread, time, preview,
      contactOnly: !lobby && !last && !time && !item?.newest,
      name: lobby ? "社区大厅" : peer?.name || id,
    });
  }
  // Keep the lobby pinned, then surface unread and recent DMs first.
  return conversations.sort((a, b) =>
    Number(b.space === "lobby") - Number(a.space === "lobby") ||
    Number(b.unread > 0) - Number(a.unread > 0) ||
    b.time - a.time || Number(!!b.peer?.online) - Number(!!a.peer?.online),
  );
}

export function mergeCommunityChatMessages(
  existing: readonly CommunityChatMessage[],
  incoming: readonly CommunityChatMessage[],
  limit = 100,
  replaceHistory = false,
): CommunityChatMessage[] {
  // A poll can finish between a tap and its acknowledgement. Even a full
  // history refresh must retain local rows that have not appeared yet.
  const local = (m: CommunityChatMessage) => m.id.startsWith("optimistic:");
  const known = new Set(existing.map(m => m.id));
  const echoes = incoming.filter(m => !local(m) && !known.has(m.id));
  const kept = existing.filter(m => {
    if (!local(m)) return !replaceHistory;
    if (m.delivery === "queued") return true;
    const at = Date.parse(m.time);
    const index = echoes.findIndex(r => {
      if (r.space !== m.space || r.senderId !== m.senderId ||
          (r.ex || "") !== (m.ex || "") || r.text.trim() !== m.text.trim()) return false;
      if (r.seq > 0 && r.seq <= Math.floor(m.seq)) return false;
      const echoedAt = Date.parse(r.time);
      return !Number.isFinite(at) || !Number.isFinite(echoedAt) || Math.abs(echoedAt - at) <= 30_000;
    });
    if (index < 0) return true;
    // History has no client message ID. Consume a matching echo only once.
    echoes.splice(index, 1);
    return false;
  });
  const byId = new Map<string, CommunityChatMessage>();
  const bySeq = new Map<number, string>();
  const upsert = (msg: CommunityChatMessage) => {
    const isRealSeq = Number.isInteger(msg.seq) && msg.seq > 0;
    if (isRealSeq) {
      const oldId = bySeq.get(msg.seq);
      if (oldId && oldId !== msg.id) byId.delete(oldId);
      bySeq.set(msg.seq, msg.id);
    }
    byId.set(msg.id, msg);
  };
  for (const m of kept) upsert(m);
  for (const m of incoming) upsert(m);
  const all = [...byId.values()];
  const history = all.filter(m => !local(m)).sort((a, b) => a.seq - b.seq);
  // Do not evict in-flight text when the history window fills up.
  return [...history.slice(Math.max(0, history.length - limit)), ...all.filter(local)];
}

export function islandMessageExcerpt(text: string, baseUrl = DEFAULT_COMMUNITY_URL): string {
  const { caption, images, files, links } = parseCommunityMessageSegments(parseCommunityQuote(text).body, baseUrl);
  let body = caption;
  for (const link of links) body = body.replace(link.raw, "[链接]");
  return [body, images.length ? "[图片]" : "", files.length ? "[文件]" : ""]
    .join(" ").replace(/\s+/g, " ").trim();
}

export function isPublicLobbySpeech(m: CommunityChatMessage): boolean {
  return m.space === "lobby" && !!m.senderId && (!m.kind || m.kind === "human") &&
    !m.delivery && !m.id.startsWith("optimistic:") &&
    (!m.ex || parseCommunityEx(m.ex)?.kind === "both") &&
    !parseWorldProtocolMessage({ text: m.text });
}

export function recentLobbySpeech(
  messages: readonly CommunityChatMessage[],
  nowMs: number,
  maxAgeMs: number,
  baseUrl = DEFAULT_COMMUNITY_URL,
) {
  const out = new Map<string, { id: string; text: string; time: string; createdAt: number }>();
  for (const m of messages) {
    if (!isPublicLobbySpeech(m)) continue;
    const createdAt = Date.parse(m.time);
    if (!Number.isFinite(createdAt) || createdAt > nowMs || nowMs - createdAt >= maxAgeMs) continue;
    if ((out.get(m.senderId)?.createdAt ?? -Infinity) > createdAt) continue;
    const text = islandMessageExcerpt(m.text, baseUrl);
    if (text) out.set(m.senderId, { id: m.id, text, time: m.time, createdAt });
  }
  return out;
}

export function recentPeerLobbyQuotes(
  messages: readonly CommunityChatMessage[],
  nowMs = Date.now(),
  maxAgeMs = 15 * 60 * 1000,
): Record<string, { text: string; time: string }> {
  const latest = recentLobbySpeech(messages, nowMs, maxAgeMs);
  return Object.fromEntries([...latest].map(([id, { text, time }]) => [id, { text, time }]));
}

const COMMUNITY_SKINS: readonly WorldAgentCharacter[] = ["deepseek", "gpt", "claude", "gemini"];

function hashKey(key: string): number {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return h;
}

export function skinForUser(user: CommunityUser): WorldAgentCharacter {
  return COMMUNITY_SKINS[hashKey(user.id || user.name) % COMMUNITY_SKINS.length]!;
}

export function roleLabel(role: string): string {
  switch (role) {
    case "admin": return "管理员";
    case "developer": return "开发者";
    case "guest": return "访客";
    default: return "成员";
  }
}

export function projectCommunityAgents(snapshot: CommunitySnapshot, now = Date.now()): WorldAgentNpc[] {
  const out: WorldAgentNpc[] = [];

  // 1. High-priority personal ACP assistant jobs awaiting approval
  for (const job of snapshot.jobs) {
    if (job.state === "approval" || job.permission) {
      out.push({
        id: `community:job:${job.id}`,
        agentId: `community:job:${job.id}`,
        source: "remote_session",
        name: "社区助理",
        role: "本机 ACP 授权",
        avatar: "plush",
        character: "gpt",
        room: "cabin",
        position: { x: 0.48, y: 0.60 },
        activity: "awaiting_approval",
        availability: "busy",
        statusLabel: "等待你授权",
        focus: job.space || "社区任务",
        speech: job.reason || "本机社区助理正在等待你的确认",
        progress: null,
        targetAgentId: null,
        deviceId: null,
        sessionId: null,
        updatedAt: now,
      });
    }
  }

  // 2. Community AI Staff ("场务") when digesting or has feedback items
  const d = snapshot.lobbyDigest;
  const totalFeedback = d.bugCount + d.featureCount + d.praiseCount;
  if (d.enabled || snapshot.digestItems.length > 0 || totalFeedback > 0) {
    const speech = totalFeedback > 0
      ? `近 24 小时整理了 ${d.bugCount} 条问题、${d.featureCount} 条建议、${d.praiseCount} 条好评`
      : d.summary || "社区场务正在安静值守大厅";
    out.push({
      id: "community:staff",
      agentId: "community:staff",
      source: "agent",
      name: "社区场务",
      role: "大厅反馈整理",
      avatar: "plush",
      character: "gemini",
      room: "cabin",
      position: { x: 0.62, y: 0.64 },
      activity: "talking",
      availability: "available",
      statusLabel: "社区场务",
      focus: "大厅摘要",
      speech: speech.slice(0, 96),
      progress: null,
      targetAgentId: null,
      deviceId: null,
      sessionId: null,
      updatedAt: now - 10,
    });
  }

  // 3. Up to 4 online non-removed community members (excluding self)
  const onlinePeers = snapshot.users
    .filter(u => u.online && !u.removed && u.id !== snapshot.currentUserId)
    .slice(0, 4);
  for (let i = 0; i < onlinePeers.length; i++) {
    const u = onlinePeers[i]!;
    const working = u.connected;
    out.push({
      id: `community:${u.id}`,
      agentId: `community:${u.id}`,
      source: "agent",
      name: u.name,
      role: `社区${roleLabel(u.role)}`,
      avatar: "plush",
      character: skinForUser(u),
      room: working ? "studio" : "garden",
      position: working ? { x: 0.48, y: 0.60 } : { x: 0.28 + i * 0.06, y: 0.68 },
      activity: working ? "working" : "talking",
      availability: working ? "busy" : "available",
      statusLabel: working ? "已连个人助理" : `${roleLabel(u.role)} · 在线`,
      focus: working ? "研发工坊" : "圆桌会议室",
      speech: null,
      progress: null,
      targetAgentId: null,
      deviceId: null,
      sessionId: null,
      updatedAt: now - 20 - i,
    });
  }

  return out;
}

export function projectCommunityNotes(
  snapshot: CommunitySnapshot,
): Array<{ id: string; color: WorldNote["color"]; done: boolean }> {
  const sorted = [...snapshot.issues].sort((a, b) => {
    const aMine = a.assigneeId === snapshot.currentUserId ? 1 : 0;
    const bMine = b.assigneeId === snapshot.currentUserId ? 1 : 0;
    if (aMine !== bMine) return bMine - aMine;
    return b.votes + b.mentions - (a.votes + a.mentions);
  });
  return sorted.slice(0, 6).map(issue => {
    const done = ["closed", "done", "released"].includes(issue.status.toLowerCase());
    const color: WorldNote["color"] = issue.assigneeId === snapshot.currentUserId
      ? "amber"
      : issue.mentions >= 2 || issue.votes >= 2
        ? "coral"
        : "teal";
    return { id: `community:${issue.id}`, color, done };
  });
}

export function activeCommunityMilestone(snapshot: CommunitySnapshot): CommunityMilestone | null {
  const active = snapshot.milestones.find(m =>
    ["in_progress", "active", "进行中"].includes(m.state.toLowerCase()),
  );
  if (active) return active;
  return snapshot.milestones.find(m =>
    !["released", "published", "closed", "已发布"].includes(m.state.toLowerCase()),
  ) ?? null;
}

export function projectCommunityPlantStage(snapshot: CommunitySnapshot): (0 | 1 | 2 | 3) | null {
  const m = activeCommunityMilestone(snapshot);
  if (!m || m.issueCount <= 0) return null;
  const ratio = Math.max(0, Math.min(1, m.closedCount / m.issueCount));
  if (ratio <= 0) return 0;
  if (ratio < 0.4) return 1;
  if (ratio < 0.85) return 2;
  return 3;
}

export function projectCommunityRadio(snapshot: CommunitySnapshot): RadioLight | null {
  if (snapshot.jobs.some(j => j.state === "approval" || j.permission)) return "waiting";
  if (snapshot.jobs.some(j => j.state === "running" || j.state === "authorizing")) return "busy";
  if (snapshot.assistant?.connected) return "online";
  return null;
}

export function mergeCommunityIntoWorldSnapshot(
  base: WorldSnapshot,
  community: CommunitySnapshot | null,
  now = Date.now(),
  options?: {
    imIndex?: readonly CommunityImIndexItem[];
    companionSkins?: Record<string, CompanionSkinOverride>;
  },
): WorldSnapshot {
  const applySkin = (agent: WorldAgentNpc): WorldAgentNpc => {
    const override = options?.companionSkins?.[agent.id];
    if (!override) return agent;
    const ch = characterKeyForAvatar(override.avatar);
    return {
      ...agent,
      character: ch ?? agent.character,
      modelSeries: override.series,
    };
  };

  if (!community) {
    return options?.companionSkins
      ? { ...base, agents: base.agents.map(applySkin) }
      : base;
  }

  const extraAgents = projectCommunityAgents(community, now);
  const mergedAgents = selectActiveWorldRoster([...base.agents, ...extraAgents])
    .visible.map(applySkin);
  const communityNotes = projectCommunityNotes(community);
  const notes = base.environment.notes.length >= 4
    ? base.environment.notes
    : [...base.environment.notes, ...communityNotes].slice(0, 8);
  const milestoneStage = projectCommunityPlantStage(community);
  const activeMs = activeCommunityMilestone(community);
  const activeMilestoneProgress = activeMs && activeMs.issueCount > 0
    ? Math.max(0, Math.min(1, activeMs.closedCount / activeMs.issueCount))
    : null;
  const communityRadio = projectCommunityRadio(community);
  const needsApproval = community.jobs.some(j => j.state === "approval" || j.permission);
  const imIndex = options?.imIndex ?? [];
  const unreadLobbyCount = imIndex
    .filter(item => item.space === "lobby")
    .reduce((sum, item) => sum + Math.max(0, item.newest - item.read), 0);
  const unreadDmCount = imIndex
    .filter(item => item.space.startsWith("dm:"))
    .reduce((sum, item) => sum + Math.max(0, item.newest - item.read), 0);
  const openIssuesCount = community.issues.filter(
    i => !["closed", "done", "released"].includes(i.status.toLowerCase()),
  ).length;
  const pendingProposalsCount = pendingCommunityProposals(community).length;
  const onlineCount = community.users.filter(u => u.online && !u.removed).length;

  return {
    ...base,
    agents: mergedAgents,
    bifang: needsApproval
      ? {
          ...base.bifang,
          mood: "awaiting",
          activity: "awaiting",
          statusLabel: "社区助理等你授权",
        }
      : base.bifang,
    community: {
      connected: true,
      onlineCount,
      openIssuesCount,
      pendingProposalsCount,
      unreadLobbyCount,
      unreadDmCount,
      activeMilestoneProgress,
    },
    workstation: communityRadio
      ? {
          ...base.workstation,
          radio: communityRadio,
          pendingApprovalsCount: base.workstation.pendingApprovalsCount + (needsApproval ? 1 : 0),
        }
      : base.workstation,
    environment: {
      ...base.environment,
      notes,
      plantStage: milestoneStage ?? base.environment.plantStage,
    },
  };
}
