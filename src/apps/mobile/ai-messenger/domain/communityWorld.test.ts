import assert from "node:assert/strict";
import test from "node:test";
import { inboxRows } from "./messenger.ts";
import { imDisplaced, mergeCommunitySnapshot } from "./communityInbox.ts";
import { createCleanState } from "./model.ts";
import {
  buildCommunityChatRows,
  buildCommunityChatTimeline,
  buildThreadReplyRows,
  canRevokeCommunityMessage,
  communityConversations,
  dmSpaceForUser,
  formatCommunityQuoteReply,
  lobbyMessages,
  mergeCommunityChatMessages,
  mergeCommunityIntoWorldSnapshot,
  parseCommunityEx,
  parseCommunityMessageSegments,
  parseCommunityQuote,
  pendingCommunityProposals,
  projectCommunityAgents,
  projectCommunityNotes,
  projectCommunityPlantStage,
  projectCommunityRadio,
  recentPeerLobbyQuotes,
  totalCommunityUnread,
  type CommunitySnapshot,
} from "./communityWorld.ts";
import type { WorldSnapshot } from "./world.ts";

function makeBaseWorld(): WorldSnapshot {
  return {
    agents: [
      {
        id: "bifang",
        agentId: "bifang",
        source: "agent",
        name: "毕方",
        role: "主助理",
        avatar: "bifang",
        room: "cabin",
        position: { x: 0.5, y: 0.6 },
        activity: "idle",
        availability: "available",
        statusLabel: "随时待命",
        focus: null,
        speech: null,
        progress: null,
        targetAgentId: null,
        deviceId: null,
        sessionId: null,
        updatedAt: 1000,
      },
    ],
    encounters: [],
    bifang: {
      color: "bifang",
      finish: "plush",
      mood: "idle",
      activity: "idle",
      modelReady: false,
      statusLabel: "基础陪伴模式",
    },
    workstation: {
      modelReady: false,
      radio: "quiet",
      cartridge: "board",
      onlineDevicesCount: 0,
      runningSessionsCount: 0,
      runningCount: 0,
      waitingCount: 0,
      draftCount: 0,
      pendingApprovalsCount: 0,
      artifactCount: 0,
      latestArtifactTitle: null,
    },
    environment: {
      activeRoom: "cabin",
      scenePreset: "cozy-cabin",
      timeOfDay: "afternoon",
      bedtime: false,
      roomTheme: "warm-wood",
      plantStage: 1,
      notes: [],
      dayOfMonth: 26,
      weekdayLabel: "周六",
    },
  };
}

function makeCommunity(overrides: Partial<CommunitySnapshot> = {}): CommunitySnapshot {
  return {
    baseUrl: "https://community.openbitfun.com",
    repo: "openBitFun/OpenBitFun",
    version: 10,
    fetchedAt: 2000,
    currentUserId: "gh-1",
    currentUserName: "wgq",
    developer: true,
    users: [
      { id: "gh-1", name: "wgq", role: "admin", online: true, connected: false, removed: false },
      { id: "gh-2", name: "linche", role: "developer", online: true, connected: true, removed: false },
      { id: "gh-3", name: "suqing", role: "member", online: true, connected: false, removed: false },
      { id: "gh-4", name: "offline-user", role: "member", online: false, connected: false, removed: false },
    ],
    issues: [
      { id: "i1", title: "修复闪退", number: 42, owner: "gh-1", assigneeId: "gh-1", votes: 2, myVoted: false, status: "open", milestoneId: "m1", mentions: 3 },
      { id: "i2", title: "高频建议", number: 43, owner: null, assigneeId: null, votes: 3, myVoted: false, status: "open", milestoneId: "m1", mentions: 1 },
    ],
    milestones: [
      { id: "m1", version: "v1.3", title: "3D 空间化", state: "in_progress", targetDate: "2027-01-15", issueCount: 10, closedCount: 9 },
    ],
    announcements: [],
    jobs: [],
    assistant: { connected: true, provider: "Codex", here: true },
    lobbyDigest: { enabled: true, lastRunAt: null, bugCount: 2, featureCount: 1, praiseCount: 4, summary: "" },
    digestItems: [],
    ...overrides,
  };
}

