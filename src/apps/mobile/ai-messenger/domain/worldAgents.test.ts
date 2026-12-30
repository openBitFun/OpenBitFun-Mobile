import assert from "node:assert/strict";
import test from "node:test";
import { createCleanState } from "./model.ts";
import {
  MAX_VISIBLE_WORLD_AGENTS,
  projectWorldAgentEncounterViews,
  projectWorldAgentEncounters,
  projectWorldAgents,
  selectActiveWorldRoster,
  selectVisibleWorldAgents,
  worldAgentActivityFor,
  worldAgentEncounterLabel,
  worldAgentPriority,
} from "./worldAgents.ts";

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

test("maps provider identities for the native character silhouettes", () => {
  const state = createCleanState();
  state.agents.push(
    { id: "deepseek", name: "小鲸鲸", role: "研究代理", description: "", capabilities: [], availability: "available" },
    { id: "gpt", name: "GPT 龙娘", role: "构建代理", description: "", capabilities: [], availability: "busy" },
    { id: "claude", name: "Claude 大小姐", role: "审阅代理", description: "", capabilities: [], availability: "available" },
    { id: "gemini", name: "Gemini 星娘", role: "探索代理", description: "", capabilities: [], availability: "available" },
  );
  const npcs = projectWorldAgents(state, now);
  assert.equal(npcs.find(item => item.id === "deepseek")?.character, "deepseek");
  assert.equal(npcs.find(item => item.id === "gpt")?.character, "gpt");
  assert.equal(npcs.find(item => item.id === "claude")?.character, "claude");
  assert.equal(npcs.find(item => item.id === "gemini")?.character, "gemini");
});

test("keeps a busy Agent visibly working while task evidence is catching up", () => {
  const state = createCleanState();
  state.agents.push({ id: "busy-only", name: "小羽", role: "执行 Agent", description: "", capabilities: [], availability: "busy" });
  assert.equal(worldAgentActivityFor(state, "busy-only", now), "working");
  assert.equal(projectWorldAgents(state, now).find(item => item.id === "busy-only")?.activity, "working");
});

test("maps a recent user message to the Agent's talking state", () => {
  const state = createCleanState();
  state.messages.push({
    id: "user-primary-message",
    conversationId: "primary",
    authorId: "user",
    text: "请看一下今天的进展",
    createdAt: now - 200,
    kind: "text",
  });
  const primary = projectWorldAgents(state, now).find(item => item.id === "bifang");
  assert.equal(primary?.activity, "talking");
  assert.equal(primary?.speech, "请看一下今天的进展");

  state.agents.push({ id: "worker", name: "小羽", role: "执行 Agent", description: "", capabilities: [], availability: "available" });
  state.conversations.push({ id: "worker-direct", title: "小羽", kind: "direct", participantIds: ["user", "worker"], messageIds: [], unreadCount: 0, revision: 0 });
  state.messages.push({ id: "user-worker-message", conversationId: "worker-direct", authorId: "user", text: "帮我确认构建结果", createdAt: now - 100, kind: "text" });
  const worker = projectWorldAgents(state, now).find(item => item.id === "worker");
  assert.equal(worker?.activity, "talking");
  assert.equal(worker?.speech, "帮我确认构建结果");
});

