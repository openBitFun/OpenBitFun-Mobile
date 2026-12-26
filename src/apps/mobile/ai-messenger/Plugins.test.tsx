import { expect, open, test } from "nsh/test";

const origin = "https://host.example.test";
const list = "GET " + origin + "/api/jobs?offset=0";

async function openCatalog(app: Awaited<ReturnType<typeof open>>) {
  await app.waitUntil(() => app.shows("id:welcome-skip-login") || app.shows("id:tab-我的"));
  if (app.shows("id:welcome-skip-login")) await app.press("id:welcome-skip-login");
  await app.waitFor("id:tab-我的");
  await app.press("id:tab-我的");
  await app.press("id:me-row-plugins");
}

async function login(app: Awaited<ReturnType<typeof open>>, service?: "gmail" | "github") {
  await openCatalog(app);
  if (service) {
    await app.press("id:connector-" + service);
    await app.waitFor("id:connector-connect-" + service);
    await app.press("id:connector-connect-" + service);
  } else {
    await app.press("id:connector-host-settings");
  }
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
  await app.waitFor("id:connector-activity");
  await app.press("id:connector-activity");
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
  await openCatalog(app);
  await app.waitFor("id:connector-github");
  await app.press("id:connector-github");
  await app.waitFor("id:connector-connect-github");
  expect(app.texts()).toContain("Pull Requests");
  expect(app.texts()).toContain("评论与 Review");
  expect(app.texts()).not.toContain("收件箱");
  await app.press("id:connector-connect-github");
  await app.waitFor("id:plugin-host");
  await app.type("id:plugin-host", origin);
  await app.type("id:plugin-token", "test-only");
  await app.press("取消");
  await app.waitFor("id:plugin-host", { state: "gone" });
  await app.press("id:connector-connect-github");
  await app.waitFor("id:plugin-token");
  expect(app.value("id:plugin-token")).toBe("");
  expect(app.openedUrls().length).toBe(0);
}, 30000);

test("connector details keep provider permissions scoped to the selected service", async () => {
  const app = await open("./App.tsx", { platform: "android" });
  await openCatalog(app);
  await app.waitFor("id:connector-gmail");
  await app.press("id:connector-gmail");
  await app.waitFor("id:connector-connect-gmail");
  expect(app.texts()).toContain("收件箱");
  expect(app.texts()).toContain("邮件搜索");
  expect(app.texts()).not.toContain("Pull Requests");
}, 30000);

test("host setup continues Gmail authorization and refreshes that account on return", async () => {
  let authorized = false;
  const url = "https://accounts.google.com/o/oauth2/v2/auth?state=test";
  const app = await open("./App.tsx", { platform: "android", network: {
    [list]: () => ({ body: { jobs: [], plugins: [
      { name: "GitHub", scope: "demo/repo", detail: "", connect: "github" },
      { name: "Gmail", scope: authorized ? "reader@example.test" : "未登录", detail: "收件箱",
        connect: authorized ? undefined : "gmail", checked: authorized ? Date.now() : undefined }
    ] } }),
    ["POST " + origin + "/api/connect/gmail"]: { body: { location: url } },
  } });
  await login(app, "gmail");
  await app.waitUntil(() => app.openedUrls().length === 1);
  expect(app.openedUrls()[0]).toBe(url);
  await app.setLifecycle("background");
  authorized = true;
  await app.setLifecycle("active");
  await app.waitFor("reader@example.test");
  await app.waitFor("已连接");
  expect(app.texts()).not.toContain("demo/repo");
  await app.back();
  await app.waitFor("id:connector-gmail");
  expect(app.texts()).toContain("已连接");
}, 30000);

test("a configured repository needs no fresh OAuth after host setup", async () => {
  const app = await open("./App.tsx", { platform: "android", network: {
    [list]: { body: { jobs: [], plugins: [
      { name: "GitHub", scope: "demo/project", checked: Date.now(), detail: "GitHub App 机器人 · 发布前确认" }
    ] } }
  } });
  await login(app, "github");
  await app.waitFor("demo/project");
  expect(app.texts()).toContain("已连接");
  expect(app.openedUrls().length).toBe(0);
  await app.waitFor("管理 GitHub App 权限");
}, 30000);

