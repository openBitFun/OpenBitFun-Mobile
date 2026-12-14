import assert from "node:assert/strict";
import test from "node:test";
import { createCleanState, latestMessages, reduce } from "./model.ts";
import { computerIssue, taskContext, taskRequest } from "./task-draft.ts";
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

test("discussion carries the original goal without changing the selected computer or redirecting a missing topic", () => {
  const base = reduce({ ...createCleanState(), devices: [device] }, { ...save, deviceId: device.id });
  const state = reduce(base, { type: "add_instruction", authorId: "user", id: "extra", taskId: save.id, text: "先列风险", now: 105 });
  const task = state.tasks[0];
  assert.equal(computerIssue(state, device.id, "ready"), undefined);
  assert.equal(computerIssue(state, device.id, "ready", true), "正在保存访问设置");
  assert.equal(taskContext(state, task, "failed"), "工作电脑 · 连接状态待确认");
  for (const update of [{ online: false }, { compatible: false }, { awarenessEnabled: false }, { presenceUnknown: true }]) {
    const changed = { ...state, devices: [{ ...device, ...update }, { ...device, id: "other" }] };
    assert.equal(taskRequest(changed, task), undefined);
    assert.equal(taskRequest(changed, task, true), "项目\n核对进展\n先列风险");
  }
  assert.equal(taskRequest(state, { ...task, conversationId: "gone" }, true), undefined);
  assert.equal(taskRequest({ ...state, conversations: [{ ...state.conversations[0], kind: "direct" }] }, task, true), undefined);
  assert.equal(taskRequest(state, { ...task, status: "running" }, true), undefined);
  assert.equal(task.deviceId, device.id);
  assert.match(taskRequest(state, task)!, /仅使用电脑「工作电脑」/);
});
