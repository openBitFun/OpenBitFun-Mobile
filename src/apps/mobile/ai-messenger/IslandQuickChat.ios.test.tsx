import { expect, open, test } from "nsh/test";

async function island() {
  const app = await open("./testing/IslandQuickChatApp.tsx");
  await app.waitFor("id:seed");
  await app.press("id:seed");
  await app.waitFor("id:actor");
  return app;
}

test("A mention fills the lobby draft only, and switching to a private chat never sends or mixes drafts", async () => {
  const app = await island();
  await app.press("id:actor");
  await app.waitFor("text:私信 2");
  await app.press("id:island-mention");
  await app.waitFor("id:island-chat-input");
  expect(app.value("id:island-chat-input")).toBe("一起走 @木棉 ");
  await app.press("id:island-chat-close");
  await app.waitFor("text:尚未发送");
  await app.press("id:actor");
  await app.press("id:island-actor-dm");
  await app.waitFor("text:私信 · 木棉");
  expect(app.value("id:island-chat-input")).toBe("");
  await app.paste("id:island-chat-input", { text: "灯塔见" });
  await app.compose("id:island-chat-input", "nihao");
  await app.press("id:island-chat-switch");
  await app.waitFor("text:社区大厅");
  expect(app.value("id:island-chat-input")).toBe("一起走 @木棉 ");
  await app.press("id:island-chat-switch");
  await app.waitFor("text:私信 · 木棉");
  expect(app.value("id:island-chat-input")).toBe("灯塔见");
  await app.press("id:island-chat-send");
  await app.waitFor("text:灯塔见");
  await app.press("id:island-chat-expand");
  await app.waitFor("text:dm:friend / 灯塔见");
  expect(app.shows("text:dm:friend")).toBe(true);
});

test("Replying to a character uses the current lobby message and a real IM quote", async () => {
  const app = await island();
  await app.press("id:actor");
  await app.press("id:island-actor-reply");
  await app.waitFor("text:回复 木棉 · @小屿 一起去灯塔吗？");
  await app.press("id:island-chat-send");
  expect(app.value("id:island-chat-input")).toBe("");
  await app.press("id:island-chat-close");
  await app.waitFor("text:lobby / > @木棉 @小屿 一起去灯塔吗？\n一起走");
});

test("A private island banner hides the message until the player opens it", async () => {
  const app = await island();
  await app.press("id:actor");
  await app.press("id:community-npc-card-close");
  await app.waitFor("text:未查看会话");
  await app.press("id:notice");
  await app.waitFor("text:收到新的私信");
  expect(app.shows("text:等你来，我准备了桂花乌龙。")).toBe(false);
  expect(app.shows("text:木棉 发来私信")).toBe(false);
  await app.press("id:im-notification-open");
  await app.waitFor("text:私信 · 木棉");
  await app.waitFor("text:等你来，我准备了桂花乌龙。");
  await app.press("id:island-chat-close");
  await app.waitFor("text:已查看 dm:friend");
});

test("Asking a resident's assistant for confirmation stays inside their DM", async () => {
  const app = await island();
  await app.press("id:actor");
  await app.press("id:island-actor-relay");
  await app.paste("id:island-actor-relay-input", { text: "晚点见可以吗？" });
  await app.press("id:island-actor-relay-confirm");
  await app.press("id:island-actor-relay-send");
  await app.waitFor("id:island-mention");
  await app.press("id:community-npc-card-close");
  await app.waitFor("text:dm:friend / bf:1:relay_approval");
});

test("A quick thumbs up references the server message and leaves text in the draft", async () => {
  const app = await island();
  await app.press("id:lobby");
  await app.waitFor("id:island-like-im-9-0123456789abcdef01234567");
  await app.press("id:island-like-im-9-0123456789abcdef01234567");
  expect(app.value("id:island-chat-input")).toBe("一起走 ");
  await app.press("id:island-chat-close");
  await app.waitFor("text:lobby / obf:1:emoji:im-9-0123456789abcdef01234567");
});

// Requires the iOS GPU host. Exercise live projections, not the fixture shortcuts.
test("Moving island markers keep their tap targets for replies and DMs", async () => {
  const app = await island();
  await app.waitFor("id:island-speech-friend", { timeout: 12000 });
  await app.press("id:island-speech-friend");
  await app.waitFor("text:回复 木棉 · @小屿 一起去灯塔吗？");
  await app.press("id:island-chat-close");
  await app.wait(800);
  await app.press("id:island-actor-community:friend");
  await app.waitFor("id:island-actor-dm");
  await app.press("id:island-actor-dm");
  await app.waitFor("text:私信 · 木棉");
});
