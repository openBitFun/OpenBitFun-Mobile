import type {
  Activity, Agent, Approval, Conversation, ExecutionTarget, Message,
  ProposalApprovalTemplate, Run, State, Task, TaskInstruction, TaskProposal, TaskStatus
} from "./types.ts";

export type Action =
  | { type: "send_message"; conversationId: string; authorId: string; text: string; now: number }
  | { type: "open_agent_conversation"; agentId: string }
  | { type: "create_topic"; id: string; title: string; now: number }
  | { type: "create_group"; id: string; title: string; participantIds: string[]; now: number }
  | { type: "propose_task"; id: string; conversationId: string; proposerAgentId: string; ownerAgentId: string;
      collaboratorAgentIds?: string[]; title: string; objective: string; suggestedTarget: ExecutionTarget;
      approval?: ProposalApprovalTemplate; now: number }
  | { type: "accept_proposal"; proposalId: string; taskId: string; runId: string; approvalId: string;
      targetOverride?: ExecutionTarget; ownerOverride?: string; now: number }
  | { type: "dismiss_proposal"; proposalId: string; now: number }
  | { type: "delegate_task"; id: string; runId: string; approvalId: string; conversationId: string; title: string;
      objective: string; ownerAgentId: string; collaboratorAgentIds?: string[]; target: ExecutionTarget;
      approval?: { resource: string; operation: "read" | "write" | "execute"; purpose: string; expiresAt: number }; now: number }
  | { type: "add_instruction"; id: string; taskId: string; authorId: string; text: string; now: number }
  | { type: "approve"; approvalId: string; runId: string; now: number }
  | { type: "deny"; approvalId: string; now: number }
  | { type: "pause"; taskId: string; now: number }
  | { type: "resume"; taskId: string; now: number }
  | { type: "cancel"; taskId: string; now: number }
  | { type: "retry"; runId: string; approvalId: string; taskId: string; now: number }
  | { type: "set_connected_online"; online: boolean; now: number }
  | { type: "complete"; taskId: string; artifactId: string; title: string; body: string; messageId: string; now: number }
  | { type: "mark_read"; conversationId: string };

const nextSequence = (state: State) => state.sequence + 1;
const idFor = (state: State, prefix: string) => prefix + "-" + nextSequence(state);
const findTask = (state: State, id: string) => state.tasks.find(item => item.id === id);
const findConversation = (state: State, id: string) => state.conversations.find(item => item.id === id);
const findRun = (state: State, id: string) => state.runs.find(item => item.id === id);
const findApproval = (state: State, id: string) => state.approvals.find(item => item.id === id);
const findProposal = (state: State, id: string) => state.proposals.find(item => item.id === id);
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
  refs: Pick<Message, "proposalId" | "taskId" | "artifactId"> = {},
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
function targetAvailable(state: State, target: ExecutionTarget): boolean {
  return state.runtime[target];
}
function startRun(state: State, task: Task, runId: string, now: number): State {
  const run: Run = {
    id: runId, taskId: task.id, attempt: task.runIds.length + 1, target: task.effectiveTarget,
    status: "running", startedAt: now
  };
  let next: State = {
    ...state, sequence: nextSequence(state), runs: [...state.runs, run],
    tasks: state.tasks.map(item => item.id === task.id
      ? { ...item, status: "running", currentRunId: runId, runIds: [...item.runIds, runId], updatedAt: now }
      : item)
  };
  const updated = findTask(next, task.id)!;
  next = recordActivity(next, updated, "run_started", `已开始第 ${run.attempt} 次执行`, now);
  return next;
}
function createConnectedApproval(state: State, task: Task, approvalId: string,
  detail: NonNullable<Extract<Action, { type: "delegate_task" }>["approval"]>, now: number): State {
  const approval: Approval = {
    id: approvalId, taskId: task.id, requesterAgentId: task.ownerAgentId, target: "connected",
    resource: detail.resource, operation: detail.operation, purpose: detail.purpose,
    status: "pending", createdAt: now, expiresAt: detail.expiresAt
  };
  const updatedTask: Task = { ...task, status: "needs_input", approvalId, updatedAt: now };
  let next: State = {
    ...state, sequence: nextSequence(state), approvals: [...state.approvals, approval],
    tasks: state.tasks.map(item => item.id === task.id ? updatedTask : item)
  };
  next = postMessage(next, task.conversationId, task.ownerAgentId,
    `需要你授权：${detail.operation} ${detail.resource}。用途：${detail.purpose}`, now, "system", { taskId: task.id }, false);
  return recordActivity(next, updatedTask, "approval_required", `等待授权：${detail.resource}`, now);
}

