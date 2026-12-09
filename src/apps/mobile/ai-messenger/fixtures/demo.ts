import { ensureWorkExample, initialState, reduce } from "../domain/model.ts";

export function createDemoState(now = Date.now()) {
  let state = initialState();
  const base = now - 12 * 60 * 1000;

  state = reduce(state, {
    type: "send_message", conversationId: "primary", authorId: "bifang",
    text: "今天想一起琢磨什么？", now: base
  });

  // Keep work proposals and delivered briefs in a work topic so the first personal
  // screen opens calm and only lights up after the user actually delegates work.
  state = reduce(state, {
    type: "create_topic", id: "topic-review", title: "手机端评审", now: base
  });
  state = reduce(state, {
    type: "propose_task",
    id: "proposal-mac-fix",
    conversationId: "topic-review",
    title: "代控修复 MacBook 截图回归",
    objective: "让毕方操作公司 MacBook Pro 上的 OpenBitFun 会话应用深色对比度补丁并重跑验证",
    suggestedTarget: "connected",
    deviceId: "macbook-pro",
    sessionId: "sess-mobile-ui",
    approval: {
      resource: "公司 MacBook Pro / OpenBitFun-Mobile (iOS 截图回归修复)",
      operation: "execute",
      purpose: "应用补丁并运行截图回归测试",
      ttlMs: 30 * 60 * 1000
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
  state = reduce(state, {
    type: "complete",
    taskId: "task-brief",
    artifactId: "artifact-brief",
    title: "独立手机端评审简报",
    body: "## 产品定位\n手机端围绕同一只私人毕方展开：先接住私人想法，再按用户确认的边界分享给联系人，必要时由毕方代控已连接电脑。\n\n## 关键边界\n私人原因、备忘与设备日志留在私人会话；对外发出的正文必须先预览确认；涉及电脑写入或执行强制走一次性授权。\n\n## 当前范围\nv1 聚焦此手机前台与已连接 OpenBitFun 设备，云端常驻留待后续阶段。",
    messageId: "artifact-message-brief",
    now: base + 85_000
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
