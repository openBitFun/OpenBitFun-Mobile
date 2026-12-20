import assert from "node:assert/strict";
import test from "node:test";
import { createCleanState } from "./model.ts";
import { projectWorldAgentEncounters, projectWorldAgents, worldAgentActivityFor } from "./worldAgents.ts";

const now = new Date(2026, 11, 19, 10, 0).getTime();

test("projects running, awaiting, delegating and offline agent NPC states", () => {
  const state = createCleanState();
  state.agents.push({ id: "worker", name: "小羽", role: "执行 Agent", description: "", capabilities: [], availability: "busy" });
  state.agents.push({ id: "offline", name: "小墨", role: "观察 Agent", description: "", capabilities: [], availability: "offline" });
  state.tasks.push({
    id: "task-running", conversationId: "primary", title: "整理代码", objective: "", ownerAgentId: "worker",
    requestedTarget: "mobile", effectiveTarget: "mobile", status: "running", runIds: ["run"], currentRunId: "run",
    instructionIds: [], createdAt: now - 5000, updatedAt: now - 1000,
  });
  state.runs.push({ id: "run", taskId: "task-running", attempt: 1, target: "mobile", status: "running", startedAt: now - 1000 });
  state.proposals.push({
    id: "proposal", conversationId: "primary", proposerAgentId: "bifang", ownerAgentId: "worker", title: "请小羽检查测试",
    objective: "", suggestedTarget: "mobile", status: "pending", createdAt: now - 500,
  });
  state.approvals.push({ id: "approval", taskId: "task-awaiting", requesterAgentId: "bifang", target: "connected", resource: "Mac", operation: "write", purpose: "修复", status: "pending", createdAt: now - 100, expiresAt: now + 10000 });
  state.tasks.push({
    id: "task-awaiting", conversationId: "primary", title: "等待授权", objective: "", ownerAgentId: "bifang",
    requestedTarget: "connected", effectiveTarget: "connected", status: "needs_input", runIds: [], approvalId: "approval",
    instructionIds: [], createdAt: now - 100, updatedAt: now - 100,
  });

  const npcs = projectWorldAgents(state, now);
  assert.equal(npcs.find(item => item.id === "worker")?.activity, "working");
  assert.equal(npcs.find(item => item.id === "bifang")?.activity, "awaiting_approval");
  assert.equal(npcs.find(item => item.id === "bifang")?.targetAgentId, "worker");
  assert.equal(npcs.find(item => item.id === "offline")?.activity, "offline");
  assert.equal(worldAgentActivityFor(state, "worker", now), "working");
});

test("projects remote sessions as visible NPCs with device and session identity", () => {
  const state = createCleanState();
  state.remoteSessions.push({
    id: "session-1", deviceId: "mac", workspaceName: "OpenBitFun", title: "构建移动端", status: "running",
    headline: "正在编译", recentSteps: ["编译中"], updatedLabel: "刚刚",
  });
  const npc = projectWorldAgents(state, now).find(item => item.id === "session:session-1");
  assert.ok(npc);
  assert.equal(npc.source, "remote_session");
  assert.equal(npc.activity, "working");
  assert.equal(npc.deviceId, "mac");
  assert.equal(npc.sessionId, "session-1");
  assert.equal(npc.speech, "正在编译");
});

test("NPC anchors are deterministic and stay inside the normalized scene", () => {
  const state = createCleanState();
  const first = projectWorldAgents(state, now)[0]!;
  const second = projectWorldAgents(state, now)[0]!;
  assert.deepEqual(first.position, second.position);
  assert.ok(first.position.x > 0 && first.position.x < 1);
  assert.ok(first.position.y > 0 && first.position.y < 1);
});

test("projects social encounters for delegation, approval and delivery", () => {
  const state = createCleanState();
  state.agents.push({ id: "worker", name: "小羽", role: "执行 Agent", description: "", capabilities: [], availability: "busy" });
  state.proposals.push({ id: "p", conversationId: "primary", proposerAgentId: "bifang", ownerAgentId: "worker", title: "跑一遍回归测试", objective: "", suggestedTarget: "mobile", status: "pending", createdAt: now - 20 });
  state.approvals.push({ id: "a", taskId: "t", requesterAgentId: "bifang", target: "connected", resource: "MacBook", operation: "execute", purpose: "测试", status: "pending", createdAt: now - 10, expiresAt: now + 1000 });
  state.tasks.push({ id: "done", conversationId: "primary", title: "已完成构建", objective: "", ownerAgentId: "worker", requestedTarget: "mobile", effectiveTarget: "mobile", status: "completed", runIds: [], instructionIds: [], createdAt: now - 100, updatedAt: now - 10 });
  const encounters = projectWorldAgentEncounters(state, now);
  assert.deepEqual(encounters.map(item => item.kind).sort(), ["approval", "delegation", "delivery"].sort());
  assert.equal(encounters.find(item => item.kind === "delegation")?.toAgentId, "worker");
  assert.equal(encounters.find(item => item.kind === "approval")?.toAgentId, null);
});