test("compact refresh keeps matching issue details until their revision or access changes", () => {
  const previous = makeCommunity({ digestItems: [{ kind: "bug", title: "反馈", mentions: 2 }] });
  const compact = makeCommunity({ issues: [], issuesDeferred: true });
  const same = mergeCommunitySnapshot(previous, compact);
  assert.equal(same.issuesDeferred, false);
  assert.deepEqual(same.issues, previous.issues);
  assert.deepEqual(same.digestItems, previous.digestItems);
  assert.equal(mergeCommunitySnapshot(previous, { ...compact, version: 11 }).issuesDeferred, true);
  for (const change of [{ currentUserId: "other" }, { developer: false }, { admin: true }, { baseUrl: "https://test.example" }]) {
    assert.deepEqual(mergeCommunitySnapshot(previous, { ...compact, ...change }).issues, []);
  }
  assert.equal(mergeCommunitySnapshot(null, compact).issuesDeferred, true);
  assert.deepEqual(mergeCommunitySnapshot(previous, { ...compact, issuesDeferred: false }).issues, []);
});

test("a displaced IM session is distinct from an invalid cursor or a transient HTTP error", () => {
  assert.equal(imDisplaced(new Error("community: im_kicked: 其他设备正在收发消息")), true);
  assert.equal(imDisplaced("invalid_cursor: 需要刷新会话记录"), false);
  assert.equal(imDisplaced("HTTP 409"), false);
});

test("null community leaves world snapshot untouched", () => {
  const base = makeBaseWorld();
  assert.equal(mergeCommunityIntoWorldSnapshot(base, null), base);
});

test("projects online peers, staff NPC, sticky notes, plant stage and radio", () => {
  const snap = makeCommunity();
  const agents = projectCommunityAgents(snap, 5000);
  assert.equal(agents.some(a => a.id === "community:gh-1"), false);
  assert.equal(agents.some(a => a.id === "community:gh-4"), false);
  assert.equal(agents.find(a => a.id === "community:gh-2")?.activity, "working");
  assert.equal(agents.find(a => a.id === "community:staff")?.name, "社区场务");

  const notes = projectCommunityNotes(snap);
  assert.deepEqual(notes.map(n => n.color), ["amber", "coral"]);
  assert.equal(projectCommunityPlantStage(snap), 3);
  assert.equal(projectCommunityRadio(snap), "online");
});

test("pending community job elevates radio to waiting and Bifang mood to awaiting", () => {
  const base = makeBaseWorld();
  const snap = makeCommunity({
    jobs: [{ id: "j1", space: "i1", state: "approval", permission: true, reason: "等待授权" }],
  });
  assert.equal(projectCommunityRadio(snap), "waiting");
  const merged = mergeCommunityIntoWorldSnapshot(base, snap, 5000);
  assert.equal(merged.bifang.mood, "awaiting");
  assert.equal(merged.workstation.radio, "waiting");
  assert.equal(merged.environment.plantStage, 3);
  assert.ok(merged.agents.some(a => a.activity === "awaiting_approval"));
});

test("computes unread counts across lobby and dm spaces only", () => {
  assert.equal(
    totalCommunityUnread([
      { space: "lobby", newest: 12, read: 9, time: 1 },
      { space: "dm:gh-2", newest: 5, read: 2, time: 2 },
      { space: "dm:gh-3", newest: 4, read: 6, time: 3 },
      { space: "issue-99", newest: 10, read: 0, time: 4 },
    ]),
    6,
  );
  assert.equal(dmSpaceForUser("gh-2"), "dm:gh-2");
});

