import { expect, open, test } from "nsh/test";

test("mini app message cards cover ready, checking, repairing and failed phases", async () => {
  const app = await open("./testing/MiniAppMessageCardApp.tsx");
  for (const text of ["旅行清单", "可运行", "饮水记录", "正在校验布局与交互…", "阅读计时", "自动修正中 (2/3)…", "旧清单", "制作未完成", "重新制作"]) {
    await app.waitFor("text:" + text);
  }
  expect(app.shows("id:miniapp-card-open-ready-app")).toBe(true);
  expect(app.shows("id:miniapp-card-retry-failed-app")).toBe(true);
});
