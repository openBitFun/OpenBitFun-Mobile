import { expect, open, test } from "nsh/test";

test("failed manual memory writes keep the draft and row available for retry", async () => {
  const app = await open("./testing/MemoryFailureApp.tsx");
  async function tap(selector: string) {
    await app.waitFor(selector);
    await app.press(selector);
  }
  await tap("id:welcome-skip-login");
  await tap("id:open-conversations");
  await tap("text:我的设置");
  await tap("id:me-row-memory");
  await app.waitFor("text:偏好 · 所有毕方对话均可使用");
  const note = "每周回顾先列待决定的事";
  await app.type("id:memory-input", note);
  await tap("text:记住");
  await app.waitFor("text:保存失败，内容已保留。");
  expect(app.shows("text:删除")).toBe(false);
  await app.screenshot(".nsh/review/mem-retry.png");
  await tap("text:重试");
  await app.waitFor("text:保存中");
  await app.type("id:memory-input", "，再列进度");
  const edited = app.value("id:memory-input");
  expect(edited).toContain("再列进度");
  await app.waitFor("text:删除");
  expect(app.value("id:memory-input")).toBe(edited);
  app.onDialog(() => "删除");
  await tap("text:删除");
  await app.waitFor("text:删除失败，请重试。");
  expect(app.shows("text:" + note)).toBe(true);
  await app.screenshot(".nsh/review/mem-remove-retry.png");
  await tap("text:删除");
  await app.waitFor("text:还没有记忆");
}, 60_000);
