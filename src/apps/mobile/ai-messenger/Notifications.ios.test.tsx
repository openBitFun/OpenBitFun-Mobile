import { expect, open, test } from "nsh/test";

async function openSettings(app: Awaited<ReturnType<typeof open>>) {
  await app.waitFor("id:welcome-skip-login");
  await app.press("id:welcome-skip-login");
  await app.waitFor("id:main-tab-bar");
  const bar = app.layout("id:main-tab-bar")!;
  await app.press("id:main-tab-bar", { position: {
    x: Math.round(bar.width * 0.5), y: Math.round(bar.height * 0.35),
  } });
  await app.waitFor("id:me-row-notifications");
  await app.press("id:me-row-notifications");
}

test("check reminder access without requesting permission or deleting anything", async () => {
  const app = await open("./App.tsx");
  await openSettings(app);
  await app.waitFor("text:清除本机对话记录");
  await app.waitUntil(() => app.texts().some(t => ["尚未申请", "未允许", "已允许", "静默通知", "临时允许"].includes(t)));
  expect(app.texts().some(t => /夜间免打扰|完成通知|确认请求提醒/.test(t))).toBe(false);
  await app.screenshot(".nsh/review/notifications.png");
  await app.press("text:清除本机对话记录");
  await app.waitFor("text:确认清除");
  await app.screenshot(".nsh/review/notifications-confirm.png");
  await app.press("text:取消");
  await app.waitFor("text:清除本机对话记录");
  await app.press("label:返回");
  await app.waitFor("id:me-row-notifications");
}, 60000);

test("a pending recovery stays accessible while reviewing local data", async () => {
  const app = await open("./testing/RecoveryApp.tsx");
  await openSettings(app);
  await app.waitFor("text:请先在「此刻」核对中断的操作。");
  expect(app.shows("text:清除本机对话记录")).toBe(false);
}, 60000);
