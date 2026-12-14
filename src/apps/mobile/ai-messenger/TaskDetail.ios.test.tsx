import { expect, open, test } from "nsh/test";

test("save, amend and reopen a task without sending it or overwriting another draft", async () => {
  const app = await open("./App.tsx");
  function footerVisible(body: string, control: string) {
    const viewport = app.layout("id:" + body);
    const button = app.layout("id:" + control);
    return !!viewport && !!button && !button.clipped && !button.hidden && button.height >= 44 &&
      button.y >= viewport.y + viewport.height - 1;
  }
  const title = "核对项目更新";
  const goal = "整理今天的变更和待确认事项";
  const extra = "先列出风险";
  const input = "id:chat-message-input";
  const original = "前面的想法";
  const task = "label:查看任务 " + title;
  await app.waitFor("id:welcome-skip-login");
  await app.press("id:welcome-skip-login");
  await app.type(input, original);
  await app.press("id:chat-new-task");
  await app.waitFor("id:task-options");
  await app.press("id:task-options");
  await app.waitFor("id:task-title");
  await app.type("id:task-title", title);
  await app.paste("id:task-objective", { text: goal });
  await app.waitUntil(() => footerVisible("task-form-body", "task-create"));
  await app.screenshot(".nsh/review/12-task-form.png");
  await app.press("id:task-create");
  await app.waitFor("text:本机草稿");
  expect(app.texts().some(t => /演示|回执|执行中|交付物|已完成|正在处理|暂停|授权/.test(t))).toBe(false);
  await app.type("id:task-addition", extra);
  await app.waitFor("id:task-add");
  expect(app.shows("id:task-prepare")).toBe(false);
  await app.waitUntil(() => footerVisible("task-detail-body", "task-add"));
  await app.press("id:task-add");
  await app.waitFor("text:" + extra);
  await app.waitFor("text:追加到对话草稿");
  await app.waitUntil(() => footerVisible("task-detail-body", "task-prepare"));
  await app.screenshot(".nsh/review/13-task-detail.png");
  await app.press("id:task-archive");
  await app.waitFor("text:已收起");
  await app.press("label:返回");
  await app.waitFor(task);
  expect(app.value(input)).toBe(original);
  await app.waitFor("text:已收起");
  await app.press(task);
  await app.waitFor("text:恢复到此刻");
  await app.press("id:task-archive");
  await app.waitFor("text:本机草稿");
  await app.press("label:返回");
  await app.waitFor("id:open-conversations");
  await app.press("id:open-conversations");
  await app.waitFor("id:thread-primary");
  await app.press("text:此刻");
  await app.waitFor("id:now-saved");
  await app.press("id:now-saved");
  await app.waitFor(task);
  await app.screenshot(".nsh/review/15-task-now.png");
  await app.press(task);
  await app.waitFor("id:task-prepare");
  await app.press("id:task-prepare");
  const draft = original + "\n\n" + [title, goal, extra].join("\n");
  await app.waitUntil(() => app.value(input) === draft);
  await app.screenshot(".nsh/review/14-task-chat.png");
  await app.press(task);
  await app.waitFor("text:查看对话草稿");
  await app.press("id:task-prepare");
  await app.waitUntil(() => app.value(input) === draft);
  await app.press("label:发给毕方");
  await app.waitFor("id:configure-model-from-chat");
  expect(app.value(input)).toBe(draft);
  expect(app.texts()).not.toContain(draft);
}, 120_000);

test("saving a message once keeps the original topic, reading context and one draft", async () => {
  const app = await open("./testing/HistoryApp.tsx");
  await app.waitFor("id:welcome-skip-login");
  await app.press("id:welcome-skip-login");
  await app.press("id:open-conversations");
  await app.waitFor("id:thread-long");
  await app.press("id:thread-long");
  await app.waitFor("id:message-actions-long-499");
  await app.press("id:message-actions-long-499");
  const save = "id:save-message-long-499";
  const saved = "id:saved-message-long-499";
  await app.waitFor(save);
  expect(app.layout(save)!.height).toBeGreaterThanOrEqual(44);
  await app.press(save);
  await app.waitFor(saved);
  expect(app.shows("text:建议下一步")).toBe(false);
  await app.screenshot(".nsh/review/message-save-after.png");
  await app.press("id:message-actions-long-499");
  expect(app.shows(save)).toBe(false);
  await app.press(saved);
  await app.waitFor("text:任务详情");
  await app.waitFor("text:项目进度");
  await app.press("id:task-prepare");
  await app.waitFor("id:chat-message-input");
  await app.waitFor(saved);
  expect(app.count(saved)).toBe(1);
  expect(app.value("id:chat-message-input")).toBe("第 499 条 · 进度已记录");
  expect(app.shows("label:存为草稿")).toBe(false);
}, 120_000);

async function approvalInNow() {
  const app = await open("./testing/HistoryApp.tsx");
  async function showNow() {
    const rect = app.layout("id:main-tab-bar");
    if (!rect) throw new Error("Main tab bar is missing");
    const pillWidth = rect.width * 0.6;
    await app.press("id:main-tab-bar", { position: {
      x: Math.round(pillWidth * 0.5), y: Math.round(rect.height * 0.35),
    } });
  }
  await app.waitFor("id:welcome-skip-login");
  await app.press("id:welcome-skip-login");
  await app.press("id:request-approval");
  await showNow();
  await app.waitFor("text:需要你决定");
  await app.waitFor("text:工作电脑 · 项目目录");
  expect(app.texts()).toContain("向电脑发送指令");
  expect(app.texts()).not.toContain("write");
  const bar = app.layout("id:main-tab-bar")!;
  for (const action of ["allow", "deny"]) {
    const button = app.layout("id:now-approval-" + action + "-review-expiring")!;
    expect(button.height).toBeGreaterThanOrEqual(44);
    expect(button.y + button.height).toBeLessThanOrEqual(bar.y);
  }
  return app;
}

test("approval expiry clears 此刻 while it is visible", async () => {
  const app = await approvalInNow();
  await app.screenshot(".nsh/review/16-approval-now.png");
  await app.waitFor("id:now-approval-allow-review-expiring", { state: "gone", timeout: 10_000 });
  expect(app.shows("id:now-approval-deny-review-expiring")).toBe(false);
  await app.waitFor("text:暂时没有待处理的事");
  await app.screenshot(".nsh/review/16-approval-cleared.png");
}, 120_000);

test("approval failure stays visible in the original chat until the deadline", async () => {
  const app = await approvalInNow();
  // The request is injected only into the test UI. The native host has no such request.
  await app.press("id:now-approval-deny-review-expiring");
  await app.waitFor("text:未能确认处理结果，请核对原对话。");
  expect(app.texts()).not.toContain("已拒绝");
  await app.press("id:approval-source-review-expiring");
  await app.waitFor("id:live-approve-review-expiring");
  await app.waitFor("text:未能确认处理结果，请核对原对话。");
  await app.waitFor("text:请求已过期", { timeout: 10_000 });
  expect(app.shows("id:live-approve-review-expiring")).toBe(false);
  expect(app.shows("id:live-deny-review-expiring")).toBe(false);
  await app.screenshot(".nsh/review/17-approval-expired.png");
}, 120_000);
