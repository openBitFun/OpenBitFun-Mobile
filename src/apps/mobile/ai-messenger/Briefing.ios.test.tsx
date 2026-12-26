import { expect, open, test } from "nsh/test";

test("open a historical briefing, preview without sending, edit and pause the schedule from Now", async () => {
  const origin = "https://host.example.test";
  const now = Date.now();
  let briefing = { enabled: true, version: 2, days: "weekdays", source: "both", time: "08:30",
    timeZone: "Asia/Shanghai", nextDay: "2026-12-22", due: false };
  const digest = { created: now, day: "2026-12-21", githubCount: 1, mailCount: 2, body: "", entries: [
    { kind: "merge", target: "demo/mobile #42", title: "修复离线时草稿丢失的问题",
      summary: "切换网络后，未发送的内容会留在输入框里。", url: "https://github.com/demo/mobile/pull/42" },
    { kind: "mail", target: "林晓", at: "2026-12-21T00:05:00Z", title: "周三的设计评审改到下午三点", url: "https://mail.google.com/mail/u/?authuser=demo#all/abcd" },
    { kind: "mail", target: "测试团队", at: "2026-12-20T23:38:00Z", title: "iOS 新版本测试邀请", url: "https://mail.google.com/mail/u/?authuser=demo#all/abce" }
  ] };
  const previous = { ...digest, day: "2026-12-18", mailCount: 0, entries: [{ ...digest.entries[0], title: "改进语音输入" }] };
  const app = await open("./testing/BriefingApp.tsx", { platform: "ios", network: {
    ["GET " + origin + "/api/jobs?offset=0"]: () => ({ body: { plugins: [
      { name: "GitHub", scope: "demo/mobile", checked: now }, { name: "Gmail", scope: "demo@example.test", checked: now }
    ], jobs: [], briefing, digest,
      personal: { goals: [], activity: [], turns: [] }, chat: { model: "demo", persistent: true, concurrent: true } } }),
    ["GET " + origin + "/api/chat"]: { body: { items: [{ key: "digest:2026-12-18", at: now - 90000, digest: previous },
      { key: "turn:plan", at: now, turn: { id: "plan", message: "工作日早上八点半给我发晨报", status: "completed",
        created: now, finished: now + 50, briefing: true,
        reply: "周一至周五 08:30（北京时间），我会整理已同步的 GitHub 合入和 Gmail 新邮件。下次是 12 月 22 日。没新动态就不打扰你。" } }
    ], next: null } },
    ["GET " + origin + "/api/briefing/preview"]: { body: digest },
    ["POST " + origin + "/api/briefing"]: req => {
      const change = JSON.parse(req.body!);
      briefing = { ...briefing, ...change, version: change.version + 1 };
      return { body: briefing };
    }
  } });
  async function capture(name: string) {
    try {
      await app.screenshot(".nsh/review/briefing-" + name + ".png");
      await app.wait(400);
    } catch (error) {
      if (!String(error).includes("a screenshot needs a real platform")) throw error;
    }
  }
  await app.waitFor("id:chat-digest");
  await app.waitFor("id:chat-briefing-plan");
  await capture("chat");
  await app.press("id:chat-briefing-plan");
  await app.waitFor("id:briefing-edit");
  await app.back();
  await app.waitFor("id:chat-digest");
  await app.press("id:chat-digest");
  await app.waitFor("GitHub 合入 · 1");
  await app.waitFor("改进语音输入");
  expect(app.shows("iOS 新版本测试邀请")).toBe(false);
  await app.back();
  await app.waitFor("id:bifang-window");
  await app.press("id:bifang-window");
  await app.waitFor("id:open-briefing");
  await app.press("id:open-briefing");
  await app.waitFor("id:briefing-preview");
  await capture("plan");
  await app.press("id:briefing-preview");
  await app.waitFor("iOS 新版本测试邀请");
  await capture("preview");
  expect(app.requests().filter(r => r.method === "POST").length).toBe(0);
  await app.back();
  await app.waitFor("id:briefing-edit");
  await app.press("id:briefing-edit");
  await app.waitFor("id:briefing-time");
  await app.clear("id:briefing-time");
  await app.type("id:briefing-time", "0915");
  expect(app.value("id:briefing-time")).toBe("0915");
  await app.press("id:briefing-github");
  await app.setColorScheme("dark");
  await capture("edit");
  await app.press("id:briefing-save");
  await app.waitFor("周一至周五 09:15");
  expect(briefing.source).toBe("github");
  await app.press("id:briefing-toggle");
  await app.waitFor("恢复晨报");
  await app.press("id:briefing-toggle");
  await app.waitFor("暂停晨报");
  expect(briefing.version).toBe(5);
}, 85000);
