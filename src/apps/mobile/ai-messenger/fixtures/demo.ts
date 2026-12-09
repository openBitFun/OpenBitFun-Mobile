import { ensureWorkExample, initialState, reduce } from "../domain/model.ts";

export function createDemoState(now = Date.now()) {
  let state = initialState();
  const base = now - 12 * 60 * 1000;

  state = reduce(state, {
    type: "send_message", conversationId: "primary", authorId: "bifang",
    text: "今天想一起琢磨什么？", now: base
  });

  // Keep the device examples in a work topic so the first conversation is personal.
  state = reduce(state, {
    type: "create_topic", id: "topic-review", title: "手机端评审", now: base
  });
  state = reduce(state, {
    type: "delegate_task",
    id: "task-mac-fix",
    runId: "run-mac-unused",
    approvalId: "approval-mac-1",
    conversationId: "topic-review",
    title: "代控修复 MacBook 截图回归",
    objective: "让毕方操作公司 MacBook Pro 上的 OpenBitFun 会话应用深色对比度补丁并重跑验证",
    target: "connected",
    deviceId: "macbook-pro",
    sessionId: "sess-mobile-ui",
    approval: {
      resource: "公司 MacBook Pro / OpenBitFun-Mobile (iOS 截图回归修复)",
      operation: "execute",
      purpose: "应用补丁并运行截图回归测试",
      expiresAt: now + 30 * 60 * 1000
    },
    now: base + 35_000
  });
  state = reduce(state, {
    type: "delegate_task",
    id: "task-brief",
    runId: "run-brief-1",
    approvalId: "unused-brief",
    conversationId: "topic-review",
    title: "独立手机端评审简报",
    objective: "汇总 Personal Agent 定位、AI 代控远程会话原则与毕方多状态体验",
    target: "mobile",
    now: base + 55_000
  });

  // Focused topic thread with a pending structured task proposal
  state = reduce(state, {
    type: "send_message", conversationId: "topic-harmony", authorId: "user",
    text: "明天给研发看的新版鸿蒙适配清单，按 nsh-platform-harmonyos 梳理一下。",
    now: base + 120_000
  });
  state = reduce(state, {
    type: "propose_task",
    id: "proposal-harmony",
    conversationId: "topic-harmony",
    title: "整理鸿蒙 NSH 适配清单",
    objective: "基于 nsh-platform-harmonyos 梳理 API 20+ 构建依赖、验证步骤和风险项",
    suggestedTarget: "mobile",
    deviceId: "macbook-pro",
    approval: {
      resource: "公司 MacBook Pro / OpenBitFun-Mobile/docs",
      operation: "read",
      purpose: "对照移动端文档生成适配清单",
      ttlMs: 30 * 60 * 1000
    },
    now: base + 135_000
  });

  state = reduce(state, { type: "mark_read", conversationId: "primary" });
  state = reduce(state, { type: "mark_read", conversationId: "topic-harmony" });

  state = reduce(state, { type: "mark_read", conversationId: "topic-review" });
  return ensureWorkExample(state, base + 150_000);
}
