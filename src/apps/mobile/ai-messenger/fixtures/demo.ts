import { initialState, reduce } from "../domain/model.ts";

export function createDemoState() {
  let state = initialState();
  state = reduce(state, {
    type: "send_message", conversationId: "primary", authorId: "user",
    text: "下午要评审独立手机端，帮我整理一页产品简报。", now: 1_000
  });
  state = reduce(state, {
    type: "send_message", conversationId: "primary", authorId: "assistant",
    text: "可以。我先把产品定位、任务流和跨端连续性整理成一页简报。", now: 1_100
  });
  state = reduce(state, {
    type: "delegate_task", id: "task-brief", runId: "run-brief-1", approvalId: "unused-brief",
    conversationId: "primary", title: "独立手机端评审简报", objective: "汇总产品定位、任务流与跨端连续性",
    ownerAgentId: "assistant", target: "mobile", now: 1_200
  });
  state = reduce(state, {
    type: "send_message", conversationId: "project", authorId: "user",
    text: "@研究助理 帮我提炼访谈中的两个典型场景。", now: 1_300
  });
  state = reduce(state, {
    type: "delegate_task", id: "task-research", runId: "run-unused", approvalId: "approval-research-1",
    conversationId: "project", title: "归纳访谈中的两个使用场景",
    objective: "读取项目访谈摘录并归纳两个典型场景", ownerAgentId: "research",
    target: "connected",
    approval: {
      resource: "项目资料/访谈摘录.md", operation: "read",
      purpose: "完成本次访谈研究任务", expiresAt: 86_400_000
    },
    now: 1_400
  });
  state = reduce(state, {
    type: "send_message", conversationId: "research", authorId: "research",
    text: "访谈提纲已经整理好，包含三个可以直接提问的问题。", now: 1_500
  });
  return state;
}
