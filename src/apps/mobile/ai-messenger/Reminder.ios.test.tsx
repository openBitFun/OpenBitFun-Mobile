import { expect, open, test } from "nsh/test";

test("a failed reminder read never looks empty and scheduling refreshes the open feed", async () => {
  const app = await open("./testing/ReminderApp.tsx");
  await app.waitFor("text:暂时无法读取本机提醒。");
  expect(app.shows("text:暂时没有待处理的事")).toBe(false);
  await app.press("id:retry-reminders");
  await app.waitFor("text:暂时没有待处理的事");
  await app.press("id:scheduled");
  await app.waitFor("id:cancel-reminder-review");
  expect(app.shows("text:暂时没有待处理的事")).toBe(false);
  await app.screenshot(".nsh/review/reminder.png");
  await app.press("id:cancel-reminder-review");
  await app.waitFor("text:取消失败，请重试。");
  await app.press("id:cancel-reminder-review");
  await app.waitFor("text:暂时没有待处理的事");
  expect(app.shows("id:cancel-reminder-review")).toBe(false);
}, 60000);
