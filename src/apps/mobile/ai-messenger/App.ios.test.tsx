import { expect, open, test } from "nsh/test";

type PreviewApp = Awaited<ReturnType<typeof open>>;

async function runWithScreen(name: string, scenario: (app: PreviewApp) => Promise<void>) {
  const app = await open("./App.tsx");
  try {
    await scenario(app);
  } catch (error) {
    console.log("Failure screen " + name, JSON.stringify({
      texts: app.texts(),
      composer: app.value("id:chat-message-input"),
    }));
    try {
      await app.screenshot(".nsh/review/" + name + "-failed.png");
    } catch (captureError) {
      console.log("Screenshot unavailable", String(captureError));
    }
    throw error;
  }
}

async function selectMainTab(app: PreviewApp, name: "对话" | "此刻" | "我的") {
  if (app.shows("id:tab-" + name)) {
    await app.press("id:tab-" + name);
    return;
  }
  await app.waitFor("id:main-tab-bar");
  const rect = app.layout("id:main-tab-bar");
  if (!rect) throw new Error("main-tab-bar layout unavailable");
  const idx = name === "对话" ? 0 : name === "此刻" ? 1 : 2;
  // On iOS 26, UIKit's floating pill UITabBar handles hit-testing in its ~60% pill local coordinate width.
  const pillWidth = rect.width * 0.60;
  const x = Math.round(pillWidth * ((idx + 0.5) / 3));
  const y = Math.round(rect.height * 0.35);
  await app.press("id:main-tab-bar", { position: { x, y } });
}

test("skipping login enters a zero-mock 3-tab X-style workspace (对话 / 此刻 / 我的)", async () => {
  await runWithScreen("tabs-clean", async app => {
    await app.waitFor("id:welcome-skip-login");
    await app.press("id:welcome-skip-login");

    await app.waitFor("id:chat-message-input");
    expect(app.texts()).not.toContain("小林");
    expect(app.texts()).not.toContain("陈工");
    expect(app.texts()).not.toContain("公司 MacBook Pro");
    await app.screenshot(".nsh/review/02-chat-empty.png");

    await selectMainTab(app, "此刻");
    await app.waitFor("text:暂时没有待处理的事");
    for (const category of ["动态", "设备", "交付"]) expect(app.shows("text:" + category)).toBe(false);
    await app.screenshot(".nsh/review/03-now-tab.png");
    expect(app.texts()).not.toContain("晨间设备与日程简报");

    // Verify the grouped settings and both provider routes.
    await selectMainTab(app, "我的");
    await app.waitFor("id:me-row-account");
    await app.waitFor("id:me-row-model");
    await app.waitFor("id:me-row-memory");
    await app.waitFor("id:me-row-wardrobe");
    await app.waitFor("id:me-row-notifications");
    await app.screenshot(".nsh/review/04-me-tab.png");
    await app.press("id:me-row-plugins");
    await app.waitFor("id:connector-gmail");
    await app.screenshot(".nsh/review/connectors.png");
    await app.press("id:connector-gmail");
    await app.waitFor("id:connector-connect-gmail");
    expect(app.texts()).toContain("邮件搜索");
    expect(app.texts()).not.toContain("Pull Requests");
    await app.screenshot(".nsh/review/connector-gmail.png");
    await app.press("id:connector-connect-gmail");
    await app.waitFor("id:plugin-host");
    await app.press("text:取消");
    await app.waitFor("id:plugin-host", { state: "gone" });
    await app.waitFor("id:connector-connect-gmail");
    await app.back();
    await app.waitFor("id:connector-github");
    await app.press("id:connector-github");
    await app.waitFor("id:connector-connect-github");
    expect(app.texts()).toContain("Pull Requests");
    expect(app.texts()).not.toContain("邮件搜索");
    await app.screenshot(".nsh/review/connector-github.png");
  });
}, 120_000);

