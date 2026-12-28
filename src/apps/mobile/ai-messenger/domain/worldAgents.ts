import type {
  Agent,
  Message,
  RemoteSession,
  State,
  Task,
  TaskProposal,
} from "./types.ts";

/** The state a character can visibly express in the diorama. */
export type WorldAgentActivity =
  | "idle"
  | "walking"
  | "talking"
  | "working"
  | "awaiting_approval"
  | "delegating"
  | "celebrating"
  | "failed"
  | "sleeping"
  | "offline";

export type WorldAgentRoom = "cabin" | "studio" | "garden";
export type WorldAgentSource = "agent" | "remote_session";
export type WorldAgentCharacter = "deepseek" | "gpt" | "claude" | "gemini" | "generic";

export interface WorldAgentNpc {
  id: string;
  /** The backing Agent id, when this NPC is a session projection. */
  agentId: string;
  source: WorldAgentSource;
  name: string;
  role: string;
  avatar: "bifang" | "plush";
  /** Stable provider identity used by the native wgpu silhouette renderer. */
  character?: WorldAgentCharacter;
  /** Optional 3D model series override ("plush" puffball skin vs "chibi" figurine). */
  modelSeries?: "plush" | "chibi";
  room: WorldAgentRoom;
  position: { x: number; y: number };
  activity: WorldAgentActivity;
  availability: Agent["availability"];
  statusLabel: string;
  focus: string | null;
  speech: string | null;
  progress: number | null;
  targetAgentId: string | null;
  preferredDeskSlot?: number;
  isSubagent?: boolean;
  parentNpcId?: string | null;
  deviceId: string | null;
  sessionId: string | null;
  updatedAt: number;
}

export type WorldAgentEncounterKind = "conversation" | "delegation" | "approval" | "delivery";

export interface WorldAgentEncounter {
  id: string;
  kind: WorldAgentEncounterKind;
  fromAgentId: string;
  toAgentId: string | null;
  text: string;
  room: WorldAgentRoom;
  startedAt: number;
  expiresAt: number;
}

/**
 * An encounter with the NPC records already resolved. Keeping the endpoints
 * on the projection makes renderers independent from the product State shape
 * and lets WebGL/native surfaces render a handoff without doing their own
 * agent lookup.
 */
export interface WorldAgentEncounterView {
  encounter: WorldAgentEncounter;
  from: WorldAgentNpc | null;
  to: WorldAgentNpc | null;
}

const RECENT_MESSAGE_MS = 90 * 1000;
const RECENT_COMPLETION_MS = 15 * 60 * 1000;
const ROOM_ANCHORS: Record<WorldAgentRoom, readonly { x: number; y: number }[]> = {
  cabin: [{ x: 0.50, y: 0.60 }, { x: 0.35, y: 0.66 }, { x: 0.66, y: 0.67 }],
  studio: [{ x: 0.45, y: 0.60 }, { x: 0.67, y: 0.62 }, { x: 0.30, y: 0.67 }],
  garden: [{ x: 0.50, y: 0.62 }, { x: 0.32, y: 0.67 }, { x: 0.70, y: 0.66 }],
};

type AgentSignals = {
  task: Task | undefined;
  run: State["runs"][number] | undefined;
  approval: State["approvals"][number] | undefined;
  proposal: TaskProposal | undefined;
  recentIncoming: Message | undefined;
  recentMessage: Message | undefined;
  recentCompleted: Task | undefined;
};

function hash(value: string): number {
  let result = 0;
  for (let index = 0; index < value.length; index++) result = (result * 31 + value.charCodeAt(index)) >>> 0;
  return result;
}

const ILLUSTRATED_CHIBIS: readonly WorldAgentCharacter[] = ["deepseek", "gpt", "claude", "gemini"];

function characterFor(id: string, name: string, role: string, extra = ""): WorldAgentCharacter {
  const key = `${id} ${name} ${role} ${extra}`.toLowerCase();
  if (/(deepseek|鲸|小鲸|\br1\b|\bv3\b)/.test(key)) return "deepseek";
  if (/(claude|anthropic|sonnet|opus|haiku|克劳德|大小姐)/.test(key)) return "claude";
  if (/(gemini|antigravity|google|双子|星娘)/.test(key)) return "gemini";
  if (/(chatgpt|openai|codex|\bgpt\b|\bo[134]\b|龙娘)/.test(key)) return "gpt";
  return "generic";
}

