import { expect, open, test } from "nsh/test";

test("work summaries use the assistant rich-text surface", async () => {
  const app = await open("./testing/WorkSummaryApp.tsx");
  await app.waitFor("text:发现 1 处深色模式对比度回归，等待确认是否运行修复补丁。当前还没有修复后的验证结果。");
  expect(app.shows("id:message-actions-message-19")).toBe(false);
  expect(app.shows("id:assistant-reply-message-19")).toBe(true);
});
