import { expect, open, test } from "nsh/test";

test("Android opens the two service details, cancels host setup and returns to the catalog", async () => {
  const app = await open("./App.tsx");
  async function tap(id: string) {
    await app.waitFor("id:" + id);
    await app.press("id:" + id);
  }
  await tap("welcome-skip-login");
  await app.waitFor("id:chat-message-input");
  await app.screenshot(".nsh/review/android-chat.png");
  await app.setColorScheme("dark");
  await app.screenshot(".nsh/review/android-chat-dark.png");
  await app.setColorScheme("light");
  await tap("tab-此刻");
  await app.waitFor("id:now-body");
  await app.screenshot(".nsh/review/android-now.png");
  await tap("tab-我的");
  await app.waitFor("id:me-row-plugins");
  await app.screenshot(".nsh/review/android-me.png");
  await tap("me-row-plugins");
  await app.waitFor("id:connector-gmail");
  await app.screenshot(".nsh/review/android-connectors.png");
  await tap("connector-gmail");
  await app.waitFor("id:connector-connect-gmail");
  expect(app.texts()).toContain("邮件搜索");
  expect(app.texts()).not.toContain("Pull Requests");
  await app.screenshot(".nsh/review/android-gmail.png");
  await app.setColorScheme("dark");
  await app.screenshot(".nsh/review/android-gmail-dark.png");
  await app.setColorScheme("light");
  await tap("connector-connect-gmail");
  await app.waitFor("id:plugin-host");
  await app.screenshot(".nsh/review/android-host.png");
  await app.press("text:取消");
  await app.waitFor("id:plugin-host", { state: "gone" });
  await app.waitFor("id:connector-connect-gmail");
  await app.back();
  await tap("connector-github");
  await app.waitFor("id:connector-connect-github");
  expect(app.texts()).toContain("Pull Requests");
  expect(app.texts()).not.toContain("邮件搜索");
  await app.screenshot(".nsh/review/android-github.png");
  await app.back();
  await app.waitFor("id:connector-gmail");
}, 90000);