function sessionCharacterFor(session: RemoteSession): WorldAgentCharacter {
  const detected = characterFor(
    session.id,
    session.title,
    session.headline,
    `${session.agentType ?? ""} ${session.modelName ?? ""} ${session.workspaceName ?? ""}`,
  );
  if (detected !== "generic") return detected;
  return ILLUSTRATED_CHIBIS[hash(session.id) % ILLUSTRATED_CHIBIS.length]!;
}

function isRecentCompletion(updatedAt: number | undefined, now: number): boolean {
  return updatedAt === undefined || (now - updatedAt >= 0 && now - updatedAt <= RECENT_COMPLETION_MS);
}

function taskSignals(state: State, agentId: string, now: number): AgentSignals {
  const tasks = state.tasks
    .filter(task => task.ownerAgentId === agentId)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const task = tasks.find(item => ["running", "needs_input", "waiting_resource", "queued", "paused"].includes(item.status))
    ?? tasks[0];
  const run = task?.currentRunId ? state.runs.find(item => item.id === task.currentRunId) : undefined;
  const approval = task?.approvalId
    ? state.approvals.find(item => item.id === task.approvalId && item.status === "pending")
    : state.approvals.find(item => item.requesterAgentId === agentId && item.status === "pending");
  const proposal = state.proposals
    // The proposer is the NPC visibly dispatching a subagent. The owner
    // receives the task and should continue to read as working instead of
    // looking like it is dispatching itself.
    .filter(item => item.status === "pending" && item.proposerAgentId === agentId)
    .sort((a, b) => b.createdAt - a.createdAt)[0];
  const recentMessage = state.messages
    .filter(item => item.authorId === agentId && now - item.createdAt >= 0 && now - item.createdAt <= RECENT_MESSAGE_MS)
    .sort((a, b) => b.createdAt - a.createdAt)[0];
  const userConversationIds = new Set(
    state.conversations
      .filter(conversation => conversation.participantIds.includes(agentId) &&
        (conversation.participantIds.includes("user") ||
          (agentId === "bifang" && conversation.kind !== "direct")))
      .map(conversation => conversation.id),
  );
  const recentIncoming = state.messages
    .filter(item => item.authorId === "user" && userConversationIds.has(item.conversationId) && now - item.createdAt >= 0 && now - item.createdAt <= RECENT_MESSAGE_MS)
    .sort((a, b) => b.createdAt - a.createdAt)[0];
  const recentCompleted = tasks.find(item => item.status === "completed" && now - item.updatedAt >= 0 && now - item.updatedAt <= RECENT_COMPLETION_MS);
  return { task, run, approval, proposal, recentIncoming, recentMessage, recentCompleted };
}

function sessionSignals(state: State, session: RemoteSession): AgentSignals {
  const task = session.linkedTaskId ? state.tasks.find(item => item.id === session.linkedTaskId) : undefined;
  const run = task?.currentRunId ? state.runs.find(item => item.id === task.currentRunId) : undefined;
  const approval = task?.approvalId ? state.approvals.find(item => item.id === task.approvalId && item.status === "pending") : undefined;
  return { task, run, approval, proposal: undefined, recentIncoming: undefined, recentMessage: undefined, recentCompleted: undefined };
}

function activityFor(
  signals: AgentSignals,
  availability: Agent["availability"],
  remote?: RemoteSession,
  bedtime = false,
  now = Date.now(),
): WorldAgentActivity {
  if (availability === "offline" || remote?.status === "offline") return "offline";
  if (signals.approval || remote?.status === "awaiting_approval" || signals.task?.status === "needs_input" || signals.run?.status === "waiting_approval") return "awaiting_approval";
  if (signals.proposal) return "delegating";
  if (remote?.status === "failed" || signals.task?.status === "failed" || signals.task?.status === "cancelled" || signals.run?.status === "failed" || signals.run?.status === "cancelled" || signals.run?.status === "interrupted") return "failed";
  if (remote?.status === "running" || signals.run?.status === "running" || ["running", "queued", "waiting_resource"].includes(signals.task?.status ?? "")) return "working";
  if (signals.recentIncoming) return "talking";
  if (signals.recentMessage) return "talking";
  if (signals.recentCompleted || (remote?.status === "completed" && isRecentCompletion(remote.updatedAt, now))) return "celebrating";
  if (signals.task?.status === "paused" || signals.run?.status === "paused") return "sleeping";
  // A connected Agent can be busy before its task/run record reaches this
  // device. Preserve that presence instead of showing it as idle while the
  // product state is still catching up.
  if (availability === "busy") return "working";
  if (bedtime) return "sleeping";
  return "idle";
}

