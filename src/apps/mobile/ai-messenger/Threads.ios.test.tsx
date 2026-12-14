import { expect, open, test } from "nsh/test";

test("the drawer distinguishes pending drafts from unread incoming messages", async () => {
  const app = await open("./testing/ThreadsApp.tsx");
  async function tap(selector: string) {
    await app.waitFor(selector);
    await app.press(selector);
  }
  await tap("id:welcome-skip-login");
  await tap("id:open-conversations");
  await app.waitFor("id:thread-peer");
  await app.screenshot(".nsh/review/threads-after.png");
  expect(app.accessibility("id:thread-peer")?.label).toContain("1 条未读");
  expect(app.accessibility("id:thread-peer")?.label).toContain("有草稿");
  expect(app.texts().includes("等我核对日程")).toBe(false);
  await tap("id:thread-peer");
  const input = "id:chat-message-input";
  await app.waitUntil(() => app.value(input) === "等我核对日程");
  await app.clear(input);
  await tap("id:open-conversations");
  await app.waitFor("id:thread-peer");
  expect(app.accessibility("id:thread-peer")?.label).toBe("小林");
  expect(app.accessibility("id:thread-trip")?.label).toContain("有草稿");
  await tap("id:thread-trip");
  await app.waitUntil(() => app.value(input) === "备选路线");
}, 60_000);
