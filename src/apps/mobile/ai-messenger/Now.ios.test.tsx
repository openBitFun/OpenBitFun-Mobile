import { expect, open, test } from "nsh/test";

test("recent deliveries stay distinct from local drafts and the full archive", async () => {
  const app = await open("./testing/NowApp.tsx");
  async function tap(selector: string) {
    await app.waitFor(selector);
    await app.press(selector);
  }
  await tap("id:welcome-skip-login");
  await tap("id:open-conversations");
  await app.waitFor("id:thread-launch");
  await tap("text:此刻");
  await app.waitFor("id:now-delivery-report");
  await app.waitFor("id:now-delivery-check");
  expect(app.layout("id:now-delivery-report")!.y < app.layout("id:now-delivery-check")!.y).toBe(true);
  expect(app.shows("id:now-delivery-old")).toBe(false);
  await app.screenshot(".nsh/review/now-mixed.png");
  await tap("id:now-delivery-check");
  await app.waitFor("id:delivery-body");
  await tap("label:返回");
  await tap("text:交付");
  await app.waitFor("id:now-delivery-old");
  await tap("text:动态");
  await app.waitFor("text:草稿与记录");
  await app.scroll("id:now-body", 900);
  await tap("label:查看任务 准备发布说明");
  await app.waitFor("id:task-prepare");
}, 60_000);