test("extracts latest non-expired peer lobby quotes with collapsed whitespace", () => {
  const now = Date.parse("2026-12-26T06:00:00.000Z");
  const quotes = recentPeerLobbyQuotes(
    [
      { id: "m1", space: "lobby", seq: 1, senderId: "gh-2", time: "2026-12-26T05:50:00.000Z", text: "旧消息" },
      { id: "m2", space: "lobby", seq: 2, senderId: "gh-2", time: "2026-12-26T05:58:00.000Z", text: "  新消息\n\t来啦  " },
      { id: "m3", space: "lobby", seq: 3, senderId: "gh-3", time: "2026-12-26T05:00:00.000Z", text: "已过期" },
      { id: "m4", space: "dm:gh-4", seq: 1, senderId: "gh-4", time: "2026-12-26T05:59:00.000Z", text: "私信不冒泡" },
      { id: "m5", space: "lobby", seq: 4, senderId: "gh-5", time: "2026-12-26T05:59:00.000Z", text: "   " },
    ],
    now,
    15 * 60 * 1000,
  );
  assert.deepEqual(quotes, {
    "gh-2": { text: "新消息 来啦", time: "2026-12-26T05:58:00.000Z" },
  });
});

test("lists pending community proposals only from issues that have one", () => {
  const snap = makeCommunity({
    issues: [
      { id: "i1", title: "无提案", number: 1, owner: null, assigneeId: null, votes: 0, myVoted: false, status: "open", milestoneId: null, mentions: 0 },
      { id: "i2", title: "有提案", number: 2, owner: "gh-2", assigneeId: "gh-2", votes: 1, myVoted: false, status: "open", milestoneId: null, mentions: 2, proposal: { id: "p1", title: "采用方案 A", author: "gh-2", checks: ["单测通过"] } },
    ],
  });
  const pending = pendingCommunityProposals(snap);
  assert.equal(pending.length, 1);
  assert.equal(pending[0]?.issue.id, "i2");
  assert.equal(pending[0]?.proposal.title, "采用方案 A");
  assert.equal(pendingCommunityProposals(null).length, 0);
});

test("merges incremental chat messages, deduplicates seq, and replaces optimistic placeholders", () => {
  const existing = [
    { id: "m1", space: "lobby", seq: 1, senderId: "gh-2", time: "2026-12-26T06:00:00.000Z", text: "你好" },
    { id: "optimistic:c1", space: "lobby", seq: 1.5, senderId: "gh-1", time: "2026-12-26T06:00:05.000Z", text: "马上来" },
  ];
  const incoming = [
    { id: "m1", space: "lobby", seq: 1, senderId: "gh-2", time: "2026-12-26T06:00:00.000Z", text: "你好" },
    { id: "m2", space: "lobby", seq: 2, senderId: "gh-1", time: "2026-12-26T06:00:06.000Z", text: "马上来" },
    { id: "m3", space: "lobby", seq: 3, senderId: "gh-3", time: "2026-12-26T06:00:08.000Z", text: "欢迎" },
  ];
  const merged = mergeCommunityChatMessages(existing, incoming);
  assert.deepEqual(merged.map(m => m.id), ["m1", "m2", "m3"]);
  assert.equal(merged.some(m => m.id.startsWith("optimistic:")), false);
});

test("parses and formats community quote replies cleanly", () => {
  assert.deepEqual(parseCommunityQuote("> @GCWing 你好\n收到啦"), {
    quote: "@GCWing 你好",
    body: "收到啦",
  });
  assert.deepEqual(parseCommunityQuote("> 只有引用"), {
    quote: null,
    body: "> 只有引用",
  });
  assert.equal(
    formatCommunityQuoteReply("GCWing", "  今天   修完了\nbug ", "赞"),
    "> @GCWing 今天 修完了 bug\n赞",
  );
});

