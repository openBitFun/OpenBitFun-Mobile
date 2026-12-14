import { expect, open, test } from "nsh/test";

test("read a delivery and continue the source conversation", async () => {
  const app = await open("./testing/ArtifactApp.tsx");
  const title = "西湖半日步行路线与雨天备选方案";
  async function tap(selector: string) {
    await app.waitFor(selector);
    await app.press(selector);
  }
  await tap("id:welcome-skip-login");
  await tap("id:open-conversations");
  await tap("id:thread-trip");
  const input = "id:chat-message-input";
  const draft = "还想再去一趟美术馆";
  const summary = "上午沿北山街走到孤山，午后下雨就去看展。";
  await app.waitFor("text:" + summary);
  expect(app.texts().some(t => t.startsWith("已整理交付"))).toBe(false);
  await app.screenshot(".nsh/review/delivery-chat.png");
  await app.type(input, draft);
  await tap("id:chat-delivery-walk");
  await app.waitFor("id:delivery-body");
  await app.waitFor("text:下雨时");
  expect(app.texts().filter(t => t === title).length).toBe(1);
  await app.screenshot(".nsh/review/delivery-detail.png");
  await tap("label:返回");
  await app.waitUntil(() => app.value(input) === draft);
  await tap("id:open-conversations");
  await tap("id:thread-primary");
  await app.waitFor("id:thread-primary", { state: "gone" });
  await tap("id:open-conversations");
  await tap("text:此刻");
  await app.waitFor("text:最近交付");
  await app.waitFor("text:" + summary);
  await app.screenshot(".nsh/review/delivery-now.png");
  await tap("id:now-delivery-walk");
  await app.waitFor("id:delivery-body");
  await tap("label:返回");
  await tap("text:交付");
  await app.waitFor("text:最近交付", { state: "gone" });
  await tap("id:now-delivery-walk");
  await app.waitFor("id:delivery-body");
  await app.scroll("id:delivery-body", 1800);
  const button = app.layout("id:delivery-resume")!;
  expect(button.height >= 44 && button.y + button.height <= app.layout("id:delivery-body")!.y + 1).toBe(true);
  await tap("id:delivery-resume");
  await app.waitFor("id:chat-delivery-walk");
  await app.waitUntil(() => app.value(input) === draft);
}, 60_000);
