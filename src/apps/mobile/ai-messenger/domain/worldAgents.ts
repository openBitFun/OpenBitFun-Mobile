import type {
  Agent,
  LiveApprovalRequest,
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
  | "sleeping"
  | "offline";

export type WorldAgentRoom = "cabin" | "studio" | "garden";
export type WorldAgentSource = "agent" | "remote_session";

export interface WorldAgentNpc {
  id: string;
  /** The backing Agent id, when this NPC is a session projection. */
  agentId: string;
  source: WorldAgentSource;
  name: string;
  role: string;
  avatar: "bifang" | "plush";
  room: WorldAgentRoom;
  position: { x: number; y: number };
  activity: WorldAgentActivity;
  availability: Agent["availability"];
  statusLabel: string;
  focus: string | null;
  speech: string | null;
  progress: number | null;
  targetAgentId: string | null;
  deviceId: string | null;
  sessionId: string | null;
  updatedAt: number;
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
  recentMessage: Message | undefined;
  recentCompleted: Task | undefined;
};

function hash(value: string): number {
  let result = 0;
  for (let index = 0; index < value.length; index++) result = (result * 31 + value.charCodeAt(index)) >>> 0;
  return result;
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
  const recentCompleted = tasks.find(item => item.status === "completed" && now - item.updatedAt >= 0 && now - item.updatedAt <= RECENT_COMPLETION_MS);
  return { task, run, approval, proposal, recentMessage, recentCompleted };
}

function sessionSignals(state: State, session: RemoteSession): AgentSignals {
  const task = session.linkedTaskId ? state.tasks.find(item => item.id === session.linkedTaskId) : undefined;
  const run = task?.currentRunId ? state.runs.find(item => item.id === task.currentRunId) : undefined;
  const approval = task?.approvalId ? state.approvals.find(item => item.id === task.approvalId && item.status === "pending") : undefined;
  return { task, run, approval, proposal: undefined, recentMessage: undefined, recentCompleted: undefined };
}

function activityFor(signals: AgentSignals, availability: Agent["availability"], remote?: RemoteSession): WorldAgentActivity {
  if (availability === "offline" || remote?.status === "offline") return "offline";
  if (signals.approval || remote?.status === "awaiting_approval" || signals.task?.status === "needs_input") return "awaiting_approval";
  if (signals.proposal) return "delegating";
  if (remote?.status === "running" || signals.run?.status === "running" || ["running", "queued", "waiting_resource"].includes(signals.task?.status ?? "")) return "working";
  if (signals.recentMessage) return "talking";
  if (signals.recentCompleted || remote?.status === "completed") return "celebrating";
  return "idle";
}

function statusLabel(activity: WorldAgentActivity): string {
  switch (activity) {
    case "working": return "正在工作";
    case "awaiting_approval": return "等你确认";
    case "delegating": return "正在派发子任务";
    case "talking": return "正在交流";
    case "celebrating": return "刚刚完成";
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

function npcForAgent(state: State, agent: Agent, now: number, index: number): WorldAgentNpc {
  const signals = taskSignals(state, agent.id, now);
  const activity = activityFor(signals, agent.availability);
  const room = roomFor(agent.id, activity, !!agent.isPrimary);
  const recent = signals.recentMessage?.text.trim() ?? null;
  return {
    id: agent.id,
    agentId: agent.id,
    source: "agent",
    name: agent.name,
    role: agent.role,
    avatar: agent.isPrimary ? "bifang" : "plush",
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

function npcForSession(state: State, session: RemoteSession, now: number, index: number): WorldAgentNpc {
  const signals = sessionSignals(state, session);
  const activity = activityFor(signals, session.status === "offline" ? "offline" : "busy", session);
  const room = roomFor(`session:${session.id}`, activity, false);
  const agent = state.agents.find(item => item.id === state.tasks.find(task => task.id === session.linkedTaskId)?.ownerAgentId);
  return {
    id: `session:${session.id}`,
    agentId: agent?.id ?? `session:${session.id}`,
    source: "remote_session",
    name: session.title,
    role: `${session.workspaceName} · ${session.headline}`,
    avatar: "plush",
    room,
    position: positionFor(`session:${session.id}`, room),
    activity,
    availability: session.status === "offline" ? "offline" : "busy",
    statusLabel: statusLabel(activity),
    focus: session.title,
    speech: session.headline.slice(0, 96),
    progress: progressFor(signals, session),
    targetAgentId: null,
    deviceId: session.deviceId,
    sessionId: session.id,
    updatedAt: now - index,
  };
}

/**
 * Converts the product state into stable NPCs. Rendering stays deliberately
 * dumb: every visible action is represented by an activity, focus and speech
 * field, so native, WebGL and future renderers can share the same contract.
 */
export function projectWorldAgents(state: State, now = Date.now()): WorldAgentNpc[] {
  const agents = state.agents.map((agent, index) => npcForAgent(state, agent, now, index));
  const sessions = state.remoteSessions.map((session, index) => npcForSession(state, session, now, index));
  return [...agents, ...sessions];
}

export function worldAgentActivityFor(state: State, agentId: string, now = Date.now()): WorldAgentActivity {
  const agent = state.agents.find(item => item.id === agentId);
  if (!agent) return "offline";
  return activityFor(taskSignals(state, agentId, now), agent.availability);
}

export function worldAgentEventLabel(activity: WorldAgentActivity): string {
  return statusLabel(activity);
}