test("model settings screen saves BYO key via bifang-native without echoing plaintext", async () => {
  await runWithScreen("settings-model", async app => {
    await app.waitFor("id:welcome-skip-login");
    await app.press("id:welcome-skip-login");
    await selectMainTab(app, "我的");
    await app.waitFor("id:me-row-model");
    await app.press("id:me-row-model");

    await app.waitFor("id:model-api-key");
    await app.type("id:model-api-key", "sk-test-secret-9876");
    await app.press("id:model-save-button");
    await app.waitFor("text:已配置");
    expect(app.texts()).not.toContain("sk-test-secret-9876");
    await app.screenshot(".nsh/review/05-settings-model.png");

    await app.press("id:model-mode-managed");
    await app.waitFor("id:model-managed-endpoint");
    expect(app.enabled("id:model-test-button")).toBe(false);
    await app.press("id:model-mode-byo");
    await app.waitFor("id:model-api-key");
    expect(app.enabled("id:model-test-button")).toBe(true);
    await app.press("id:provider-anthropic");
    await app.waitFor("text:claude-sonnet-4-5");
    expect(app.enabled("id:model-test-button")).toBe(false);
    expect(app.enabled("id:model-save-button")).toBe(false);
    await app.back();
    await app.waitFor("id:me-row-account");
    await app.press("id:me-row-account");
    await app.waitFor("id:relay-sign-in");
  });
}, 120_000);

test("account settings screen exposes real Relay sign-in and custom server settings", async () => {
  await runWithScreen("settings-account", async app => {
    await app.waitFor("id:welcome-skip-login");
    await app.press("id:welcome-skip-login");
    await selectMainTab(app, "我的");
    await app.waitFor("id:me-row-account");
    await app.press("id:me-row-account");

    await app.waitFor("id:relay-sign-in");
    await app.screenshot(".nsh/review/06-settings-account.png");
    await app.press("id:account-server-toggle");
    await app.waitFor("id:relay-url-input");
  });
}, 120_000);

test("a goal alone can return to the composer without creating a task or sending", async () => {
  await runWithScreen("task-fields", async app => {
    await app.waitFor("id:welcome-skip-login");
    await app.press("id:welcome-skip-login");
    await app.waitFor("id:chat-new-task");
    await app.press("id:chat-new-task");
    await app.waitFor("id:task-create");
    expect(app.enabled("id:task-create")).toBe(false);
    expect(app.shows("id:task-title")).toBe(false);
    const goal = "接着昨天的发布检查，列出还需要我决定的事";
    await app.paste("id:task-objective", { text: goal });
    await app.waitUntil(() => app.enabled("id:goal-prepare"));
    await app.screenshot(".nsh/review/goal-form-after.png");
    await app.press("id:goal-prepare");
    await app.waitFor("id:chat-message-input");
    expect(app.value("id:chat-message-input")).toBe(goal);
    expect(app.shows("text:本机草稿")).toBe(false);
    expect(app.shows("id:configure-model-from-chat")).toBe(false);
  });
}, 90_000);

test("model setup preserves the unsent chat draft and clears the setup warning", async () => {
  await runWithScreen("model-draft", async app => {
    const draft = "Keep this draft";
    await app.waitFor("id:welcome-skip-login");
    await app.press("id:welcome-skip-login");
    await app.waitFor("id:chat-message-input");
    // A typed final word can still be marked by the simulator keyboard.
    await app.paste("id:chat-message-input", { text: draft });
    expect(app.enabled("label:发给毕方")).toBe(true);
    await app.press("label:发给毕方");
    await app.waitFor("id:configure-model-from-chat");
    expect(app.value("id:chat-message-input")).toBe(draft);
    expect(app.shows("id:empty-configure-model")).toBe(true);
    await app.press("id:configure-model-from-chat");
    await app.waitFor("id:model-api-key");
    expect(app.shows("id:model-base-url")).toBe(false);
    await app.press("id:model-advanced-toggle");
    await app.waitFor("id:model-base-url");
    await app.type("id:model-api-key", "sk-test-local-draft");
    await app.press("id:model-save-button");
    await app.waitFor("text:今天想聊点什么？");
    expect(app.value("id:chat-message-input")).toBe(draft);
    expect(app.texts().some(text => text.includes("尚未配置模型"))).toBe(false);
  });
}, 120_000);

test("an untitled goal saves once without repeating the objective", async () => {
  await runWithScreen("untitled-goal", async app => {
    await app.waitFor("id:welcome-skip-login");
    await app.press("id:welcome-skip-login");
    await app.waitFor("id:chat-new-task");
    await app.press("id:chat-new-task");
    await app.waitFor("id:task-objective");
    const goal = "整理本周讨论里还没解决的问题";
    await app.paste("id:task-objective", { text: goal });
    await app.press("id:task-create");
    await app.waitFor("text:本机草稿");
    expect(app.texts().filter(t => t === goal).length).toBe(1);
    await app.press("id:task-prepare");
    await app.waitFor("id:chat-message-input");
    expect(app.value("id:chat-message-input")).toBe(goal);
  });
}, 60000);