function statusLabel(activity: WorldAgentActivity): string {
  switch (activity) {
    case "working": return "正在工作";
    case "awaiting_approval": return "等你确认";
    case "delegating": return "正在派发子任务";
    case "talking": return "正在交流";
    case "celebrating": return "刚刚完成";
    case "failed": return "遇到问题";
    case "offline": return "暂时离线";
    case "sleeping": return "休息中";
    case "walking": return "正在移动";
    default: return "随时待命";
  }
}

function roomFor(agentId: string, activity: WorldAgentActivity, isPrimary: boolean): WorldAgentRoom {
  if (isPrimary || activity === "awaiting_approval" || activity === "delegating") return "cabin";
  if (activity === "working") return "studio";
  if (activity === "celebrating") return "garden";
  if (activity === "sleeping") {
    const rooms: readonly WorldAgentRoom[] = ["cabin", "garden", "studio"];
    return rooms[hash(agentId) % rooms.length]!;
  }
  return hash(agentId) % 2 === 0 ? "studio" : "garden";
}

function positionFor(id: string, room: WorldAgentRoom): { x: number; y: number } {
  const anchors = ROOM_ANCHORS[room];
  return anchors[hash(id) % anchors.length]!;
}

function focusFor(signals: AgentSignals, remote?: RemoteSession): string | null {
  return remote?.title ?? signals.task?.title ?? signals.proposal?.title ?? null;
}

function progressFor(signals: AgentSignals, remote?: RemoteSession): number | null {
  if (remote?.status === "completed" || signals.recentCompleted) return 1;
  if (remote?.status === "running" || signals.run?.status === "running") return 0.5;
  if (signals.task && signals.task.status === "completed") return 1;
  return null;
}

function npcForAgent(state: State, agent: Agent, now: number, index: number, bedtime = false): WorldAgentNpc {
  const signals = taskSignals(state, agent.id, now);
  const activity = activityFor(signals, agent.availability, undefined, bedtime, now);
  const room = roomFor(agent.id, activity, !!agent.isPrimary);
  const recent = [signals.recentMessage, signals.recentIncoming]
    .filter((message): message is Message => !!message)
    .sort((a, b) => b.createdAt - a.createdAt)[0]?.text.trim() ?? null;
  return {
    id: agent.id,
    agentId: agent.id,
    source: "agent",
    name: agent.name,
    role: agent.role,
    avatar: agent.isPrimary ? "bifang" : "plush",
    character: characterFor(agent.id, agent.name, agent.role),
    room,
    position: positionFor(agent.id, room),
    activity,
    availability: agent.availability,
    statusLabel: statusLabel(activity),
    focus: focusFor(signals),
    speech: recent ? recent.slice(0, 96) : activity === "awaiting_approval" ? "有一项操作需要你的确认" : null,
    progress: progressFor(signals),
    targetAgentId: signals.proposal?.ownerAgentId && signals.proposal.ownerAgentId !== agent.id ? signals.proposal.ownerAgentId : null,
    deviceId: signals.task?.deviceId ?? null,
    sessionId: signals.task?.sessionId ?? null,
    updatedAt: Math.max(signals.task?.updatedAt ?? 0, signals.recentMessage?.createdAt ?? 0, now - index),
  };
}

function npcForSession(state: State, session: RemoteSession, now: number, index: number, bedtime = false): WorldAgentNpc {
  const signals = sessionSignals(state, session);
  const availability: Agent["availability"] =
    session.status === "offline"
      ? "offline"
      : session.status === "running" || session.status === "awaiting_approval"
        ? "busy"
        : "available";
  const activity = activityFor(signals, availability, session, bedtime, now);
  const room = roomFor(`session:${session.id}`, activity, false);
  const agent = state.agents.find(item => item.id === state.tasks.find(task => task.id === session.linkedTaskId)?.ownerAgentId);
  const roleParts = [session.workspaceName, session.agentType || session.modelName, session.headline]
    .filter((part): part is string => !!part && part.trim().length > 0);
  return {
    id: `session:${session.id}`,
    agentId: agent?.id ?? `session:${session.id}`,
    source: "remote_session",
    name: session.title,
    role: roleParts.slice(0, 2).join(" · ") || session.workspaceName,
    avatar: "plush",
    character: sessionCharacterFor(session),
    room,
    position: positionFor(`session:${session.id}`, room),
    activity,
    availability,
    statusLabel: statusLabel(activity),
    focus: session.title,
    speech: session.headline.slice(0, 96),
    progress: progressFor(signals, session),
    targetAgentId: session.parentSessionId ? `session:${session.parentSessionId}` : null,
    isSubagent: Boolean(session.parentSessionId),
    parentNpcId: session.parentSessionId ? `session:${session.parentSessionId}` : null,
    deviceId: session.deviceId,
    sessionId: session.id,
    updatedAt: session.updatedAt ?? (now - index),
  };
}

