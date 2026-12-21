import { expect, open, test } from "nsh/test";

const origin = "https://host.example.test";
const list = "GET " + origin + "/api/jobs?offset=0";

async function login(app: Awaited<ReturnType<typeof open>>) {
  await app.waitFor("id:welcome-skip-login");
  await app.press("id:welcome-skip-login");
  await app.waitFor("id:tab-我的");
  await app.press("id:tab-我的");
  await app.press("id:me-row-plugins");
  await app.press("id:connector-host-settings");
  await app.waitFor("id:plugin-host");
  await app.type("id:plugin-host", origin);
  await app.type("id:plugin-token", "test-only");
  await app.press("id:plugin-login");
}

test("GitHub authorization resumes the original draft and asks before publishing", async () => {
  let authorized = false;
  let writes = 0;
  const job = { id: "1", title: "Fix parser", target: "demo/app #4", kind: "pr",
    url: "https://github.com/demo/app/pull/4", body: "检查空输入", author: "bitfun-ai" };
  const app = await open("./App.tsx", { platform: "android", network: {
    [list]: () => ({ body: { plugins: [], jobs: [{ ...job, revision: authorized ? "2" : "1",
      connect: authorized ? undefined : "bitfun", status: writes ? "published" : authorized ? "draft" : "needs_permission" }] } }),
    ["POST " + origin + "/api/connect/bitfun"]: { body: { location: "https://github.com/login/oauth/authorize?state=test" } },
    ["POST " + origin + "/api/jobs/1/publish"]: () => { writes++; return { body: { ok: true } }; }
  } });
  await login(app);
  await app.waitFor("等待授权");
  await app.press("登录 bitfun-ai 并授权评论");
  await app.waitUntil(() => app.openedUrls().length === 1);
  await app.setLifecycle("background");
  authorized = true;
  await app.setLifecycle("active");
  await app.waitFor("发布账号 · bitfun-ai");
  expect(app.texts()).toContain("检查空输入");
  await app.press("发布到 GitHub");
  expect(writes).toBe(0);
  await app.press("确认发布评论");
  await app.waitFor("已发布");
  expect(writes).toBe(1);
}, 30000);

test("expired host access asks for login again and clears its old key", async () => {
  const app = await open("./App.tsx", { platform: "android", network: { [list]: { status: 401, body: {} } } });
  await login(app);
  await app.waitFor("登录失效，请重新输入主机密钥");
  expect(app.value("id:plugin-token")).toBe("");
  expect(app.enabled("id:plugin-login")).toBe(false);
}, 30000);

test("connector catalog opens a provider detail and host setup sheet", async () => {
  const app = await open("./App.tsx", { platform: "android" });
  await app.waitFor("id:welcome-skip-login");
  await app.press("id:welcome-skip-login");
  await app.waitFor("id:tab-我的");
  await app.press("id:tab-我的");
  await app.press("id:me-row-plugins");
  await app.waitFor("id:connector-github");
  await app.press("id:connector-github");
  await app.waitFor("id:connector-connect-github");
  expect(app.texts()).toContain("Pull Requests");
  expect(app.texts()).toContain("评论与 Review");
  expect(app.texts()).not.toContain("收件箱与邮件动态");
  await app.press("id:connector-connect-github");
  await app.waitFor("id:plugin-host");
}, 30000);

test("connector details keep provider permissions scoped to the selected service", async () => {
  const app = await open("./App.tsx", { platform: "android" });
  await app.waitFor("id:welcome-skip-login");
  await app.press("id:welcome-skip-login");
  await app.waitFor("id:tab-我的");
  await app.press("id:tab-我的");
  await app.press("id:me-row-plugins");
  await app.waitFor("id:connector-gmail");
  await app.press("id:connector-gmail");
  await app.waitFor("id:connector-connect-gmail");
  expect(app.texts()).toContain("收件箱");
  expect(app.texts()).toContain("邮件搜索");
  expect(app.texts()).not.toContain("Pull Requests");
}, 30000);
