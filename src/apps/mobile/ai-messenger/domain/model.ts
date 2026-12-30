import type {
  Activity, Agent, Approval, AttachmentRef, ConnectedDevice, Conversation, ExecutionTarget,
  MemoryItem, Message, ProposalApprovalTemplate, ReferencedMemory, RemoteSession, RoutineItem,
  Run, SpaceItem, State, Task, TaskInstruction, TaskProposal, TaskStatus
} from "./types.ts";

import { actionable } from "./attention.ts";
import { outingContact, reduceOuting, type OutingAction } from "./outings.ts";

import {
  isWorkQuestion, workContact, workConversationId, workEvidence, workQuestionId,
  workQuestionText, workReplyContext, workSessionId
} from "./work-reply.ts";

export type Action =
  | OutingAction
  | { type: "consult_work"; text?: string; sourceMessageId?: string; conversationId?: string; now: number }
  | { type: "send_work_reply"; summaryId: string; body: string; expectedSuggestion: string; threadRevision: number; now: number }
  | { type: "send_message"; discussionOnly?: boolean; conversationId: string; authorId: string; text: string; attachments?: AttachmentRef[]; now: number }
  | { type: "create_topic"; id: string; title: string; now: number }
  | { type: "rename_topic"; id: string; title: string }
  | { type: "delete_topic"; id: string }
  | { type: "propose_task"; id: string; conversationId: string; title: string; objective: string;
      suggestedTarget: ExecutionTarget; deviceId?: string; sessionId?: string;
      approval?: ProposalApprovalTemplate; now: number }
  | { type: "accept_proposal"; proposalId: string; taskId: string; runId: string; approvalId: string;
      targetOverride?: ExecutionTarget; now: number }
  | { type: "dismiss_proposal"; proposalId: string; now: number }
  | { type: "delegate_session_to_bifang"; sessionId: string; instruction: string; taskId: string;
      runId: string; approvalId: string; requiresApproval: boolean; now: number }
  | { type: "save_message_draft"; conversationId: string; messageId: string; now: number }
  | { type: "save_task_draft"; id: string; conversationId: string; title: string; objective: string;
      deviceId?: string; proposalId?: string; now: number }
  | { type: "archive_task_draft"; taskId: string; archived: boolean; now: number }
  | { type: "delegate_task"; id: string; runId: string; approvalId: string; conversationId: string; title: string;
      objective: string; target: ExecutionTarget; deviceId?: string; sessionId?: string;
      approval?: { resource: string; operation: "read" | "write" | "execute"; purpose: string; expiresAt: number }; now: number }
  | { type: "add_instruction"; id: string; taskId: string; authorId: string; text: string; now: number }
  | { type: "approve"; approvalId: string; runId: string; now: number }
  | { type: "deny"; approvalId: string; now: number }
  | { type: "pause"; taskId: string; now: number }
  | { type: "resume"; taskId: string; now: number }
  | { type: "cancel"; taskId: string; now: number }
  | { type: "retry"; runId: string; approvalId: string; taskId: string; now: number }
  | { type: "set_device_online"; deviceId: string; online: boolean; now: number }
  | { type: "set_connected_online"; online: boolean; now: number }
  | { type: "toggle_routine"; routineId: string }
  | { type: "forget_memory"; memoryId: string }
  | { type: "add_memory"; nativeConfirmed?: boolean; conversationId: string | null; id: string; scope: MemoryItem["scope"]; text: string; source: string }
  | { type: "update_memory"; nativeConfirmed?: boolean; id: string; scope: MemoryItem["scope"]; text: string; conversationId?: string }
  | { type: "attach_memory_references"; conversationId: string; memories: ReferencedMemory[] }
  | { type: "record_saved_memory"; conversationId: string; id: string; scope: MemoryItem["scope"]; text: string; source: string; scopedToConversation: boolean; updated?: boolean }
  | { type: "complete"; taskId: string; artifactId: string; title: string; body: string; messageId: string; now: number }
  | { type: "mark_read"; conversationId: string }
  | { type: "stream_start"; conversationId: string; turnId: string; messageId: string; now: number; requestId?: string; model?: string }
  | { type: "request_start_failed"; conversationId: string; requestId: string; model: string }
  | { type: "stream_text_delta"; messageId: string; delta: string }
  | { type: "stream_tool_note"; messageId: string; note?: string }
  | { type: "stream_finish"; messageId: string; status: "completed" | "cancelled" | "failed" | "unknown"; text: string }
  | { type: "propose_memory"; conversationId: string; proposalId: string; scope: MemoryItem["scope"]; text: string; source: string; now: number }
  | { type: "decide_memory_proposal"; nativeConfirmed?: boolean; messageId: string; decision: "accept" | "dismiss" }
  | { type: "sync_memories"; memories: MemoryItem[] }
  | { type: "publish_space_artifact"; conversationId: string; artifactId: string; spaceId: string; title: string; kind: SpaceItem["kind"]; summary: string; body: string; metric: string; now: number }
  | { type: "suggest_outbound_draft"; conversationId: string; recipient: string; body: string; note?: string; now: number }
  | { type: "clear_stale_streaming" }
  | { type: "device_access_saved"; deviceId: string; enabled: boolean }
  | { type: "sync_remote_devices"; devices: ConnectedDevice[]; sessions: RemoteSession[]; now: number; preserveSessions?: boolean }
  | { type: "sync_remote_sessions"; deviceId: string; sessions: RemoteSession[]; now: number }
  | {
      type: "live_approval_requested";
      toolCallId?: string;
      conversationId: string;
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
      now: number;
    }
  | {
      type: "live_approval_resolved";
      approvalId: string;
      status: "approved" | "denied" | "expired" | "cancelled";
      reason?: string;
    }
  | {
      type: "publish_genui_card";
      conversationId: string;
      cardId: string;
      payloadJson: string;
      fallbackText: string;
      now: number;
    }
  | { type: "set_genui_checklist_item"; cardId: string; itemId: string; checked: boolean }
  | {
      type: "upsert_miniapp_card";
      conversationId: string;
      appId: string;
      title: string;
      description: string;
      revision: number;
      phase: "checking" | "repairing" | "ready" | "failed";
      repairAttempt?: number;
      detail?: string;
      now: number;
    }
  | {
      type: "upsert_live_im_thread";
      threadId: string;
      peerUserId: string;
      peerDisplayName: string;
      peerLogin: string;
      unreadCount: number;
      lastServerSeq: number;
    }
  | {
      type: "receive_live_im_message";
      threadId: string;
      messageId: string;
      clientMsgId: string;
      seq: number;
      authorId: string;
      body: string;
      replyToId?: string;
      deliveryStatus: "delivered" | "queued_offline" | "failed";
      createdAt: number;
      isMine: boolean;
    };

const nextSequence = (state: State) => state.sequence + 1;
const idFor = (state: State, prefix: string) => prefix + "-" + nextSequence(state);
const findTask = (state: State, id: string) => state.tasks.find(item => item.id === id);
const findConversation = (state: State, id: string) => state.conversations.find(item => item.id === id);
const findRun = (state: State, id: string) => state.runs.find(item => item.id === id);
const findApproval = (state: State, id: string) => state.approvals.find(item => item.id === id);
const findProposal = (state: State, id: string) => state.proposals.find(item => item.id === id);
const findDevice = (state: State, id?: string) => id ? state.devices.find(item => item.id === id) : state.devices[0];
const findSession = (state: State, id?: string) => id ? state.remoteSessions.find(item => item.id === id) : undefined;
const isTerminal = (status: TaskStatus) => ["completed", "failed", "cancelled"].includes(status);

