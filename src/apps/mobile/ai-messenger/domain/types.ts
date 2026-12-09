export type ConversationKind = "primary" | "topic" | "direct" | "group";
export type ExecutionTarget = "mobile" | "connected";
export type ParticipantKind = "self_bifang" | "human" | "external_agent";
export type TaskStatus =
  | "draft" | "queued" | "running" | "needs_input" | "paused"
  | "waiting_resource" | "completed" | "failed" | "cancelled";
export type RunStatus = "queued" | "running" | "waiting_approval" | "paused" | "interrupted" | "succeeded" | "failed" | "cancelled";
export type ApprovalStatus = "pending" | "approved" | "denied" | "expired" | "cancelled";
export type ProposalStatus = "pending" | "accepted" | "dismissed";

export interface Agent {
  id: string;
  name: string;
  role: string;
  kind: ParticipantKind;
  description: string;
  capabilities: string[];
  availability: "available" | "busy" | "offline";
  isPrimary?: boolean;
  /** Fixed mascot look for external agents; primary Bifang follows the user's wardrobe choice. */
  mascotColor?: "bifang" | "black" | "orange" | "cyan" | "lavender" | "tomato";
  mascotFinish?: "plush" | "smooth";
}
export interface Message {
  id: string;
  conversationId: string;
  authorId: string;
  text: string;
  createdAt: number;
  proposalId?: string;
  taskId?: string;
  artifactId?: string;
  kind: "text" | "proposal" | "task" | "artifact" | "system";
}
export interface Conversation {
  id: string;
  title: string;
  subtitle?: string;
  kind: ConversationKind;
  participantIds: string[];
  messageIds: string[];
  unreadCount: number;
  revision: number;
}
export interface ProposalApprovalTemplate {
  resource: string;
  operation: "read" | "write" | "execute";
  purpose: string;
  ttlMs: number;
}
export interface TaskProposal {
  id: string;
  conversationId: string;
  proposerAgentId: string;
  ownerAgentId: string;
  collaboratorAgentIds: string[];
  title: string;
  objective: string;
  suggestedTarget: ExecutionTarget;
  approval?: ProposalApprovalTemplate;
  status: ProposalStatus;
  taskId?: string;
  createdAt: number;
  decidedAt?: number;
}
export interface Run {
  id: string;
  taskId: string;
  attempt: number;
  target: ExecutionTarget;
  status: RunStatus;
  startedAt: number;
  endedAt?: number;
  interruptionReason?: string;
}
export interface Approval {
  id: string;
  taskId: string;
  requesterAgentId: string;
  target: "connected";
  resource: string;
  operation: "read" | "write" | "execute";
  purpose: string;
  status: ApprovalStatus;
  createdAt: number;
  expiresAt: number;
  decidedAt?: number;
}
export interface Task {
  id: string;
  conversationId: string;
  title: string;
  objective: string;
  ownerAgentId: string;
  collaboratorAgentIds: string[];
  requestedTarget: ExecutionTarget;
  effectiveTarget: ExecutionTarget;
  status: TaskStatus;
  runIds: string[];
  currentRunId?: string;
  approvalId?: string;
  artifactId?: string;
  instructionIds: string[];
  createdAt: number;
  updatedAt: number;
}
export interface Artifact {
  id: string;
  taskId: string;
  conversationId: string;
  title: string;
  body: string;
  revision: number;
  createdAt: number;
}
export interface Activity {
  id: string;
  taskId: string;
  conversationId: string;
  type: "task_created" | "run_started" | "approval_required" | "approval_decided" |
    "task_paused" | "task_blocked" | "task_completed" | "task_failed" | "artifact_ready";
  summary: string;
  createdAt: number;
}
export interface TaskInstruction {
  id: string;
  taskId: string;
  authorId: string;
  text: string;
  createdAt: number;
}
export interface RuntimeAvailability {
  mobile: boolean;
  connected: boolean;
  connectedLabel: string;
}
export interface State {
  agents: Agent[];
  conversations: Conversation[];
  messages: Message[];
  proposals: TaskProposal[];
  tasks: Task[];
  runs: Run[];
  approvals: Approval[];
  artifacts: Artifact[];
  activities: Activity[];
  instructions: TaskInstruction[];
  runtime: RuntimeAvailability;
  sequence: number;
}
