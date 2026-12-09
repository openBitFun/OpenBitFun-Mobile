import { expect, open, test } from "nsh/test";

test("a private status question shows the source without picking a recipient", async () => {
  const app = await open("./App.tsx");
  await app.waitFor("text:跟毕方说句话…");
  await app.screenshot(".nsh/review/home.png");
  await app.type("text:跟毕方说句话…", "昨晚 Mac 上那个回归怎么样了？");
  await app.press("label:发给毕方");
  await app.waitFor("text:毕方 · 回归进展");
  await app.waitFor("text:/公司 MacBook Pro.*iOS 截图回归修复/");
  expect(app.texts()).not.toContain("拟一句回给陈工");
  await app.screenshot(".nsh/review/mac-question.png");
}, 60_000);

test("consult on one IM message, cancel a preview, then send the edited reply", async () => {
  const app = await open("./App.tsx");
  await app.waitFor("id:open-conversations");
  await app.press("id:open-conversations");
  await app.press("id:thread-im-chen");
  await app.press("id:message-actions-work-dark-question");
  await app.press("text:引用这条消息，私下问毕方 ›");
  await app.press("text:拟一句回给陈工");
  await app.clear("label:回信正文");
  await app.type("label:回信正文", "暂时留在草稿");
  await app.press("text:取消回信");
  await app.press("id:open-conversations");
  await app.press("id:thread-im-chen");
  expect(app.texts()).not.toContain("暂时留在草稿");
  await app.press("id:message-actions-work-dark-question");
  await app.press("text:引用这条消息，私下问毕方 ›");
  await app.press("text:拟一句回给陈工");
  await app.clear("label:回信正文");
  await app.type("label:回信正文", "已定位，等复验后我再告诉你。");
  await app.screenshot(".nsh/review/reply-preview.png");
  await app.press("text:确认发给陈工");
  await app.waitFor("text:已定位，等复验后我再告诉你。");
  expect(app.texts()).not.toContain("毕方 · 回归进展");
  expect(app.texts()).not.toContain("暂时留在草稿");
  await app.screenshot(".nsh/review/colleague-chat.png");
}, 180_000);
