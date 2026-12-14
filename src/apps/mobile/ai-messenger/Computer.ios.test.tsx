import { expect, open, test } from "nsh/test";

test("a desktop session title can be added to an existing Bifang draft", async () => {
  const app = await open("./testing/ComputerApp.tsx");
  async function tap(selector: string) {
    await app.waitFor(selector);
    await app.press(selector);
  }
  await tap("id:open-conversations");
  await tap("text:我的设置");
  await tap("id:me-row-account");
  await tap("text:查找电脑上的工作");
  await app.paste("id:work-query-laptop", { text: "重连" });
  await tap("text:查找");
  await app.waitFor("text:重试");
  await app.screenshot(".nsh/review/computer-error-after.png");
  await tap("text:重试");
  await app.waitFor("id:session-draft-review");
  expect(app.shows("text:整理下周用户访谈提纲")).toBe(false);
  expect(app.shows("text:不相关的会话")).toBe(false);
  expect(app.shows("text:内部摘要")).toBe(false);
  await app.screenshot(".nsh/review/work-match.png");
  await tap("id:session-draft-review");
  const input = "id:chat-message-input";
  await app.waitFor(input);
  expect(app.value(input)).toBe("周五前要确认的事项\n\n关于「工作 MacBook · 移动端」的会话「梳理上线前的离线重连与消息送达问题」，请帮我梳理下一步。");
  await app.screenshot(".nsh/review/computer-draft.png");
  const original = app.value(input);
  await tap("id:open-conversations");
  await tap("text:我的设置");
  await tap("id:me-row-account");
  await tap("text:查找电脑上的工作");
  await app.paste("id:work-query-laptop", { text: "重连" });
  await tap("text:查找");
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
  await tap("id:open-conversations");
  await tap("text:我的设置");
  await tap("id:me-row-account");
  await tap("id:relay-refresh-devices");
  await app.waitFor("text:刷新失败，以下是上次同步的电脑。");
  await app.screenshot(".nsh/review/stale-after.png");
  expect(app.shows("text:工作 MacBook")).toBe(true);
  expect(app.shows("text:在线")).toBe(false);
  expect(app.shows("text:离线")).toBe(false);
  expect(app.shows("text:查找电脑上的工作")).toBe(false);
  expect(app.texts().some(t => t.includes("可按需查看会话"))).toBe(false);
  await tap("id:relay-refresh-devices");
  await app.waitFor("text:在线");
  await app.waitFor("text:查找电脑上的工作");
}, 60000);

test("desktop lookup waits for explicit search and limits broad results", async () => {
  const app = await open("./testing/ComputerApp.tsx");
  const input = "id:work-query-laptop";
  async function tap(selector: string) {
    await app.waitFor(selector);
    await app.press(selector);
  }
  await tap("id:open-conversations");
  await tap("text:我的设置");
  await tap("id:me-row-account");
  await tap("text:查找电脑上的工作");
  await app.waitFor(input);
  expect(app.shows("text:浏览")).toBe(true);
  await app.paste(input, { text: "设计" });
  expect(app.shows("text:需求讨论")).toBe(false);
  await tap("text:查找");
  await tap("text:重试");
  await app.waitFor("id:session-draft-design-2");
  expect(app.shows("id:session-draft-design-3")).toBe(false);
  await app.screenshot(".nsh/review/work-broad.png");
  await app.paste(input, { text: " 访谈总结" });
  expect(app.shows("id:session-draft-design-2")).toBe(false);
  await tap("text:查找");
  await app.waitFor("id:session-draft-design-3");
  await app.paste(input, { text: " 未匹配" });
  await tap("text:查找");
  await app.waitFor("text:没有找到相关工作，换个关键词试试。");
  await tap("text:收起查找");
  await tap("text:查找电脑上的工作");
  expect(app.value(input)).toBe("");
  await tap("text:浏览");
  await tap("text:查看更多");
  await app.waitFor("id:session-draft-review");
  expect(app.shows("text:不相关的会话")).toBe(false);
}, 60000);

test("save access locally, ignore stale refresh and discard an interrupted lookup after resume", async () => {
  const app = await open("./testing/ComputerApp.tsx");
  const access = "id:computer-access-laptop";
  const lookup = "text:查找电脑上的工作";
  async function tap(selector: string) {
    await app.waitFor(selector);
    await app.press(selector);
  }
  await tap("id:open-conversations");
  await tap("text:我的设置");
  await tap("id:me-row-account");
  await tap("id:relay-refresh-devices");
  await app.waitFor("text:刷新失败，以下是上次同步的电脑。");
  expect(app.layout(access)!.height >= 44).toBe(true);
  await tap(access);
  await app.waitFor("text:保存中…");
  await expect(app.press(access)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  await app.waitFor("text:未能暂停，仍允许访问。请重试。");
  expect(app.shows("text:恢复访问")).toBe(false);
  await app.screenshot(".nsh/review/pause-error.png");
  await tap(access);
  await app.waitFor("text:已暂停访问");
  expect(app.shows("text:在线")).toBe(false);
  await app.screenshot(".nsh/review/pause-after.png");
  await tap("id:relay-refresh-devices");
  await app.waitFor("text:在线");
  expect(app.shows(lookup)).toBe(false);
  await tap(access);
  await tap(lookup);
  await tap("text:浏览");
  await app.waitFor("text:正在查找…");
  await tap(access);
  await app.waitFor("text:恢复访问");
  await tap(access);
  await tap(lookup);
  await app.wait(1900);
  expect(app.shows("text:需求讨论")).toBe(false);
  expect(app.shows("text:正在查找…")).toBe(false);
  await tap("text:浏览");
  await app.waitFor("text:需求讨论");
}, 60000);
