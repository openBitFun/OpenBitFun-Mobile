import test from "node:test";
import assert from "node:assert/strict";
import {
  communityEvent, defaultPreferences, deliveryFor, MessageCursor, readPosted, readPreferences,
  resolvePress, systemContent,
} from "./messageNotifications.ts";
import { messagesWithAgents } from "./communityWorld.ts";
import { recentDmUpdates } from "./communityInbox.ts";
import { createCleanState, reduce } from "./model.ts";

const dm = { source: "community", space: "dm:friend", kind: "dm" } as const;
const row = {
  id: "im-2", senderId: "friend", space: dm.space, seq: 2,
  time: "2026-12-26T10:00:00Z", text: "晚点见",
};
const item = { space: dm.space, newest: 2, read: 0, time: Date.parse(row.time) };

test("first live history is silent, including full revalidation and earlier unread pages", () => {
  const cursor = new MessageCursor();
  cursor.observeIndex([item]);
  assert.deepEqual(cursor.receive(dm.space, 2, [row], 0), []);
  const next = { ...row, id: "im-3", seq: 3 };
  cursor.observeIndex([{ ...item, newest: 3 }]);
  assert.deepEqual(cursor.receive(dm.space, 3, [row, next], 0), [next]);
  assert.deepEqual(cursor.receive(dm.space, 2, [row], 0), []);
  assert.deepEqual(cursor.receive(dm.space, 3, [next], 0), []);
  assert.deepEqual(cursor.receive(dm.space, 4, [{ ...row, seq: 4 }], 4), []);
});

test("a late index, initially empty conversation and previously unknown peers are handled", () => {
  const cursor = new MessageCursor();
  assert.deepEqual(cursor.receive(dm.space, 2, [row], 0), []);
  assert.deepEqual(cursor.receive("lobby", 0, [], 0), []);
  cursor.observeIndex([item]);
  assert.equal(cursor.receive("lobby", 1, [{ ...row, space: "lobby", seq: 1 }], 0).length, 1);
  assert.equal(cursor.receive("dm:other", 1, [{ ...row, space: "dm:other", seq: 1 }], 0).length, 1);
  assert.deepEqual(cursor.receive("dm:other", 2, [row], 0), []);
});

test("new activity beyond the three most recent previews is not lost or replayed", () => {
  const cursor = new MessageCursor();
  const users = Array.from({ length: 8 }, (_, i) => ({
    id: String(i), name: "同学", role: "member", online: false, connected: false, removed: false,
  }));
  const items = users.map(({ id }, i) => ({ ...item, space: "dm:" + id, time: i }));
  cursor.observeIndex(items);
  const changed = () => recentDmUpdates(items, {}, users, "me", i => cursor.changed(i));
  assert.deepEqual(changed(), ["dm:7", "dm:6", "dm:5"]);
  items[0]!.newest++;
  cursor.observeIndex(items);
  assert.ok(changed().includes("dm:0"));
  cursor.receive("dm:0", 3, [], 0);
  assert.ok(!changed().includes("dm:0"));
});

test("assistant feed suppresses history, repeated snapshots and older backfills", () => {
  const cursor = new MessageCursor();
  const assistant = { ...row, id: "bot-1", space: "lobby", kind: "agent", seq: 1.5 };
  const reply = { ...assistant, id: "bot-2", time: "2026-12-26T10:01:00Z" };
  assert.deepEqual(cursor.receiveAgents([assistant]), []);
  assert.deepEqual(cursor.receiveAgents([assistant, reply]), [reply]);
  assert.equal(communityEvent(reply, "me", "")?.kind, "assistant");
  assert.deepEqual(cursor.receiveAgents([{ ...assistant, id: "older" }, reply]), []);
});

test("private assistant replies are visible only in their original DM", () => {
  const agent = { ...row, id: "private", kind: "agent", seq: 0 };
  const directory = { currentUserId: "me", currentUserName: "我", baseUrl: "https://example.test",
    users: [], dmAgentMessages: [agent] };
  assert.deepEqual(messagesWithAgents([], directory, "lobby"), []);
  assert.deepEqual(messagesWithAgents([], directory, "dm:someone"), []);
  assert.deepEqual(messagesWithAgents([], directory, dm.space), [agent]);
});