test("groups consecutive messages and inserts 5-minute time dividers", () => {
  const rows = buildCommunityChatRows(
    [
      { id: "1", space: "lobby", seq: 1, senderId: "gh-2", time: "2026-12-26T02:48:00.000Z", text: "第一条" },
      { id: "2", space: "lobby", seq: 2, senderId: "gh-2", time: "2026-12-26T02:49:00.000Z", text: "第二条" },
      { id: "3", space: "lobby", seq: 3, senderId: "gh-3", time: "2026-12-26T02:49:30.000Z", text: "换人了" },
      { id: "4", space: "lobby", seq: 4, senderId: "gh-3", time: "2026-12-26T02:56:00.000Z", text: "隔了很久" },
    ],
    Date.parse("2026-12-26T08:00:00.000Z"),
  );
  assert.equal(rows[0]!.showTimeDivider, true);
  assert.equal(rows[0]!.groupStart, true);
  assert.equal(rows[0]!.groupEnd, false);
  assert.equal(rows[1]!.showTimeDivider, false);
  assert.equal(rows[1]!.groupStart, false);
  assert.equal(rows[1]!.groupEnd, true);
  assert.equal(rows[2]!.showTimeDivider, false);
  assert.equal(rows[2]!.groupStart, true);
  assert.equal(rows[2]!.groupEnd, true);
  assert.equal(rows[3]!.showTimeDivider, true);
  assert.equal(rows[3]!.groupStart, true);
  assert.equal(rows[3]!.groupEnd, true);
});

test("folds emoji reactions and thread/both replies matching OpenBitFun-Community", () => {
  const rootId = "im-1-0123456789abcdef01234567";
  const reply1Id = "im-2-0123456789abcdef01234567";
  const reply2Id = "im-3-0123456789abcdef01234567";
  const react1Id = "im-4-0123456789abcdef01234567";
  const react2Id = "im-5-0123456789abcdef01234567";

  const messages = [
    { id: rootId, space: "lobby", seq: 1, senderId: "gh-2", time: "2026-12-26T06:00:00.000Z", text: "主消息" },
    { id: reply1Id, space: "lobby", seq: 2, senderId: "gh-3", time: "2026-12-26T06:01:00.000Z", text: "线程内回复", ex: `obf:1:thread:${rootId}` },
    { id: reply2Id, space: "lobby", seq: 3, senderId: "gh-1", time: "2026-12-26T06:02:00.000Z", text: "同时发大厅", ex: `obf:1:both:${rootId}` },
    { id: react1Id, space: "lobby", seq: 4, senderId: "gh-1", time: "2026-12-26T06:02:10.000Z", text: "👍", ex: `obf:1:emoji:${rootId}` },
    { id: react2Id, space: "lobby", seq: 5, senderId: "gh-3", time: "2026-12-26T06:02:15.000Z", text: "👍", ex: `obf:1:emoji:${rootId}` },
  ];

  assert.deepEqual(parseCommunityEx(`obf:1:emoji:${rootId}`), { kind: "emoji", targetId: rootId });
  const tl = buildCommunityChatTimeline(messages, "gh-1");
  assert.deepEqual(tl.topLevel.map(e => e.message.id), [rootId, reply2Id]);
  assert.equal(tl.topLevel[0]!.replies.length, 2);
  assert.deepEqual(tl.topLevel[0]!.reactions, [
    { symbol: "👍", count: 2, userIds: ["gh-1", "gh-3"], myMessageId: react1Id },
  ]);
  assert.equal(tl.topLevel[1]!.threadBacklink?.rootId, rootId);
  assert.equal(tl.topLevel[1]!.threadBacklink?.senderId, "gh-2");

  const threadRows = buildThreadReplyRows(tl.topLevel[0]!.replies, Date.parse("2026-12-26T08:00:00.000Z"), tl.reactionsById);
  assert.equal(threadRows.length, 2);
  assert.equal(threadRows[0]!.message.id, reply1Id);
});

test("parses chat file image/file attachments and external links cleanly", () => {
  const fid1 = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  const fid2 = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
  const base = "https://community.openbitfun.com";
  const text = `看截图\n${base}/api/chat-files/${fid1}?name=shot.png\n${base}/api/chat-files/${fid2}?name=spec.pdf\n参考 https://example.com/docs`;
  const parsed = parseCommunityMessageSegments(text, base);
  assert.equal(parsed.caption, "看截图\n参考 https://example.com/docs");
  assert.equal(parsed.images.length, 1);
  assert.equal(parsed.images[0]!.fileId, fid1);
  assert.equal(parsed.images[0]!.name, "shot.png");
  assert.equal(parsed.files.length, 1);
  assert.equal(parsed.files[0]!.fileId, fid2);
  assert.equal(parsed.links.length, 1);
  assert.equal(parsed.links[0]!.href, "https://example.com/docs");
});

