import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_COMMUNITY_URL, type CommunityChatMessage, type CommunitySnapshot } from "./communityWorld.ts";
import { appendIslandMention, islandChatRows, islandChatTitle, islandPeerActivity, ISLAND_SPEECH_MS, placeIslandMarkers } from "./islandChat.ts";
import { communityEvent, defaultPreferences } from "./messageNotifications.ts";
import { resolvePeerPresences } from "./worldPresence.ts";

const now = Date.parse("2026-12-26T08:00:00Z");
const user = { online: true, removed: false, connected: false, role: "member" };
const snapshot = {
  baseUrl: DEFAULT_COMMUNITY_URL, currentUserId: "me", currentUserName: "小屿",
  users: [{ ...user, id: "me", name: "小屿" }, { ...user, id: "peer", name: "木棉" },
    { ...user, id: "gone", name: "离开", removed: true }],
} as CommunitySnapshot;
const root: CommunityChatMessage = { id: "im-1-0123456789abcdef01234567", space: "lobby", seq: 1, senderId: "peer",
  time: new Date(now - 1000).toISOString(), text: "@小屿 去看晚霞吗？" };
const index = [{ space: "dm:peer", read: 1, newest: 3, time: now }, { space: "lobby", read: 0, newest: 3, time: now }];

test("island bubbles expire independently of unread @ and DM badges, and light the right phone", () => {
  const current = islandPeerActivity(snapshot, [root], index, defaultPreferences, now);
  assert.equal(current.speech.peer.text, root.text);
  assert.equal(resolvePeerPresences(snapshot, current.speech, now).peer.phoneRaised, true);
  assert.deepEqual(current.badges.peer, { unread: 2, mentioned: true });
  const expired = islandPeerActivity(snapshot, [root], index, defaultPreferences, now + ISLAND_SPEECH_MS);
  assert.equal(expired.speech.peer, undefined);
  assert.deepEqual(expired.badges.peer, current.badges.peer);
  const read = islandPeerActivity(snapshot, [root], index.map(i => ({ ...i, read: i.newest })), defaultPreferences, now);
  assert.equal(read.badges.peer, undefined);
  assert.equal(read.speech.peer.id, root.id);
  const silent = islandPeerActivity(snapshot, [root], index, { ...defaultPreferences, quiet: true }, now);
  assert.equal(silent.badges.peer, undefined);
  const mentions = islandPeerActivity(snapshot, [root], index, { ...defaultPreferences, messages: false }, now);
  assert.deepEqual(mentions.badges.peer, { unread: 0, mentioned: true });
});

test("no DMs, world mail, threads, agents, pending messages or missing players on a public marker", () => {
  const excluded: Partial<CommunityChatMessage>[] = [
    { space: "dm:peer" }, { ex: "bf:1:relay" }, { text: "[信箱纸条] @小屿 悄悄话" },
    { ex: "obf:1:thread:" + root.id }, { ex: "obf:1:emoji:" + root.id }, { ex: "unknown" },
    { delivery: "unconfirmed" }, { id: "optimistic:pending" }, { kind: "agent" }, { senderId: "me" },
    { senderId: "gone" }, { senderId: "missing" },
  ];
  const state = islandPeerActivity(snapshot, excluded.map(patch => ({ ...root, ...patch })), [index[1]], defaultPreferences, now);
  assert.deepEqual(Object.keys(state.speech), []);
  assert.deepEqual(Object.keys(state.badges), []);
  const both = { ...root, seq: 2, ex: "obf:1:both:" + root.id, text: "> @小屿 消息\n收到 https://example.com/private?q=123" };
  const shared = islandPeerActivity(snapshot, [both], [index[1]], defaultPreferences, now);
  assert.equal(shared.speech.peer.text, "收到 [链接]");
  assert.equal(shared.badges.peer, undefined);
  assert.equal(communityEvent(both, "me", "小屿"), null);
  const file = { ...root, text: "/api/chat-files/" + "a".repeat(32) + "?name=photo.jpg" };
  assert.equal(islandPeerActivity(snapshot, [file], [], defaultPreferences, now).speech.peer.text, "[图片]");
});

test("chat stays in one space, resolves thumbs and threads, and drops revoked targets", () => {
  const reaction = { ...root, senderId: "me", id: "like", seq: 2, ex: "obf:1:emoji:" + root.id, text: "👍" };
  const thread = { ...root, id: "thread", seq: 3, ex: "obf:1:thread:" + root.id };
  const dm = { ...root, id: "dm", space: "dm:peer" };
  const rows = islandChatRows([root, dm, reaction, thread], snapshot, "lobby");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].replyCount, 1);
  assert.equal(rows[0].myLike, reaction.id);
  assert.equal(rows[0].likes, 1);
  assert.equal(rows[0].canLike, true);
  assert.equal(islandChatRows([reaction, thread], snapshot, "lobby").length, 0);
  assert.equal(islandChatRows([root, dm], snapshot, "dm:peer")[0].id, "dm");
});

test("character actions accept only valid peers and preserve an existing draft", () => {
  assert.equal(islandChatTitle(snapshot, "dm:peer"), "私信 · 木棉");
  for (const other of ["dm:me", "dm:gone", "dm:missing", "issue:1"]) assert.equal(islandChatTitle(snapshot, other), null);
  assert.equal(appendIslandMention("一起去", "木棉"), "一起去 @木棉 ");
  assert.equal(appendIslandMention("一起去 @木棉 ", "木棉"), "一起去 @木棉 ");
});

test("crowded aerial markers leave the active speaker and each touch target clear", () => {
  const common = { x: 0.83, y: 0.52, speech: false, badge: false };
  const markers = [
    { ...common, id: "a" }, { ...common, id: "b" }, { ...common, id: "speaker", speech: true, badge: true },
    { ...common, id: "away", x: 1.2 },
  ];
  const layout = placeIslandMarkers(markers, 390, 840, 1);
  assert.equal(layout.away, undefined);
  assert.equal(layout.speaker.top, Math.round(0.52 * 840 - 70));
  const boxes = Object.values(layout);
  assert.equal(boxes.length, 3);
  for (const a of boxes) {
    assert.ok(a.left >= 8 && a.left + a.width <= 382 && a.top >= 56);
    for (const b of boxes) if (a !== b) {
      assert.ok(a.left >= b.left + b.width || b.left >= a.left + a.width ||
        a.top >= b.top + b.height || b.top >= a.top + a.height);
    }
  }
});
