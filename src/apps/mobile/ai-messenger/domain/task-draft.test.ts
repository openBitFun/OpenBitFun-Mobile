import assert from "node:assert/strict";
import test from "node:test";
import { createCleanState, latestMessages, reduce } from "./model.ts";
import { taskRequest } from "./task-draft.ts";
import { liveArchive } from "./personal-storage.ts";
import { defaultWardrobe } from "./appearance.ts";

const save = { type: "save_task_draft", id: "local", conversationId: "primary", title: "项目", objective: "核对进展", now: 100 } as const;
const device = { id: "desk", name: "工作电脑", online: true, platform: "macOS" as const, summary: "" };

test("an explicit task draft reopens with additions and never starts a run or grants permission", async () => {
  let state = reduce(createCleanState(), save);
  assert.equal(reduce(state, save), state);
  state = reduce(state, { type: "add_instruction", authorId: "user", id: "extra", taskId: save.id, text: "先列风险", now: 105 });
  state = reduce(state, { type: "archive_task_draft", taskId: save.id, archived: true, now: 110 });
  let raw: string | null = null;
  const disk = { async getItem() { return raw; }, async setItem(_key: string, value: string) { raw = value; } };
  const archive = liveArchive(disk, () => {});
  await archive.load();
  await archive.save(state, defaultWardrobe);
  const restored = (await liveArchive(disk, () => {}).load())!.state;
  assert.equal(restored.tasks[0].archivedAt, 110);
  assert.equal(restored.tasks[0].status, "draft");
  assert.equal(taskRequest(restored, restored.tasks[0]), "项目\n核对进展\n先列风险");
  assert.deepEqual(latestMessages(restored, "primary").map(m => m.kind), ["task"]);
  assert.deepEqual([restored.runs, restored.approvals, restored.artifacts, restored.activities], [[], [], [], []]);
});

test("device selection cannot silently follow another computer or a direct thread", () => {
  const state = { ...createCleanState(), devices: [device] };
  const action = { ...save, deviceId: device.id };
  const draft = reduce(state, action).tasks[0];
  assert.match(taskRequest(state, draft)!, /工作电脑/);
  for (const devices of [[], [{ ...device, id: "other" }], [{ ...device, online: false }],
    [{ ...device, awarenessEnabled: false }], [{ ...device, presenceUnknown: true }]]) {
    const changed = { ...state, devices };
    assert.equal(reduce(changed, action), changed);
    assert.equal(taskRequest(changed, draft), undefined);
  }
  const direct = { ...state, conversations: [{ ...state.conversations[0], kind: "direct" as const }] };
  assert.equal(reduce(direct, action), direct);
  assert.equal(taskRequest(direct, draft), undefined);
});

test("saving a proposal preserves its source and can only link it once", () => {
  const base = reduce(createCleanState(), { type: "create_topic", id: "topic", title: "专题", now: 1 });
  const state = reduce(base, { ...save, type: "propose_task", suggestedTarget: "mobile", id: "p" });
  const action = { ...save, proposalId: "p" };
  assert.equal(reduce(state, { ...action, conversationId: "topic" }), state);
  const saved = reduce(state, action);
  assert.equal(saved.proposals[0].taskId, save.id);
  assert.equal(saved.messages.length, 1);
  assert.equal(reduce(saved, { ...action, id: "another" }), saved);
});
