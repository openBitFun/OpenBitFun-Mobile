import { expect, open, test } from "nsh/test";

test("Welcome offers managed login, direct BYO setup, and a local workspace path", async () => {
  const app = await open("./testing/WelcomeFlowApp.tsx");
  await app.waitFor("id:welcome-sign-in");
  await app.waitFor("id:welcome-configure-byo");
  await app.waitFor("id:welcome-skip-login");
  expect(app.texts()).toContain("账号开通托管服务后会自动启用，也可以连接你自己的模型。");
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
}, 90_000);
