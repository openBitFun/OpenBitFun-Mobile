export type ConversationKind = "primary" | "topic" | "direct";
export type OutingPeriod = "any" | "morning" | "afternoon" | "evening";

export interface Outing {
  id: string;
  phase: "draft" | "shared" | "replied" | "closed";
  period: OutingPeriod;
  notes: string[];
  sharedBody?: string;
  reply?: string;
}
export type ExecutionTarget = "mobile" | "connected";
export type TaskStatus =
  | "draft" | "queued" | "running" | "needs_input" | "paused"
  | "waiting_resource" | "completed" | "failed" | "cancelled";
export type RunStatus = "queued" | "running" | "waiting_approval" | "paused" | "interrupted" | "succeeded" | "failed" | "cancelled";
export type ApprovalStatus = "pending" | "approved" | "denied" | "expired" | "cancelled";
export type ProposalStatus = "pending" | "accepted" | "dismissed";
export type RemoteSessionStatus = "running" | "awaiting_approval" | "completed" | "failed" | "idle" | "offline";

export interface Agent {
  id: string;
  name: string;
  role: string;
  description: string;
  capabilities: string[];
  availability: "available" | "busy" | "offline";
  isPrimary?: boolean;
}
export interface ConnectedDevice {
  id: string;
  name: string;
  platform: "macOS" | "Linux" | "Windows" | "电脑";
  online: boolean;
  presenceUnknown?: boolean;
  summary: string;
  awarenessEnabled?: boolean;
  hostStreamSupported?: boolean;
  compatible?: boolean;
}
export interface RemoteSession {
  id: string;
  deviceId: string;
  workspaceName: string;
  title: string;
  status: RemoteSessionStatus;
  statusBeforeOffline?: Exclude<RemoteSessionStatus, "offline">;
  headline: string;
  recentSteps: string[];
  updatedLabel: string;
  linkedTaskId?: string;
  agentType?: string;
  modelName?: string;
  parentSessionId?: string;
  relationshipKind?: string;
  updatedAt?: number;
}
export interface MemoryItem {
  nativeConfirmed?: boolean;
  id: string;
  scope: "偏好" | "工作" | "边界" | "备忘";
  text: string;
  source: string;
  conversationId?: string;
}
export interface ReferencedMemory {
  id: string;
  scope: MemoryItem["scope"];
  text: string;
  source: string;
}
export interface AttachmentRef {
  id: string;
  name: string;
  kind: "file" | "link" | "image";
  size?: number;
  preview?: string;
}
export interface RoutineItem {
  id: string;
  title: string;
  trigger: string;
  detail: string;
  enabled: boolean;
}
export interface SpaceItem {
  id: string;
  title: string;
  kind: "简报" | "小工具" | "追踪";
  summary: string;
  metric: string;
  linkedTaskId?: string;
  linkedArtifactId?: string;
}
export interface SavedMemoryNote {
  id: string;
  scope: MemoryItem["scope"];
  text: string;
  source: string;
  conversationId?: string;
  updated?: boolean;
}
export interface MemoryProposal {
  id: string;
  scope: MemoryItem["scope"];
  text: string;
  source: string;
  status: "pending" | "accepted" | "dismissed";
}
export interface OutboundDraftSuggestion {
  recipient: string;
  body: string;
  note?: string;
}
export interface LiveApprovalRequest {
  toolCallId?: string;
  approvalId: string;
  turnId: string;
  toolName: string;
  deviceId?: string;
  deviceName?: string;
  resource: string;
  operation: string;
  purpose: string;
  argumentsPreview: string;
  hostDecision?: boolean;
  workLabel?: string;
  expiresAt: number;
  status: "pending" | "approved" | "denied" | "expired" | "cancelled";
  reason?: string;
}
export interface GenUICardRef {
  cardId: string;
  payloadJson: string;
  fallbackText: string;
  checklistState?: Record<string, boolean>;
}
export interface MiniAppCardRef {
  appId: string;
  title: string;
  description: string;
  revision: number;
  phase: "checking" | "repairing" | "ready" | "failed";
  repairAttempt?: number;
  detail?: string;
}
export interface Message {
  id: string;
  conversationId: string;
  authorId: string;
  text: string;
  createdAt: number;
  proposalId?: string;
  outingId?: string;
  sourceMessageId?: string;
  replyToId?: string;
  taskId?: string;
  artifactId?: string;
  sessionId?: string;
  turnId?: string;
  streaming?: boolean;
  discussionOnly?: boolean;
  replyFailure?: "start" | "failed" | "unknown";
  requestModel?: string;
  toolNote?: string;
  error?: string;
  deliveryStatus?: "delivered" | "queued_offline" | "failed";
  clientMsgId?: string;
  serverSeq?: number;
  memoryProposal?: MemoryProposal;
  outboundDraft?: OutboundDraftSuggestion;
  liveApproval?: LiveApprovalRequest;
  genUiCard?: GenUICardRef;
  miniAppCard?: MiniAppCardRef;
  referencedMemories?: ReferencedMemory[];
  savedMemories?: SavedMemoryNote[];
  attachments?: AttachmentRef[];
  kind:
    | "text" | "proposal" | "task" | "artifact" | "system"
    | "work_summary" | "memory_proposal" | "outbound_draft" | "live_approval" | "genui" | "miniapp";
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
  isLiveIm?: boolean;
  peerUserId?: string;
  peerLogin?: string;
  lastServerSeq?: number;
  unreadCoveredThrough?: number;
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
  title: string;
  objective: string;
  suggestedTarget: ExecutionTarget;
  deviceId?: string;
  sessionId?: string;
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
  deviceId?: string;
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
  deviceId?: string;
  resource: string;
  operation: "read" | "write" | "execute";
  purpose: string;
  status: ApprovalStatus;
  createdAt: number;
  expiresAt: number;
  decidedAt?: number;
}
export interface Task {
  discussionOnly?: boolean;
  id: string;
  conversationId: string;
  title: string;
  objective: string;
  ownerAgentId: string;
  requestedTarget: ExecutionTarget;
  effectiveTarget: ExecutionTarget;
  deviceId?: string;
  sessionId?: string;
  status: TaskStatus;
  runIds: string[];
  currentRunId?: string;
  approvalId?: string;
  artifactId?: string;
  instructionIds: string[];
  archivedAt?: number;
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
  outing?: Outing;
  agents: Agent[];
  devices: ConnectedDevice[];
  remoteSessions: RemoteSession[];
  memories: MemoryItem[];
  routines: RoutineItem[];
  spaces: SpaceItem[];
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
