import { expect, open, test } from "nsh/test";

test("a change links to its goal, stopping it leaves mail, one-off reminders and steps untouched", async () => {
  const base = "https://host.example.test/api/";
  const now = Date.now();
  const url = "https://github.com/demo/mobile/pull/19";
  let tracking = [
    { id: "pr19", kind: "pr", number: 19, url, target: "demo/mobile #19", title: "修复离线草稿丢失", checked: now, ci: "failed" },
    { id: "mail1", kind: "mail", thread: "t1", title: "周五的上线安排", owner: "demo@example.test", checked: now,
      url: "https://mail.google.com/mail/u/?authuser=demo#all/t1" }
  ];
  const app = await open("./testing/BriefingApp.tsx", { platform: "ios", network: {
    ["GET " + base + "jobs?offset=0"]: () => ({ body: { jobs: [], tracking,
      plugins: [{ name: "GitHub", scope: "demo/mobile", checked: now }], chat: { model: "demo", persistent: true },
      watches: [{ title: "复查发版清单", number: 8, due: now + 86400000 }],
      personal: { goals: [{ id: 1, version: 1, title: "准备周五发版", state: "active",
        steps: [{ text: "核对 #19 的检查结果", done: false }] }], activity: [], turns: [] } } }),
    ["GET " + base + "chat"]: { body: { items: [
      { key: "turn:tracking", at: now - 60000, turn: { id: "tracking", message: "帮我盯着 #19", status: "completed",
        created: now - 60000, finished: now - 59000,
        reply: "我会跟进 #19。检查有结果、有人评论，或 PR 合入、关闭时，我再告诉你。" } },
      { key: "update:check", at: now, update: { id: "check", at: now, mail: false, trackingId: "pr19", number: 19,
        url, body: "demo/mobile #19「修复离线草稿丢失」有新进展。a17bc803 的检查失败了（iOS 测试）。" } }
    ], next: null } },
    ["POST " + base + "tracking"]: req => {
      const body = JSON.parse(req.body!);
      if (body.action === "stop") tracking = tracking.filter(item => item.id !== body.id);
      return { body: { stopped: true } };
    }
  } });
  async function capture(name: string) {
    await app.wait(500);
    try { await app.screenshot(".nsh/review/tracking-" + name + ".png"); }
    catch (error) { if (!String(error).includes("a screenshot needs a real platform")) throw error; }
  }
  await app.waitFor("id:chat-stop-check");
  await capture("chat");
  await app.press("id:tracking-goal");
  await app.waitFor("id:step-1-0");
  await app.waitFor("id:tracking-pr19");
  await capture("now");
  await app.press("id:tracking-pr19");
  await app.waitFor("id:stop-tracking-pr19");
  await app.press("id:stop-tracking-pr19");
  await app.waitUntil(() => !app.shows("id:tracking-pr19"));
  expect(app.shows("id:tracking-mail1")).toBe(true);
  expect(app.shows("复查发版清单")).toBe(true);
  expect(app.shows("核对 #19 的检查结果")).toBe(true);
  expect(app.requests().filter(r => r.method === "POST").length).toBe(1);
}, 60000);