test("enforces 2-minute recall window and skips emoji/agent in lobby quotes", () => {
  const baseMs = Date.parse("2026-12-26T06:00:00.000Z");
  const msg = { id: "im-1-0123456789abcdef01234567", senderId: "gh-1", time: "2026-12-26T06:00:00.000Z" };
  assert.equal(canRevokeCommunityMessage(msg, "gh-1", baseMs + 60_000, 120_000), true);
  assert.equal(canRevokeCommunityMessage(msg, "gh-1", baseMs + 125_000, 120_000), false);
  assert.equal(canRevokeCommunityMessage(msg, "gh-2", baseMs + 10_000, 120_000), false);

  const quotes = recentPeerLobbyQuotes(
    [
      { id: "m1", space: "lobby", seq: 1, senderId: "gh-2", time: "2026-12-26T05:58:00.000Z", text: "正常发言" },
      { id: "m2", space: "lobby", seq: 2, senderId: "gh-2", time: "2026-12-26T05:59:00.000Z", text: "👍", ex: "obf:1:emoji:im-1-0123456789abcdef01234567" },
      { id: "m3", space: "lobby", seq: 3, senderId: "gh-2", time: "2026-12-26T05:59:30.000Z", text: "助理总结", kind: "agent" },
    ],
    baseMs,
    15 * 60 * 1000,
  );
  assert.deepEqual(quotes, {
    "gh-2": { text: "正常发言", time: "2026-12-26T05:58:00.000Z" },
  });
});

test("IM pins the lobby, keeps read DMs, and never exposes a stale excerpt or a removed member", () => {
  const snapshot = makeCommunity();
  snapshot.users.push({ ...snapshot.users[1]!, id: "removed", removed: true });
  const message = { id: "m", space: "dm:gh-2", senderId: "gh-2", seq: 2,
    time: "2026-12-28T10:00:00Z", text: "> quoted\n新的消息" };
  const items = communityConversations(snapshot, [
    { space: "dm:gh-2", newest: 2, read: 2, time: 99 },
    { space: "dm:gh-3", newest: 5, read: 3, time: 95 },
    { space: "dm:removed", newest: 1, read: 0, time: 100 },
    { space: "i1", newest: 1, read: 0, time: 500 },
  ], {
    "dm:gh-2": [message],
    "dm:gh-3": [{ ...message, senderId: "gh-3", space: "dm:gh-3" }],
  });
  assert.deepEqual(items.map(i => i.space), ["lobby", "dm:gh-3", "dm:gh-2", "dm:gh-4"]);
  assert.equal(items[1]!.unread, 2);
  assert.equal(items[1]!.preview, "");
  assert.equal(items[2]!.preview, "新的消息");
  assert.equal(items[3]!.contactOnly, true);
  assert.equal(items[2]!.contactOnly, false);
});

test("lobby excerpts include separately sequenced assistant replies without masking newer IM messages", () => {
  const human = { id: "im-42", space: "lobby", senderId: "gh-2", seq: 42,
    time: "2026-12-28T10:00:00Z", text: "**原样保留**" };
  const reply = { ...human, id: "bot-1", kind: "agent", senderId: "bot", seq: 1,
    time: "2026-12-28T10:00:01Z", text: "### 提醒\n- **周五** 去灯塔\n- 带上 `相机`" };
  const snap = makeCommunity({ lobbyAgentMessages: [reply] });
  const index = { space: "lobby", newest: 42, read: 41, time: Date.parse(human.time) };
  const rows = communityConversations(snap, [index], { lobby: [human] });
  assert.equal(rows[0].preview, "社区助理 · 提醒 周五 去灯塔 带上 相机");
  assert.equal(rows[0].time, Date.parse(reply.time));
  assert.equal(rows[0].unread, 1);
  assert.equal(communityConversations(snap, [{ ...index, newest: 43, time: Date.parse(reply.time) + 1 }],
    { lobby: [human] })[0].preview, "");
  assert.deepEqual(lobbyMessages([reply, human], [{ ...reply, text: "older" }]), [human, reply]);
  assert.equal(communityConversations(makeCommunity(), [index], { lobby: [human] })[0].preview, "linche · **原样保留**");
});

