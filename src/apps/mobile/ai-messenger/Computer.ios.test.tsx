import { expect, open, test } from "nsh/test";

test("a desktop session title can be added to an existing Bifang draft", async () => {
  const app = await open("./testing/ComputerApp.tsx");
  async function tap(selector: string) {
    await app.waitFor(selector);
    await app.press(selector);
  }
  await tap("text:设备");
  await tap("text:查看会话");
  await app.waitFor("text:重试读取会话");
  await app.screenshot(".nsh/review/computer-error-after.png");
  await tap("text:重试读取会话");
  await app.waitFor("text:整理下周用户访谈提纲");
  expect(app.shows("text:不相关的会话")).toBe(false);
  expect(app.shows("text:内部摘要")).toBe(false);
  await app.screenshot(".nsh/review/computer-after.png");
  await tap("id:session-draft-review");
  const input = "id:chat-message-input";
  await app.waitFor(input);
  expect(app.value(input)).toBe("周五前要确认的事项\n\n关于「工作 MacBook · 移动端」的会话「梳理上线前的离线重连与消息送达问题」，请帮我梳理下一步。");
  await app.screenshot(".nsh/review/computer-draft.png");
  const original = app.value(input);
  await tap("id:open-conversations");
  await tap("text:此刻");
  await tap("text:设备");
  await tap("text:查看会话");
  await tap("id:session-draft-review");
  await app.waitFor(input);
  expect(app.value(input)).toBe(original);
}, 60000);

test("cached computer names stay visible without claiming live presence after refresh fails", async () => {
  const app = await open("./testing/ComputerApp.tsx");
  async function tap(selector: string) {
    await app.waitFor(selector);
    await app.press(selector);
  }
  await tap("text:设备");
  await tap("text:刷新");
  await app.waitFor("text:刷新失败，以下是上次同步的电脑。");
  await app.screenshot(".nsh/review/stale-after.png");
  expect(app.shows("text:工作 MacBook")).toBe(true);
  expect(app.shows("text:在线")).toBe(false);
  expect(app.shows("text:离线")).toBe(false);
  expect(app.shows("text:查看会话")).toBe(false);
  expect(app.texts().some(t => t.includes("可按需查看会话"))).toBe(false);
  await tap("text:刷新");
  await app.waitFor("text:在线");
  await app.waitFor("text:查看会话");
}, 60000);
