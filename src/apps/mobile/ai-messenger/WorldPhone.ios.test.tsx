import { expect, open, test } from "nsh/test";
import { windowLayout } from "./domain/windowLayout.ts";

test("Cold launch opens the message list and only starts the world on request", async () => {
  const app = await open("./App.tsx");
  await app.waitFor("id:im-conversations", { timeout: 15000 });
  expect(app.shows("id:world-stage")).toBe(false);
  expect(app.shows("id:character-creator-overlay")).toBe(false);
  await app.press("id:phone-tab-inbox");
  await app.press("id:inbox-guestbook");
  await app.waitFor("id:world-sheet-close");
  expect(app.shows("id:world-stage")).toBe(false);
  await app.press("id:world-sheet-close");
  await app.wait(400);
  await app.back();
  await app.press("id:phone-tab-assistant");
  await app.waitFor("id:chat-message-input");
  await app.type("id:chat-message-input", "周五的计划");
  await app.back();
  await app.waitFor("text:[草稿] 周五的计划");
  await app.press("id:phone-put-down");
  await app.waitFor("id:world-stage");
  await app.press("id:world-back-to-messages");
  await app.waitFor("id:phone-os-overlay", { timeout: 6000 });
  await app.wait(360);
  await app.waitFor("id:im-conversations");
  await app.press("id:phone-tab-assistant");
  expect(app.value("id:chat-message-input")).toBe("周五的计划");
});

test("A slow first frame keeps the island alive and hands off to the creator without a splash", async () => {
  const app = await open("./testing/SlowIslandApp.tsx");
  await app.waitFor("id:im-conversations", { timeout: 15000 });
  await app.press("id:phone-put-down");
  await app.waitFor("id:world-use-light-scene", { timeout: 10000 });
  expect(app.shows("id:slow-island")).toBe(true);
  expect(app.shows("id:world-splash-overlay")).toBe(true);
  expect(app.shows("id:character-creator-overlay")).toBe(false);
  expect(app.shows("id:world-web-loading")).toBe(false);
  await app.press("id:render-first-frame");
  await app.waitFor("id:creator-confirm", { timeout: 10000 });
  expect(app.shows("id:world-splash-overlay")).toBe(false);
  expect(app.shows("id:world-use-light-scene")).toBe(false);
  await app.press("id:world-back-to-messages");
  await app.waitFor("id:im-conversations", { timeout: 6000 });
}, 45000);

test("Light mode is optional while waiting for the first frame and still leads back to messages", async () => {
  const app = await open("./testing/SlowIslandApp.tsx");
  await app.waitFor("id:im-conversations", { timeout: 15000 });
  await app.press("id:phone-put-down");
  await app.waitFor("id:world-use-light-scene", { timeout: 10000 });
  await app.press("id:world-use-light-scene");
  expect(app.shows("id:slow-island")).toBe(false);
  await app.waitFor("id:world-web-ready", { timeout: 18000 });
  // The temporary back button stays on top until the opening camera move ends.
  await app.waitUntil(() => !app.shows("id:world-back-to-messages"), { timeout: 7000 });
  await app.waitFor("id:world-phone-button", { timeout: 5000 });
  await app.press("id:world-phone-button");
  await app.waitFor("id:im-conversations", { timeout: 7000 });
}, 60000);

test("The phone waits for rendered frames and switches tabs after reopening", async () => {
  const app = await open("./testing/WorldPhoneApp.tsx");
  await app.press("id:open-phone");
  await app.wait(440);
  await app.press("id:phone-ready");
  await app.wait(360);
  expect(app.shows("id:phone-put-down")).toBe(true);
  await app.press("id:phone-put-down");
  await app.waitFor("id:open-phone", { timeout: 1500 });
  expect(app.shows("id:phone-os-overlay")).toBe(false);
  await app.press("id:instant-phone");
  await app.waitFor("id:phone-put-down");
  expect(app.shows("id:phone-ready")).toBe(false);
  await app.waitFor("id:main-tab-bar");
  const viewport = app.layout("id:phone-os-overlay");
  if (!viewport) throw new Error("Missing phone viewport");
  const split = windowLayout(viewport).sidebarWidth > 0;
  expect(app.shows("id:im-sidebar")).toBe(split);
  for (const index of [1, 2, 3, 0]) {
    // The bar moves from the sidebar to the full window on the other tabs.
    const bar = app.layout("id:main-tab-bar");
    if (!bar) throw new Error("Missing native tab bar");
    // UIKit hit-tests the floating bar in its own inset bounds.
    await app.press("id:main-tab-bar", { position: {
      x: Math.round(bar.width * 0.84 * ((index + 0.5) / 4)), y: Math.round(bar.height * 0.38),
    } });
    await app.waitFor(["id:im-conversations", "id:community-sheet", "text:此刻", "id:me-row-account"][index]);
  }
  for (const tab of ["inbox", "assistant"]) {
    await app.press("id:phone-tab-" + tab);
    await app.waitFor(tab === "assistant" ? "id:phone-assistant-tab" : "id:inbox-guestbook");
    expect(app.shows("id:phone-assistant-tab")).toBe(tab === "assistant");
    expect(app.shows("id:phone-put-down")).toBe(split);
    // UIKit keeps the root list mounted behind a compact detail page.
    expect(app.shows("id:im-sidebar")).toBe(split);
    await app.back();
    await app.waitFor(split ? "id:im-detail-placeholder" : "id:phone-put-down");
  }
});

