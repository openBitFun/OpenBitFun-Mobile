import { expect, open, test } from "nsh/test";

async function detail(reason: string) {
  const app = await open("./testing/DiscussionApp.tsx");
  for (const selector of ["id:" + reason, "id:now-saved", "label:查看任务 核对发布计划"]) {
    await app.waitFor(selector);
    await app.press(selector);
  }
  await app.waitFor("id:task-prepare");
  return app;
}

const input = "id:chat-message-input";
const scope = "text:本次仅讨论，不访问电脑或执行操作";
const goal = ["核对发布计划", "接着昨天的发布检查，列出需要我决定的事。", "先说可能影响上线时间的风险。"].join("\n");

test("discuss an offline goal in its topic, undo without losing the earlier draft, and preserve through setup", async () => {
  const app = await detail("offline");
  await app.waitFor("text:先和毕方讨论");
  await app.screenshot(".nsh/review/discussion-detail.png");
  await app.press("id:task-prepare");
  await app.waitFor(scope);
  const prepared = "计划周五发布。\n\n" + goal;
  expect(app.value(input)).toBe(prepared);
  await app.screenshot(".nsh/review/discussion-chat.png");
  await app.press("id:discussion-undo");
  await app.waitFor(scope, { state: "gone" });
  expect(app.value(input)).toBe("计划周五发布。");
  const task = "label:查看任务 核对发布计划";
  await app.press(task);
  await app.waitFor("id:task-prepare");
  await app.press("id:task-prepare");
  await app.waitFor(scope);
  await app.press(task);
  await app.waitFor("text:查看对话草稿");
  await app.press("id:task-prepare");
  await app.waitFor(scope);
  expect(app.value(input)).toBe(prepared);
  await app.press("label:发给毕方");
  await app.waitFor("id:configure-model-from-chat");
  expect(app.value(input)).toBe(prepared);
  expect(app.shows(scope)).toBe(true);
  await app.press("id:open-conversations");
  await app.waitFor("id:thread-primary");
  await app.press("id:thread-primary");
  await app.waitFor(input);
  expect(app.shows(scope)).toBe(false);
  expect(app.value(input)).toBe("主对话草稿");
  await app.press("id:open-conversations");
  await app.waitFor("id:thread-launch");
  await app.press("id:thread-launch");
  await app.waitFor(scope);
  expect(app.value(input)).toBe(prepared);
}, 60000);

for (const [reason, status] of [["paused", "已暂停访问"], ["stale", "连接状态待确认"], ["missing", "原电脑不可用"]]) {
  test("discussion respects " + reason + " without substituting another computer", async () => {
    const app = await detail(reason);
    expect(app.texts().some(t => t.includes(status))).toBe(true);
    await app.press("id:task-prepare");
    await app.waitFor(scope);
    expect(app.value(input)).toBe(goal);
    await app.paste(input, { text: "补充" });
    expect(app.shows(scope)).toBe(true);
    expect(app.shows("id:discussion-undo")).toBe(false);
    await app.clear(input);
    await app.waitFor(scope, { state: "gone" });
  }, 60000);
}

test("a failed discussion preserves its scope on re-edit after model setup", async () => {
  const app = await detail("paused");
  await app.press("id:task-prepare");
  await app.waitFor(scope);
  await app.press("label:发给毕方");
  await app.waitFor("id:configure-model-from-chat");
  await app.press("id:configure-model-from-chat");
  await app.waitFor("id:model-mode-byo");
  await app.press("id:model-mode-byo");
  await app.waitFor("id:model-advanced-toggle");
  await app.press("id:model-advanced-toggle");
  await app.waitFor("id:model-base-url");
  await app.clear("id:model-base-url");
  await app.paste("id:model-base-url", { text: "http://127.0.0.1:1/v1" });
  expect(app.value("id:model-base-url")).toBe("http://127.0.0.1:1/v1");
  await app.type("id:model-api-key", "local-only-example");
  await app.press("id:model-save-button");
  await app.waitFor(scope);
  expect(app.value(input)).toBe(goal);
  await app.press("label:发给毕方");
  await app.waitFor("text:仅讨论");
  await app.waitFor("id:reply-edit", { timeout: 45000 });
  expect(app.shows(scope)).toBe(false);
  await app.press("id:reply-edit");
  await app.waitFor(scope);
  expect(app.value(input)).toBe(goal);
  await app.screenshot(".nsh/review/discussion-retry.png");
}, 120000);
