import test from "node:test";
import assert from "node:assert/strict";
import { recentDmUpdates, restoreInbox, type CachedInbox } from "./communityInbox.ts";
import { communityConversations, totalCommunityUnread, type CommunityStatus } from "./communityWorld.ts";

const status: CommunityStatus = {
  connected: true, baseUrl: "https://community.example", currentUserId: null, currentUserName: null,
  developer: false, pendingAuth: false,
};
const row = { id: "im-2", senderId: "friend", space: "dm:friend", seq: 2,
  time: "2026-12-26T10:00:00Z", text: "晚点见" };
const cache: CachedInbox = {
  currentUserId: "me", currentUserName: "小屿", names: { me: "小屿", friend: "木棉" },
  avatarVersions: { friend: "photo1" }, avatars: { photo1: "data:image/png;base64,AAAA" },
  messages: { "dm:friend": [row] },
  index: [{ space: "dm:friend", newest: 2, read: 1, time: Date.parse(row.time) }],
  lobbyAgentMessages: [{ ...row, id: "assistant-1", space: "lobby", senderId: "bot", kind: "agent", text: "### 消息摘要" }],
};

test("cached names, lobby and private previews render without granting live presence or write permissions", () => {
  const saved = restoreInbox(status, cache)!;
  const rows = communityConversations(saved.directory, saved.index, saved.messages);
  assert.deepEqual(rows.map(r => r.name), ["社区大厅", "木棉"]);
  assert.equal(rows[0].preview, "社区助理 · 消息摘要");
  assert.equal(rows[1].preview, "晚点见");
  assert.equal(rows[1].peer?.online, false);
  assert.equal(saved.avatars[rows[1].peer!.avatarVersion!], cache.avatars!.photo1);
  const emoji = communityConversations(saved.directory, saved.index, { "dm:friend": [{ ...row, text: "👋" }] });
  assert.equal(emoji[1].preview, "[表情]");
  assert.equal("developer" in saved.directory, false);
  assert.equal(totalCommunityUnread(saved.index), 1);
  assert.equal(saved.index[0].read, 1);
  assert.equal(restoreInbox(status, null), null);
  assert.equal(restoreInbox({ ...status, connected: false }, cache), null);
  assert.equal(restoreInbox({ ...status, currentUserId: "other" }, cache), null);
});

test("DM refresh is bounded, skips self and removed accounts, and polls only changed history after startup", () => {
  const peer = restoreInbox(status, cache)!.directory.users[1];
  const users = ["a", "b", "c", "d", "removed", "me"].map(id => ({ ...peer, id, removed: id === "removed" }));
  const items = users.map(({ id }, i) => ({ space: "dm:" + id, time: i + 1, newest: 7, read: 0 }));
  assert.deepEqual(recentDmUpdates(items, {}, users, "me"), ["dm:d", "dm:c", "dm:b"]);
  assert.deepEqual(recentDmUpdates(items, { "dm:c": 7, "dm:b": 7, "dm:d": 8 }, users, "me"), ["dm:d"]);
  assert.equal(totalCommunityUnread(items), 42);
});