function recordActivity(state: State, task: Task, type: Activity["type"], summary: string, now: number): State {
  const id = idFor(state, "activity");
  const activity: Activity = { id, taskId: task.id, conversationId: task.conversationId, type, summary, createdAt: now };
  return { ...state, sequence: nextSequence(state), activities: [activity, ...state.activities] };
}
function postMessage(
  state: State,
  conversationId: string,
  authorId: string,
  text: string,
  now: number,
  kind: Message["kind"],
  refs: Pick<Message, "discussionOnly" | "attachments" | "proposalId" | "taskId" | "artifactId" | "sessionId" | "outingId" | "sourceMessageId" | "replyToId"> = {},
  unread = true,
  messageId?: string
): State {
  const conversation = findConversation(state, conversationId);
  if (!conversation) return state;
  const id = messageId ?? idFor(state, "message");
  if (state.messages.some(item => item.id === id)) return state;
  const message: Message = { id, conversationId, authorId, text, createdAt: now, kind, ...refs };
  return {
    ...state, sequence: nextSequence(state),
    messages: [...state.messages, message],
    conversations: state.conversations.map(item => item.id === conversationId
      ? { ...item, messageIds: [...item.messageIds, id], unreadCount: unread ? item.unreadCount + 1 : item.unreadCount, revision: item.revision + 1 }
      : item)
  };
}
function updateTask(state: State, task: Task): State {
  return { ...state, tasks: state.tasks.map(item => item.id === task.id ? task : item) };
}
function targetAvailable(state: State, target: ExecutionTarget, deviceId?: string): boolean {
  if (target === "mobile") return state.runtime.mobile;
  const device = findDevice(state, deviceId);
  return device ? device.online : state.runtime.connected;
}
function syncRuntimeFlag(devices: ConnectedDevice[], current: State["runtime"]): State["runtime"] {
  const primary = devices[0];
  return {
    ...current,
    connected: primary ? primary.online : devices.some(d => d.online),
    connectedLabel: primary ? `${primary.name}（演示）` : current.connectedLabel
  };
}
function startRun(state: State, task: Task, runId: string, now: number): State {
  const run: Run = {
    id: runId, taskId: task.id, attempt: task.runIds.length + 1, target: task.effectiveTarget,
    deviceId: task.deviceId, status: "running", startedAt: now
  };
  let next: State = {
    ...state, sequence: nextSequence(state), runs: [...state.runs, run],
    tasks: state.tasks.map(item => item.id === task.id
      ? { ...item, status: "running", currentRunId: runId, runIds: [...item.runIds, runId], updatedAt: now }
      : item),
    remoteSessions: task.sessionId ? state.remoteSessions.map(s =>
      s.id === task.sessionId ? { ...s, status: "running", headline: "毕方正在代为处理这个会话…", linkedTaskId: task.id } : s
    ) : state.remoteSessions
  };
  const updated = findTask(next, task.id)!;
  next = recordActivity(next, updated, "run_started", `已开始第 ${run.attempt} 次执行`, now);
  return next;
}
function createConnectedApproval(state: State, task: Task, approvalId: string,
  detail: NonNullable<Extract<Action, { type: "delegate_task" }>["approval"]>, now: number): State {
  const approval: Approval = {
    id: approvalId, taskId: task.id, requesterAgentId: "bifang", target: "connected",
    deviceId: task.deviceId, resource: detail.resource, operation: detail.operation, purpose: detail.purpose,
    status: "pending", createdAt: now, expiresAt: detail.expiresAt
  };
  const updatedTask: Task = { ...task, status: "needs_input", approvalId, updatedAt: now };
  let next: State = {
    ...state, sequence: nextSequence(state), approvals: [...state.approvals, approval],
    tasks: state.tasks.map(item => item.id === task.id ? updatedTask : item),
    remoteSessions: task.sessionId ? state.remoteSessions.map(s =>
      s.id === task.sessionId && s.status !== "offline"
        ? { ...s, status: "awaiting_approval" as const, linkedTaskId: task.id }
        : s
    ) : state.remoteSessions
  };
  next = postMessage(next, task.conversationId, "bifang",
    `需要你确认一次设备操作权限：${detail.operation} ${detail.resource}。用途：${detail.purpose}`, now, "system", { taskId: task.id }, false);
  return recordActivity(next, updatedTask, "approval_required", `等待授权：${detail.resource}`, now);
}

function sendText(state: State, conversationId: string, authorId: string, body: string, now: number, outingId?: string, discussionOnly?: boolean, attachments?: AttachmentRef[]): State {
  const text = body.trim();
  const conversation = findConversation(state, conversationId);
  if ((!text && !attachments?.length) || !conversation) return state;
  if (conversation.kind === "direct" && !conversation.participantIds.includes(authorId)) return state;
  const refs: Pick<Message, "outingId" | "discussionOnly" | "attachments"> = {
    ...(outingId ? { outingId } : {}),
    ...(discussionOnly ? { discussionOnly } : {}),
    ...(attachments?.length ? { attachments } : {}),
  };
  return postMessage(state, conversationId, authorId, text, now, "text", refs, authorId !== "user");
}

// Add the new example to a first launch or a persisted pre-example snapshot.
// Stable IDs keep repeated launches from inserting or marking it unread twice.
export function ensureWorkExample(state: State, now = Date.now()): State {
  const existing = findConversation(state, workConversationId);
  if (existing && (existing.kind !== "direct" || !existing.participantIds.includes("chen") ||
      !existing.participantIds.includes("user"))) return state;
  if (state.messages.some(item => item.id === workQuestionId)) return state;
  const next = existing ? state : { ...state, conversations: [...state.conversations, workContact()] };
  return postMessage(next, workConversationId, "chen", workQuestionText, now, "text", {}, true, workQuestionId);
}