test("a PR stays idle until dispatch and merging requires a separate confirmation", async () => {
  let dispatches = 0, merges = 0;
  const job = { id: "19", head: "0123456789abcdef", title: "Fix calendar rounding", target: "demo/app #19", kind: "pr",
    url: "https://github.com/demo/app/pull/19", author: "review[bot]" };
  const app = await open("./App.tsx", { platform: "android", network: {
    [list]: () => ({ body: { plugins: [], jobs: [{ ...job, revision: String(dispatches + merges),
      status: merges ? "merged" : dispatches ? "draft" : "ready", canMerge: dispatches === 1 && !merges,
      body: dispatches ? "已检查取整逻辑" : "调整日期计算" }] } }),
    ["POST " + origin + "/api/jobs/19/dispatch"]: () => { dispatches++; return { body: { ok: true } }; },
    ["POST " + origin + "/api/jobs/19/merge"]: () => { merges++; return { body: { ok: true } }; }
  } });
  await login(app);
  await app.waitFor("id:connector-activity");
  await app.press("id:connector-activity");
  await app.waitFor("查看任务");
  await app.press("查看任务");
  await app.waitFor("id:dispatch-task");
  expect(dispatches).toBe(0);
  await app.press("id:dispatch-task");
  await app.waitFor("已检查取整逻辑");
  expect(dispatches).toBe(1);
  await app.press("id:merge-task");
  await app.waitFor("id:confirm-merge");
  expect(merges).toBe(0);
  await app.press("id:confirm-merge");
  await app.waitFor("已合并");
  expect(merges).toBe(1);
}, 30000);

test("a previously read-only PR needs a fresh review before the named writer can post", async () => {
  let reviews = 0, publications = 0;
  const job = { id: "9", head: "abcd012345678901", title: "Format dates", target: "demo/app #9", kind: "pr",
    url: "https://github.com/demo/app/pull/9", cliAuthor: "alice", draftPr: true };
  const app = await open("./App.tsx", { platform: "android", network: {
    [list]: () => ({ body: { plugins: [], jobs: [{ ...job, revision: String(reviews),
      status: reviews ? "draft" : "todo", canReReview: !reviews, author: reviews ? "alice" : undefined,
      body: reviews ? "新的意见" : "旧的意见" }] } }),
    ["POST " + origin + "/api/jobs/9/dispatch"]: () => { reviews++; return { body: { ok: true } }; },
    ["POST " + origin + "/api/jobs/9/publish"]: () => { publications++; return { body: { ok: true } }; }
  } });
  await login(app);
  await app.waitFor("id:connector-activity");
  await app.press("id:connector-activity");
  await app.waitFor("审阅详情");
  await app.press("审阅详情");
  await app.waitFor("id:rerun-review");
  expect(app.shows("发布审阅意见")).toBe(false);
  await app.press("id:rerun-review");
  await app.waitFor("新的意见");
  expect(app.shows("id:merge-task")).toBe(false);
  await app.press("发布审阅意见");
  await app.waitFor("确认发布评论");
  expect(app.texts()).toContain("demo/app #9  ·  alice");
  await app.press("取消");
  expect(reviews).toBe(1);
  expect(publications).toBe(0);
}, 30000);