test("a full poll keeps outstanding text and an identical server echo settles only one tap", () => {
  const first = { id: "optimistic:a", space: "lobby", seq: 7.5, senderId: "me",
    time: "2026-12-26T06:00:05.000Z", text: "hello", delivery: "sending" as const };
  const next = { ...first, id: "optimistic:b", delivery: "queued" as const };
  const old = { ...first, id: "im-7", seq: 7, delivery: undefined };
  const poll = mergeCommunityChatMessages([first, next], [old], 100, true);
  assert.deepEqual(poll.map(m => m.id), ["im-7", first.id, next.id]);
  const echo = { ...old, id: "im-8", seq: 8 };
  const result = mergeCommunityChatMessages(poll, [echo]);
  assert.deepEqual(result.map(m => m.id), ["im-7", "im-8", next.id]);
  const sent = result.map(m => m.id === next.id ? { ...m, delivery: "sent" as const } : m);
  const full = mergeCommunityChatMessages(sent, [old, echo], 100, true);
  assert.deepEqual(full.map(m => m.id), ["im-7", "im-8", next.id]);
  const both = mergeCommunityChatMessages(full, [{ ...echo, id: "im-9", seq: 9 }]);
  assert.deepEqual(both.map(m => m.id), ["im-7", "im-8", "im-9"]);
});

test("a reply, a different space and an earlier message cannot consume local sends", () => {
  const first = { id: "optimistic:a", space: "lobby", seq: 1.5, senderId: "me",
    time: "2026-12-26T06:00:05.000Z", text: "hello", delivery: "sending" as const };
  const second = { ...first, id: "optimistic:b" };
  const echo = { ...first, id: "im-2", seq: 2, delivery: undefined };
  for (const other of [{ ...echo, space: "dm:friend" }, { ...echo, ex: "obf:1:thread:im-1" }, { ...echo, seq: 1 }]) {
    assert.equal(mergeCommunityChatMessages([first, second], [other]).length, 3);
  }
  assert.deepEqual(mergeCommunityChatMessages([first, second], [echo]).map(m => m.id), ["im-2", second.id]);
});

test("message home works locally, keeps Bifang pinned and separates Relay and island addresses", () => {
  const state = createCleanState();
  const inbox = { preview: "留言", time: 42, unread: 0 };
  const local = inboxRows(state, { primary: "明天的安排" }, null, [], {}, inbox);
  assert.deepEqual(local.map(r => r.name), ["毕方", "通知与信箱"]);
  assert.equal(local[0].preview, "[草稿] 明天的安排");
  const restoring = inboxRows(state, {}, null, [], {}, inbox, undefined, "正在同步社区消息…");
  assert.deepEqual(restoring.map(r => r.id), ["primary", "lobby", "inbox"]);
  assert.equal(restoring[1].preview, "正在同步社区消息…");
  state.conversations.push({ ...state.conversations[0], id: "dm:gh-2", kind: "direct",
    title: "站内联系人", messageIds: ["last"] });
  state.messages.push({ id: "last", conversationId: "dm:gh-2", kind: "text",
    text: "已经收到", createdAt: 99, authorId: "user" });
  const index = [{ space: "dm:gh-2", time: 10, newest: 5, read: 3 }];
  const rows = inboxRows(state, {}, makeCommunity(), index, {}, inbox);
  assert.deepEqual(rows.slice(0, 5).map(r => r.name), ["毕方", "社区大厅", "linche", "站内联系人", "通知与信箱"]);
  assert.equal(rows[2].unread, 2);
  assert.equal(rows[3].preview, "已经收到");
  assert.deepEqual(rows.filter(r => r.id === "dm:gh-2").map(r => r.source), ["community", "direct"]);
  assert.equal(index[0].read, 3);
});