export function reduce(state: State, action: Action): State {
  switch (action.type) {
    case "consult_work": {
      const source = action.sourceMessageId ? state.messages.find(item => item.id === action.sourceMessageId) : undefined;
      const thread = source && findConversation(state, source.conversationId);
      if (action.sourceMessageId && (!isWorkQuestion(source) || thread?.kind !== "direct" ||
          !thread.messageIds.includes(action.sourceMessageId) || !thread.participantIds.includes("chen") ||
          !thread.participantIds.includes("user"))) return state;
      const targetId = source ? "primary" : (action.conversationId ?? "primary");
      const targetThread = findConversation(state, targetId);
      if (!targetThread || targetThread.kind === "direct") return state;
      const question = source ? `帮我核对${thread!.title}问的这句：「${source.text}」` : action.text?.trim();
      if (!question) return state;
      const evidence = workEvidence(state, action.now);
      // A second tap on the same incoming message reopens its existing answer.
      const history = latestMessages(state, targetId);
      const latest = history[history.length - 1];
      if (source && latest?.kind === "work_summary" &&
          latest.sourceMessageId === source.id && latest.text === evidence.summary) return state;
      const next = postMessage(state, targetId, "user", question, action.now, "text", {}, false);
      return postMessage(next, targetId, "bifang", evidence.summary, action.now, "work_summary",
        { sessionId: workSessionId, ...(source ? { sourceMessageId: source.id } : {}) });
    }
    case "send_work_reply": {
      const summary = state.messages.find(item => item.id === action.summaryId);
      const context = summary && workReplyContext(state, summary);
      if (!context || context.sent || !action.body.trim() || context.thread.revision !== action.threadRevision ||
          action.expectedSuggestion !== workEvidence(state, action.now).reply) return state;
      return postMessage(state, context.thread.id, "user", action.body, action.now, "text",
        { replyToId: context.source.id }, false);
    }
    case "start_outing":
    case "outing_note":
    case "remember_outing_period":
    case "share_outing":
    case "outing_reply":
    case "close_outing":
      return reduceOuting(state, action, sendText);
    case "send_message":
      return sendText(state, action.conversationId, action.authorId, action.text, action.now, undefined, action.discussionOnly, action.attachments);
    case "mark_read":
      return { ...state, conversations: state.conversations.map(item =>
        item.id === action.conversationId ? {
          ...item, unreadCount: 0,
          ...(item.isLiveIm ? { unreadCoveredThrough: item.lastServerSeq } : {}),
        } : item) };
    case "create_topic": {
      const title = action.title.trim();
      if (!action.id.trim() || !title || state.conversations.some(item => item.id === action.id)) return state;
      const conversation: Conversation = {
        id: action.id, title, subtitle: "与毕方的专题会话", kind: "topic",
        participantIds: ["bifang"], messageIds: [], unreadCount: 0, revision: 0
      };
      return { ...state, sequence: nextSequence(state), conversations: [...state.conversations, conversation] };
    }
    case "rename_topic": {
      const target = findConversation(state, action.id);
      const title = action.title.trim();
      if (!target || target.kind !== "topic" || !title || target.title === title) return state;
      return {
        ...state,
        conversations: state.conversations.map(item =>
          item.id === target.id ? { ...item, title, revision: item.revision + 1 } : item),
      };
    }
    case "delete_topic": {
      const target = findConversation(state, action.id);
      if (!target || target.kind !== "topic") return state;
      const removedTaskIds = new Set(state.tasks.filter(t => t.conversationId === target.id).map(t => t.id));
      const removedArtifactIds = new Set(state.artifacts.filter(a => a.conversationId === target.id).map(a => a.id));
      return {
        ...state,
        conversations: state.conversations.filter(c => c.id !== target.id),
        messages: state.messages.filter(m => m.conversationId !== target.id),
        proposals: state.proposals.filter(p => p.conversationId !== target.id),
        tasks: state.tasks.filter(t => t.conversationId !== target.id),
        runs: state.runs.filter(r => !removedTaskIds.has(r.taskId)),
        approvals: state.approvals.filter(a => !removedTaskIds.has(a.taskId)),
        instructions: state.instructions.filter(i => !removedTaskIds.has(i.taskId)),
        activities: state.activities.filter(a => a.conversationId !== target.id),
        artifacts: state.artifacts.filter(a => a.conversationId !== target.id),
        spaces: state.spaces.filter(s =>
          (!s.linkedTaskId || !removedTaskIds.has(s.linkedTaskId)) &&
          (!s.linkedArtifactId || !removedArtifactIds.has(s.linkedArtifactId))),
      };
    }
    case "propose_task": {
      const conversation = findConversation(state, action.conversationId);
      if (!conversation || conversation.kind === "direct" || !action.id.trim() || !action.title.trim() || !action.objective.trim() ||
          state.proposals.some(item => item.id === action.id)) return state;
      const proposal: TaskProposal = {
        id: action.id, conversationId: conversation.id, proposerAgentId: "bifang", ownerAgentId: "bifang",
        title: action.title.trim(), objective: action.objective.trim(),
        suggestedTarget: action.suggestedTarget, deviceId: action.deviceId, sessionId: action.sessionId,
        approval: action.approval, status: "pending", createdAt: action.now
      };
      const next: State = { ...state, sequence: nextSequence(state), proposals: [proposal, ...state.proposals] };
      return postMessage(
        next, conversation.id, "bifang",
        `我整理了一个任务提案「${proposal.title}」，可以先保存草稿，再到对话里补充要求。`,
        action.now, "proposal", { proposalId: proposal.id }, false
      );
    }
    case "accept_proposal": {
      const proposal = findProposal(state, action.proposalId);
      if (!proposal || proposal.status !== "pending") return state;
      const target = action.targetOverride ?? proposal.suggestedTarget;
      const deviceId = target === "connected" ? (proposal.deviceId ?? state.devices[0]?.id) : undefined;
      if (!targetAvailable(state, target, deviceId)) return state;
      const approval = target === "connected" ? {
        resource: proposal.approval?.resource ?? "MacBook Pro · OpenBitFun 会话",
        operation: proposal.approval?.operation ?? "read",
        purpose: proposal.approval?.purpose ?? proposal.objective,
        expiresAt: action.now + (proposal.approval?.ttlMs ?? 30 * 60 * 1000)
      } : undefined;
      const delegated = reduce(state, {
        type: "delegate_task", id: action.taskId, runId: action.runId, approvalId: action.approvalId,
        conversationId: proposal.conversationId, title: proposal.title, objective: proposal.objective,
        target, deviceId, sessionId: proposal.sessionId, approval, now: action.now
      });
      if (delegated === state) return state;
      return {
        ...delegated,
        proposals: delegated.proposals.map(item =>
          item.id === proposal.id ? { ...item, status: "accepted", taskId: action.taskId, decidedAt: action.now } : item)
      };
    }
    case "dismiss_proposal": {
      const proposal = findProposal(state, action.proposalId);
      if (!proposal || proposal.status !== "pending") return state;
      const next: State = {
        ...state,
        proposals: state.proposals.map(item =>
          item.id === proposal.id ? { ...item, status: "dismissed", decidedAt: action.now } : item)
      };
      return postMessage(next, proposal.conversationId, "bifang", "好的，先不立项，我们继续在对话里聊。", action.now, "system", {}, false);
    }
    case "delegate_session_to_bifang": {
      const session = findSession(state, action.sessionId);
      const device = session && findDevice(state, session.deviceId);
      const instruction = action.instruction.trim();
      if (!session || !device || !device.online || !instruction) return state;
      if (state.tasks.some(t => t.id === action.taskId)) return state;
      let next = postMessage(
        state, "primary", "user",
        `帮我处理 ${device.name} 上的「${session.title}」会话：${instruction}`,
        action.now, "text", { sessionId: session.id }, false
      );
      if (action.requiresApproval) {
        next = reduce(next, {
          type: "delegate_task",
          id: action.taskId,
          runId: action.runId,
          approvalId: action.approvalId,
          conversationId: "primary",
          title: `代控：${session.title}`,
          objective: instruction,
          target: "connected",
          deviceId: device.id,
          sessionId: session.id,
          approval: {
            resource: `${device.name} / ${session.workspaceName} (${session.title})`,
            operation: "execute",
            purpose: instruction,
            expiresAt: action.now + 30 * 60 * 1000
          },
          now: action.now + 1
        });
      } else {
        // Read-only watch/observe task on mobile foreground tracking the remote session
        next = reduce(next, {
          type: "delegate_task",
          id: action.taskId,
          runId: action.runId,
          approvalId: action.approvalId,
          conversationId: "primary",
          title: `盯梢：${session.title}`,
          objective: instruction,
          target: "mobile",
          deviceId: device.id,
          sessionId: session.id,
          now: action.now + 1
        });
      }
      return {
        ...next,
        remoteSessions: next.remoteSessions.map(s =>
          s.id === session.id ? { ...s, linkedTaskId: action.taskId } : s)
      };
    }
    case "save_message_draft": {
      const thread = findConversation(state, action.conversationId);
      const source = state.messages.find(m => m.id === action.messageId);
      if (!thread || thread.kind === "direct" || !source || source.authorId !== "user" ||
          source.kind !== "text" || source.conversationId !== thread.id || !thread.messageIds.includes(source.id) ||
          source.taskId || !source.text.trim()) return state;
      const id = "draft-from-" + source.id;
      if (findTask(state, id)) return state;
      const previous = findProposal(state, "proposal-from-" + source.id);
      if (previous && previous.status !== "dismissed") return state;
      const task: Task = {
        id, conversationId: thread.id, title: source.text.trim(), objective: source.text.trim(),
        ownerAgentId: "bifang", requestedTarget: "mobile", effectiveTarget: "mobile",
        discussionOnly: source.discussionOnly, status: "draft", runIds: [], instructionIds: [],
        createdAt: action.now, updatedAt: action.now,
      };
      return {
        ...state, tasks: [task, ...state.tasks],
        messages: state.messages.map(m => m === source ? { ...m, taskId: id } : m),
      };
    }
    case "save_task_draft": {
      const conversation = findConversation(state, action.conversationId);
      const proposal = action.proposalId !== undefined ? findProposal(state, action.proposalId) : undefined;
      if (!conversation || conversation.kind === "direct" || !action.id.trim() || findTask(state, action.id)) return state;
      if (action.proposalId !== undefined && (!proposal || proposal.status !== "pending" ||
          proposal.conversationId !== conversation.id)) return state;
      const title = (proposal?.title ?? action.title).trim();
      const objective = (proposal?.objective ?? action.objective).trim();
      if (!title || !objective) return state;
      const target = action.deviceId === undefined ? "mobile" : "connected";
      if (target === "connected") {
        const device = state.devices.find(item => item.id === action.deviceId);
        if (!device?.online || device.presenceUnknown || device.awarenessEnabled === false ||
            (proposal?.deviceId && proposal.deviceId !== device.id)) return state;
      }
      const task: Task = {
        id: action.id, conversationId: conversation.id, title, objective, ownerAgentId: "bifang",
        requestedTarget: target, effectiveTarget: target, deviceId: action.deviceId,
        status: "draft", runIds: [], instructionIds: [], createdAt: action.now, updatedAt: action.now,
      };
      const next: State = { ...state, tasks: [task, ...state.tasks] };
      if (proposal) {
        return { ...next, proposals: state.proposals.map(item => item.id === proposal.id
          ? { ...item, status: "accepted", taskId: task.id, decidedAt: action.now } : item) };
      }
      return postMessage(next, conversation.id, "user", "任务草稿 · " + title, action.now, "task", { taskId: task.id }, false);
    }
    case "archive_task_draft": {
      const task = findTask(state, action.taskId);
      if (!task || task.status !== "draft" || (task.archivedAt !== undefined) === action.archived) return state;
      return updateTask(state, { ...task, archivedAt: action.archived ? action.now : undefined, updatedAt: action.now });
    }
    case "delegate_task": {
      const conversation = findConversation(state, action.conversationId);
      if (!conversation || conversation.kind === "direct" || !action.id.trim() || !action.title.trim() || !action.objective.trim() ||
          state.tasks.some(item => item.id === action.id)) return state;
      const deviceId = action.target === "connected" ? (action.deviceId ?? state.devices[0]?.id) : action.deviceId;
      if (!targetAvailable(state, action.target, deviceId)) return state;
      if (action.target === "connected" && !action.approval) return state;
      const task: Task = {
        id: action.id, conversationId: conversation.id, title: action.title.trim(), objective: action.objective.trim(),
        ownerAgentId: "bifang", requestedTarget: action.target, effectiveTarget: action.target,
        deviceId, sessionId: action.sessionId, status: "queued", runIds: [], instructionIds: [],
        createdAt: action.now, updatedAt: action.now
      };
      let next: State = { ...state, sequence: nextSequence(state), tasks: [task, ...state.tasks] };
      next = postMessage(next, conversation.id, "bifang", `接下任务：${task.title}`, action.now, "task", { taskId: task.id, sessionId: task.sessionId }, false);
      next = recordActivity(next, task, "task_created", `已创建任务：${task.title}`, action.now);
      if (action.target === "connected") {
        return createConnectedApproval(next, task, action.approvalId, action.approval!, action.now);
      }
      return startRun(next, task, action.runId, action.now);
    }
    case "add_instruction": {
      const task = findTask(state, action.taskId);
      if (!task || isTerminal(task.status) || task.archivedAt !== undefined || !action.text.trim() ||
          state.instructions.some(item => item.id === action.id)) return state;
      const instruction: TaskInstruction = { id: action.id, taskId: task.id, authorId: action.authorId, text: action.text.trim(), createdAt: action.now };
      const next = {
        ...state, sequence: nextSequence(state), instructions: [...state.instructions, instruction],
        tasks: state.tasks.map(item => item.id === task.id ? { ...item, instructionIds: [...item.instructionIds, instruction.id], updatedAt: action.now } : item)
      };
      if (task.status === "draft") return next;
      return postMessage(next, task.conversationId, action.authorId, `补充要求已记录：${instruction.text}`, action.now, "system", { taskId: task.id }, false);
    }
    case "approve": {
      const approval = findApproval(state, action.approvalId);
      const task = approval && findTask(state, approval.taskId);
      if (!approval || !task || approval.status !== "pending" || task.status !== "needs_input") return state;
      const online = targetAvailable(state, "connected", task.deviceId);
      if (approval.expiresAt <= action.now || !online) {
        const expired: Approval = { ...approval, status: "expired", decidedAt: action.now };
        const blocked: Task = { ...task, status: "waiting_resource", updatedAt: action.now };
        const next: State = {
          ...state,
          approvals: state.approvals.map(item => item.id === approval.id ? expired : item),
          tasks: state.tasks.map(item => item.id === task.id ? blocked : item)
        };
        return recordActivity(next, blocked, "task_blocked", "授权已过期或设备离线；重连后重新尝试会再次请求授权", action.now);
      }
      const decided: Approval = { ...approval, status: "approved", decidedAt: action.now };
      const next = { ...state, approvals: state.approvals.map(item => item.id === approval.id ? decided : item) };
      const withEvent = recordActivity(next, task, "approval_decided", "你已允许本次设备操作", action.now);
      return startRun(withEvent, { ...task, status: "queued", approvalId: approval.id }, action.runId, action.now);
    }
    case "deny": {
      const approval = findApproval(state, action.approvalId);
      const task = approval && findTask(state, approval.taskId);
      if (!approval || !task || approval.status !== "pending" || task.status !== "needs_input") return state;
      const denied: Approval = { ...approval, status: "denied", decidedAt: action.now };
      const updated: Task = { ...task, status: "cancelled", updatedAt: action.now };
      let next: State = {
        ...state,
        approvals: state.approvals.map(item => item.id === approval.id ? denied : item),
        remoteSessions: task.sessionId ? state.remoteSessions.map(s =>
          s.id === task.sessionId && s.linkedTaskId === task.id && s.status !== "offline"
            ? { ...s, status: "idle" as const }
            : s
        ) : state.remoteSessions
      };
      next = updateTask(next, updated);
      next = postMessage(next, task.conversationId, "bifang", "你拒绝了本次设备操作；任务已取消，远程会话未被修改。", action.now, "system", { taskId: task.id });
      return recordActivity(next, updated, "approval_decided", "已拒绝本次设备操作", action.now);
    }
    case "pause": {
      const task = findTask(state, action.taskId);
      const run = task?.currentRunId && findRun(state, task.currentRunId);
      if (!task || task.status !== "running" || !run || run.status !== "running") return state;
      const updated: Task = { ...task, status: "paused", updatedAt: action.now };
      const next: State = {
        ...state, tasks: state.tasks.map(item => item.id === task.id ? updated : item),
        runs: state.runs.map(item => item.id === run.id ? { ...item, status: "paused" } : item),
        remoteSessions: task.sessionId ? state.remoteSessions.map(s =>
          s.id === task.sessionId && s.linkedTaskId === task.id && s.status === "running"
            ? { ...s, status: "idle" as const }
            : s
        ) : state.remoteSessions
      };
      return recordActivity(next, updated, "task_paused", "任务已暂停", action.now);
    }
    case "resume": {
      const task = findTask(state, action.taskId);
      const run = task?.currentRunId && findRun(state, task.currentRunId);
      if (!task || task.status !== "paused" || !run || run.status !== "paused" || !targetAvailable(state, run.target, task.deviceId)) return state;
      const updated: Task = { ...task, status: "running", updatedAt: action.now };
      return {
        ...state, tasks: state.tasks.map(item => item.id === task.id ? updated : item),
        runs: state.runs.map(item => item.id === run.id ? { ...item, status: "running" } : item),
        remoteSessions: task.sessionId ? state.remoteSessions.map(s =>
          s.id === task.sessionId && s.linkedTaskId === task.id && s.status !== "offline"
            ? { ...s, status: "running" as const }
            : s
        ) : state.remoteSessions
      };
    }
    case "cancel": {
      const task = findTask(state, action.taskId);
      if (!task || isTerminal(task.status)) return state;
      const run = task.currentRunId && findRun(state, task.currentRunId);
      const updated: Task = { ...task, status: "cancelled", updatedAt: action.now };
      const next: State = {
        ...state,
        tasks: state.tasks.map(item => item.id === task.id ? updated : item),
        runs: run ? state.runs.map(item => item.id === run.id ? { ...item, status: "cancelled", endedAt: action.now } : item) : state.runs,
        approvals: state.approvals.map(item => item.taskId === task.id && item.status === "pending"
          ? { ...item, status: "cancelled", decidedAt: action.now } : item),
        remoteSessions: task.sessionId ? state.remoteSessions.map(s =>
          s.id === task.sessionId && s.linkedTaskId === task.id && s.status !== "offline"
            ? { ...s, status: "idle" as const }
            : s
        ) : state.remoteSessions
      };
      return postMessage(next, task.conversationId, "bifang", "任务已取消。", action.now, "system", { taskId: task.id });
    }
    case "retry": {
      const task = findTask(state, action.taskId);
      if (!task || !["waiting_resource", "failed"].includes(task.status) || !targetAvailable(state, task.effectiveTarget, task.deviceId)) return state;
      if (task.effectiveTarget === "connected") {
        const detail = state.approvals.find(item => item.taskId === task.id);
        if (!detail) return state;
        const retryTask: Task = { ...task, status: "queued", updatedAt: action.now };
        const next = updateTask(state, retryTask);
        return createConnectedApproval(next, retryTask, action.approvalId, {
          resource: detail.resource, operation: detail.operation, purpose: detail.purpose,
          expiresAt: action.now + Math.max(60_000, detail.expiresAt - detail.createdAt)
        }, action.now);
      }
      const retryTask: Task = { ...task, status: "queued", updatedAt: action.now };
      return startRun(updateTask(state, retryTask), retryTask, action.runId, action.now);
    }
    case "set_connected_online": {
      const primaryDeviceId = state.devices[0]?.id ?? "macbook-pro";
      return reduce(state, { type: "set_device_online", deviceId: primaryDeviceId, online: action.online, now: action.now });
    }
    case "set_device_online": {
      const device = findDevice(state, action.deviceId);
      if (!device || device.online === action.online) return state;
      const devices = state.devices.map(d => d.id === device.id ? { ...d, online: action.online } : d);
      const remoteSessions = state.remoteSessions.map(s => {
        if (s.deviceId !== device.id) return s;
        if (!action.online) {
          return {
            ...s,
            statusBeforeOffline: s.status === "offline" ? s.statusBeforeOffline : s.status,
            status: "offline" as const
          };
        }
        const linked = s.linkedTaskId ? findTask(state, s.linkedTaskId) : undefined;
        let restored: RemoteSession["status"];
        if (linked) {
          if (linked.status === "completed") restored = "completed";
          else if (linked.status === "running") restored = "running";
          else if (linked.status === "needs_input") restored = "awaiting_approval";
          else restored = "idle";
        } else if (s.statusBeforeOffline === "completed" || s.statusBeforeOffline === "awaiting_approval") {
          restored = s.statusBeforeOffline;
        } else {
          // Reconnect never assumes an unverified host run is still active.
          restored = "idle";
        }
        const { statusBeforeOffline: _discard, ...rest } = s;
        return { ...rest, status: restored };
      });
      let next: State = {
        ...state,
        devices,
        remoteSessions,
        runtime: syncRuntimeFlag(devices, state.runtime)
      };
      if (action.online) return next;
      const affected = next.tasks.filter(task => task.effectiveTarget === "connected" &&
        (task.deviceId === device.id || !task.deviceId) &&
        ["running", "needs_input", "paused"].includes(task.status));
      for (const task of affected) {
        const run = task.currentRunId && findRun(next, task.currentRunId);
        const updated: Task = { ...task, status: "waiting_resource", updatedAt: action.now };
        next = {
          ...next,
          tasks: next.tasks.map(item => item.id === task.id ? updated : item),
          runs: run && ["running", "paused"].includes(run.status)
            ? next.runs.map(item => item.id === run.id ? { ...item, status: "interrupted", endedAt: action.now, interruptionReason: "connected_host_offline" } : item)
            : next.runs,
          approvals: next.approvals.map(item => item.taskId === task.id && item.status === "pending"
            ? { ...item, status: "expired", decidedAt: action.now } : item)
        };
        next = recordActivity(next, updated, "task_blocked", `${device.name} 断开，等待重新连接后重试`, action.now);
      }
      return next;
    }
    case "toggle_routine":
      return {
        ...state,
        routines: state.routines.map(item => item.id === action.routineId ? { ...item, enabled: !item.enabled } : item)
      };
    case "forget_memory":
      return {
        ...state,
        memories: state.memories.filter(item => item.id !== action.memoryId)
      };
    case "add_memory": {
      const text = action.text.trim();
      if (!text || state.memories.some(m => m.id === action.id)) return state;
      return {
        ...state,
        memories: [{ nativeConfirmed: action.nativeConfirmed, id: action.id, scope: action.scope, text, source: action.source, conversationId: action.conversationId ?? "" }, ...state.memories]
      };
    }
    case "update_memory": {
      const text = action.text.trim();
      const target = state.memories.find(m => m.id === action.id);
      if (!text || !target) return state;
      return {
        ...state,
        memories: state.memories.map(m => m.id === action.id ? {
          ...m,
          scope: action.scope,
          text,
          conversationId: action.conversationId !== undefined ? action.conversationId : m.conversationId,
          nativeConfirmed: action.nativeConfirmed ?? m.nativeConfirmed,
        } : m),
      };
    }
    case "attach_memory_references": {
      if (!action.memories.length) return state;
      const target = [...state.messages].reverse().find(m =>
        m.conversationId === action.conversationId && m.authorId === "bifang" && m.kind === "text" && m.streaming);
      if (!target) return state;
      const existing = target.referencedMemories ?? [];
      const merged = [...existing];
      for (const item of action.memories) {
        if (!merged.some(entry => entry.id === item.id)) merged.push(item);
      }
      if (merged.length === existing.length) return state;
      return {
        ...state,
        messages: state.messages.map(m => m.id === target.id ? { ...m, referencedMemories: merged } : m),
      };
    }
    case "record_saved_memory": {
      const text = action.text.trim();
      if (!text) return state;
      const scopedConv = action.scopedToConversation ? action.conversationId : "";
      const nextMemories = state.memories.some(m => m.id === action.id)
        ? state.memories.map(m => m.id === action.id ? {
            ...m,
            scope: action.scope,
            text,
            source: action.source,
            conversationId: scopedConv,
            nativeConfirmed: true,
          } : m)
        : [{
            id: action.id,
            scope: action.scope,
            text,
            source: action.source,
            conversationId: scopedConv,
            nativeConfirmed: true,
          }, ...state.memories];
      const target = [...state.messages].reverse().find(m =>
        m.conversationId === action.conversationId && m.authorId === "bifang" && m.kind === "text" && m.streaming);
      const nextMessages = target ? state.messages.map(m => {
        if (m.id !== target.id) return m;
        const existing = m.savedMemories ?? [];
        if (existing.some(entry => entry.id === action.id)) return m;
        return {
          ...m,
          savedMemories: [...existing, {
            id: action.id,
            scope: action.scope,
            text,
            source: action.source,
            ...(scopedConv ? { conversationId: scopedConv } : {}),
            ...(action.updated ? { updated: true } : {}),
          }],
        };
      }) : state.messages;
      return {
        ...state,
        memories: nextMemories,
        messages: nextMessages,
      };
    }
    case "complete": {
      const task = findTask(state, action.taskId);
      if (!task || task.status !== "running") return state;
      if (task.artifactId && state.artifacts.some(item => item.id === task.artifactId)) return state;
      const run = task.currentRunId && findRun(state, task.currentRunId);
      if (!run || run.status !== "running") return state;
      const artifact = {
        id: action.artifactId, taskId: task.id, conversationId: task.conversationId,
        title: action.title, body: action.body, revision: 1, createdAt: action.now
      };
      const updated: Task = { ...task, status: "completed", artifactId: artifact.id, updatedAt: action.now };
      let next: State = {
        ...state, sequence: nextSequence(state), artifacts: [...state.artifacts, artifact],
        tasks: state.tasks.map(item => item.id === task.id ? updated : item),
        runs: state.runs.map(item => item.id === run.id ? { ...item, status: "succeeded", endedAt: action.now } : item),
        remoteSessions: task.sessionId ? state.remoteSessions.map(s =>
          s.id === task.sessionId ? { ...s, status: "completed", headline: `毕方已完成：${artifact.title}` } : s
        ) : state.remoteSessions
      };
      next = recordActivity(next, updated, "task_completed", "任务已完成", action.now);
      next = postMessage(next, task.conversationId, "bifang", `已交付：${artifact.title}`, action.now, "artifact",
        { taskId: task.id, artifactId: artifact.id }, true, action.messageId);
      return recordActivity(next, updated, "artifact_ready", `交付物已返回「${findConversation(next, task.conversationId)?.title}」`, action.now);
    }
    case "request_start_failed": {
      const target = state.messages.find(item => item.id === action.requestId);
      if (!target || target.conversationId !== action.conversationId || target.authorId !== "user" ||
          findConversation(state, action.conversationId)?.kind === "direct") return state;
      return { ...state, messages: state.messages.map(item => item === target
        ? { ...item, replyFailure: "start", requestModel: action.model } : item) };
    }
    case "stream_start": {
      const conversation = findConversation(state, action.conversationId);
      if (!conversation || conversation.kind === "direct") return state;
      // The event and the send receipt may arrive in either order. Only the receipt
      // identifies the original request. Never restart a settled reply.
      const source = action.requestId && state.messages.find(item => item.id === action.requestId &&
        item.conversationId === action.conversationId && item.authorId === "user" && item.kind === "text");
      const link = source ? { sourceMessageId: source.id, requestModel: action.model } : {};
      const existing = state.messages.find(item => item.id === action.messageId);
      if (existing) {
        if (!source || existing.sourceMessageId || existing.turnId !== action.turnId ||
            existing.conversationId !== action.conversationId || existing.authorId !== "bifang") return state;
        return { ...state, messages: state.messages.map(item => item === existing ? { ...item, ...link } : item) };
      }
      const message: Message = {
        ...link,
        id: action.messageId,
        conversationId: action.conversationId,
        authorId: "bifang",
        text: "",
        createdAt: action.now,
        kind: "text",
        turnId: action.turnId,
        streaming: true,
      };
      return {
        ...state,
        sequence: nextSequence(state),
        messages: [...state.messages, message],
        conversations: state.conversations.map(item =>
          item.id === action.conversationId
            ? { ...item, messageIds: [...item.messageIds, action.messageId], revision: item.revision + 1 }
            : item
        ),
      };
    }
    case "stream_text_delta": {
      if (!action.delta) return state;
      const target = state.messages.find(item => item.id === action.messageId);
      if (!target?.streaming) return state;
      return {
        ...state,
        messages: state.messages.map(item =>
          item.id === action.messageId
            ? { ...item, text: item.text + action.delta, streaming: true }
            : item
        ),
      };
    }
    case "stream_tool_note": {
      const target = state.messages.find(item => item.id === action.messageId);
      if (!target?.streaming) return state;
      return {
        ...state,
        messages: state.messages.map(item =>
          item.id === action.messageId ? { ...item, toolNote: action.note } : item
        ),
      };
    }
    case "stream_finish": {
      const target = state.messages.find(item => item.id === action.messageId);
      if (!target?.streaming) return state;
      const finalText = action.text || target.text || (action.status === "cancelled" ? "（已停止生成）" : "");
      return {
        ...state,
        conversations: action.status !== "completed" || !finalText ? state.conversations :
          state.conversations.map(c => c.id === target.conversationId ? { ...c, unreadCount: c.unreadCount + 1 } : c),
        messages: state.messages.map(item =>
          item.id === action.messageId
            ? {
                ...item,
                text: finalText,
                streaming: false,
                toolNote: undefined,
                replyFailure: action.status === "failed" || action.status === "unknown" ? action.status : undefined,
                error: undefined,
              }
            : item
        ),
      };
    }
    case "propose_memory": {
      const conversation = findConversation(state, action.conversationId);
      const text = action.text.trim();
      if (!conversation || conversation.kind === "direct" || !text) return state;
      const id = "msg-mem-" + action.proposalId;
      if (state.messages.some(item => item.id === id)) return state;
      const message: Message = {
        id,
        conversationId: action.conversationId,
        authorId: "bifang",
        text: `要不要我记住这条${action.scope}？`,
        createdAt: action.now,
        kind: "memory_proposal",
        memoryProposal: {
          id: action.proposalId,
          scope: action.scope,
          text,
          source: action.source,
          status: "pending",
        },
      };
      return {
        ...state,
        sequence: nextSequence(state),
        messages: [...state.messages, message],
        conversations: state.conversations.map(item =>
          item.id === action.conversationId
            ? { ...item, messageIds: [...item.messageIds, id], revision: item.revision + 1 }
            : item
        ),
      };
    }
    case "decide_memory_proposal": {
      const target = state.messages.find(item => item.id === action.messageId);
      const prop = target?.memoryProposal;
      if (!target || !prop || prop.status !== "pending") return state;
      const status = action.decision === "accept" ? "accepted" : "dismissed";
      const memories = action.decision === "accept" && !state.memories.some(m => m.id === prop.id)
        ? [{ nativeConfirmed: action.nativeConfirmed, id: prop.id, scope: prop.scope, text: prop.text, source: prop.source }, ...state.memories]
        : state.memories;
      return {
        ...state,
        memories,
        messages: state.messages.map(item =>
          item.id === action.messageId
            ? { ...item, memoryProposal: { ...prop, status } }
            : item
        ),
      };
    }
    case "sync_memories": {
      const byId = new Map<string, MemoryItem>();
      for (const item of action.memories) byId.set(item.id, { ...item, nativeConfirmed: true });
      for (const item of state.memories) {
        // Only a confirmed native row can be removed by its absence in a full list.
        if (item.nativeConfirmed !== true && !byId.has(item.id)) byId.set(item.id, item);
      }
      return { ...state, memories: Array.from(byId.values()) };
    }
    case "publish_space_artifact": {
      const conversation = findConversation(state, action.conversationId);
      if (!conversation || conversation.kind === "direct") return state;
      if (state.artifacts.some(item => item.id === action.artifactId)) return state;
      const artifact = {
        id: action.artifactId,
        taskId: "",
        conversationId: action.conversationId,
        title: action.title,
        body: action.body,
        revision: 1,
        createdAt: action.now,
      };
      const space: SpaceItem = {
        id: action.spaceId,
        title: action.title,
        kind: action.kind,
        summary: action.summary,
        metric: action.metric,
        linkedArtifactId: action.artifactId,
      };
      const next: State = {
        ...state,
        sequence: nextSequence(state),
        artifacts: [...state.artifacts, artifact],
        spaces: [space, ...state.spaces.filter(s => s.id !== space.id)],
      };
      return postMessage(
        next,
        action.conversationId,
        "bifang",
        `已整理交付：${artifact.title}`,
        action.now,
        "artifact",
        { artifactId: artifact.id },
        false,
        "msg-art-" + artifact.id
      );
    }
    case "suggest_outbound_draft": {
      const conversation = findConversation(state, action.conversationId);
      if (!conversation || conversation.kind === "direct" || !action.body.trim()) return state;
      const id = idFor(state, "msg-draft");
      const message: Message = {
        id,
        conversationId: action.conversationId,
        authorId: "bifang",
        text: `已为「${action.recipient}」草拟消息，请确认后再手动发出：`,
        createdAt: action.now,
        kind: "outbound_draft",
        outboundDraft: {
          recipient: action.recipient,
          body: action.body,
          note: action.note,
        },
      };
      return {
        ...state,
        sequence: nextSequence(state),
        messages: [...state.messages, message],
        conversations: state.conversations.map(item =>
          item.id === action.conversationId
            ? { ...item, messageIds: [...item.messageIds, id], revision: item.revision + 1 }
            : item
        ),
      };
    }
    case "clear_stale_streaming": {
      // A restored snapshot has no handle to the original native permission request.
      if (!state.messages.some(item => item.streaming || item.liveApproval?.status === "pending")) return state;
      return {
        ...state,
        messages: state.messages.map(item => {
          if (item.liveApproval?.status === "pending") {
            return { ...item, liveApproval: { ...item.liveApproval, status: "cancelled", reason: "应用已重启，请重新发起请求。" } };
          }
          return item.streaming
            ? { ...item, streaming: false, toolNote: undefined, error: item.error ?? "上次回复因应用重启中断" }
            : item;
        }),
      };
    }
    case "device_access_saved":
      return {
        ...state,
        devices: state.devices.map(d => d.id === action.deviceId ? { ...d, awarenessEnabled: action.enabled } : d),
        remoteSessions: action.enabled ? state.remoteSessions : state.remoteSessions.filter(s => s.deviceId !== action.deviceId),
      };
    case "sync_remote_sessions": {
      const device = state.devices.find(d => d.id === action.deviceId);
      const other = state.remoteSessions.filter(s => s.deviceId !== action.deviceId);
      if (!device || !device.online || device.awarenessEnabled === false) {
        return other.length === state.remoteSessions.length
          ? state
          : { ...state, remoteSessions: other };
      }
      const nextForDevice = action.sessions.filter(s => s.deviceId === action.deviceId);
      return { ...state, remoteSessions: [...other, ...nextForDevice] };
    }
    case "sync_remote_devices": {
      const paused = new Set(action.devices.filter(d => d.awarenessEnabled === false).map(d => d.id));
      const onlineIds = new Set(action.devices.filter(d => d.online).map(d => d.id));
      const primaryOnline = action.devices.find(d => d.online);
      const nextRuntime: State["runtime"] = {
        ...state.runtime,
        connected: onlineIds.size > 0,
        connectedLabel: primaryOnline
          ? primaryOnline.name
          : action.devices[0]?.name ?? "未连接在线设备",
      };
      const nextSessions = action.preserveSessions && action.sessions.length === 0
        ? state.remoteSessions.filter(s => onlineIds.has(s.deviceId) && !paused.has(s.deviceId))
        : action.sessions.filter(s => !paused.has(s.deviceId));
      let next: State = {
        ...state,
        devices: action.devices,
        remoteSessions: nextSessions,
        runtime: nextRuntime,
      };
      // Honestly interrupt any connected task whose host went offline.
      const affected = next.tasks.filter(task =>
        task.effectiveTarget === "connected" &&
        task.deviceId &&
        !onlineIds.has(task.deviceId) &&
        ["running", "needs_input", "paused"].includes(task.status)
      );
      for (const task of affected) {
        const run = task.currentRunId && findRun(next, task.currentRunId);
        const updated: Task = { ...task, status: "waiting_resource", updatedAt: action.now };
        next = {
          ...next,
          tasks: next.tasks.map(item => item.id === task.id ? updated : item),
          runs: run && ["running", "paused"].includes(run.status)
            ? next.runs.map(item => item.id === run.id ? { ...item, status: "interrupted", endedAt: action.now, interruptionReason: "connected_host_offline" } : item)
            : next.runs,
          approvals: next.approvals.map(item => item.taskId === task.id && item.status === "pending"
            ? { ...item, status: "expired", decidedAt: action.now } : item),
        };
        next = recordActivity(next, updated, "task_blocked", "目标电脑已离线，等待重新连接后重试", action.now);
      }
      return next;
    }
    case "live_approval_requested": {
      const conversation = findConversation(state, action.conversationId);
      if (!conversation || conversation.kind === "direct") return state;
      const id = "msg-appr-" + action.approvalId;
      if (state.messages.some(item => item.id === id)) return state;
      const message: Message = {
        id,
        conversationId: action.conversationId,
        authorId: "bifang",
        text: action.toolName === "schedule_reminder" ? "请确认本机提醒" : `需要你确认一次远端设备操作：${action.resource}`,
        createdAt: action.now,
        kind: "live_approval",
        turnId: action.turnId,
        liveApproval: {
          toolCallId: action.toolCallId,
          approvalId: action.approvalId,
          turnId: action.turnId,
          toolName: action.toolName,
          deviceId: action.deviceId,
          deviceName: action.deviceName,
          resource: action.resource,
          operation: action.operation,
          purpose: action.purpose,
          argumentsPreview: action.argumentsPreview,
          hostDecision: action.hostDecision,
          workLabel: action.workLabel,
          expiresAt: action.expiresAt,
          status: "pending",
        },
      };
      return {
        ...state,
        sequence: nextSequence(state),
        messages: [...state.messages, message],
        conversations: state.conversations.map(item =>
          item.id === action.conversationId
            ? { ...item, messageIds: [...item.messageIds, id], revision: item.revision + 1 }
            : item
        ),
      };
    }
    case "live_approval_resolved": {
      const target = state.messages.find(item => item.liveApproval?.approvalId === action.approvalId);
      if (!target || !target.liveApproval) return state;
      return {
        ...state,
        messages: state.messages.map(item =>
          item.id === target.id && item.liveApproval
            ? {
                ...item,
                liveApproval: {
                  ...item.liveApproval,
                  status: action.status,
                  reason: action.reason,
                },
              }
            : item
        ),
      };
    }
    case "publish_genui_card": {
      const conversation = findConversation(state, action.conversationId);
      if (!conversation || conversation.kind === "direct") return state;
      const id = "msg-genui-" + action.cardId;
      if (state.messages.some(item => item.id === id)) return state;
      const message: Message = {
        id,
        conversationId: action.conversationId,
        authorId: "bifang",
        text: action.fallbackText,
        createdAt: action.now,
        kind: "genui",
        genUiCard: {
          cardId: action.cardId,
          payloadJson: action.payloadJson,
          fallbackText: action.fallbackText,
        },
      };
      return {
        ...state,
        sequence: nextSequence(state),
        messages: [...state.messages, message],
        conversations: state.conversations.map(item =>
          item.id === action.conversationId
            ? { ...item, messageIds: [...item.messageIds, id], revision: item.revision + 1 }
            : item
        ),
      };
    }
    case "set_genui_checklist_item": {
      const message = state.messages.find(item => item.genUiCard?.cardId === action.cardId);
      if (!message?.genUiCard || message.genUiCard.checklistState?.[action.itemId] === action.checked) return state;
      return {
        ...state,
        messages: state.messages.map(item => item.id === message.id && item.genUiCard
          ? { ...item, genUiCard: {
              ...item.genUiCard,
              checklistState: { ...item.genUiCard.checklistState, [action.itemId]: action.checked },
            } }
          : item),
      };
    }
    case "upsert_miniapp_card": {
      const conversation = findConversation(state, action.conversationId);
      if (!conversation || conversation.kind === "direct") return state;
      const id = "msg-miniapp-" + action.appId;
      const card = {
        appId: action.appId,
        title: action.title,
        description: action.description,
        revision: action.revision,
        phase: action.phase,
        repairAttempt: action.repairAttempt,
        detail: action.detail,
      };
      const existing = state.messages.find(item => item.id === id);
      if (existing) {
        return {
          ...state,
          sequence: nextSequence(state),
          messages: state.messages.map(item =>
            item.id === id
              ? {
                  ...item,
                  conversationId: action.conversationId,
                  text: action.title,
                  miniAppCard: card,
                }
              : item
          ),
        };
      }
      const message: Message = {
        id,
        conversationId: action.conversationId,
        authorId: "bifang",
        text: action.title,
        createdAt: action.now,
        kind: "miniapp",
        miniAppCard: card,
      };
      return {
        ...state,
        sequence: nextSequence(state),
        messages: [...state.messages, message],
        conversations: state.conversations.map(item =>
          item.id === action.conversationId
            ? { ...item, messageIds: [...item.messageIds, id], revision: item.revision + 1 }
            : item
        ),
      };
    }
    case "upsert_live_im_thread": {
      const existing = findConversation(state, action.threadId);
      if (existing) {
        return {
          ...state,
          conversations: state.conversations.map(c =>
            c.id === action.threadId
              ? {
                  ...c,
                  title: action.peerDisplayName,
                  subtitle: `@${action.peerLogin} · 站内单聊`,
                  isLiveIm: true,
                  peerUserId: action.peerUserId,
                  peerLogin: action.peerLogin,
                  // For the same covered sequence, a read can only reduce the total.
                  unreadCount: action.lastServerSeq < (c.lastServerSeq ?? 0) ? c.unreadCount
                    : action.lastServerSeq > 0 && action.lastServerSeq === c.unreadCoveredThrough
                      ? Math.min(action.unreadCount, c.unreadCount) : action.unreadCount,
                  unreadCoveredThrough: Math.max(c.unreadCoveredThrough ?? 0, action.lastServerSeq),
                  lastServerSeq: Math.max(c.lastServerSeq ?? 0, action.lastServerSeq),
                }
              : c
          ),
        };
      }
      const conversation: Conversation = {
        id: action.threadId,
        title: action.peerDisplayName,
        subtitle: `@${action.peerLogin} · 站内单聊`,
        kind: "direct",
        participantIds: ["user", action.peerUserId],
        messageIds: [],
        unreadCount: action.unreadCount,
        revision: 0,
        isLiveIm: true,
        peerUserId: action.peerUserId,
        peerLogin: action.peerLogin,
        lastServerSeq: action.lastServerSeq,
        unreadCoveredThrough: action.lastServerSeq,
      };
      return {
        ...state,
        sequence: nextSequence(state),
        conversations: [...state.conversations, conversation],
      };
    }
    case "receive_live_im_message": {
      const conversation = findConversation(state, action.threadId);
      if (!conversation || conversation.kind !== "direct") return state;
      // Deduplicate by either clientMsgId or server messageId so offline outbox reconciles in place.
      const existing = state.messages.find(
        m => m.id === action.messageId || (action.clientMsgId && m.clientMsgId === action.clientMsgId)
      );
      if (existing) {
        if (existing.conversationId !== action.threadId ||
            existing.authorId !== (action.isMine ? "user" : action.authorId)) return state;
        if (existing.deliveryStatus === "delivered" &&
            (action.deliveryStatus !== "delivered" || action.seq <= (existing.serverSeq ?? 0))) return state;
        return {
          ...state,
          messages: state.messages.map(m =>
            m.id === existing.id
              ? {
                  ...m,
                  deliveryStatus: action.deliveryStatus,
                  serverSeq: Math.max(action.seq, m.serverSeq ?? 0),
                }
              : m
          ),
          conversations: state.conversations.map(c =>
            c.id === action.threadId
              ? { ...c, lastServerSeq: Math.max(c.lastServerSeq ?? 0, action.seq) }
              : c
          ),
        };
      }
      const message: Message = {
        id: action.messageId,
        conversationId: action.threadId,
        authorId: action.isMine ? "user" : action.authorId,
        text: action.body,
        createdAt: action.createdAt,
        replyToId: action.replyToId,
        deliveryStatus: action.deliveryStatus,
        clientMsgId: action.clientMsgId,
        serverSeq: action.seq,
        kind: "text",
      };
      return {
        ...state,
        sequence: nextSequence(state),
        messages: [...state.messages, message],
        conversations: state.conversations.map(c =>
          c.id === action.threadId
            ? {
                ...c,
                messageIds: [...c.messageIds, message.id],
                // The thread snapshot already counts messages returned by history sync.
                unreadCount: action.isMine || (action.seq > 0 && action.seq <= (c.unreadCoveredThrough ?? 0))
                  ? c.unreadCount : c.unreadCount + 1,
                revision: c.revision + 1,
                lastServerSeq: Math.max(c.lastServerSeq ?? 0, action.seq),
              }
            : c
        ),
      };
    }
  }
}