test("classify inbound messages, ignore self, optimistic echoes, reactions and unrelated lobby posts", () => {
  const classify = (patch: Partial<typeof row> & { ex?: string }) => communityEvent({ ...row, ...patch }, "me", "小屿")?.kind;
  assert.equal(classify({}), "dm");
  assert.equal(classify({ space: "lobby", text: "早上好 @小屿！" }), "mention");
  assert.equal(classify({ space: "lobby" }), undefined);
  assert.equal(classify({ senderId: "me" }), undefined);
  assert.equal(classify({ id: "optimistic:local-5" }), undefined);
  assert.equal(classify({ ex: "obf:1:emoji:im-1-000000000000000000000000", text: "👍" }), undefined);
  assert.equal(classify({ text: "[助理请示] 确认吗" }), "relay_approval");
  assert.equal(classify({ ex: "bf:1:relay" }), "relay");
  assert.equal(classify({ ex: "bf:1:mail" }), "mail");
  assert.equal(classify({ ex: "bf:1:guestbook:tea" }), "guestbook");
});

test("system notifications require explicit opt-in and permission, foreground honors the visible chat", () => {
  const enabled = { ...defaultPreferences, system: true };
  assert.equal(deliveryFor(defaultPreferences, dm, true, null, false), "banner");
  assert.equal(deliveryFor(enabled, dm, true, dm, true), "none");
  assert.equal(deliveryFor(enabled, dm, true, { ...dm, source: "direct" }, true), "banner");
  assert.equal(deliveryFor(defaultPreferences, dm, false, null, true), "none");
  assert.equal(deliveryFor(enabled, dm, false, null, false), "none");
  assert.equal(deliveryFor(enabled, dm, false, dm, true), "system");
  for (const active of [true, false]) {
    assert.equal(deliveryFor({ ...enabled, quiet: true }, dm, active, null, true), "none");
    assert.equal(deliveryFor({ ...enabled, messages: false }, dm, active, null, true), "none");
    assert.equal(deliveryFor({ ...enabled, assistants: false }, { ...dm, kind: "relay" }, active, null, true), "none");
    assert.equal(deliveryFor({ ...enabled, mentions: false }, { ...dm, kind: "mention" }, active, null, true), "none");
  }
});

test("malformed settings default to private, preview never exposes content when disabled", () => {
  assert.deepEqual(readPreferences("!"), defaultPreferences);
  assert.deepEqual(readPreferences('{"preview":1,"system":"true","quiet":true}'), { ...defaultPreferences, quiet: true });
  assert.deepEqual(systemContent("名字", "内容", false), { title: "毕方", body: "你收到了一条新消息" });
  assert.deepEqual(systemContent("名字", "一行\n两行", true), { title: "名字", body: "一行 两行" });
});

test("cold-start press can only route issued IDs for this account and service", () => {
  const recorded = { ...dm, id: "bf-im-one", account: "site/user" };
  const rows = readPosted(JSON.stringify([null, {}, { ...recorded, id: "github:1" }, recorded]));
  const accounts = { community: "site/user", direct: "local" };
  assert.equal(rows.length, 1);
  assert.equal(resolvePress(rows, "bf-im-one", accounts)?.space, dm.space);
  assert.equal(resolvePress(rows, "github:1", accounts), undefined);
  assert.equal(resolvePress(rows, "bf-im-forged", accounts), undefined);
  assert.equal(resolvePress(rows, "bf-im-one", { ...accounts, community: "other/user" }), undefined);
  assert.equal(resolvePress(rows, "bf-im-one", { ...accounts, community: "" }), undefined);
  assert.deepEqual(readPosted("bad"), []);
});

test("only a completed assistant response increments the thread unread badge, exactly once", () => {
  const start = reduce(createCleanState(), {
    type: "stream_start", turnId: "turn", messageId: "reply", conversationId: "primary", now: 20,
  });
  const finish = { type: "stream_finish", messageId: "reply", status: "completed", text: "晚点见" } as const;
  assert.equal(reduce(start, { ...finish, status: "failed" }).conversations[0]?.unreadCount, 0);
  const done = reduce(start, finish);
  assert.equal(done.conversations[0]?.unreadCount, 1);
  assert.equal(reduce(done, finish), done);
  assert.equal(reduce(done, { type: "mark_read", conversationId: "primary" }).conversations[0]?.unreadCount, 0);
});