test("A missed last frame does not trap the player in the phone transition", async () => {
  const app = await open("./testing/WorldPhoneApp.tsx");
  await app.press("id:open-phone");
  await app.wait(4030);
  expect(app.shows("id:phone-ready")).toBe(false);
  await app.press("id:phone-put-down");
  await app.wait(1700);
  expect(app.shows("id:phone-lowering")).toBe(true);
  await app.wait(2400);
  expect(app.shows("id:open-phone")).toBe(true);
});

// Paste committed drafts. On a Pinyin keyboard app.type can leave the text
// marked until a candidate is chosen. Exercise that state with compose below.
test("Recycled chat bubbles and drafts remain in the correct conversation", async () => {
  const app = await open("./testing/IslandChatApp.tsx");
  await app.waitFor("id:seed-chat");
  await app.press("id:seed-chat");
  await app.waitFor("text:在灯塔集合");
  await app.paste("id:community-chat-input", { text: "大厅草稿" });
  await app.press("id:im-spaces");
  await app.type("id:im-search", "木");
  await app.press("id:im-space-dm:friend");
  await app.waitFor("text:私信里的约定");
  expect(app.shows("text:在灯塔集合")).toBe(false);
  expect(app.value("id:community-chat-input")).toBe("");
  await app.paste("id:community-chat-input", { text: "私信草稿" });
  await app.compose("id:community-chat-input", "nihao");
  await app.press("id:im-chat-back");
  await app.waitFor("text:在灯塔集合");
  expect(app.shows("text:私信里的约定")).toBe(false);
  expect(app.value("id:community-chat-input")).toBe("大厅草稿");
});

test("The lobby echoes text and releases the composer before either acknowledgement", async () => {
  const app = await open("./testing/IslandChatApp.tsx");
  await app.waitFor("id:seed-chat");
  await app.press("id:seed-chat");
  await app.paste("id:community-chat-input", { text: "hello" });
  await app.press("id:community-chat-send");
  expect(app.value("id:community-chat-input")).toBe("");
  await app.waitFor("text:hello");
  await app.waitFor("text:发送中…");
  await app.paste("id:community-chat-input", { text: "第二条消息" });
  await app.press("id:community-chat-send");
  await app.waitFor("text:等待发送…");
  expect(app.shows("text:1 次请求")).toBe(true);
  await app.paste("id:community-chat-input", { text: "继续写草稿" });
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
  await app.paste("id:community-chat-input", { text: "hello" });
  await app.press("id:community-chat-send");
  await app.waitFor("text:发送中…");
  await app.press("id:fail");
  await app.waitFor("id:im-edit-unconfirmed");
  await app.press("id:im-edit-unconfirmed");
  expect(app.value("id:community-chat-input")).toBe("hello");
  expect(app.shows("text:1 次请求")).toBe(true);
});

test("Message list opens the right community space and recovers drafts across list visits", async () => {
  const app = await open("./testing/WorldPhoneApp.tsx");
  await app.waitFor("id:seed-inbox");
  await app.press("id:seed-inbox");
  await app.waitFor("id:im-space-dm:friend");
  await app.type("id:im-search", "木棉");
  expect(app.shows("id:im-space-lobby")).toBe(false);
  await app.press("id:im-space-dm:friend");
  await app.waitFor("id:community-chat-input");
  await app.type("id:community-chat-input", "木棉的草稿");
  await app.back();
  await app.waitFor("text:[草稿] 木棉的草稿");
  await app.press("id:im-space-lobby");
  await app.waitFor("id:community-chat-input");
  expect(app.value("id:community-chat-input")).toBe("");
  await app.back();
  await app.press("id:im-space-dm:friend");
  expect(app.value("id:community-chat-input")).toBe("木棉的草稿");
});

test("Unread filters preserve counts and member profiles open the matching DM", async () => {
  const app = await open("./testing/WorldPhoneApp.tsx");
  await app.waitFor("id:seed-inbox");
  await app.press("id:seed-inbox");
  await app.waitFor("id:im-space-dm:friend");
  await app.press("id:im-filter-unread");
  expect(app.shows("id:im-space-dm:friend")).toBe(true);
  expect(app.shows("id:im-space-lobby")).toBe(false);
  await app.press("id:phone-tab-inbox");
  await app.press("id:inbox-mark-read");
  await app.back();
  await app.press("id:im-filter-unread");
  expect(app.shows("id:phone-tab-inbox")).toBe(false);
  expect(app.shows("id:im-space-dm:friend")).toBe(true);
  await app.press("id:im-filter-unread");
  await app.press("id:im-space-lobby");
  await app.press("id:im-lobby-members");
  await app.press("id:im-members-online");
  expect(app.shows("id:im-member-3")).toBe(false);
  await app.press("id:im-member-friend");
  await app.waitFor("text:等你来，我准备了桂花乌龙。");
  expect(app.shows("id:community-chat-input")).toBe(true);
});