test("the primary chat restores the host timeline, dispatches and sends without a phone model", async () => {
  const job = { id: "19", title: "Fix parser", target: "demo/app #19", kind: "pr", updated: 101, head: "abcdef" };
  const chat = origin + "/api/chat";
  let sent = 0;
  let runs = 0;
  const current = () => ({ ...job, status: runs ? "draft" : "ready", revision: String(runs), body: runs ? "审阅已完成" : "" });
  const app = await open("./App.tsx", { platform: "android",
    modules: { "bifang-native": { "ModelSettings.getConfig": () => JSON.stringify({ mode: "byo", ready: false }) } },
    network: {
    [list]: () => ({ body: { plugins: [], jobs: [current()], chat: { model: "demo", persistent: true } } }),
    ["GET " + chat]: () => ({ body: { items: [
      { key: "turn:history", at: 100, turn: { id: "history", message: "上次的问题", reply: "上次的答复", status: "completed" } },
      { key: "job:19", at: 101, job: current() }
    ], next: null } }),
    ["POST " + origin + "/api/jobs/19/dispatch"]: () => { runs++; return { body: { ok: true } }; },
    ["POST " + chat]: req => {
      sent++;
      const input = JSON.parse(String(req.body));
      return { body: { ...input, created: 102, status: "completed", reply: "来自远端的回答" } };
    }
  } });
  await login(app);
  await app.waitFor("id:host-open-chat");
  await app.press("id:host-open-chat");
  await app.waitFor("id:chat-job-19");
  await app.waitFor("上次的问题");
  await app.press("id:chat-action-19");
  await app.waitFor("查看意见");
  expect(runs).toBe(1);
  await app.type("id:chat-message-input", "继续");
  await app.press("label:发给毕方");
  await app.waitFor("来自远端的回答");
  expect(sent).toBe(1);
  await app.press("id:tab-我的");
  await app.press("id:me-row-plugins");
  await app.press("id:disconnect-host");
  await app.back();
  await app.press("id:tab-对话");
  await app.waitFor("id:empty-configure-model");
  expect(app.shows("id:chat-job-19")).toBe(false);
}, 30000);

test("remote sign-in separates GitHub messages and offers a source link and independent decisions", async () => {
  let dismissed = 0;
  let dispatched = 0;
  const jobs = ["19", "20"].map(id => ({ id, title: "Fix " + id, target: "demo/app #" + id,
    url: "https://github.com/demo/app/pull/" + id, updated: Number(id), status: "ready", kind: "pr", revision: "1" }));
  const app = await open("./App.tsx", { platform: "android",
    modules: { "bifang-native": { "ModelSettings.getConfig": () => JSON.stringify({ mode: "byo", ready: false }) } },
    network: {
      ["POST " + origin + "/api/jobs/19/dispatch"]: () => { dispatched++; return { body: {} }; },
      ["POST " + origin + "/api/jobs/19/dismiss"]: () => { dismissed++; return { body: {} }; },
      [list]: { body: { plugins: [], jobs, chat: { model: "demo", persistent: true } } },
      ["GET " + origin + "/api/chat"]: { body: { items: jobs.map(job => ({ key: "job:" + job.id, at: job.updated, job })), next: null } }
    }
  });
  await app.waitFor("id:welcome-connect-host");
  await app.press("id:welcome-connect-host");
  await app.waitFor("id:plugin-host");
  await app.type("id:plugin-host", origin);
  await app.type("id:plugin-token", "test-only");
  await app.press("id:plugin-login");
  await app.waitFor("id:chat-job-20");
  const first = app.layout("id:chat-job-19")!;
  const second = app.layout("id:chat-job-20")!;
  expect(second.y - first.y - first.height).toBeGreaterThanOrEqual(16);
  expect(second.y + second.height <= app.layout("id:chat-message-input")!.y).toBe(true);
  await app.press("id:chat-source-19");
  await app.waitUntil(() => app.openedUrls().length === 1);
  expect(app.openedUrls()[0]).toBe("https://github.com/demo/app/pull/19");
  app.onDialog(() => "取消");
  await app.press("id:chat-decline-19");
  expect(dismissed).toBe(0);
  app.onDialog(() => "结束任务");
  await app.press("id:chat-decline-19");
  await app.waitUntil(() => dismissed === 1);
  expect(dispatched).toBe(0);
}, 30000);

