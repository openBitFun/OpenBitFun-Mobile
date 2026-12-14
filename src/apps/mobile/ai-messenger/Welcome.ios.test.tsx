import { expect, open, test } from "nsh/test";

test("Welcome offers managed login, direct BYO setup, and a local workspace path", async () => {
  const app = await open("./App.tsx");
  await app.waitFor("id:welcome-sign-in");
  await app.waitFor("id:welcome-configure-byo");
  await app.waitFor("id:welcome-skip-login");
  expect(app.texts()).toContain("登录后可选择官方托管，也可以直接连接自己的模型。");
  await app.screenshot(".nsh/review/01-welcome.png");

  await app.press("id:welcome-configure-byo");
  await app.waitFor("id:model-api-key");
  await app.waitFor("id:model-save-button");
  expect(app.shows("id:model-base-url")).toBe(false);
  expect(app.shows("id:model-name")).toBe(false);
  await app.waitFor("id:model-advanced-toggle");
  await app.screenshot(".nsh/review/01-welcome-byo-setup.png");
  await app.press("id:model-advanced-toggle");
  await app.waitFor("id:model-base-url");
  await app.waitFor("id:model-name");
  await app.screenshot(".nsh/review/01-welcome-byo-advanced.png");
  await app.press("label:返回");
  await app.waitFor("id:welcome-sign-in");

  await app.press("id:welcome-configure-byo");
  await app.waitFor("id:model-api-key");
  await app.press("id:model-mode-managed");
  await app.waitFor("id:model-managed-signin");
  expect(app.texts()).toContain("OpenBitFun 托管");
  expect(app.texts()).not.toContain("gpt-4.1-mini");
  expect(app.shows("id:model-managed-endpoint")).toBe(false);
  expect(app.shows("id:model-managed-name")).toBe(false);
  expect(app.shows("id:model-managed-token")).toBe(false);
  await app.screenshot(".nsh/review/01-welcome-managed-setup.png");
  await app.press("label:返回");
  await app.waitFor("id:welcome-sign-in");

  await app.press("id:welcome-skip-login");
  await app.waitFor("id:empty-configure-model");
  await app.press("id:empty-configure-model");
  await app.waitFor("id:model-api-key");
  await app.press("label:返回");
  await app.waitFor("id:chat-message-input");
  expect(app.shows("id:welcome-sign-in")).toBe(false);
}, 90_000);

test("saving a BYO model from Welcome opens the primary conversation", async () => {
  const app = await open("./App.tsx");
  await app.waitFor("id:welcome-configure-byo");
  await app.press("id:welcome-configure-byo");
  await app.waitFor("id:model-api-key");
  expect(app.enabled("id:model-save-button")).toBe(false);
  await app.type("id:model-api-key", "local-only-example");
  await app.waitUntil(() => app.enabled("id:model-save-button"));
  await app.press("id:model-save-button");
  await app.waitFor("text:今天想聊点什么？");
  expect(app.shows("id:welcome-sign-in")).toBe(false);
}, 90_000);
