import { initialState, reduce } from "../domain/model.ts";

export function createDemoState(now = Date.now()) {
  let state = initialState();
  const base = now - 15 * 60 * 1000;

  // Main continuous thread with your own Bifang
  state = reduce(state, {
    type: "send_message", conversationId: "primary", authorId: "user",
    text: "明天给研发看的新版鸿蒙适配清单，帮我按 nsh-platform-harmonyos 梳理一下。", now: base
  });
  state = reduce(state, {
    type: "propose_task", id: "proposal-harmony", conversationId: "primary",
    proposerAgentId: "bifang", ownerAgentId: "bifang",
    title: "整理鸿蒙 NSH 适配清单",
    objective: "基于 nsh-platform-harmonyos 梳理 API 20+ 构建依赖、验证步骤和风险项",
    suggestedTarget: "mobile",
    approval: {
      resource: "src/apps/mobile/docs/ai-messenger/",
      operation: "read",
      purpose: "对照移动端文档生成适配清单",
      ttlMs: 30 * 60 * 1000
    },
    now: base + 15_000
  });

  // Focused topic thread with your Bifang
  state = reduce(state, {
    type: "send_message", conversationId: "topic-review", authorId: "user",
    text: "下午要评审独立手机端，把我们的新定位整理成一页简报吧。", now: base + 60_000
  });
  state = reduce(state, {
    type: "send_message", conversationId: "topic-review", authorId: "bifang",
    text: "好呀！我把「一个专属毕方 + 真实 IM 协作 + 跨端工作站」整理成一页清晰简报。", now: base + 75_000
  });
  state = reduce(state, {
    type: "delegate_task", id: "task-brief", runId: "run-brief-1", approvalId: "unused-brief",
    conversationId: "topic-review", title: "独立手机端评审简报",
    objective: "汇总伴随式客厅、纯粹 IM 协作与毕方多状态交互要点",
    ownerAgentId: "bifang", target: "mobile", now: base + 90_000
  });

  // Real IM group chat: you + human teammate Lin Lan + both Bifangs
  state = reduce(state, {
    type: "send_message", conversationId: "group-product", authorId: "linlan",
    text: "昨天那份用户访谈摘录我放共享目录了，谁方便提炼两个最典型的手机使用场景？", now: base + 140_000
  });
  state = reduce(state, {
    type: "send_message", conversationId: "group-product", authorId: "user",
    text: "@毕方 帮我们读一下设计工作站里的访谈摘录，提炼两个场景发群里。", now: base + 160_000
  });
  state = reduce(state, {
    type: "delegate_task", id: "task-research", runId: "run-unused", approvalId: "approval-research-1",
    conversationId: "group-product", title: "归纳访谈中的两个使用场景",
    objective: "读取工作站访谈摘录并提炼两个最典型的移动端使用场景",
    ownerAgentId: "bifang", collaboratorAgentIds: ["linlan-bifang"],
    target: "connected",
    approval: {
      resource: "项目资料/访谈摘录.md", operation: "read",
      purpose: "提炼群聊讨论所需的两个典型使用场景", expiresAt: now + 30 * 60 * 1000
    },
    now: base + 175_000
  });
  state = reduce(state, {
    type: "send_message", conversationId: "group-product", authorId: "linlan-bifang",
    text: "等你授权读取完，我来对照林岚的原型稿补上页面映射。", now: base + 190_000
  });

  // Independent repo-bound agent contact
  state = reduce(state, {
    type: "send_message", conversationId: "repo-guard", authorId: "repo-guard",
    text: "OpenBitFun-Mobile 远端分支检查完成，11 项状态机单测与语义 Token 校验全部通过。", now: base + 240_000
  });

  state = reduce(state, { type: "mark_read", conversationId: "primary" });
  state = reduce(state, { type: "mark_read", conversationId: "topic-review" });

  return state;
}
