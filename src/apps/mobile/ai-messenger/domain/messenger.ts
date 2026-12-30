import {
  communityConversations, type CommunityChatMessage, type CommunityImIndexItem,
} from "./communityWorld.ts";
import type { ChatDirectory } from "./communityInbox.ts";
import type { TimelineItem } from "./hostChat.ts";
import type { State } from "./types.ts";

export type InboxRow = {
  source: "assistant" | "topic" | "direct" | "community" | "inbox";
  id: string;
  name: string;
  preview: string;
  time: number;
  unread: number;
  contactOnly?: boolean;
  online?: boolean;
  avatarVersion?: string;
};

// A Relay thread and a community DM can have the same ID. Keep their
// destinations separate even when their rows are sorted together.
export function inboxRows(
  state: State,
  drafts: Readonly<Record<string, string>>,
  snapshot: ChatDirectory | null,
  index: readonly CommunityImIndexItem[],
  messages: Readonly<Record<string, CommunityChatMessage[]>>,
  inbox: Pick<InboxRow, "preview" | "time" | "unread">,
  hostItems?: readonly TimelineItem[],
  restoringLobby?: string,
): InboxRow[] {
  const lastById = new Map(state.messages.map(m => [m.id, m]));
  const rows: InboxRow[] = state.conversations.map(thread => {
    const primary = thread.kind === "primary";
    const host = primary ? hostItems?.at(-1) : undefined;
    const last = primary && hostItems ? undefined : lastById.get(thread.messageIds.at(-1) ?? "");
    const text = host?.turn?.reply || host?.turn?.message || host?.update?.body
      || host?.job?.title || host?.digest?.body || last?.text;
    const draft = drafts[thread.id]?.trim();
    return {
      source: thread.kind === "primary" ? "assistant" : thread.kind,
      id: thread.id, name: primary ? "毕方" : thread.title,
      preview: draft ? "[草稿] " + draft : text || (last?.attachments?.length ? "[附件]"
        : primary ? "聊聊今天的计划，或交给我一件事" : thread.subtitle || "发起对话"),
      time: host?.at ?? last?.createdAt ?? 0, unread: thread.unreadCount,
    };
  });
  rows.push({ source: "inbox", id: "inbox", name: "通知与信箱", ...inbox });
  if (snapshot) {
    for (const item of communityConversations(snapshot, index, messages)) {
      rows.push({
        source: "community", id: item.space, name: item.name, time: item.time, unread: item.unread,
        preview: item.preview || (item.unread ? "有新消息" : item.space === "lobby"
          ? "和岛上的伙伴聊聊天" : item.time ? "查看私信" : "发起私信"),
        contactOnly: item.contactOnly, online: item.peer?.online, avatarVersion: item.peer?.avatarVersion || undefined,
      });
    }
  }
  if (!snapshot && restoringLobby) {
    rows.push({ source: "community", id: "lobby", name: "社区大厅", preview: restoringLobby, time: 0, unread: 0 });
  }
  const rank = (row: InboxRow) => row.source === "assistant" ? 0
    : row.source === "community" && row.id === "lobby" ? 1
    : row.unread ? 2 : row.time || row.source === "inbox" ? 3 : 4;
  return rows.sort((a, b) => rank(a) - rank(b) || b.time - a.time || Number(!!b.online) - Number(!!a.online));
}