export function createCleanState(): State {
  const agents: Agent[] = [
    {
      id: "bifang",
      name: "毕方",
      role: "你的个人 Agent",
      description: "运行在手机端侧的长期私人助理，记住你确认的偏好，并按需查找你允许访问的电脑上的工作。",
      capabilities: ["端侧流式对话", "透明可删记忆", "按需查找电脑上的工作", "一次性授权受托执行"],
      availability: "available",
      isPrimary: true
    }
  ];
  const conversations: Conversation[] = [
    { id: "primary", title: "毕方", subtitle: "你的个人 Agent · 持续对话", kind: "primary", participantIds: ["bifang"], messageIds: [], unreadCount: 0, revision: 0 }
  ];
  return {
    agents,
    devices: [],
    remoteSessions: [],
    memories: [],
    routines: [],
    spaces: [],
    conversations,
    messages: [],
    proposals: [],
    tasks: [],
    runs: [],
    approvals: [],
    artifacts: [],
    activities: [],
    instructions: [],
    runtime: { mobile: true, connected: false, connectedLabel: "尚未连接在线电脑" },
    sequence: 0
  };
}

// Clear the conversation projection only. Runtime history and identity are separate.
export function withoutChatRecords(state: State): State {
  return {
    ...createCleanState(),
    sequence: state.sequence,
    devices: state.devices,
    runtime: state.runtime,
    memories: state.memories,
    routines: state.routines,
    agents: state.agents,
  };
}

