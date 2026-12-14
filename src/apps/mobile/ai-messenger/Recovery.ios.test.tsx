import { expect, open, test } from "nsh/test";

test("only the originating topic offers a decision for an unconfirmed result", async () => {
  const app = await open("./testing/RecoveryApp.tsx");
  async function tap(selector: string) {
    await app.waitFor(selector);
    await app.press(selector);
  }
  await tap("id:welcome-skip-login");
  await app.waitFor("id:chat-history");
  const button = "id:recover-interrupted";
  expect(app.shows(button)).toBe(false);
  await tap("id:open-conversations");
  await app.waitFor("id:thread-review");
  await tap("text:此刻");
  await app.waitFor("id:now-recover-interrupted");
  expect(app.shows(button)).toBe(false);
  await app.screenshot(".nsh/review/recovery-now.png");
  await tap("id:now-recover-interrupted");
  await app.waitFor("text:让电脑继续检查发布说明");
  await app.waitFor(button);
  expect(app.texts().some(text => /remote_|对账|回合/.test(text))).toBe(false);
  await app.screenshot(".nsh/review/recovery-topic.png");
  const bounds = app.layout(button)!;
  expect(bounds.height >= 44 && !bounds.clipped).toBe(true);
  let prompts = 0;
  app.onDialog(() => { prompts++; return "取消"; });
  await tap(button);
  expect(prompts).toBe(1);
  expect(app.enabled(button)).toBe(true);
  app.onDialog(() => "确认未完成");
  await tap(button);
  await app.waitFor("text:未能确认恢复结果，请先查看最新进展。");
  await app.screenshot(".nsh/review/recovery-failed.png");
  await tap("id:open-conversations");
  await tap("id:thread-primary");
  await app.waitFor("id:thread-primary", { state: "gone" });
  expect(app.shows(button)).toBe(false);
  expect(app.texts().some(t => t.includes("恢复结果"))).toBe(false);
}, 60_000);
