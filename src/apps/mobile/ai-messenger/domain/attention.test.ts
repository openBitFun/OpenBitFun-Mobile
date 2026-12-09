import test from "node:test";
import assert from "node:assert/strict";
import { companionPresence } from "./attention.ts";
import { createDemoState } from "../fixtures/demo.ts";
import { initialState, reduce } from "./model.ts";

const now = 500_000;

test("the private header points to the user's actionable approval, then reflects the running job", () => {
  const state = createDemoState(now);
  const primary = state.conversations.find(c => c.kind === "primary")!;
  const waiting = companionPresence(state, primary, now);
  assert.equal(waiting.mood, "awaiting");
  assert.equal(waiting.decision?.taskId, "task-mac-fix");
  assert.match(waiting.decision!.label, /截图回归/);
  assert.equal(companionPresence(state, primary, waiting.decision!.expiresAt).decision, undefined);

  const approved = reduce(state, { type: "approve", approvalId: "approval-mac-1", runId: "run-authorized", now });
  assert.equal(companionPresence(approved, primary, now).mood, "running");
  assert.equal(companionPresence(approved, primary, now).decision, undefined);
  const offline = reduce(state, { type: "set_device_online", deviceId: "macbook-pro", online: false, now });
  assert.equal(companionPresence(offline, primary, now).decision, undefined);
});

test("ambient online sessions do not light the companion and private tasks stay out of unrelated conversations", () => {
  const base = initialState();
  assert.equal(companionPresence(base, base.conversations[0], now).mood, "idle");
  const state = createDemoState(now);
  const topic = state.conversations.find(c => c.id === "topic-harmony")!;
  assert.equal(companionPresence(state, topic, now).mood, "idle");
  assert.equal(companionPresence(state, { ...topic, kind: "direct" }, now).mood, "idle");
});
