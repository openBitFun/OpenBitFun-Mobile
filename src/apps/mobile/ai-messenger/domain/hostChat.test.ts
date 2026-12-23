import test from "node:test";
import assert from "node:assert/strict";
import { chatRows, mergeTimeline, type TimelineItem } from "./hostChat.ts";

test("polls and older pages reconcile by key without reverting a completed reply", () => {
  const running: TimelineItem = { key: "turn:a", at: 100, turn: {
    id: "a", created: 100, message: "hello", status: "running", model: "demo"
  } };
  const complete: TimelineItem = { ...running, turn: { ...running.turn!, status: "completed", reply: "hi" } };
  const card: TimelineItem = { key: "job:19", at: 95, job: {
    id: "19", title: "change", kind: "pr", updated: 95, revision: "1", target: "demo/app #19", url: "", status: "ready"
  } };
  const updated: TimelineItem = { ...card, at: 105, job: { ...card.job!, updated: 105, revision: "2", status: "draft" } };
  const first = mergeTimeline([running, card], [complete, updated]);
  const rows = chatRows(mergeTimeline(first, [card, running]));
  assert.deepEqual(rows.map(row => row.id), ["turn:a:user", "turn:a", "job:19"]);
  assert.equal(rows[1].text, "hi");
  assert.equal(rows[1].streaming, false);
  assert.equal(rows[2].hostItem?.job?.status, "draft");
});

test("concurrent answers appear in completion order and never regress to queued", () => {
  const turn = (id: string, at: number, finished: number): TimelineItem => ({
    key: id, at, turn: { id, created: at, finished, model: "model", message: id, status: "completed", reply: "done" }
  });
  const first = turn("a", 1, 10);
  const second = turn("b", 2, 3);
  const pending: TimelineItem = { ...first, turn: { ...first.turn!, status: "queued" } };
  const items = mergeTimeline([first, second], [pending]);
  assert.deepEqual(chatRows(items).map(row => row.id), ["a:user", "b:user", "b", "a"]);
  assert.equal(chatRows(items)[3].replyContext, "a");
  assert.equal(chatRows(items)[2].replyContext, undefined);
  assert.equal(items[0].turn?.status, "completed");
  assert.equal(mergeTimeline([{ ...first, turn: { ...first.turn!, status: "running" } }], [pending])[0].turn?.status, "running");
});
