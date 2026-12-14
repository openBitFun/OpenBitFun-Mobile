import test from "node:test";
import assert from "node:assert/strict";
import { approvalGoal, currentWork, companionPresence, pendingApprovals } from "./attention.ts";
import { createDemoState } from "../fixtures/demo.ts";
import { attentionCount, initialState, reduce } from "./model.ts";

const now = 500_000;

test("local task records stay calm while native live approvals create and expire attention", () => {
  const fresh = createDemoState(now);
  const primary = fresh.conversations.find(c => c.kind === "primary")!;
  assert.equal(companionPresence(fresh, primary, now).mood, "idle");
  assert.equal(attentionCount(fresh, now), 0);

  const state = reduce(fresh, {
    type: "accept_proposal", proposalId: "proposal-mac-fix",
    taskId: "task-mac-fix", runId: "run-mac-unused", approvalId: "approval-mac-1", now
  });
  assert.equal(attentionCount(state, now), 0);
  const waiting = companionPresence(state, primary, now);
  assert.equal(waiting.mood, "idle");

  const approved = reduce(state, { type: "approve", approvalId: "approval-mac-1", runId: "run-authorized", now });
  assert.equal(companionPresence(approved, primary, now).mood, "idle");
  const offline = reduce(approved, { type: "set_device_online", deviceId: "macbook-pro", online: false, now });
  assert.equal(attentionCount(offline, now), 0);

  const live = reduce(initialState(), {
    type: "live_approval_requested", conversationId: "primary", approvalId: "appr-live",
    turnId: "turn-live", toolName: "remote_send_session_input", resource: "工作电脑",
    operation: "write", purpose: "更新文件", argumentsPreview: "修复主题", expiresAt: now + 100,
    now,
  });
  assert.equal(attentionCount(live, now), 1);
  assert.equal(companionPresence(live, primary, now).mood, "awaiting");
  assert.equal(attentionCount(live, now + 100), 0);
  assert.equal(companionPresence(live, primary, now + 100).mood, "idle");
});

test("ambient online sessions do not light the companion and private tasks stay out of unrelated conversations", () => {
  const base = initialState();
  assert.equal(companionPresence(base, base.conversations[0], now).mood, "idle");
  const fresh = createDemoState(now);
  const state = reduce(fresh, {
    type: "accept_proposal", proposalId: "proposal-mac-fix",
    taskId: "task-mac-fix", runId: "run-mac-unused", approvalId: "approval-mac-1", now
  });
  const topic = state.conversations.find(c => c.id === "topic-harmony")!;
  assert.equal(companionPresence(state, topic, now).mood, "idle");
  assert.equal(companionPresence(state, state.conversations[0], now).mood, "idle");
  assert.equal(companionPresence(state, { ...topic, kind: "direct" }, now).mood, "idle");
});


test("the earliest deadline comes first and restored requests cannot be decided again", () => {
  let state = initialState();
  for (const delay of [300, 100, 200]) {
    state = reduce(state, {
      type: "live_approval_requested", conversationId: "primary", approvalId: String(delay),
      turnId: "turn-" + delay, toolName: "schedule_reminder", resource: "本机提醒",
      operation: "提醒", purpose: "提醒一次", argumentsPreview: "出发", expiresAt: now + delay, now,
    });
  }
  assert.deepEqual(pendingApprovals(state, now + 100).map(m => m.liveApproval.approvalId), ["200", "300"]);
  assert.equal(attentionCount(state, now + 100), 2);
  state = reduce(state, { type: "live_approval_resolved", approvalId: "200", status: "approved" });
  assert.equal(attentionCount(state, now + 100), 1);
  const restored = reduce(state, { type: "clear_stale_streaming" });
  assert.equal(attentionCount(restored, now), 0);
  assert.equal(restored.messages.find(m => m.liveApproval?.approvalId === "200")?.liveApproval?.status, "approved");
  assert.equal(restored.messages.find(m => m.liveApproval?.approvalId === "300")?.liveApproval?.status, "cancelled");
});

test("one live goal appears once and yields to the approval for its turn", () => {
  const base = initialState();
  const sent = reduce(base, { type: "send_message", conversationId: "primary", authorId: "user", text: "整理进展", now });
  const active = reduce(sent, { type: "stream_start", conversationId: "primary", turnId: "live",
    messageId: "reply", requestId: sent.messages.at(-1)!.id, now });
  assert.equal(currentWork(active, [])[0].goal, "整理进展");
  const waiting = reduce(active, { type: "live_approval_requested", conversationId: "primary", turnId: "live",
    approvalId: "choice", toolName: "remote_send_session_input", resource: "工作电脑",
    operation: "write", purpose: "整理进展", argumentsPreview: "确认", expiresAt: now + 100, now });
  assert.deepEqual(currentWork(waiting, pendingApprovals(waiting, now)), []);
  const finished = reduce(active, { type: "stream_finish", messageId: "reply", status: "completed", text: "完成" });
  assert.deepEqual(currentWork(finished, []), []);
});

test("approval context follows only the linked user request in the same conversation", () => {
  const sent = reduce(initialState(), { type: "send_message", conversationId: "primary", authorId: "user", text: "整理进展", now });
  const requestId = sent.messages.at(-1)!.id;
  const active = reduce(sent, { type: "stream_start", conversationId: "primary", turnId: "live", messageId: "reply", requestId, now });
  const newer = reduce(active, { type: "send_message", conversationId: "primary", authorId: "user", text: "其他事情", now });
  assert.equal(approvalGoal(newer, "primary", "live"), "整理进展");
  assert.equal(approvalGoal(newer, "other", "live"), undefined);
  assert.equal(approvalGoal(newer, "primary", "other"), undefined);
  const moved = newer.messages.map(m => m.id === requestId ? { ...m, conversationId: "other" } : m);
  assert.equal(approvalGoal({ ...newer, messages: moved }, "primary", "live"), undefined);
});