test("Empty DMs stay searchable and a long assistant reply opens in the reader", async () => {
  const app = await open("./testing/WorldPhoneApp.tsx");
  await app.waitFor("id:seed-inbox");
  await app.press("id:seed-inbox");
  await app.waitFor("id:im-space-lobby");
  expect(app.shows("id:im-space-dm:4")).toBe(false);
  await app.type("id:im-search", "风铃");
  await app.press("id:im-space-dm:4");
  await app.waitFor("id:community-chat-input");
  await app.type("id:community-chat-input", "新私信草稿");
  await app.back();
  await app.waitFor("text:[草稿] 新私信草稿");
  await app.press("id:im-space-lobby");
  await app.waitFor("id:im-read-agent-1");
  await app.press("id:im-read-agent-1");
  await app.waitFor("id:im-close-reader");
  await app.waitFor("text:出发前");
  await app.press("id:im-close-reader");
  await app.waitFor("id:community-chat-input");
});

test("Native menu opens on a message and a back swipe restores the inbox", async () => {
  const app = await open("./testing/WorldPhoneApp.tsx");
  await app.waitFor("id:seed-inbox");
  await app.press("id:seed-inbox");
  await app.waitFor("id:im-space-dm:friend");
  await app.press("id:im-space-dm:friend");
  await app.waitFor("id:im-message-note-0");
  await app.wait(550);
  await app.longPress("id:im-message-note-0");
  await app.chooseMenuItem("回复");
  await app.waitFor("text:回复 @木棉");
  await app.drag("id:phone-swipe-edge", { x: 300, y: 0 });
  await app.waitUntil(() => !app.shows("id:community-chat-input"));
  await app.waitFor("id:im-conversations");
  await app.waitFor("id:main-tab-bar");
});

test("A cached conversation opens before sync and updates in place without marking it read", async () => {
  const app = await open("./testing/WorldPhoneApp.tsx");
  await app.waitFor("id:seed-cache");
  await app.press("id:seed-cache");
  await app.waitFor("id:im-space-dm:friend");
  expect(app.shows("id:im-join-community")).toBe(false);
  await app.press("id:im-space-dm:friend");
  await app.waitFor("id:im-cached-chat");
  await app.waitFor("text:缓存里的旧消息");
  expect(app.shows("id:community-chat-send")).toBe(false);
  await app.press("id:sync-inbox");
  await app.waitFor("text:等你来，我准备了桂花乌龙。");
  await app.waitFor("id:community-chat-input");
  expect(app.shows("id:im-cached-chat")).toBe(false);
  expect(app.shows("text:缓存里的旧消息")).toBe(false);
});

test("A displaced IM session keeps history readable and requires an explicit switch", async () => {
  const app = await open("./testing/WorldPhoneApp.tsx");
  await app.waitFor("id:seed-displaced");
  await app.press("id:seed-displaced");
  await app.waitFor("id:im-move-here");
  await app.press("id:im-space-dm:friend");
  await app.waitFor("text:等你来，我准备了桂花乌龙。");
  await app.waitFor("id:im-cached-chat");
  expect(app.shows("id:im-move-here")).toBe(true);
  expect(app.shows("id:community-chat-input")).toBe(false);
});

test("Foreground DM alerts deduplicate, open the sender and stay quiet inside the same chat", async () => {
  const app = await open("./testing/WorldPhoneApp.tsx");
  await app.waitFor("id:seed-notices");
  await app.press("id:seed-notices");
  await app.waitFor("id:im-conversations");
  await app.press("id:simulate-dm");
  await app.waitFor("id:im-notification-open");
  await app.waitFor("text:动态 1 · 未读 2");
  await app.press("id:im-notification-open");
  await app.waitFor("id:im-message-note-0");
  await app.press("id:simulate-dm");
  expect(app.shows("id:im-notification-open")).toBe(false);
  expect(app.shows("text:动态 1 · 未读 2")).toBe(true);
});

test("Message settings toggle quiet mode without prompting for OS access", async () => {
  const app = await open("./testing/WorldPhoneApp.tsx");
  await app.waitFor("id:notification-preferences");
  await app.press("id:notification-preferences");
  await app.waitFor("id:im-notify-quiet");
  await app.press("id:im-notify-quiet");
  await app.waitFor("text:提醒暂停");
  await app.press("id:im-notify-quiet");
  await app.waitFor("text:提醒正常");
});