export const MAX_VISIBLE_WORLD_AGENTS = 6;

export const ACTIVE_WORLD_ACTIVITIES = new Set<WorldAgentActivity>([
  "working",
  "awaiting_approval",
  "delegating",
  "failed",
  "celebrating",
  "talking",
]);

export function worldAgentPriority(activity: WorldAgentActivity): number {
  switch (activity) {
    case "awaiting_approval": return 100;
    case "failed": return 90;
    case "delegating": return 80;
    case "talking": return 70;
    case "working": return 60;
    case "celebrating": return 50;
    case "walking": return 40;
    case "idle": return 30;
    case "sleeping": return 20;
    case "offline": return 10;
  }
}

export function selectVisibleWorldAgents(
  agents: readonly WorldAgentNpc[],
  maxVisible = MAX_VISIBLE_WORLD_AGENTS,
): { visible: WorldAgentNpc[]; overflowCount: number } {
  if (agents.length <= maxVisible) return { visible: [...agents], overflowCount: 0 };
  const primary = agents.find(agent => agent.id === "bifang" || agent.avatar === "bifang");
  const others = agents
    .filter(agent => agent !== primary)
    .sort((a, b) => {
      const pDiff = worldAgentPriority(b.activity) - worldAgentPriority(a.activity);
      if (pDiff !== 0) return pDiff;
      const uDiff = b.updatedAt - a.updatedAt;
      if (uDiff !== 0) return uDiff;
      return a.id.localeCompare(b.id);
    });
  const limit = Math.max(0, maxVisible - (primary ? 1 : 0));
  const visible = primary ? [primary, ...others.slice(0, limit)] : others.slice(0, limit);
  return { visible, overflowCount: Math.max(0, agents.length - visible.length) };
}

/**
 * Selects the scene roster from all projected NPCs:
 * - 0 active sessions/workers -> exactly 1 idle primary Agent (Bifang).
 * - N active sessions/workers -> those N active Agents (no extra idle clutter),
 *   plus active subagents attached as floating fairies orbiting their visible
 *   parent (up to `maxSubagentsPerParent` per parent, without consuming ground slots).
 */
export function selectActiveWorldRoster(
  agents: readonly WorldAgentNpc[],
  options: { maxPrimary?: number; maxSubagentsPerParent?: number } = {},
): { visible: WorldAgentNpc[]; overflowCount: number } {
  const maxPrimary = options.maxPrimary ?? MAX_VISIBLE_WORLD_AGENTS;
  const maxSubagentsPerParent = options.maxSubagentsPerParent ?? 3;
  const primaryBifang = agents.find(agent => agent.id === "bifang" || agent.avatar === "bifang");
  const groundCandidates = agents.filter(agent => !agent.isSubagent && agent !== primaryBifang);
  const subagentCandidates = agents.filter(agent => agent.isSubagent);

  const byUrgency = (a: WorldAgentNpc, b: WorldAgentNpc) => {
    const pDiff = worldAgentPriority(b.activity) - worldAgentPriority(a.activity);
    if (pDiff !== 0) return pDiff;
    const uDiff = b.updatedAt - a.updatedAt;
    if (uDiff !== 0) return uDiff;
    return a.id.localeCompare(b.id);
  };

  const activeGround = groundCandidates
    .filter(agent => ACTIVE_WORLD_ACTIVITIES.has(agent.activity))
    .sort(byUrgency);

  if (activeGround.length === 0) {
    return { visible: primaryBifang ? [primaryBifang] : [], overflowCount: 0 };
  }

  const visibleGround = activeGround.slice(0, maxPrimary);
  const overflowCount = Math.max(0, activeGround.length - visibleGround.length);
  if (
    primaryBifang &&
    ACTIVE_WORLD_ACTIVITIES.has(primaryBifang.activity) &&
    visibleGround.length < maxPrimary
  ) {
    visibleGround.unshift(primaryBifang);
  }

  const visibleParentIds = new Set(visibleGround.map(agent => agent.id));
  const attachedByParent = new Map<string, number>();
  const attachedSubagents: WorldAgentNpc[] = [];
  for (const sub of [...subagentCandidates].sort(byUrgency)) {
    if (!ACTIVE_WORLD_ACTIVITIES.has(sub.activity)) continue;
    const parentId = sub.parentNpcId ?? sub.targetAgentId;
    if (!parentId || !visibleParentIds.has(parentId)) continue;
    const used = attachedByParent.get(parentId) ?? 0;
    if (used >= maxSubagentsPerParent) continue;
    attachedByParent.set(parentId, used + 1);
    attachedSubagents.push(sub);
  }

  return { visible: [...visibleGround, ...attachedSubagents], overflowCount };
}

