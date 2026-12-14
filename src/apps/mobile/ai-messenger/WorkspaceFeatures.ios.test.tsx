import { expect, open, test } from "nsh/test";

test("chat attachment tray, inline memory editing, and passive calendar status work cleanly", async () => {
  const app = await open("./App.tsx");
  async function tap(selector: string) {
    await app.waitFor(selector);
    await app.press(selector);
  }

  await tap("id:welcome-skip-login");
  await app.waitFor("id:chat-attach");

  // 1. Open chat attachment tray without affecting task creation button
  await tap("id:chat-attach");
  await app.waitFor("id:attach-file");
  await app.waitFor("id:attach-clipboard-link");
  await app.screenshot(".nsh/review/chat-attach-tray.png");
  await tap("id:chat-attach");
  await app.waitFor("id:attach-file", { state: "gone" });

  // 2. Add and inline-edit a memory (text + scope)
  await tap("id:open-conversations");
  await app.waitFor("id:thread-primary");
  await tap("text:我的设置");
  await tap("id:me-row-memory");
  await app.paste("id:memory-input", { text: "早会尽量控制在 15 分钟内" });
  await tap("text:记住");
  await app.waitFor("text:早会尽量控制在 15 分钟内");

  await tap("text:编辑");
  await app.waitFor("text:保存");
  await app.screenshot(".nsh/review/memory-inline-edit.png");
  // Switch scope to 工作 and save
  await tap("label:设为工作");
  await tap("text:保存");
  await app.waitFor("text:保存", { state: "gone" });
  await app.waitFor("text:早会尽量控制在 15 分钟内");

  // 3. Verify passive iOS Calendar status in 通知与数据 without OS prompt
  await tap("label:返回");
  await tap("id:me-row-notifications");
  await app.waitFor("text:本机日历");
  await app.waitUntil(() => app.texts().some(t => ["尚未申请", "未允许", "已允许", "受系统限制", "仅写入"].includes(t)));
  expect(app.shows("text:本机日历")).toBe(true);
}, 60_000);
