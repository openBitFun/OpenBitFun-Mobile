import { expect, open, test } from "nsh/test";

test("work summaries use the assistant rich-text surface", async () => {
  const app = await open("./testing/WorkSummaryApp.tsx");
  await app.waitFor("text:发现 1 处深色模式对比度回归，等待确认是否运行修复补丁。当前还没有修复后的验证结果。");
  expect(app.shows("id:message-actions-message-19")).toBe(false);
  const reply = "id:assistant-reply-message-19";
  expect(app.shows(reply)).toBe(true);
  expect(app.accessibility(reply)?.role).not.toBe("button");
  for (const duration of [50, 800]) {
    await app.touch([{ id: 1, actions: [
      { type: "down", target: reply }, { type: "pause", duration }, { type: "up" },
    ] }]);
    expect(app.shows("text:复制全文")).toBe(false);
    expect(app.shows("text:重新回答")).toBe(false);
  }
});
