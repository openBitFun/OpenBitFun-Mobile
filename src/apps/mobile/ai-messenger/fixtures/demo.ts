import { initialState, reduce } from "../domain/model.ts";

export function createDemoState(now = Date.now()) {
  let state = initialState();
  const base = now - 15 * 60 * 1000;

  state = reduce(state, {
    type: "send_message", conversationId: "primary", authorId: "user",
    text: "下午要评审独立手机端，帮我整理一页产品简报。", now: base
  });
  state = reduce(state, {
    type: "send_message", conversationId: "primary", authorId: "assistant",
    text: "可以。我先把产品定位、任务流和跨端连续性整理成一页简报。", now: base + 15_000
  });
  state = reduce(state, {
    type: "delegate_task", id: "task-brief", runId: "run-brief-1", approvalId: "unused-brief",
    conversationId: "primary", title: "独立手机端评审简报", objective: "汇总产品定位、任务流与跨端连续性",
    ownerAgentId: "assistant", target: "mobile", now: base + 30_000
  });
  state = reduce(state, {
    type: "send_message", conversationId: "primary", authorId: "user",
    text: "顺便把明天要给研发团队看的鸿蒙适配清单也列出来。", now: base + 120_000
  });
  state = reduce(state, {
    type: "propose_task", id: "proposal-harmony", conversationId: "primary",
    proposerAgentId: "assistant", ownerAgentId: "assistant",
    title: "整理鸿蒙 NSH 适配清单",
    objective: "基于 nsh-platform-harmonyos 梳理 API 20+ 构建依赖、验证步骤和风险项",
    suggestedTarget: "mobile",
    approval: {
      resource: "src/apps/mobile/docs/ai-messenger/",
      operation: "read",
      purpose: "对照移动端文档生成适配清单",
      ttlMs: 30 * 60 * 1000
    },
    now: base + 135_000
  });

  state = reduce(state, {
    type: "send_message", conversationId: "project", authorId: "user",
    text: "@研究助理 帮我提炼访谈中的两个典型场景。", now: base + 200_000
  });
  state = reduce(state, {
    type: "delegate_task", id: "task-research", runId: "run-unused", approvalId: "approval-research-1",
    conversationId: "project", title: "归纳访谈中的两个使用场景",
    objective: "读取项目访谈摘录并归纳两个典型场景", ownerAgentId: "research",
    collaboratorAgentIds: ["writing"],
    target: "connected",
    approval: {
      resource: "项目资料/访谈摘录.md", operation: "read",
      purpose: "完成本次访谈研究任务", expiresAt: now + 30 * 60 * 1000
    },
    now: base + 215_000
  });

  state = reduce(state, {
    type: "send_message", conversationId: "project", authorId: "research",
    text: "我需要先确认读取范围，同意后马上提炼两个典型场景。", now: base + 225_000
  });

  state = reduce(state, {
    type: "send_message", conversationId: "research", authorId: "research",
    text: "访谈提纲已经整理好，包含三个可以直接提问的问题。", now: base + 300_000
  });

  state = reduce(state, {
    type: "send_message", conversationId: "writing", authorId: "writing",
    text: "需要把讨论整理成对外简报或邮件时，随时发给我。", now: base + 310_000
  });

  // Reset primary unread count so landing feels calm; keep research & project as subtle unread indicators.
  state = reduce(state, { type: "mark_read", conversationId: "primary" });
  state = reduce(state, { type: "mark_read", conversationId: "writing" });

  return state;
}
