import assert from "node:assert/strict";
import test from "node:test";
import {
  detectMentionForUser,
  encodeAssistantRelay,
  encodeWorldGuestbook,
  encodeWorldMail,
  parseWorldProtocolMessage,
} from "./worldProtocol.ts";

test("encodes and parses mailbox notes, guestbook entries, and assistant relays cleanly", () => {
  const mail = encodeWorldMail("明天见！");
  assert.equal(mail.ex, "bf:1:mail");
  assert.deepEqual(parseWorldProtocolMessage({ text: mail.text, ex: mail.ex }), {
    kind: "mail",
    body: "明天见！",
  });

  const gb = encodeWorldGuestbook("tea", "路过喝杯茶");
  assert.equal(gb.ex, "bf:1:guestbook:tea");
  assert.deepEqual(parseWorldProtocolMessage({ text: gb.text, ex: gb.ex }), {
    kind: "guestbook",
    stamp: "tea",
    body: "路过喝杯茶",
  });

  const relay = encodeAssistantRelay("帮我把 PR #12 看看");
  assert.deepEqual(parseWorldProtocolMessage({ text: relay.text, ex: relay.ex }), {
    kind: "relay",
    needsApproval: false,
    body: "帮我把 PR #12 看看",
  });

  const approval = encodeAssistantRelay("是否同意发布 v1.2？", true);
  assert.deepEqual(parseWorldProtocolMessage({ text: approval.text, ex: approval.ex }), {
    kind: "relay_approval",
    needsApproval: true,
    body: "是否同意发布 v1.2？",
  });
});

test("detects mentions and direct messages without hijacking normal lobby chat", () => {
  assert.equal(detectMentionForUser("hi @wgq 看看这个", "wgq", "u1"), true);
  assert.equal(detectMentionForUser("hi @other", "wgq", "u1"), false);
  assert.equal(detectMentionForUser("hi @wgq2 @u12 a@wgq.cn", "wgq", "u1"), false);
  assert.equal(detectMentionForUser("@小屿的助理", "小屿"), false);
  assert.equal(detectMentionForUser("@小屿儿，@小屿！", "小屿"), true);

  assert.deepEqual(
    parseWorldProtocolMessage({
      text: "快看 @wgq",
      space: "lobby",
      currentUserName: "wgq",
      currentUserId: "u1",
    }),
    { kind: "mention", body: "快看 @wgq" },
  );

  assert.deepEqual(
    parseWorldProtocolMessage({ text: "在吗", space: "dm:u2" }),
    { kind: "dm", body: "在吗" },
  );

  assert.equal(
    parseWorldProtocolMessage({ text: "普通大厅闲聊", space: "lobby", currentUserName: "wgq" }),
    null,
  );
});