test("shows a run waiting for approval even when the approval record is delayed", () => {
  const state = createCleanState();
  state.agents.push({ id: "worker", name: "小羽", role: "执行 Agent", description: "", capabilities: [], availability: "busy" });
  state.tasks.push({
    id: "approval-lag", conversationId: "primary", title: "等待授权", objective: "", ownerAgentId: "worker",
    requestedTarget: "connected", effectiveTarget: "connected", status: "queued", runIds: ["approval-run"], currentRunId: "approval-run",
    instructionIds: [], createdAt: now - 500, updatedAt: now - 100,
  });
  state.runs.push({ id: "approval-run", taskId: "approval-lag", attempt: 1, target: "connected", status: "waiting_approval", startedAt: now - 100 });
  assert.equal(projectWorldAgents(state, now).find(item => item.id === "worker")?.activity, "awaiting_approval");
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

test("projects a conversation encounter and ignores user replies and reply-chain duplicates", () => {
  const state = createCleanState();
  state.agents.push({ id: "worker", name: "小羽", role: "执行 Agent", description: "", capabilities: [], availability: "busy" });
  state.conversations.push({
    id: "team", title: "协作", kind: "direct", participantIds: ["bifang", "worker"],
    messageIds: [], unreadCount: 0, revision: 0,
  });
  state.messages.push({
    id: "agent-message", conversationId: "team", authorId: "worker", text: "构建已经完成，交给毕方验收。",
    createdAt: now - 500, kind: "text",
  });
  state.messages.push({
    id: "agent-reply", conversationId: "team", authorId: "bifang", text: "收到。",
    createdAt: now - 200, replyToId: "agent-message", kind: "text",
  });
  state.messages.push({
    id: "user-message", conversationId: "team", authorId: "user", text: "好的",
    createdAt: now - 100, kind: "text",
  });

  const encounters = projectWorldAgentEncounters(state, now);
  assert.equal(encounters.length, 1);
  assert.equal(encounters[0]?.kind, "conversation");
  assert.equal(encounters[0]?.fromAgentId, "worker");
  assert.equal(encounters[0]?.toAgentId, "bifang");
  assert.equal(encounters[0]?.room, projectWorldAgents(state, now).find(item => item.id === "worker")?.room);
  assert.equal(worldAgentEncounterLabel(encounters[0]!), "Agent 交流 · 构建已经完成，交给毕方验收。");
});

test("projects a primary Agent reply as a user-facing encounter", () => {
  const state = createCleanState();
  state.messages.push({
    id: "primary-reply",
    conversationId: "primary",
    authorId: "bifang",
    text: "我已经把今天的工作整理好了。",
    createdAt: now - 300,
    kind: "text",
  });
  const encounter = projectWorldAgentEncounters(state, now).find(item => item.id === "conversation:primary-reply");
  assert.equal(encounter?.kind, "conversation");
  assert.equal(encounter?.fromAgentId, "bifang");
  assert.equal(encounter?.toAgentId, null);
  assert.equal(encounter?.room, "cabin");
});

test("encounter views resolve both NPC endpoints and retain approval without a target", () => {
  const state = createCleanState();
  state.agents.push({ id: "worker", name: "小羽", role: "执行 Agent", description: "", capabilities: [], availability: "busy" });
  state.proposals.push({
    id: "proposal-view", conversationId: "primary", proposerAgentId: "bifang", ownerAgentId: "worker",
    title: "运行回归测试", objective: "", suggestedTarget: "mobile", status: "pending", createdAt: now - 50,
  });
  state.approvals.push({
    id: "approval-view", taskId: "task-view", requesterAgentId: "bifang", target: "connected", resource: "MacBook",
    operation: "execute", purpose: "测试", status: "pending", createdAt: now - 40, expiresAt: now + 1000,
  });

  const views = projectWorldAgentEncounterViews(state, now);
  const delegation = views.find(view => view.encounter.kind === "delegation");
  const approval = views.find(view => view.encounter.kind === "approval");
  assert.equal(delegation?.from?.id, "bifang");
  assert.equal(delegation?.to?.id, "worker");
  assert.equal(approval?.from?.id, "bifang");
  assert.equal(approval?.to, null);
});

test("expired and stale encounters are omitted from the projection", () => {
  const state = createCleanState();
  state.proposals.push({
    id: "old-proposal", conversationId: "primary", proposerAgentId: "bifang", ownerAgentId: "missing",
    title: "过期派发", objective: "", suggestedTarget: "mobile", status: "pending", createdAt: now - 16 * 60 * 1000,
  });
  state.approvals.push({
    id: "expired-approval", taskId: "task-old", requesterAgentId: "bifang", target: "connected", resource: "MacBook",
    operation: "write", purpose: "过期", status: "pending", createdAt: now - 1000, expiresAt: now - 1,
  });
  state.tasks.push({
    id: "old-task", conversationId: "primary", title: "过期交付", objective: "", ownerAgentId: "bifang",
    requestedTarget: "mobile", effectiveTarget: "mobile", status: "completed", runIds: [], instructionIds: [],
    createdAt: now - 16 * 60 * 1000, updatedAt: now - 16 * 60 * 1000,
  });
  assert.deepEqual(projectWorldAgentEncounters(state, now), []);
});

test("projects paused tasks and bedtime idle agents as sleeping", () => {
  const state = createCleanState();
  state.agents.push(
    { id: "paused-worker", name: "小星", role: "分析", description: "", capabilities: [], availability: "available" },
    { id: "night-idle", name: "小月", role: "陪伴", description: "", capabilities: [], availability: "available" },
    { id: "night-busy", name: "小阳", role: "执行", description: "", capabilities: [], availability: "busy" },
  );
  state.tasks.push({
    id: "paused-task", conversationId: "primary", title: "暂停的任务", objective: "", ownerAgentId: "paused-worker",
    requestedTarget: "mobile", effectiveTarget: "mobile", status: "paused", runIds: [], instructionIds: [],
    createdAt: now - 5000, updatedAt: now - 1000,
  });
  const day = projectWorldAgents(state, now);
  assert.equal(day.find(item => item.id === "paused-worker")?.activity, "sleeping");
  assert.equal(day.find(item => item.id === "night-idle")?.activity, "idle");

  const night = projectWorldAgents(state, now, { bedtime: true });
  assert.equal(night.find(item => item.id === "night-idle")?.activity, "sleeping");
  assert.equal(night.find(item => item.id === "night-busy")?.activity, "working");
});

test("selectVisibleWorldAgents caps at 6 including primary and prioritizes urgent states", () => {
  const state = createCleanState();
  const base = projectWorldAgents(state, now)[0]!;
  const make = (id: string, activity: typeof base.activity, updatedAt: number) => ({
    ...base,
    id,
    agentId: id,
    avatar: id === "bifang" ? ("bifang" as const) : ("plush" as const),
    activity,
    updatedAt,
  });
  const agents = [
    make("bifang", "idle", 1),
    make("off-1", "offline", 10),
    make("sleep-1", "sleeping", 9),
    make("idle-1", "idle", 8),
    make("work-1", "working", 7),
    make("done-1", "celebrating", 6),
    make("fail-1", "failed", 5),
    make("ask-1", "awaiting_approval", 4),
  ];
  assert.ok(worldAgentPriority("awaiting_approval") > worldAgentPriority("failed"));
  assert.ok(worldAgentPriority("failed") > worldAgentPriority("working"));
  const { visible, overflowCount } = selectVisibleWorldAgents(agents, MAX_VISIBLE_WORLD_AGENTS);
  assert.equal(visible.length, 6);
  assert.equal(overflowCount, 2);
  assert.deepEqual(
    visible.map(item => item.id),
    ["bifang", "ask-1", "fail-1", "work-1", "done-1", "idle-1"],
  );
});

test("maps OpenBitFun remote sessions to illustrated chibis, states and encounters", () => {
  const state = createCleanState();
  state.remoteSessions.push(
    {
      id: "sess-codex",
      deviceId: "mac",
      workspaceName: "OpenBitFun-Mobile",
      title: "检查单元测试",
      status: "running",
      headline: "正在运行",
      recentSteps: [],
      updatedLabel: "刚刚",
      agentType: "acp:codex",
      parentSessionId: "sess-parent",
      relationshipKind: "btw",
      updatedAt: now - 10_000,
    },
    {
      id: "sess-gemini",
      deviceId: "mac",
      workspaceName: "OpenBitFun-Mobile",
      title: "新会话",
      status: "idle",
      headline: "空闲中",
      recentSteps: [],
      updatedLabel: "刚刚",
      agentType: "acp:antigravity",
      updatedAt: now - 20_000,
    },
    {
      id: "sess-claude",
      deviceId: "mac",
      workspaceName: "OpenBitFun-Mobile",
      title: "代码审阅",
      status: "awaiting_approval",
      headline: "等待确认 run_tests",
      recentSteps: [],
      updatedLabel: "刚刚",
      modelName: "claude-sonnet-4",
      updatedAt: now - 5_000,
    },
    {
      id: "sess-ds",
      deviceId: "mac",
      workspaceName: "OpenBitFun-Mobile",
      title: "Recovered Session",
      status: "failed",
      headline: "最近一轮执行异常",
      recentSteps: [],
      updatedLabel: "刚刚",
      modelName: "deepseek-r1",
      updatedAt: now - 3_000,
    },
    {
      id: "sess-claw-recent",
      deviceId: "mac",
      workspaceName: "OpenBitFun-Mobile",
      title: "整理架构图",
      status: "completed",
      headline: "已完成",
      recentSteps: [],
      updatedLabel: "1 分钟前",
      agentType: "Claw",
      updatedAt: now - 60_000,
    },
    {
      id: "sess-std-stale",
      deviceId: "mac",
      workspaceName: "OpenBitFun-Mobile",
      title: "昨天的会话",
      status: "completed",
      headline: "已完成",
      recentSteps: [],
      updatedLabel: "昨天",
      agentType: "Standard",
      updatedAt: now - 2 * 60 * 60 * 1000,
    },
  );

  const npcs = projectWorldAgents(state, now);
  const byId = new Map(npcs.map(item => [item.id, item]));
  assert.equal(byId.get("session:sess-codex")?.character, "gpt");
  assert.equal(byId.get("session:sess-codex")?.activity, "working");
  assert.equal(byId.get("session:sess-codex")?.targetAgentId, "session:sess-parent");
  assert.equal(byId.get("session:sess-gemini")?.character, "gemini");
  assert.equal(byId.get("session:sess-gemini")?.activity, "idle");
  assert.equal(byId.get("session:sess-claude")?.character, "claude");
  assert.equal(byId.get("session:sess-claude")?.activity, "awaiting_approval");
  assert.equal(byId.get("session:sess-ds")?.character, "deepseek");
  assert.equal(byId.get("session:sess-ds")?.activity, "failed");
  assert.notEqual(byId.get("session:sess-claw-recent")?.character, "generic");
  assert.equal(byId.get("session:sess-claw-recent")?.activity, "celebrating");
  assert.notEqual(byId.get("session:sess-std-stale")?.character, "generic");
  assert.equal(byId.get("session:sess-std-stale")?.activity, "idle");

  const night = projectWorldAgents(state, now, { bedtime: true });
  assert.equal(night.find(item => item.id === "session:sess-gemini")?.activity, "sleeping");
  assert.equal(night.find(item => item.id === "session:sess-std-stale")?.activity, "sleeping");
  assert.equal(night.find(item => item.id === "session:sess-codex")?.activity, "working");

  const encounters = projectWorldAgentEncounters(state, now);
  assert.ok(encounters.some(item => item.id === "session-delegation:sess-codex" && item.kind === "delegation" && item.fromAgentId === "session:sess-parent" && item.toAgentId === "session:sess-codex"));
  assert.ok(encounters.some(item => item.id === "session-approval:sess-claude" && item.kind === "approval" && item.fromAgentId === "session:sess-claude"));
  assert.ok(encounters.some(item => item.id === "session-delivery:sess-claw-recent" && item.kind === "delivery" && item.toAgentId === "bifang"));
  assert.ok(!encounters.some(item => item.id === "session-delivery:sess-std-stale"));
});

test("selectActiveWorldRoster shows 1 idle primary when quiet and N active plus orbiting subagents when busy", () => {
  const quiet = createCleanState();
  quiet.remoteSessions.push(
    { id: "idle-1", deviceId: "mac", workspaceName: "Repo", title: "空闲", status: "idle", headline: "", recentSteps: [], updatedLabel: "" },
    { id: "off-1", deviceId: "mac", workspaceName: "Repo", title: "离线", status: "offline", headline: "", recentSteps: [], updatedLabel: "" },
    { id: "old-1", deviceId: "mac", workspaceName: "Repo", title: "旧完成", status: "completed", headline: "", recentSteps: [], updatedLabel: "", updatedAt: now - 3 * 60 * 60 * 1000 },
  );
  const quietRoster = selectActiveWorldRoster(projectWorldAgents(quiet, now));
  assert.deepEqual(quietRoster.visible.map(a => a.id), ["bifang"]);
  assert.equal(quietRoster.overflowCount, 0);

  const busy = createCleanState();
  busy.remoteSessions.push(
    { id: "p-1", deviceId: "mac", workspaceName: "Repo", title: "主任务 1", status: "running", headline: "", recentSteps: [], updatedLabel: "", updatedAt: now - 1000 },
    { id: "p-2", deviceId: "mac", workspaceName: "Repo", title: "主任务 2", status: "awaiting_approval", headline: "", recentSteps: [], updatedLabel: "", updatedAt: now - 2000 },
    { id: "p-3", deviceId: "mac", workspaceName: "Repo", title: "主任务 3", status: "failed", headline: "", recentSteps: [], updatedLabel: "", updatedAt: now - 3000 },
    { id: "idle-2", deviceId: "mac", workspaceName: "Repo", title: "闲置会话", status: "idle", headline: "", recentSteps: [], updatedLabel: "" },
    { id: "sub-1", deviceId: "mac", workspaceName: "Repo", title: "子1", status: "running", headline: "", recentSteps: [], updatedLabel: "", parentSessionId: "p-1", updatedAt: now - 100 },
    { id: "sub-2", deviceId: "mac", workspaceName: "Repo", title: "子2", status: "running", headline: "", recentSteps: [], updatedLabel: "", parentSessionId: "p-1", updatedAt: now - 200 },
    { id: "sub-3", deviceId: "mac", workspaceName: "Repo", title: "子3", status: "running", headline: "", recentSteps: [], updatedLabel: "", parentSessionId: "p-1", updatedAt: now - 300 },
    { id: "sub-4", deviceId: "mac", workspaceName: "Repo", title: "子4超出", status: "running", headline: "", recentSteps: [], updatedLabel: "", parentSessionId: "p-1", updatedAt: now - 400 },
    { id: "sub-idle", deviceId: "mac", workspaceName: "Repo", title: "子空闲", status: "idle", headline: "", recentSteps: [], updatedLabel: "", parentSessionId: "p-1" },
  );
  const busyProjected = projectWorldAgents(busy, now);
  const sub1 = busyProjected.find(a => a.id === "session:sub-1");
  assert.equal(sub1?.isSubagent, true);
  assert.equal(sub1?.parentNpcId, "session:p-1");

  const busyRoster = selectActiveWorldRoster(busyProjected, { maxPrimary: 6, maxSubagentsPerParent: 3 });
  assert.deepEqual(
    busyRoster.visible.map(a => a.id),
    ["session:p-2", "session:p-3", "session:p-1", "session:sub-1", "session:sub-2", "session:sub-3"],
  );
  assert.equal(busyRoster.overflowCount, 0);
});

