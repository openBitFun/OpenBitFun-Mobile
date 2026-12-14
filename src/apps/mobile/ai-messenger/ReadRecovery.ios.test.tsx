import { expect, open, test } from "nsh/test";

test("an interrupted read needs no user assertion about its result", async () => {
  const app = await open("./testing/ReadRecoveryApp.tsx");
  await app.waitFor("id:now-recover-lookup");
  await app.press("id:now-recover-lookup");
  await app.waitFor("id:recover-lookup");
  await app.screenshot(".nsh/review/read-interrupted.png");
  expect(app.texts()).not.toContain("确认核对结果");
  expect(app.texts()).toContain("读取电脑进展时中断了");
  let prompts = 0;
  app.onDialog(() => { prompts++; return "取消"; });
  await app.press("id:recover-lookup");
  await app.waitFor("text:暂时无法接着查，请稍后再试。");
  expect(prompts).toBe(0);
}, 60000);
