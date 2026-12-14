import { expect, open, test } from "nsh/test";

test("a memory proposal reflects native save and removal", async () => {
  const app = await open("./testing/MemoryApp.tsx");
  async function tap(selector: string) {
    await app.waitFor(selector);
    await app.press(selector);
  }
  await tap("id:welcome-skip-login");
  await app.waitFor("text:在此会话记住");
  await app.screenshot(".nsh/review/mem-proposal-after.png");
  await tap("text:在此会话记住");
  await app.waitFor("text:已记住，仅用于当前对话");
  await tap("id:read-native");
  await app.waitFor("text:原生存在");
  await tap("id:open-conversations");
  await tap("text:我的设置");
  await tap("id:me-row-memory");
  app.onDialog(() => "删除");
  await tap("text:删除");
  await app.waitFor("text:还没有记忆");
  await tap("label:返回");
  await tap("id:read-native");
  await app.waitFor("text:原生缺失");
  await tap("id:open-conversations");
  await tap("id:thread-primary");
  await app.waitFor("id:chat-history");
  await app.waitFor("text:这条记忆已删除");
  await app.screenshot(".nsh/review/mem-deleted-after.png");
  expect(app.texts().some(t => t.includes("已保存"))).toBe(false);
}, 60_000);
