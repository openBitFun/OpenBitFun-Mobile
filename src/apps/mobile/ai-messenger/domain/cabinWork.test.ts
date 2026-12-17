import assert from "node:assert/strict";
import test from "node:test";
import { defaultWardrobe } from "./appearance.ts";
import { cabinWork, shelfArtifacts } from "./cabinWork.ts";
import { createCleanState, reduce } from "./model.ts";
import { createDefaultWorldState, projectWorldSnapshot } from "./world.ts";

function withDraft() {
  return reduce(createCleanState(), {
    type: "save_task_draft", id: "local", conversationId: "primary",
    title: "访谈记录", objective: "整理访谈记录", now: 100,
  });
}

test("the table separates local drafts from real work, hidden and finished tasks", () => {
  const state = withDraft();
  const task = state.tasks[0];
  state.tasks.push(
    { ...task, id: "hidden", archivedAt: 180 },
    { ...task, id: "done", status: "completed" },
    { ...task, id: "cancel", status: "cancelled" },
    { ...task, id: "mobile", status: "running" },
    { ...task, id: "blocked", status: "needs_input" },
  );
  const work = cabinWork(state, 200);
  assert.deepEqual(work.drafts.map(i => i.key), ["local"]);
  assert.deepEqual(work.running.map(i => i.destination), [{ kind: "task", id: "mobile" }]);
  assert.deepEqual(work.waiting.map(i => i.key), ["blocked"]);
  const snap = projectWorldSnapshot({ state, world: createDefaultWorldState(200), now: 200,
    wardrobe: defaultWardrobe, activeTurn: false, modelReady: true });
  assert.equal(snap.bifang.mood, "awaiting");
  assert.equal(snap.workstation.pendingApprovalsCount, 0);
  assert.equal(snap.workstation.draftCount, 1);
  assert.equal(snap.workstation.runningCount, 1);
  assert.equal(snap.workstation.waitingCount, 1);
});

test("one linked session appears once and follows the actionable approval until expiry", () => {
  const state = withDraft();
  state.tasks[0].status = "running";
  state.remoteSessions.push({
    id: "remote", linkedTaskId: "local", status: "running", title: "同步", deviceId: "mac",
    workspaceName: "docs", headline: "正在同步", recentSteps: [], updatedLabel: "刚刚",
  });
  state.approvals.push({ id: "approval", taskId: "local", requesterAgentId: "bifang",
    target: "connected", operation: "write", purpose: "保存文档", resource: "docs",
    status: "pending", createdAt: 110, expiresAt: 300 });
  const pending = cabinWork(state, 200);
  assert.deepEqual(pending.waiting.map(i => i.destination), [{ kind: "task", id: "local" }]);
  assert.equal(pending.running.length, 0);
  const resumed = cabinWork(state, 300);
  assert.equal(resumed.waiting.length, 0);
  assert.deepEqual(resumed.running.map(i => i.destination), [{ kind: "session", id: "remote" }]);
  state.remoteSessions[0].status = "awaiting_approval";
  assert.deepEqual(cabinWork(state, 400).waiting.map(i => i.key), ["remote"]);
});

test("a live chat turn only appears under waiting while its approval is actionable", () => {
  const state = createCleanState();
  const base = { authorId: "bifang", conversationId: "primary", createdAt: 100, text: "正在整理" };
  state.messages.push({ ...base, id: "reply", kind: "text", streaming: true, turnId: "turn" },
    { ...base, id: "ask", kind: "live_approval", liveApproval: {
      approvalId: "a", turnId: "turn", toolName: "calendar_create_event", purpose: "约评审",
      resource: "日历", operation: "write", argumentsPreview: "", expiresAt: 300, status: "pending",
    } });
  assert.equal(cabinWork(state, 200).running.length, 0);
  assert.deepEqual(cabinWork(state, 200).waiting.map(i => i.destination), [{ kind: "chat", id: "primary" }]);
  assert.deepEqual(cabinWork(state, 300).running.map(i => i.key), ["reply"]);
});

test("the shelf shows the latest delivery first without reordering storage", () => {
  const state = createCleanState();
  const first = { id: "v1", title: "访谈", body: "", revision: 1, taskId: "t", conversationId: "primary", createdAt: 1 };
  state.artifacts.push(first, { ...first, id: "v2", revision: 2, createdAt: 2 });
  assert.deepEqual(shelfArtifacts(state).map(a => a.id), ["v2", "v1"]);
  assert.equal(state.artifacts[0].id, "v1");
});