export function reduce(state: State, action: Action): State {
  switch (action.type) {
    case "send_message": {
      const text = action.text.trim();
      if (!text || !findConversation(state, action.conversationId)) return state;
      return postMessage(state, action.conversationId, action.authorId, text, action.now, "text", {}, action.authorId !== "user");
    }
    case "mark_read":
      return { ...state, conversations: state.conversations.map(item =>
        item.id === action.conversationId ? { ...item, unreadCount: 0 } : item) };
    case "open_agent_conversation": {
      const agent = state.agents.find(item => item.id === action.agentId);
      if (!agent) return state;
      const targetId = agent.isPrimary ? "primary" : agent.id;
      if (findConversation(state, targetId)) return state;
      const conversation: Conversation = {
        id: targetId,
        title: agent.name,
        subtitle: agent.role,
        kind: agent.isPrimary ? "primary" : "direct",
        participantIds: [agent.id],
        messageIds: [],
        unreadCount: 0,
        revision: 0
      };
      return { ...state, sequence: nextSequence(state), conversations: [...state.conversations, conversation] };
    }
    case "create_topic": {
      const title = action.title.trim();
      if (!action.id.trim() || !title || state.conversations.some(item => item.id === action.id)) return state;
      const conversation: Conversation = {
        id: action.id,
        title,
        subtitle: "与毕方的专题会话",
        kind: "topic",
        participantIds: ["bifang"],
        messageIds: [],
        unreadCount: 0,
        revision: 0
      };
      return { ...state, sequence: nextSequence(state), conversations: [conversation, ...state.conversations] };
    }
    case "create_group": {
      const participants = [...new Set(action.participantIds)].filter(id => state.agents.some(agent => agent.id === id));
      if (!action.id.trim() || !action.title.trim() || participants.length < 2 ||
          state.conversations.some(item => item.id === action.id)) return state;
      const conversation: Conversation = {
        id: action.id, title: action.title.trim(), subtitle: "协作群聊", kind: "group",
        participantIds: participants, messageIds: [], unreadCount: 0, revision: 0
      };
      return { ...state, sequence: nextSequence(state), conversations: [conversation, ...state.conversations] };
    }
    case "propose_task": {
      const conversation = findConversation(state, action.conversationId);
      const proposer = state.agents.find(agent => agent.id === action.proposerAgentId);
      const owner = state.agents.find(agent => agent.id === action.ownerAgentId && agent.kind !== "human");
      if (!conversation || !proposer || !owner || !conversation.participantIds.includes(owner.id) ||
          !action.id.trim() || !action.title.trim() || !action.objective.trim() ||
          state.proposals.some(item => item.id === action.id)) return state;
      const collaborators = [...new Set(action.collaboratorAgentIds ?? [])]
        .filter(id => id !== owner.id && conversation.participantIds.includes(id));
      const proposal: TaskProposal = {
        id: action.id,
        conversationId: conversation.id,
        proposerAgentId: proposer.id,
        ownerAgentId: owner.id,
        collaboratorAgentIds: collaborators,
        title: action.title.trim(),
        objective: action.objective.trim(),
        suggestedTarget: action.suggestedTarget,
        approval: action.approval,
        status: "pending",
        createdAt: action.now
      };
      const next: State = { ...state, sequence: nextSequence(state), proposals: [proposal, ...state.proposals] };
      return postMessage(
        next,
        conversation.id,
        proposer.id,
        `我整理了一个任务提案「${proposal.title}」，确认目标和执行位置后即可开始。`,
        action.now,
        "proposal",
        { proposalId: proposal.id },
        false
      );
    }
    case "accept_proposal": {
      const proposal = findProposal(state, action.proposalId);
      if (!proposal || proposal.status !== "pending") return state;
      const target = action.targetOverride ?? proposal.suggestedTarget;
      const ownerAgentId = action.ownerOverride ?? proposal.ownerAgentId;
      if (!targetAvailable(state, target)) return state;
      const approval = target === "connected" ? {
        resource: proposal.approval?.resource ?? "项目资料/访谈摘录.md",
        operation: proposal.approval?.operation ?? "read",
        purpose: proposal.approval?.purpose ?? proposal.objective,
        expiresAt: action.now + (proposal.approval?.ttlMs ?? 30 * 60 * 1000)
      } : undefined;
      const delegated = reduce(state, {
        type: "delegate_task",
        id: action.taskId,
        runId: action.runId,
        approvalId: action.approvalId,
        conversationId: proposal.conversationId,
        title: proposal.title,
        objective: proposal.objective,
        ownerAgentId,
        collaboratorAgentIds: proposal.collaboratorAgentIds,
        target,
        approval,
        now: action.now
      });
      if (delegated === state) return state;
      return {
        ...delegated,
        proposals: delegated.proposals.map(item =>
          item.id === proposal.id
            ? { ...item, status: "accepted", taskId: action.taskId, decidedAt: action.now }
            : item)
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
      return postMessage(
        next,
        proposal.conversationId,
        proposal.proposerAgentId,
        "好的，暂不创建任务，我们继续在对话里聊。",
        action.now,
        "system",
        {},
        false
      );
    }
    case "delegate_task": {
      const conversation = findConversation(state, action.conversationId);
      const owner = state.agents.find(agent => agent.id === action.ownerAgentId && agent.kind !== "human");
      const collaborators = [...new Set(action.collaboratorAgentIds ?? [])].filter(id => conversation?.participantIds.includes(id));
      if (!conversation || !owner || !conversation.participantIds.includes(owner.id) ||
          !action.id.trim() || !action.title.trim() || !action.objective.trim() ||
          state.tasks.some(item => item.id === action.id)) return state;
      if (!targetAvailable(state, action.target)) return state;
      if (action.target === "connected" && !action.approval) return state;
      const task: Task = {
        id: action.id, conversationId: conversation.id, title: action.title.trim(), objective: action.objective.trim(),
        ownerAgentId: owner.id, collaboratorAgentIds: collaborators, requestedTarget: action.target,
        effectiveTarget: action.target, status: "queued", runIds: [], instructionIds: [],
        createdAt: action.now, updatedAt: action.now
      };
      let next: State = { ...state, sequence: nextSequence(state), tasks: [task, ...state.tasks] };
      next = postMessage(next, conversation.id, owner.id, `接下任务：${task.title}`, action.now, "task", { taskId: task.id }, false);
      next = recordActivity(next, task, "task_created", `已创建任务：${task.title}`, action.now);
      if (action.target === "connected") {
        return createConnectedApproval(next, task, action.approvalId, action.approval!, action.now);
      }
      return startRun(next, task, action.runId, action.now);
    }
    case "add_instruction": {
      const task = findTask(state, action.taskId);
      if (!task || isTerminal(task.status) || !action.text.trim()) return state;
      const instruction: TaskInstruction = { id: action.id, taskId: task.id, authorId: action.authorId, text: action.text.trim(), createdAt: action.now };
      const next = {
        ...state, sequence: nextSequence(state), instructions: [...state.instructions, instruction],
        tasks: state.tasks.map(item => item.id === task.id ? { ...item, instructionIds: [...item.instructionIds, instruction.id], updatedAt: action.now } : item)
      };
      return postMessage(next, task.conversationId, action.authorId, `补充要求已记录：${instruction.text}`, action.now, "system", { taskId: task.id }, false);
    }
    case "approve": {
      const approval = findApproval(state, action.approvalId);
      const task = approval && findTask(state, approval.taskId);
      if (!approval || !task || approval.status !== "pending" || task.status !== "needs_input") return state;
      if (approval.expiresAt <= action.now || !state.runtime.connected) {
        const expired: Approval = { ...approval, status: "expired", decidedAt: action.now };
        const blocked: Task = { ...task, status: "waiting_resource", updatedAt: action.now };
        const next: State = {
          ...state,
          approvals: state.approvals.map(item => item.id === approval.id ? expired : item),
          tasks: state.tasks.map(item => item.id === task.id ? blocked : item)
        };
        return recordActivity(next, blocked, "task_blocked", "授权已过期或执行资源不可用；重新尝试会创建新的授权请求", action.now);
      }
      const decided: Approval = { ...approval, status: "approved", decidedAt: action.now };
      const next = { ...state, approvals: state.approvals.map(item => item.id === approval.id ? decided : item) };
      const withEvent = recordActivity(next, task, "approval_decided", "你已允许本次资源访问", action.now);
      return startRun(withEvent, { ...task, status: "queued", approvalId: approval.id }, action.runId, action.now);
    }
    case "deny": {
      const approval = findApproval(state, action.approvalId);
      const task = approval && findTask(state, approval.taskId);
      if (!approval || !task || approval.status !== "pending" || task.status !== "needs_input") return state;
      const denied: Approval = { ...approval, status: "denied", decidedAt: action.now };
      const updated: Task = { ...task, status: "cancelled", updatedAt: action.now };
      let next: State = { ...state, approvals: state.approvals.map(item => item.id === approval.id ? denied : item) };
      next = updateTask(next, updated);
      next = postMessage(next, task.conversationId, task.ownerAgentId, "你拒绝了本次访问；任务已取消，未读取该资源。", action.now, "system", { taskId: task.id });
      return recordActivity(next, updated, "approval_decided", "已拒绝本次资源访问", action.now);
    }
    case "pause": {
      const task = findTask(state, action.taskId);
      const run = task?.currentRunId && findRun(state, task.currentRunId);
      if (!task || task.status !== "running" || !run || run.status !== "running") return state;
      const updated: Task = { ...task, status: "paused", updatedAt: action.now };
      let next: State = {
        ...state, tasks: state.tasks.map(item => item.id === task.id ? updated : item),
        runs: state.runs.map(item => item.id === run.id ? { ...item, status: "paused" } : item)
      };
      return recordActivity(next, updated, "task_paused", "任务已暂停", action.now);
    }
    case "resume": {
      const task = findTask(state, action.taskId);
      const run = task?.currentRunId && findRun(state, task.currentRunId);
      if (!task || task.status !== "paused" || !run || run.status !== "paused" || !targetAvailable(state, run.target)) return state;
      const updated: Task = { ...task, status: "running", updatedAt: action.now };
      return {
        ...state, tasks: state.tasks.map(item => item.id === task.id ? updated : item),
        runs: state.runs.map(item => item.id === run.id ? { ...item, status: "running" } : item)
      };
    }
    case "cancel": {
      const task = findTask(state, action.taskId);
      if (!task || isTerminal(task.status)) return state;
      const run = task.currentRunId && findRun(state, task.currentRunId);
      const updated: Task = { ...task, status: "cancelled", updatedAt: action.now };
      let next: State = {
        ...state,
        tasks: state.tasks.map(item => item.id === task.id ? updated : item),
        runs: run ? state.runs.map(item => item.id === run.id ? { ...item, status: "cancelled", endedAt: action.now } : item) : state.runs,
        approvals: state.approvals.map(item => item.taskId === task.id && item.status === "pending"
          ? { ...item, status: "cancelled", decidedAt: action.now } : item)
      };
      return postMessage(next, task.conversationId, task.ownerAgentId, "任务已取消。", action.now, "system", { taskId: task.id });
    }
    case "retry": {
      const task = findTask(state, action.taskId);
      if (!task || !["waiting_resource", "failed"].includes(task.status) || !targetAvailable(state, task.effectiveTarget)) return state;
      if (task.effectiveTarget === "connected") {
        const approvalId = action.approvalId;
        const detail = state.approvals.find(item => item.taskId === task.id);
        if (!detail) return state;
        const retryTask: Task = { ...task, status: "queued", updatedAt: action.now };
        const next = updateTask(state, retryTask);
        return createConnectedApproval(next, retryTask, approvalId, {
          resource: detail.resource, operation: detail.operation, purpose: detail.purpose, expiresAt: action.now + Math.max(60_000, detail.expiresAt - detail.createdAt)
        }, action.now);
      }
      const retryTask: Task = { ...task, status: "queued", updatedAt: action.now };
      return startRun(updateTask(state, retryTask), retryTask, action.runId, action.now);
    }
    case "set_connected_online": {
      if (state.runtime.connected === action.online) return state;
      let next: State = { ...state, runtime: { ...state.runtime, connected: action.online } };
      if (action.online) return next;
      const affected = next.tasks.filter(task => task.effectiveTarget === "connected" &&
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
        next = recordActivity(next, updated, "task_blocked", "工作站断开，等待重新连接后重试", action.now);
      }
      return next;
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
        runs: state.runs.map(item => item.id === run.id ? { ...item, status: "succeeded", endedAt: action.now } : item)
      };
      next = recordActivity(next, updated, "task_completed", "任务已完成", action.now);
      next = postMessage(next, task.conversationId, task.ownerAgentId, `已交付：${artifact.title}`, action.now, "artifact",
        { taskId: task.id, artifactId: artifact.id }, true, action.messageId);
      return recordActivity(next, updated, "artifact_ready", `交付物已返回「${findConversation(next, task.conversationId)?.title}」`, action.now);
    }
  }
}

