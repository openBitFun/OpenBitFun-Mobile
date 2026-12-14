import { expect, open, test } from "nsh/test";

test("contact lookup failure preserves the handle with a recoverable message", async () => {
  const app = await open("./testing/ContactApp.tsx");
  const input = "id:im-contact-handle-input";
  await app.waitFor("id:open-conversations");
  await app.press("id:open-conversations");
  await app.waitFor("label:发起私聊");
  await app.press("label:发起私聊");
  await app.paste(input, { text: "missing" });
  await app.press("id:im-contact-open-button");
  await app.waitUntil(() => app.enabled("id:im-contact-open-button"));
  await app.screenshot(".nsh/review/contact-after.png");
  await app.waitFor("text:重试");
  expect(app.value(input)).toBe("missing");
  expect(app.texts().some(t => t.includes("HTTP"))).toBe(false);
}, 60000);

test("closing the drawer during lookup leaves the current conversation in place", async () => {
  const app = await open("./testing/ContactApp.tsx");
  async function tap(selector: string) {
    await app.waitFor(selector);
    await app.press(selector);
  }
  await tap("id:open-conversations");
  await tap("label:发起私聊");
  await app.paste("id:im-contact-handle-input", { text: "lin" });
  await tap("id:im-contact-open-button");
  await tap("label:关闭会话列表");
  await app.wait(1800);
  expect(app.shows("label:发消息给毕方")).toBe(true);
}, 60000);

test("an old account lookup cannot populate the new drawer", async () => {
  const app = await open("./testing/ContactApp.tsx");
  async function tap(selector: string) {
    await app.waitFor(selector);
    await app.press(selector);
  }
  await tap("id:open-conversations");
  await tap("label:发起私聊");
  await app.paste("id:im-contact-handle-input", { text: "switch" });
  await tap("id:im-contact-open-button");
  await app.waitFor("text:查找中");
  await app.waitUntil(() => !app.shows("text:查找中"));
  await tap("id:open-conversations");
  await app.waitFor("label:发起私聊");
  expect(app.shows("id:thread-switch")).toBe(false);
}, 60000);

test("a successful lookup opens the intended private conversation", async () => {
  const app = await open("./testing/ContactApp.tsx");
  await app.waitFor("id:open-conversations");
  await app.press("id:open-conversations");
  await app.waitFor("label:发起私聊");
  await app.press("label:发起私聊");
  await app.paste("id:im-contact-handle-input", { text: "lin" });
  await app.press("id:im-contact-open-button");
  await app.waitFor("text:查找中");
  await app.waitFor("label:发消息给小林");
}, 60000);
