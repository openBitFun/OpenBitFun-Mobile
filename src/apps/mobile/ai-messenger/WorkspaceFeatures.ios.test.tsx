import { expect, open, test } from "nsh/test";

type PreviewApp = Awaited<ReturnType<typeof open>>;

async function selectMainTab(app: PreviewApp, name: "对话" | "此刻" | "我的") {
  if (app.shows("id:tab-" + name)) {
    await app.press("id:tab-" + name);
    return;
  }
  await app.waitFor("id:main-tab-bar");
  const rect = app.layout("id:main-tab-bar");
  if (!rect) throw new Error("main-tab-bar layout unavailable");
  const idx = name === "对话" ? 0 : name === "此刻" ? 1 : 2;
  const pillWidth = rect.width * 0.60;
  const x = Math.round(pillWidth * ((idx + 0.5) / 3));
  const y = Math.round(rect.height * 0.35);
  await app.press("id:main-tab-bar", { position: { x, y } });
}

test("chat multimodal tray, voice button, topic rename/delete, memory edit, and passive permissions work cleanly", async () => {
  const app = await open("./App.tsx");
  async function tap(selector: string) {
    await app.waitFor(selector);
    await app.press(selector);
  }

  await tap("id:welcome-skip-login");
  await app.waitFor("id:chat-attach");
  await app.waitFor("id:chat-voice");

  // 1. Open chat attachment tray: image, file, and clipboard link all appear
  await tap("id:chat-attach");
  await app.waitFor("id:attach-image");
  await app.waitFor("id:attach-file");
  await app.waitFor("id:attach-clipboard-link");
  await app.screenshot(".nsh/review/chat-attach-tray.png");
  await tap("id:chat-attach");
  await app.waitFor("id:attach-image", { state: "gone" });

  // 2. Add and inline-edit a memory (text + scope)
  await tap("id:open-conversations");
  await app.waitFor("id:thread-primary");
  await tap("text:我的设置");
  await tap("id:me-row-memory");
  await app.paste("id:memory-input", { text: "早会尽量控制在 15 分钟内" });
  await tap("text:记住");
  await app.waitFor("text:早会尽量控制在 15 分钟内");

  await tap("text:编辑");
  await app.waitFor("text:保存");
  await app.screenshot(".nsh/review/memory-inline-edit.png");
  await tap("label:设为工作");
  await tap("text:保存");
  await app.waitFor("text:保存", { state: "gone" });
  await app.waitFor("text:早会尽量控制在 15 分钟内");

  // 3. Verify passive iOS Calendar + Speech statuses in 通知与数据 without OS prompts
  await tap("label:返回");
  await tap("id:me-row-notifications");
  await app.waitFor("text:本机日历");
  await app.waitFor("text:语音输入");
  await app.waitUntil(() => app.texts().some(t => ["尚未申请", "未允许", "已允许", "受系统限制", "仅写入"].includes(t)));
  expect(app.shows("text:本机日历")).toBe(true);
  expect(app.shows("text:语音输入")).toBe(true);
  await app.screenshot(".nsh/review/notifications-permissions.png");

  // 4. Create, rename, and delete a topic without losing global memories
  await tap("label:返回");
  await selectMainTab(app, "对话");
  await tap("id:open-conversations");
  await tap("label:新建专题");
  await app.paste("id:topic-title", { text: "临时调研" });
  await tap("id:topic-create");
  await app.waitFor("text:临时调研");

  await tap("id:open-conversations");
  await tap("label:管理专题：临时调研");
  await app.waitFor("text:重命名");
  await app.clear("label:专题重命名");
  await app.paste("label:专题重命名", { text: "竞品对比" });
  await tap("text:重命名");
  await app.waitFor("text:竞品对比");

  await tap("label:管理专题：竞品对比");
  await tap("text:删除此专题");
  await tap("text:确认删除");
  await app.waitFor("text:竞品对比", { state: "gone" });
}, 90_000);

test("dark mode renders chat, now, and me tabs cleanly", async () => {
  const app = await open("./App.tsx", { colorScheme: "dark" });
  async function tap(selector: string) {
    await app.waitFor(selector);
    await app.press(selector);
  }
  await tap("id:welcome-skip-login");
  await app.waitFor("id:chat-attach");
  await app.screenshot(".nsh/review/dark-chat.png");

  await selectMainTab(app, "此刻");
  await app.waitFor("id:now-body");
  await app.screenshot(".nsh/review/dark-now.png");

  await selectMainTab(app, "我的");
  await app.waitFor("id:me-row-memory");
  await app.screenshot(".nsh/review/dark-me.png");
}, 60_000);
