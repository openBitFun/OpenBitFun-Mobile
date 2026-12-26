import test from "node:test";
import assert from "node:assert/strict";
import { clockTime, digestLink, digestSummary, nextCheck, type BriefingPlan } from "./briefing.ts";

test("briefing time accepts a phone keypad and keeps the host calendar day", () => {
  for (const value of ["805", "0805", "8:05", "08：05"]) assert.equal(clockTime(value), "08:05");
  for (const value of ["8:5", "2360", "24:00", "8pm", ""]) assert.equal(clockTime(value), null);
  const plan: BriefingPlan = { enabled: true, time: "08:30", nextDay: "2026-12-21", version: 2, source: "both",
    due: false, timeZone: "Asia/Shanghai", days: "weekdays" };
  assert.equal(nextCheck(plan), "12 月 21 日 08:30");
  assert.equal(nextCheck({ ...plan, due: true }), "等待同步");
  assert.equal(nextCheck({ ...plan, nextDay: null, enabled: false }), "已暂停");
});

test("only open a link to the original provider's PR or mail thread", () => {
  const merge = { kind: "merge" as const, title: "example", target: "repo", url: "https://github.com/demo/app/pull/4" };
  const mail = { ...merge, kind: "mail" as const, url: "https://mail.google.com/mail/u/?authuser=demo%40example.test#all/abc" };
  assert.equal(digestLink(merge), merge.url);
  assert.equal(digestLink(mail), mail.url);
  for (const url of [mail.url, "https://github.com/login", "https://github.com@evil.test/demo/app/pull/4",
    "https://evil.test@github.com/demo/app/pull/4", "http://github.com/demo/app/pull/4", "invalid"]) {
    assert.equal(digestLink({ ...merge, url }), undefined);
  }
  assert.equal(digestLink({ ...mail, url: merge.url }), undefined);
  const digest = { day: "2026-12-21", created: 1, mailCount: 0, githubCount: 0, body: "" };
  assert.match(digestSummary({ ...digest, unavailable: ["Gmail"] }), /已同步/);
  assert.equal(digestSummary({ ...digest, githubCount: 1 }), "1 个 PR 已合入");
});