test("incoming Issue and updated PR explain the change before requesting approval", async () => {
  const jobs = [
    { id: "42", title: "搜索框清空后仍显示上次的结果", target: "demo/app #42", updated: 42, kind: "issue",
      repairOptions: { repo: "demo/app", path: "search.ts", write: true },
      brief: { change: "received", summary: "清空关键词后列表没有恢复，用户只能刷新页面才能看到全部项目。" } },
    { id: "43", title: "修复离线消息重复发送", target: "demo/app #43 · 9f123abc", updated: 43, kind: "pr",
      brief: { change: "edited", summary: "这次补充了断网重连的测试，检查同一条消息是否只会发送一次。" } }
  ].map(job => ({ ...job, revision: "v1", status: "ready", url: "https://github.com/demo/app/" +
    (job.kind === "pr" ? "pull/" : "issues/") + job.id }));
  let repairs = 0;
  let reviews = 0;
  const app = await open("./App.tsx", { platform: "android", network: {
    [list]: { body: { plugins: [], jobs, chat: { model: "deepseek-flash", persistent: true } } },
    ["GET " + origin + "/api/chat"]: { body: { items: jobs.map(job => ({ key: "job:" + job.id, at: job.updated, job })), next: null } },
    ["POST " + origin + "/api/jobs/42/dispatch"]: req => {
      expect(JSON.parse(String(req.body)).revision).toBe("v1");
      repairs++;
      return { body: {} };
    },
    ["POST " + origin + "/api/jobs/43/dispatch"]: () => { reviews++; return { body: {} }; }
  } });
  await login(app);
  await app.waitFor("id:host-open-chat");
  await app.press("id:host-open-chat");
  await app.waitFor("批准修复");
  await app.waitFor("批准审阅");
  expect(app.texts().join("")).not.toContain("我收到了一个 Issue");
  expect(app.texts().join("")).not.toContain("我收到了 PR 的更新");
  expect(app.texts()).toContain(jobs[0].brief.summary);
  expect(app.texts()).toContain(jobs[1].brief.summary);
  expect(repairs + reviews).toBe(0);
  await app.press("批准修复");
  await app.waitUntil(() => repairs === 1);
  expect(reviews).toBe(0);
}, 60000);

test("a linked Issue avoids a second repair prompt and a local Gmail preview never autosaves", async () => {
  const job = { id: "20", title: "日期不对", target: "demo/app #20", updated: 1, kind: "issue", status: "ready",
    url: "https://github.com/demo/app/issues/20", revision: "v1", repairOptions: { write: true },
    brief: { summary: "这个问题已经有草稿 PR #19 在修。" },
    related: { url: "https://github.com/demo/app/pull/19", number: 19, draft: true } };
  const update = { id: "m1", at: 2, body: "已拟好一封追问邮件。", mail: true,
    draft: { state: "preview", subject: "测试邮件", to: "demo@example.test", body: "你好" } };
  let saves = 0;
  const app = await open("./App.tsx", { platform: "android", network: {
    [list]: { body: { plugins: [{ name: "Gmail", compose: true }], jobs: [job], chat: { model: "demo", persistent: true } } },
    ["GET " + origin + "/api/chat"]: { body: { items: [{ key: "job:20", at: 1, job }, { key: "update:m1", at: 2, update }], next: null } },
    ["POST " + origin + "/api/updates/m1/draft"]: () => { saves++; return { body: update }; }
  } });
  await login(app);
  await app.waitFor("id:host-open-chat");
  await app.press("id:host-open-chat");
  await app.waitFor("id:chat-related-20");
  expect(app.shows("批准修复")).toBe(false);
  await app.press("id:chat-related-20");
  await app.waitUntil(() => app.openedUrls().length === 1);
  expect(app.openedUrls()[0]).toBe("https://github.com/demo/app/pull/19");
  app.onDialog(() => "关闭");
  await app.press("id:follow-preview-m1");
  expect(saves).toBe(0);
}, 40000);

