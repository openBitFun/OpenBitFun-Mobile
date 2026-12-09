import test from "node:test";
import assert from "node:assert/strict";
import { companionPresence } from "./attention.ts";
import { createDemoState } from "../fixtures/demo.ts";
import { attentionCount, initialState, reduce } from "./model.ts";

const now = 500_000;

test("fresh demo opens calm until the user delegates, then surfaces actionable approval and running state", () => {
  const fresh = createDemoState(now);
  const primary = fresh.conversations.find(c => c.kind === "primary")!;
  assert.equal(companionPresence(fresh, primary, now).mood, "idle");
  assert.equal(companionPresence(fresh, primary, now).decision, undefined);
  assert.equal(attentionCount(fresh), 0);

  const state = reduce(fresh, {
    type: "accept_proposal", proposalId: "proposal-mac-fix",
    taskId: "task-mac-fix", runId: "run-mac-unused", approvalId: "approval-mac-1", now
  });
  assert.equal(attentionCount(state), 1);
  const waiting = companionPresence(state, primary, now);
  assert.equal(waiting.mood, "awaiting");
  assert.equal(waiting.decision?.taskId, "task-mac-fix");
  assert.match(waiting.decision!.label, /截图回归/);
  assert.equal(companionPresence(state, primary, waiting.decision!.expiresAt).decision, undefined);

  const approved = reduce(state, { type: "approve", approvalId: "approval-mac-1", runId: "run-authorized", now });
  assert.equal(companionPresence(approved, primary, now).mood, "running");
  assert.equal(companionPresence(approved, primary, now).decision, undefined);
  const offline = reduce(approved, { type: "set_device_online", deviceId: "macbook-pro", online: false, now });
  assert.equal(companionPresence(offline, primary, now).decision, undefined);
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
  assert.equal(companionPresence(state, { ...topic, kind: "direct" }, now).mood, "idle");
});
