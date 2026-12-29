import { expect, open, test } from "nsh/test";

test("The pocket phone waits for the rendered frame, switches tabs, closes and reopens", async () => {
  const app = await open("./testing/WorldPhoneApp.tsx");
  await app.press("id:open-phone");
  await app.wait(440);
  await app.press("id:phone-ready");
  await app.wait(360);
  expect(app.shows("id:phone-put-down")).toBe(true);
  for (const tab of ["community", "inbox", "assistant", "im"]) {
    await app.press("id:phone-tab-" + tab);
    expect(app.shows("id:phone-assistant-tab")).toBe(tab === "assistant");
  }
  await app.press("id:phone-put-down");
  await app.wait(470);
  await app.press("id:phone-closed");
  await app.waitFor("id:open-phone");
  expect(app.shows("id:phone-os-overlay")).toBe(false);
  await app.press("id:instant-phone");
  await app.waitFor("id:phone-put-down");
  expect(app.shows("id:phone-ready")).toBe(false);
});

test("A missed last frame does not trap the player in the phone transition", async () => {
  const app = await open("./testing/WorldPhoneApp.tsx");
  await app.press("id:open-phone");
  await app.wait(4030);
  expect(app.shows("id:phone-ready")).toBe(false);
  await app.press("id:phone-put-down");
  await app.wait(1700);
  expect(app.shows("id:phone-closed")).toBe(true);
  await app.wait(2400);
  expect(app.shows("id:open-phone")).toBe(true);
});

test("Recycled chat bubbles and drafts remain in the correct conversation", async () => {
  const app = await open("./testing/IslandChatApp.tsx");
  await app.waitFor("id:seed-chat");
  await app.press("id:seed-chat");
  await app.waitFor("text:在灯塔集合");
  await app.type("id:community-chat-input", "大厅草稿");
  await app.press("id:im-spaces");
  await app.type("id:im-search", "木");
  await app.press("id:im-space-dm:friend");
  await app.waitFor("text:私信里的约定");
  expect(app.shows("text:在灯塔集合")).toBe(false);
  expect(app.value("id:community-chat-input")).toBe("");
  await app.type("id:community-chat-input", "私信草稿");
  await app.press("id:im-chat-back");
  await app.waitFor("text:在灯塔集合");
  expect(app.shows("text:私信里的约定")).toBe(false);
  expect(app.value("id:community-chat-input")).toBe("大厅草稿");
});

test("The lobby echoes text and releases the composer before either acknowledgement", async () => {
  const app = await open("./testing/IslandChatApp.tsx");
  await app.waitFor("id:seed-chat");
  await app.press("id:seed-chat");
  await app.type("id:community-chat-input", "hello");
  await app.press("id:community-chat-send");
  expect(app.value("id:community-chat-input")).toBe("");
  await app.waitFor("text:hello");
  await app.waitFor("text:发送中…");
  await app.type("id:community-chat-input", "第二条消息");
  await app.press("id:community-chat-send");
  await app.waitFor("text:等待发送…");
  expect(app.shows("text:1 次请求")).toBe(true);
  await app.type("id:community-chat-input", "继续写草稿");
  await app.press("id:ack");
  await app.waitFor("text:2 次请求");
  await app.press("id:ack");
  await app.wait(100);
  expect(app.value("id:community-chat-input")).toBe("继续写草稿");
  expect(app.shows("text:发送中…")).toBe(false);
  expect(app.shows("text:第二条消息")).toBe(true);
});

test("A missing receipt keeps text editable without resending it", async () => {
  const app = await open("./testing/IslandChatApp.tsx");
  await app.waitFor("id:seed-chat");
  await app.press("id:seed-chat");
  await app.press("id:im-spaces");
  await app.press("id:im-space-dm:friend");
  await app.type("id:community-chat-input", "hello");
  await app.press("id:community-chat-send");
  await app.waitFor("text:发送中…");
  await app.press("id:fail");
  await app.waitFor("id:im-edit-unconfirmed");
  await app.press("id:im-edit-unconfirmed");
  expect(app.value("id:community-chat-input")).toBe("hello");
  expect(app.shows("text:1 次请求")).toBe(true);
});
