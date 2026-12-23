import { expect, open, test } from "nsh/test";

test("a held review stays readable from chat and Now without exposing publication", async () => {
  const origin = "https://host.example.test";
  const now = Date.now();
  const job = { id: "19", title: "修正一周前的日期显示", target: "demo/app #19 · abcd1234",
    kind: "pr", status: "draft", updated: now, revision: "2", publicationHeld: true, author: "demo",
    url: "https://github.com/demo/app/pull/19", head: "abcd1234",
    brief: { change: "received", pending: false, summary: "这次改动修正了日期显示。8 天前的消息原来显示为两周前，改后会显示为一周前。" },
    body: "日期显示现在按完整周数计算。建议再核对刚好满两周的情况。" };
  const personal = {
    goals: [{ id: 1, version: 1, title: "准备发布新版本", state: "active", steps: [
      { text: "核对日期显示", done: true }, { text: "补充边界测试", done: false }] }],
    turns: [], activity: [{ seq: 2, at: now, subject: "demo/app #19", event: "hold", kind: "permission" },
      { seq: 1, at: now - 90000, subject: "demo/app #19", event: "draft", kind: "github", job: "19", version: "abcd1234" }]
  };
  const app = await open("./App.tsx", { platform: "android", network: {
    ["GET " + origin + "/api/jobs?offset=0"]: { body: { plugins: [], jobs: [job], personal,
      watches: [{ title: "支持组的回信", due: now + 3600000, thread: "support" }],
      chat: { model: "demo", persistent: true, concurrent: true } } },
    ["GET " + origin + "/api/chat"]: { body: { items: [
      { key: "job:19", at: now - 90000, job },
      { key: "turn:followup", at: now - 2000, turn: { id: "followup", message: "先别发布 #19", created: now - 2000,
        reply: "#19 已暂停后续发布、建 PR 和合入。已发出的请求无法撤回。", status: "completed" } }
    ], next: null } }
  } });
  async function capture(name: string) {
    try {
      await app.screenshot(".nsh/review/personal-" + name + ".png");
      await app.wait(1700);
    } catch (error) {
      if (!String(error).includes("a screenshot needs a real platform")) throw error;
    }
  }
  await app.waitUntil(() => app.shows("id:welcome-connect-host") || app.shows("id:tab-我的"));
  const firstRun = app.shows("id:welcome-connect-host");
  if (firstRun) await app.press("id:welcome-connect-host");
  else {
    await app.press("id:tab-我的");
    await app.waitFor("id:me-row-plugins");
    await app.press("id:me-row-plugins");
    await app.waitFor("id:connector-host-settings");
    await app.press("id:connector-host-settings");
  }
  await app.waitFor("id:plugin-host");
  await app.type("id:plugin-host", origin);
  await app.type("id:plugin-token", "test-only");
  await app.press("id:plugin-login");
  if (!firstRun) {
    await app.waitFor("id:host-open-chat");
    await app.press("id:host-open-chat");
  }
  await app.waitFor("id:chat-job-19");
  await capture("chat");
  await app.press("id:bifang-window");
  await app.waitFor("id:now-job-19");
  await capture("now");
  await app.setColorScheme("dark");
  await app.press("id:goal-1");
  await app.waitFor("id:step-1-1");
  await capture("goal-dark");
  await app.press("id:now-job-19");
  await app.waitFor("审阅结果");
  await capture("review-dark");
  expect(app.shows("发布审阅意见")).toBe(false);
  expect(app.shows("合并到 main")).toBe(false);
}, 55000);