/**
 * Converts the product state into stable NPCs. Rendering stays deliberately
 * dumb: every visible action is represented by an activity, focus and speech
 * field, so native, WebGL and future renderers can share the same contract.
 */
export function projectWorldAgents(
  state: State,
  now = Date.now(),
  options: { bedtime?: boolean } = {},
): WorldAgentNpc[] {
  const bedtime = !!options.bedtime;
  const agents = state.agents.map((agent, index) => npcForAgent(state, agent, now, index, bedtime));
  const sessions = state.remoteSessions.map((session, index) => npcForSession(state, session, now, index, bedtime));
  return [...agents, ...sessions];
}

/**
 * Projects short-lived social actions separately from NPC state. A renderer
 * can turn these into a speech bubble, a handoff line, or a small walk toward
 * another character without having to infer intent from task records.
 */
export function projectWorldAgentEncounters(state: State, now = Date.now()): WorldAgentEncounter[] {
  const encounters: WorldAgentEncounter[] = [];
  for (const proposal of state.proposals) {
    if (proposal.status !== "pending" || now - proposal.createdAt > RECENT_COMPLETION_MS) continue;
    encounters.push({
      id: `delegation:${proposal.id}`,
      kind: "delegation",
      fromAgentId: proposal.proposerAgentId,
      toAgentId: proposal.ownerAgentId,
      text: proposal.title.slice(0, 96),
      room: "cabin",
      startedAt: proposal.createdAt,
      expiresAt: proposal.createdAt + RECENT_COMPLETION_MS,
    });
  }
  for (const approval of state.approvals) {
    if (approval.status !== "pending" || approval.expiresAt <= now) continue;
    encounters.push({
      id: `approval:${approval.id}`,
      kind: "approval",
      fromAgentId: approval.requesterAgentId,
      toAgentId: null,
      text: `${approval.operation} · ${approval.resource}`.slice(0, 96),
      room: "cabin",
      startedAt: approval.createdAt,
      expiresAt: approval.expiresAt,
    });
  }
  const byId = new Map(state.messages.map(message => [message.id, message]));
  const projectedAgents = projectWorldAgents(state, now);
  const projectedById = new Map(projectedAgents.map(agent => [agent.id, agent]));
  for (const message of state.messages) {
    if (message.authorId === "user" || now - message.createdAt > RECENT_MESSAGE_MS) continue;
    if (!state.agents.some(agent => agent.id === message.authorId)) continue;
    const conversation = state.conversations.find(item => item.id === message.conversationId);
    const recipient = conversation?.participantIds.find(id => id !== message.authorId && state.agents.some(agent => agent.id === id));
    // Primary/topic threads omit the implicit user from participantIds. Keep
    // the assistant's reply as a user-facing encounter with a null endpoint,
    // while direct Agent-to-Agent threads still require a concrete recipient.
    const userFacing = !!conversation &&
      (conversation.participantIds.includes("user") || conversation.kind !== "direct");
    if (!recipient && !userFacing) continue;
    const text = message.text.trim();
    if (!text) continue;
    // Keep one encounter per reply chain. This prevents a streaming message
    // from creating a growing stack of identical speech bubbles.
    if (message.replyToId && byId.has(message.replyToId)) continue;
    encounters.push({
      id: `conversation:${message.id}`,
      kind: "conversation",
      fromAgentId: message.authorId,
      toAgentId: recipient ?? null,
      text: text.slice(0, 96),
      // Conversations happen where the speaking NPC currently is. This is
      // important when the primary agent is waiting in the cabin or a remote
      // worker is visible in the studio/garden.
      room: projectedById.get(message.authorId)?.room ?? "studio",
      startedAt: message.createdAt,
      expiresAt: message.createdAt + RECENT_MESSAGE_MS,
    });
  }
  for (const task of state.tasks) {
    if (task.status !== "completed" || now - task.updatedAt > RECENT_COMPLETION_MS) continue;
    encounters.push({
      id: `delivery:${task.id}`,
      kind: "delivery",
      fromAgentId: task.ownerAgentId,
      toAgentId: "bifang",
      text: task.title.slice(0, 96),
      room: "garden",
      startedAt: task.updatedAt,
      expiresAt: task.updatedAt + RECENT_COMPLETION_MS,
    });
  }
  const pendingApprovalTaskIds = new Set(
    state.approvals
      .filter(approval => approval.status === "pending" && approval.expiresAt > now)
      .map(approval => approval.taskId),
  );
  for (const session of state.remoteSessions) {
    const startedAt = session.updatedAt ?? now;
    const expiresAt = startedAt + RECENT_COMPLETION_MS;
    if (session.parentSessionId && (session.status === "running" || session.status === "awaiting_approval") && expiresAt > now) {
      encounters.push({
        id: `session-delegation:${session.id}`,
        kind: "delegation",
        fromAgentId: `session:${session.parentSessionId}`,
        toAgentId: `session:${session.id}`,
        text: session.title.slice(0, 96),
        room: "studio",
        startedAt,
        expiresAt,
      });
    }
    if (session.status === "awaiting_approval" && (!session.linkedTaskId || !pendingApprovalTaskIds.has(session.linkedTaskId))) {
      encounters.push({
        id: `session-approval:${session.id}`,
        kind: "approval",
        fromAgentId: `session:${session.id}`,
        toAgentId: null,
        text: (session.headline || session.title).slice(0, 96),
        room: "cabin",
        startedAt,
        expiresAt: now + RECENT_COMPLETION_MS,
      });
    }
    if (
      session.status === "completed" &&
      session.updatedAt !== undefined &&
      now - session.updatedAt >= 0 &&
      now - session.updatedAt <= RECENT_COMPLETION_MS
    ) {
      encounters.push({
        id: `session-delivery:${session.id}`,
        kind: "delivery",
        fromAgentId: `session:${session.id}`,
        toAgentId: "bifang",
        text: session.title.slice(0, 96),
        room: "garden",
        startedAt: session.updatedAt,
        expiresAt: session.updatedAt + RECENT_COMPLETION_MS,
      });
    }
  }
  return encounters.sort((a, b) => b.startedAt - a.startedAt);
}

