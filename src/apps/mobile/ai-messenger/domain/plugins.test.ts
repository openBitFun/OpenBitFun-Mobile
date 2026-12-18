import assert from "node:assert/strict";
import test from "node:test";
import { allowedLink, hostOrigin, pluginAuthRequired, pluginIntent } from "./plugins.ts";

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