export function initialState(): State {
  const agents: Agent[] = [
    {
      id: "bifang",
      name: "毕方",
      role: "你的个人 Agent",
      description: "持续记住你的上下文，陪你对话、构建小空间，并感知你账号下所有在线设备的 OpenBitFun 会话，按你的吩咐代为处理。",
      capabilities: ["持续记忆", "设备会话感知", "AI 代控远程会话", "个人空间与交付"],
      availability: "available",
      isPrimary: true
    }
  ];
  const devices: ConnectedDevice[] = [
    { id: "macbook-pro", name: "公司 MacBook Pro", platform: "macOS", online: true, summary: "OpenBitFun 桌面端在线 · 2 个活跃会话" },
    { id: "mac-studio", name: "家里 Mac Studio", platform: "macOS", online: true, summary: "OpenBitFun CLI 在线 · 1 个已完成会话" }
  ];
  const remoteSessions: RemoteSession[] = [
    {
      id: "sess-mobile-ui",
      deviceId: "macbook-pro",
      workspaceName: "OpenBitFun-Mobile",
      title: "iOS 截图回归修复",
      status: "awaiting_approval",
      headline: "发现 1 处深色模式对比度回归，等待确认是否运行修复补丁",
      recentSteps: [
        "已跑完 13 项状态机单元测试（全部通过）",
        "检测到深色模式下输入胶囊占位符对比度偏低",
        "已准备最小修复补丁，等待确认执行并重新截图验证"
      ],
      updatedLabel: "2 分钟前"
    },
    {
      id: "sess-genui",
      deviceId: "macbook-pro",
      workspaceName: "OpenBitFun-Mobile",
      title: "本地 GenUI 组件适配",
      status: "running",
      headline: "正在同步鸿蒙与 NSH 语义 Token 映射表…",
      recentSteps: [
        "读取 design-system/tokens/mobile-tokens.json",
        "校验浅/深色 8 项核心语义色对齐"
      ],
      updatedLabel: "刚刚"
    },
    {
      id: "sess-weekly",
      deviceId: "mac-studio",
      workspaceName: "notes-vault",
      title: "本周研发进展整理",
      status: "completed",
      headline: "已汇总本周 4 个 PR 与会议纪要，可让毕方提炼成一页手机简报",
      recentSteps: [
        "汇总 4 个已合并 PR 的关键改动",
        "提取 3 条下周待拍板事项"
      ],
      updatedLabel: "昨晚 22:40"
    }
  ];
  const memories: MemoryItem[] = [
    { id: "mem-1", scope: "偏好", text: "汇报和简报偏好结论先行，控制在手机一屏可读长度。", source: "主对话 · 3 天前" },
    { id: "mem-2", scope: "工作", text: "鸿蒙端移动端优先采用社区 nsh-platform-harmonyos 路线。", source: "产品讨论 · 今天" },
    { id: "mem-3", scope: "边界", text: "对电脑上的代码仓执行写入或运行命令前，必须先在手机上问我确认。", source: "安全策略 · 默认" }
  ];
  const routines: RoutineItem[] = [
    { id: "rt-1", title: "卡点主动敲我", trigger: "实时监听账号在线设备", detail: "任意电脑上的 OpenBitFun 会话报错或等待确认时，由毕方第一时间整理要点通知你。", enabled: true },
    { id: "rt-2", title: "晨间设备与日程简报", trigger: "每天 09:00", detail: "汇总昨晚电脑跑完的会话产出与今天的重点事项。", enabled: true },
    { id: "rt-3", title: "会话结束自动提炼摘要", trigger: "远程会话完成时", detail: "把长会话自动压缩成一页手机可读的交付卡片，不用打开电脑翻日志。", enabled: false }
  ];
  const spaces: SpaceItem[] = [
    { id: "sp-release", title: "发版检查清单", kind: "小工具", summary: "iOS 模拟器实测、鸿蒙适配项与核心单测状态看板", metric: "4 / 5 已就绪" }
  ];
  const conversations: Conversation[] = [
    { id: "primary", title: "毕方", subtitle: "你的个人 Agent · 持续对话", kind: "primary", participantIds: ["bifang"], messageIds: [], unreadCount: 0, revision: 0 },
    { id: "topic-harmony", title: "鸿蒙 NSH 适配", subtitle: "专题会话 · 你的毕方", kind: "topic", participantIds: ["bifang"], messageIds: [], unreadCount: 0, revision: 0 },
    outingContact()
  ];
  return {
    agents, devices, remoteSessions, memories, routines, spaces,
    conversations, messages: [], proposals: [], tasks: [], runs: [], approvals: [], artifacts: [], activities: [], instructions: [],
    runtime: syncRuntimeFlag(devices, { mobile: true, connected: true, connectedLabel: "公司 MacBook Pro（演示）" }),
    sequence: 0
  };
}

