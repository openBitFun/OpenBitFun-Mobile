import assert from "node:assert/strict";
import test from "node:test";
import { githubMessage, type Job, taskNotice, allowedLink, hostOrigin, pluginAuthRequired, pluginIntent, serviceState } from "./plugins.ts";

test("host addresses require TLS except the local loopback", () => {
  assert.equal(hostOrigin("https://agent.example.test/"), "https://agent.example.test");
  assert.equal(hostOrigin("http://127.0.0.1:8787"), "http://127.0.0.1:8787");
  assert.throws(() => hostOrigin("http://192.168.1.2:8787"), /无效/);
  assert.throws(() => hostOrigin("https://user:secret@example.test"), /无效/);
  assert.throws(() => hostOrigin("https://example.test/admin"), /无效/);
});

test("provider authorization and source links stay on their allowed origins", () => {
  assert.equal(allowedLink("https://github.com/login/oauth/authorize", "bitfun"),
    "https://github.com/login/oauth/authorize");
  assert.equal(allowedLink("https://accounts.google.com/o/oauth2/v2/auth", "gmail"),
    "https://accounts.google.com/o/oauth2/v2/auth");
  assert.throws(() => allowedLink("https://attacker.test", "github"), /无效/);
  assert.throws(() => allowedLink("https://mail.google.com@attacker.test", "gmail"), /无效/);
});

test("provider intent catches explicit GitHub and Gmail requests", () => {
  assert.equal(pluginIntent("Review this GitHub PR and post the feedback"), "github");
  assert.equal(pluginIntent("帮我看一下收件箱里的新邮件"), "gmail");
  assert.equal(pluginIntent("帮我写一份普通的项目总结"), null);
});

test("login cards require an assistant reply that reports a missing capability", () => {
  assert.equal(pluginAuthRequired("请先连接一台电脑，我才能读取这台机器上的 GitHub 会话"), true);
  assert.equal(pluginAuthRequired("已从 Mac 会话读取 PR 3937，并生成了审视结果"), false);
  assert.equal(pluginAuthRequired("GitHub 任务已完成"), false);
});

test("host readiness and another provider's grant never count as a service connection", () => {
  const plugin = { name: "Gmail", scope: "reader@example.test", detail: "", checked: 123 };
  assert.equal(serviceState(null, "gmail").connected, false);
  assert.equal(serviceState({ jobs: [], plugins: [plugin] }, "github").connected, false);
  const wrong = serviceState({ jobs: [], plugins: [{ ...plugin, connect: "github" }] }, "gmail");
  assert.equal(wrong.connect, undefined);
  assert.equal(wrong.label, "连接异常");
  assert.equal(serviceState({ jobs: [], plugins: [{ ...plugin, error: "offline" }] }, "gmail").connected, false);
  assert.equal(serviceState({ jobs: [], plugins: [{ ...plugin, connect: "search" }] }, "gmail").label, "需授权");
  assert.equal(serviceState({ jobs: [], plugins: [plugin] }, "gmail").connected, true);
});

test("GitHub alerts distinguish incoming tasks, results and failures without including the private draft", () => {
  const job = { id: "19", revision: "v", title: "Fix dates", target: "app/demo #19 · deadbeef",
    body: "private", url: "https://github.com/app/demo/pull/19", updated: 0, kind: "pr", status: "ready" } as const;
  assert.deepEqual(taskNotice(job), { id: "github:19", title: "PR 待审阅 · app/demo #19", body: "Fix dates" });
  assert.equal(taskNotice({ ...job, status: "running" }), undefined);
  assert.equal(taskNotice({ ...job, kind: "mail" }), undefined);
  assert.match(taskNotice({ ...job, status: "draft" })!.title, /审阅完成/);
  assert.match(taskNotice({ ...job, kind: "issue" })!.title, /新 Issue/);
  assert.match(taskNotice({ ...job, status: "failed" })!.title, /处理失败/);
});

test("GitHub messages offer only the decisions the current job supports", () => {
  const job: Job = { id: "j", revision: "1", updated: 1, url: "https://github.com/demo/app/pull/19",
    target: "demo/app #19 · 234fed", title: "Fix dates", kind: "pr", status: "ready" };
  assert.equal(githubMessage(job).dispatch, true);
  assert.equal(githubMessage(job).source, "demo/app · PR #19");
  assert.equal(githubMessage({ ...job, kind: "issue" }).dispatch, false);
  const draft: Job = { ...job, status: "draft", author: "alice", body: "毕方 · PR 审视 234fed\n\n修复了日期显示。" };
  assert.match(githubMessage(draft).text, /审阅意见写好了/);
  assert.equal(githubMessage(draft).decline, "不发布");
  assert.equal(githubMessage({ ...draft, readOnly: true }).decline, "结束任务");
  assert.equal(githubMessage({ ...draft, canMerge: true }).decline, "");
  for (const status of ["running", "queued", "published", "merged", "done", "uncertain", "merge_uncertain"] as const) {
    const next = githubMessage({ ...draft, status });
    assert.equal(next.decline, "");
    assert.equal(next.dispatch, false);
  }
});

test("a pending summary has no approval button and an update names its original title", () => {
  const job: Job = { id: "change", title: "fix(ui): show recent projects", url: "https://github.com/demo/app/pull/3",
    status: "ready", kind: "pr", target: "demo/app #3 · 33fff", revision: "updated", updated: 5,
    brief: { change: "commit", pending: true } };
  const pending = githubMessage(job);
  assert.match(pending.introduction, /新提交/);
  assert.ok(pending.introduction.includes(job.title));
  assert.equal(pending.dispatch, false);
  assert.equal(pending.action, "");
  const next = githubMessage({ ...job, brief: { change: "edited", pending: false, summary: "新增了回归测试。" } });
  assert.equal(next.summary, "新增了回归测试。");
  assert.equal(next.action, "批准审阅");
  assert.equal(next.dispatch, true);
  assert.equal(next.decline, "跳过");
  const fallback = githubMessage({ ...job, brief: { change: "received", pending: false, excerpt: "Fixes a crash" } });
  assert.match(fallback.summary, /原帖摘录/);
});

test("a verified related PR keeps the conversation informational and suppresses duplicate repair prompts", () => {
  const job: Job = { id: "i", kind: "issue", status: "ready", revision: "1", updated: 1,
    title: "dates", target: "demo/app #20", url: "https://github.com/demo/app/issues/20",
    related: { number: 19, url: "https://github.com/demo/app/pull/19", draft: true, head: "abc", title: "dates" },
    brief: { change: "received", pending: false, summary: "已有草稿 PR #19。" },
    repairOptions: { write: true, repo: "demo/app", path: "dates.js" } };
  const message = githubMessage(job);
  assert.equal(message.introduction, "");
  assert.equal(message.dispatch, false);
  assert.equal(message.action, "");
  assert.equal(taskNotice(job), undefined);
  assert.equal(taskNotice({ ...job, kind: "pr", quiet: true, related: undefined }), undefined);
  assert.throws(() => allowedLink("https://github.com", "compose"));
});