/**
 * Resolves encounter endpoints against the same stable NPC projection used by
 * the scene. A missing endpoint is represented by null because proposals and
 * approvals can outlive a removed agent or a disconnected device session.
 */
export function projectWorldAgentEncounterViews(state: State, now = Date.now()): WorldAgentEncounterView[] {
  const agents = projectWorldAgents(state, now);
  const byId = new Map(agents.map(agent => [agent.id, agent]));
  return projectWorldAgentEncounters(state, now).map(encounter => ({
    encounter,
    from: byId.get(encounter.fromAgentId) ?? null,
    to: encounter.toAgentId ? byId.get(encounter.toAgentId) ?? null : null,
  }));
}

/** Short copy suitable for an encounter bubble or an accessibility label. */
export function worldAgentEncounterLabel(encounter: WorldAgentEncounter): string {
  switch (encounter.kind) {
    case "delegation": return `派发给 Agent · ${encounter.text}`;
    case "approval": return `等待你的确认 · ${encounter.text}`;
    case "conversation": return `Agent 交流 · ${encounter.text}`;
    case "delivery": return `已交付 · ${encounter.text}`;
  }
}

export function worldAgentActivityFor(state: State, agentId: string, now = Date.now()): WorldAgentActivity {
  const agent = state.agents.find(item => item.id === agentId);
  if (!agent) return "offline";
  return activityFor(taskSignals(state, agentId, now), agent.availability, undefined, false, now);
}

export function worldAgentEventLabel(activity: WorldAgentActivity): string {
  return statusLabel(activity);
}

