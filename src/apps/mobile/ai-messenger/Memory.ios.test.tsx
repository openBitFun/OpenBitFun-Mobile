import { expect, open, test } from "nsh/test";

test("a note can be kept or removed from either memory surface", async () => {
  const app = await open("./App.tsx");
  async function tap(selector: string) {
    await app.waitFor(selector);
    await app.press(selector);
  }
  const note = "周五前核对出行安排";
  await tap("id:welcome-skip-login");
  await tap("id:open-conversations");
  await app.waitFor("id:thread-primary");
  await tap("text:我的设置");
  await tap("id:me-row-memory");
  await tap("text:备忘");
  await app.type("id:memory-input", note);
  await tap("text:记住");
  await app.waitFor("text:" + note);
  await app.screenshot(".nsh/review/memory-note.png");
  app.onDialog(() => "取消");
  await tap("text:删除");
  expect(app.shows("text:" + note)).toBe(true);
  await tap("label:返回");
  await tap("id:open-conversations");
  await tap("text:此刻");
  await tap("id:now-saved");
  await app.waitFor("text:" + note);
  await tap("text:删除");
  expect(app.shows("text:" + note)).toBe(true);
  app.onDialog(() => "删除");
  await tap("text:删除");
  await app.waitFor("id:now-saved", { state: "gone" });
  await tap("id:open-conversations");
  await tap("text:我的设置");
  await tap("id:me-row-memory");
  await app.waitFor("text:还没有记忆");
}, 60_000);