export function taskById(state: State, id: string) { return findTask(state, id); }
export function conversationById(state: State, id: string) { return findConversation(state, id); }
export function deviceById(state: State, id?: string) { return findDevice(state, id); }
export function sessionById(state: State, id?: string) { return findSession(state, id); }
export function proposalById(state: State, id: string) { return findProposal(state, id); }
export function attentionCount(state: State, now = Date.now()): number {
  return state.messages.filter(message => actionable(message.liveApproval, now)).length;
}
export function latestMessages(state: State, conversationId: string) {
  const conversation = findConversation(state, conversationId);
  if (!conversation) return [];
  const byId = new Map(state.messages.map(message => [message.id, message]));
  return conversation.messageIds.map(id => byId.get(id)).filter((item): item is Message => !!item);
}
export function taskRunHistory(state: State, task: Task) {
  return task.runIds.map(id => state.runs.find(run => run.id === id)).filter((item): item is Run => !!item);
}

// Older archives carry the login only in the formatted live-thread subtitle.
export function resolveDraftRecipient(conversations: Conversation[], recipient: string): Conversation | undefined {
  const name = recipient.trim();
  if (!name) return;
  const matches = conversations.filter(thread => {
    if (thread.kind !== "direct" || !thread.isLiveIm || !thread.peerUserId) return false;
    const login = thread.peerLogin ?? /^@(.+) · 站内单聊$/.exec(thread.subtitle ?? "")?.[1];
    return thread.title === name || (login != null && (name === login || name === "@" + login));
  });
  return matches.length === 1 ? matches[0] : undefined;
}