test("Gmail lists sent threads only on demand and can cancel the conditional morning reminder", async () => {
  let requests = 0;
  let watching = false;
  const app = await open("./App.tsx", { platform: "android", network: {
    [list]: () => ({ body: { jobs: [], watches: watching ? [{ thread: "t1", due: Date.now() + 900000 }] : [],
      plugins: [{ name: "Gmail", scope: "me@example.test", detail: "仅邮件头", checked: Date.now(), tracking: true }] } }),
    ["GET " + origin + "/api/gmail/sent"]: () => {
      requests++;
      return { body: [{ thread: "t1", to: "support@example.test", title: "发给支持组的日志", at: Date.now() }] };
    },
    ["POST " + origin + "/api/follow"]: req => {
      const input = JSON.parse(String(req.body));
      watching = input.thread === "t1" && input.conditional === true;
      return { body: { due: Date.now() + 900000 } };
    },
    ["POST " + origin + "/api/unfollow"]: () => { watching = false; return { body: { cancelled: true } }; }
  } });
  await login(app, "gmail");
  await app.waitFor("id:show-sent");
  expect(requests).toBe(0);
  await app.press("id:show-sent");
  await app.waitFor("id:track-sent-0");
  expect(requests).toBe(1);
  await app.press("id:track-sent-0");
  await app.waitFor("取消跟进");
  expect(watching).toBe(true);
  await app.press("id:track-sent-0");
  await app.waitUntil(() => !watching);
}, 40000);

test("Gmail keeps continuous replies separate from a one-off reminder and respects cancellation", async () => {
  const mail = { owner: "me@example.test", thread: "t1", title: "周五安排", to: "support@example.test", at: Date.now() };
  const requests: object[] = [];
  let tracking = false;
  const app = await open("./App.tsx", { platform: "android", network: {
    [list]: () => ({ body: { jobs: [], tracking: tracking ? [{ ...mail, kind: "mail", id: "ongoing" }] : [],
      plugins: [{ name: "Gmail", scope: mail.owner, detail: "仅邮件头", checked: mail.at, tracking: true }] } }),
    ["GET " + origin + "/api/gmail/sent"]: { body: [mail] },
    ["POST " + origin + "/api/tracking"]: req => {
      const body = JSON.parse(String(req.body));
      requests.push(body);
      tracking = body.action === "start";
      return { body: {} };
    },
    ["POST " + origin + "/api/follow"]: req => {
      requests.push(JSON.parse(String(req.body)));
      return { body: { due: mail.at + 86400000 } };
    }
  } });
  await login(app, "gmail");
  await app.waitFor("id:show-sent");
  await app.press("id:show-sent");
  await app.waitFor("id:track-sent-0");
  let choice = "取消";
  app.onDialog(() => choice);
  await app.press("id:track-sent-0");
  expect(requests).toEqual([]);
  choice = "有回信时告诉我";
  await app.press("id:track-sent-0");
  await app.waitFor("停止跟进");
  await app.press("id:track-sent-0");
  await app.waitUntil(() => !app.shows("停止跟进"));
  choice = "明早没回再提醒我";
  await app.press("id:track-sent-0");
  await app.waitUntil(() => requests.length === 3);
  expect(requests).toEqual([
    { action: "start", thread: "t1", owner: mail.owner },
    { action: "stop", id: "ongoing" },
    { thread: "t1", conditional: true }
  ]);
}, 40000);

