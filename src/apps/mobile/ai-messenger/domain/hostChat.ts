import type { DailyDigest, Job } from "./plugins.ts";
import type { Message } from "./types.ts";

export type HostTurn = {
  id: string; message: string; model: string; created: number; finished?: number; reply?: string; reviewId?: string; briefing?: boolean;
  status: "queued" | "running" | "completed" | "cancelled" | "interrupted" | "failed" | "unknown";
};
export type Cursor = { key: string; at: number };
export type FollowUpdate = {
  trackingId?: string; ended?: boolean; number?: number;
  id: string; jobId?: string; body: string; at: number; url?: string; mail: boolean; title?: string; due?: number;
  draft?: { to: string; subject: string; body: string; state: "preview" | "saving" | "saved" | "uncertain" | "expired" };
};
export type TimelineItem = Cursor & { update?: FollowUpdate; turn?: HostTurn; job?: Job; digest?: DailyDigest };
export type TimelinePage = { items: TimelineItem[]; pending?: HostTurn[]; next: Cursor | null };
export type ChatRow = Message & { hostItem?: TimelineItem; replyContext?: string };

export function mergeTimeline(previous: TimelineItem[], incoming: TimelineItem[]) {
  const byKey = new Map(previous.map(item => [item.key, item]));
  for (const item of incoming) {
    const old = byKey.get(item.key);
    if (old?.turn && item.turn) {
      if (old.turn.status === "running" && item.turn.status === "queued") continue;
      if (!["running", "queued", "unknown"].includes(old.turn.status) &&
          ["running", "queued", "unknown"].includes(item.turn.status)) continue;
    }
    if (old?.job && item.job && item.job.updated < old.job.updated) continue;
    byKey.set(item.key, item);
  }
  return [...byKey.values()].sort((a, b) => a.at - b.at || (a.key < b.key ? -1 : 1));
}

export function chatRows(items: TimelineItem[]): ChatRow[] {
  const rows: ChatRow[] = [];
  for (const item of items) {
    const { key, at, turn } = item;
    const base = { conversationId: "primary", authorId: "bifang", createdAt: at, hostItem: item };
    if (!turn) {
      rows.push({ ...base, id: key, kind: "system", text: "" });
      continue;
    }
    rows.push({ ...base, id: key + ":user", kind: "text", authorId: "user", text: turn.message });
    rows.push({ ...base, createdAt: turn.finished ?? at, id: key, kind: "text", sourceMessageId: key + ":user", requestModel: turn.model,
      text: turn.reply || (turn.status === "cancelled" ? "（已停止生成）" : ""),
      streaming: turn.status === "running" || turn.status === "queued", replyFailure: turn.status === "unknown" ? "unknown" :
        turn.status === "interrupted" || turn.status === "failed" ? "failed" : undefined });
  }
  rows.sort((a, b) => a.createdAt - b.createdAt);
  for (const [index, row] of rows.entries()) {
    const turn = row.hostItem?.turn;
    if (turn && row.authorId === "bifang" && turn.reply && rows[index - 1]?.id !== row.sourceMessageId) {
      row.replyContext = turn.message.trim().replace(/\s+/g, " ").slice(0, 64);
    }
  }
  return rows;
}
