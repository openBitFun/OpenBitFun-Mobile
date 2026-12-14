import { expect, open, test } from "nsh/test";

test("nested progress, repeatable reading and a single proposal survive navigation", async () => {
  const app = await open("./testing/CardApp.tsx");
  async function tap(selector: string) {
    await app.waitFor(selector);
    await app.press(selector);
  }
  await tap("id:welcome-skip-login");
  await app.waitFor("text:查看路线");
  await app.waitFor("text:1/2 已核对");
  await tap("id:check-trip-ticket");
  await app.waitFor("text:2/2 已核对");
  await app.screenshot(".nsh/review/card-after.png");
  for (let n = 0; n < 2; n++) {
    await tap("id:card-trip-read");
    await app.waitFor("id:delivery-body");
    await tap("label:返回");
    await app.waitFor("text:2/2 已核对");
  }
  await tap("id:card-trip-plan");
  await app.waitFor("text:已生成提案");
  expect(app.enabled("id:card-trip-plan")).toBe(false);
  await tap("id:open-conversations");
  await tap("text:此刻");
  await app.waitFor("text:最近交付");
  await tap("id:open-conversations");
  await tap("id:thread-primary");
  await app.waitFor("id:chat-history");
  await app.scroll("id:chat-history", -220);
  await app.waitFor("text:已生成提案");
  expect(app.enabled("id:card-trip-plan")).toBe(false);
  expect(app.enabled("id:card-trip-read")).toBe(true);
}, 60_000);
