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

test("direct retry preserves the client ID until the text changes", async () => {
  const app = await open("./testing/OutboundApp.tsx");
  async function tap(selector: string) {
    await app.waitFor(selector);
    await app.press(selector);
  }
  await tap("id:open-conversations");
  await tap("id:thread-preview-peer");
  const input = "id:chat-message-input";
  const send = "label:发给林知远（杭州产品设计与研发协作项目负责人）";
  await app.waitFor(input);
  await app.paste(input, { text: "周五见" });
  await tap(send);
  const warning = "text:未能确认发送结果，请先核对会话，避免重复发送。";
  await app.waitFor(warning);
  app.onDialog(() => "取消");
  await tap(send);
  expect(app.value(input)).toBe("周五见");
  app.onDialog(() => "确认发送");
  await tap(send);
  await app.waitFor(warning);
  await app.paste(input, { text: "，下午三点" });
  await tap(send);
  await app.waitUntil(() => app.value(input) === "");
  expect(app.shows(warning)).toBe(false);
}, 60000);