export function initialState(): State {
  const agents: Agent[] = [
    {
      id: "bifang",
      name: "毕方",
      role: "你的专属伙伴",
      kind: "self_bifang",
      description: "同一个通用 Agent，持续记住你的上下文，能聊天、调研、写稿、并在获得授权后调用你工作站上的本地工具。",
      capabilities: ["持续记忆", "联网与资料整理", "文稿交付", "工作站协作"],
      availability: "available",
      isPrimary: true
    },
    {
      id: "linlan",
      name: "林岚",
      role: "产品设计 · 同事",
      kind: "human",
      description: "移动端产品设计负责人（真实联系人，非 Agent）。",
      capabilities: ["真人联系人"],
      availability: "available"
    },
    {
      id: "linlan-bifang",
      name: "林岚的毕方",
      role: "外部伙伴 Agent",
      kind: "external_agent",
      description: "林岚的个人毕方，仅在共同群聊中共享群内上下文，不读取你的私人记忆。",
      capabilities: ["群内协作", "设计资料汇总"],
      availability: "available",
      mascotColor: "lavender",
      mascotFinish: "plush"
    },
    {
      id: "repo-guard",
      name: "仓库值守毕方",
      role: "独立权限 Agent · OpenBitFun-Mobile",
      kind: "external_agent",
      description: "单独绑定在 OpenBitFun-Mobile 代码仓的值守 Agent，拥有独立记忆与只读仓库权限。",
      capabilities: ["代码仓只读", "PR 变更巡检", "CI 状态追踪"],
      availability: "available",
      mascotColor: "black",
      mascotFinish: "smooth"
    }
  ];
  const conversations: Conversation[] = [
    { id: "primary", title: "毕方", subtitle: "你的专属伙伴 · 主对话", kind: "primary", participantIds: ["bifang"], messageIds: [], unreadCount: 0, revision: 0 },
    { id: "topic-review", title: "独立手机端评审", subtitle: "专题会话 · 你和毕方", kind: "topic", participantIds: ["bifang"], messageIds: [], unreadCount: 0, revision: 0 },
    { id: "group-product", title: "移动端产品群", subtitle: "你、林岚和各自的毕方", kind: "group", participantIds: ["bifang", "linlan", "linlan-bifang"], messageIds: [], unreadCount: 0, revision: 0 },
    { id: "repo-guard", title: "仓库值守毕方", subtitle: "OpenBitFun-Mobile · 独立值守", kind: "direct", participantIds: ["repo-guard"], messageIds: [], unreadCount: 0, revision: 0 }
  ];
  return {
    agents, conversations, messages: [], proposals: [], tasks: [], runs: [], approvals: [], artifacts: [], activities: [], instructions: [],
    runtime: { mobile: true, connected: true, connectedLabel: "设计工作站（演示）" }, sequence: 0
  };
}

export function taskById(state: State, id: string) { return findTask(state, id); }
export function conversationById(state: State, id: string) { return findConversation(state, id); }
export function agentById(state: State, id: string) { return state.agents.find(agent => agent.id === id); }
export function proposalById(state: State, id: string) { return findProposal(state, id); }
export function directConversationIdForAgent(state: State, agentId: string): string {
  const agent = agentById(state, agentId);
  return agent?.isPrimary ? "primary" : agentId;
}
export function unreadTotal(state: State): number {
  return state.conversations.reduce((sum, item) => sum + item.unreadCount, 0);
}
export function attentionCount(state: State): number {
  return state.tasks.filter(task => ["needs_input", "waiting_resource"].includes(task.status)).length;
}
export function latestMessages(state: State, conversationId: string) {
  const conversation = findConversation(state, conversationId);
  if (!conversation) return [];
  return conversation.messageIds.map(id => state.messages.find(message => message.id === id)).filter((item): item is Message => !!item);
}
export function taskRunHistory(state: State, task: Task) {
  return task.runIds.map(id => state.runs.find(run => run.id === id)).filter((item): item is Run => !!item);
}