test("the companion opens ongoing goals and updates the chosen step with its version", async () => {
  let version = 1;
  const app = await open("./App.tsx", { platform: "android", network: {
    [list]: () => ({ body: { plugins: [], jobs: [], chat: { model: "demo", persistent: true, concurrent: true },
      personal: { goals: [{ id: 7, version, title: "准备发版", state: "active", steps: [{ text: "审阅 #19", done: version > 1 }] }],
        activity: [{ seq: 1, at: 1, subject: "demo/app #19", event: "hold", kind: "permission" }], turns: [] } } }),
    ["GET " + origin + "/api/chat"]: () => ({ body: { items: [], next: null } }),
    ["POST " + origin + "/api/goals/7"]: req => {
      const body = JSON.parse(String(req.body));
      if (body.version === 1 && body.action === "toggle" && body.index === 0) version++;
      return { body: {} };
    }
  } });
  await login(app);
  await app.waitFor("id:host-open-chat");
  await app.press("id:host-open-chat");
  await app.waitFor("id:bifang-window");
  await app.press("id:bifang-window");
  await app.waitFor("id:goal-7");
  await app.press("id:goal-7");
  await app.waitFor("id:step-7-0");
  await app.press("id:step-7-0");
  await app.waitFor("1/1");
  expect(app.shows("id:step-7-0")).toBe(true);
  expect(app.texts()).toContain("已完成");
  await app.press("id:goal-7");
  await app.waitFor("步骤已完成");
  expect(version).toBe(2);
  expect(app.texts()).toContain("暂停写入");
}, 30000);

test("a second message can be sent before the first answer and stopped independently", async () => {
  const ids: string[] = [];
  let stopped = "";
  const app = await open("./App.tsx", { platform: "android", network: {
    [list]: () => ({ body: { plugins: [], jobs: [], chat: { model: "demo", persistent: true, concurrent: true } } }),
    ["GET " + origin + "/api/chat"]: () => ({ body: { items: [], next: null } }),
    ["POST " + origin + "/api/chat"]: req => {
      const body = JSON.parse(String(req.body));
      if (body.background) ids.push(body.id);
      return { body: { ...body, model: "demo", status: "running", created: Date.now() } };
    },
    ["POST " + origin + "/api/chat/cancel"]: req => {
      stopped = JSON.parse(String(req.body)).id;
      return { body: { ok: true } };
    }
  } });
  await login(app);
  await app.waitFor("id:host-open-chat");
  await app.press("id:host-open-chat");
  for (const message of ["看看 #19", "再看看支持组回信"]) {
    const count = ids.length;
    await app.type("id:chat-message-input", message);
    await app.press("label:发给毕方");
    await app.waitUntil(() => ids.length > count);
  }
  await app.waitFor("id:host-stop-" + ids[1]);
  await app.press("id:host-stop-" + ids[1]);
  await app.waitUntil(() => stopped === ids[1]);
  expect(app.shows("id:host-stop-" + ids[0])).toBe(true);
}, 30000);

test("the CI follow-up opens a single decision with access to its linked Issue", async () => {
  const pr = { id: "pr19", kind: "pr", head: "abc", target: "o/r #19", title: "dates", status: "draft",
    url: "https://github.com/o/r/pull/19", updated: 1, author: "bot", revision: "v1", body: "日期审阅意见" };
  const issue = { id: "issue20", kind: "issue", target: "o/r #20", title: "显示日期多一周", status: "todo",
    url: "https://github.com/o/r/issues/20", updated: 2, revision: "v2", related: { url: pr.url, head: pr.head, number: 19 } };
  const app = await open("./App.tsx", { platform: "android", network: {
    [list]: { body: { plugins: [], jobs: [issue, pr], chat: { model: "demo", persistent: true },
      personal: { turns: [], activity: [], goals: [] } } },
    ["GET " + origin + "/api/chat"]: { body: { items: [
      { key: "turn:query", at: 3, turn: { id: "query", message: "测过了吗？", reply: "一项通过。", status: "completed", reviewId: pr.id } }
    ], next: null } }
  } });
  await login(app);
  await app.waitFor("id:host-open-chat");
  await app.press("id:host-open-chat");
  await app.waitFor("id:chat-review-pr19");
  await app.press("id:chat-review-pr19");
  await app.waitFor("id:related-issue-issue20");
  expect(app.texts()).toContain("日期审阅意见");
  await app.back();
  await app.waitFor("id:bifang-window");
  await app.press("id:bifang-window");
  await app.waitFor("id:now-job-pr19");
  expect(app.shows("id:now-job-issue20")).toBe(false);
  expect(app.texts()).toContain("o/r · PR #19 · Issue #20");
}, 30000);
