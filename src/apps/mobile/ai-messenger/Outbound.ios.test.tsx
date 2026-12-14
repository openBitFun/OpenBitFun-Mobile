import { expect, open, test } from "nsh/test";

test("recipient preview preserves edits across navigation", async () => {
  const app = await open("./testing/OutboundApp.tsx");
  async function tap(selector: string) {
    await app.waitFor(selector);
    await app.press(selector);
  }
  const input = "id:outbound-preview-body";
  await tap("text:编辑并预览发送");
  await app.waitFor(input);
  const send = "id:send-outbound-preview";
  expect(app.shows("text:@lin")).toBe(true);
  expect(app.shows("text:不要外发")).toBe(false);
  await app.screenshot(".nsh/review/outbound-after.png");
  await app.compose(input, "wo");
  expect(app.enabled(send)).toBe(false);
  await app.compose(input, "");
  await app.paste(input, { text: "我来准备资料。" });
  const edited = app.value(input);
  await tap("label:返回草稿");
  await tap("text:编辑并预览发送");
  await app.waitFor(input);
  expect(app.value(input)).toBe(edited);
  await tap(send);
  const warning = "text:发送结果未知，前往会话核对 ›";
  await app.waitFor(warning);
  await tap("label:返回草稿");
  await app.waitFor("text:给 @lin · 发送结果待核对");
  await app.screenshot(".nsh/review/outbound-card.png");
  await tap("text:核对发送结果");
  await app.waitFor(warning);
  expect(app.value(input)).toBe(edited);
  app.onDialog(() => "取消");
  await tap(send);
  expect(app.shows(warning)).toBe(true);
  app.onDialog(() => "再次发送");
  await tap(send);
  await app.waitFor("id:chat-message-input");
}, 60000);
