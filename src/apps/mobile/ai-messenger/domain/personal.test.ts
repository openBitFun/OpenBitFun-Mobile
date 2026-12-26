import test from "node:test";
import assert from "node:assert/strict";
import { hostPresence, personalWork, issuesFor, trackingGoal } from "./personal.ts";
import { githubMessage, type Job, type Snapshot } from "./plugins.ts";

test("avatar status reflects actual work, pending choices and scheduled follow-ups", () => {
  const job: Job = { id: "19", title: "dates", target: "demo/app #19 · abc", kind: "pr",
    status: "running", url: "", revision: "v1", updated: 1 };
  const data: Snapshot = { plugins: [], jobs: [job], chat: { model: "demo", persistent: true } };
  assert.equal(hostPresence(data, false).label, "正在审阅 #19");
  assert.equal(personalWork(data).decisions.length, 0);
  job.status = "draft";
  job.author = "me";
  job.publicationHeld = true;
  assert.match(githubMessage(job).text, /还没发布/);
  assert.equal(hostPresence(data, false).label, "1 项等你决定");
  job.status = "ready";
  job.quiet = true;
  data.watches = [{ due: 1 }];
  assert.equal(hostPresence(data, false).label, "跟进中 · 1 项");
  assert.equal(hostPresence(null, false).label, "主机已断开");
});

test("a verified PR and the proposed fix for its issue share one decision only for the matching revision", () => {
  const pr: Job = { id: "pr", kind: "pr", url: "https://github.com/o/r/pull/19", target: "o/r #19",
    title: "fix", status: "draft", updated: 1, revision: "a", head: "abc" };
  const issue: Job = { id: "issue", kind: "issue", url: "https://github.com/o/r/issues/20", target: "o/r #20",
    title: "wrong date", status: "todo", updated: 1, revision: "b",
    related: { number: 19, title: pr.title, head: "abc", url: pr.url, draft: true },
    repair: { repo: "o/r", path: "date.ts", stage: "proposed", line: 1, base: "x", before: "", after: "", branch: "", report: "" } };
  const data: Snapshot = { jobs: [issue, pr], plugins: [], chat: { model: "demo", persistent: true } };
  assert.equal(hostPresence(data, false).label, "1 项等你决定");
  assert.deepEqual(personalWork(data).decisions, [pr]);
  assert.deepEqual(issuesFor(pr, data.jobs), [issue]);
  pr.head = "changed";
  assert.equal(personalWork(data).decisions.length, 2);
  pr.head = "abc";
  pr.quiet = true;
  assert.deepEqual(personalWork(data).decisions, [issue]);
  pr.quiet = false;
  issue.repair!.stage = "uncertain";
  assert.equal(personalWork(data).decisions.length, 2);
  issue.status = "failed";
  assert.equal(personalWork(data).decisions.length, 2);
});

test("progress only suggests a unique active goal in the matching repo", () => {
  const note = { number: 19, url: "https://github.com/demo/mobile/pull/19" };
  const step = { text: "确认 PR #19 的测试", done: false };
  const goal = { title: "周五发版", state: "active" as const, id: 1, steps: [step], version: 1 };
  const data: Snapshot = { plugins: [{ name: "GitHub", scope: "demo/mobile", detail: "" }],
    jobs: [], personal: { goals: [goal], turns: [], activity: [] } };
  assert.equal(trackingGoal(data, note), goal);
  assert.equal(trackingGoal(data, { ...note, url: "https://github.com/other/repo/pull/19" }), undefined);
  step.done = true;
  assert.equal(trackingGoal(data, note), undefined);
  step.done = false;
  step.text = "核对 #190 和 other/repo#19";
  assert.equal(trackingGoal(data, note), undefined);
  step.text = "测试 #19";
  data.personal!.goals.push({ ...goal, id: 2 });
  assert.equal(trackingGoal(data, note), undefined);
});
