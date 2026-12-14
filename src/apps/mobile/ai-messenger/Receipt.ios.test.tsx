import { expect, open, test } from "nsh/test";

test("late confirmation settles the matching attempt even with a stale queue snapshot", async () => {
  const app = await open("./testing/ReceiptApp.tsx");
  const input = "id:chat-message-input";
  const text = "周五下午见";
  const warning = "text:未能确认发送结果，请先核对会话，避免重复发送。";
  await app.waitFor(input);
  await app.paste(input, { text });
  await app.press("label:发给小林");
  await app.waitFor(warning);
  await app.press("id:receipt");
  await app.waitFor("text:" + text);
  await app.press("id:queue");
  await app.screenshot(".nsh/review/receipt-after.png");
  expect(app.shows(warning)).toBe(false);
  expect(app.value(input)).toBe("");
  expect(app.texts().filter(t => t === text).length).toBe(1);
  expect(app.shows("text:待发送 · 重新连接后自动重试")).toBe(false);
}, 60000);

test("a queued message settles without erasing a newly edited draft", async () => {
  const app = await open("./testing/ReceiptApp.tsx");
  const input = "id:chat-message-input";
  await app.waitFor(input);
  await app.paste(input, { text: "周五见" });
  await app.press("label:发给小林");
  await app.waitFor("text:未能确认发送结果，请先核对会话，避免重复发送。");
  await app.paste(input, { text: "，地点再定" });
  await app.press("id:queue");
  await app.waitFor("text:待发送 · 重新连接后自动重试");
  expect(app.shows("text:未能确认发送结果，请先核对会话，避免重复发送。")).toBe(false);
  await app.screenshot(".nsh/review/receipt-queue.png");
  await app.press("id:receipt");
  await app.waitUntil(() => !app.shows("text:待发送 · 重新连接后自动重试"));
  expect(app.value(input)).toBe("周五见，地点再定");
  expect(app.shows("text:未能确认发送结果，请先核对会话，避免重复发送。")).toBe(false);
}, 60000);

test("late confirmation resolves the source suggestion", async () => {
  const app = await open("./testing/ReceiptApp.tsx");
  async function tap(selector: string) {
    await app.waitFor(selector);
    await app.press(selector);
  }
  await tap("id:open-conversations");
  await tap("id:thread-primary");
  await tap("text:编辑并预览发送");
  await tap("id:send-outbound-preview");
  await app.waitFor("text:发送结果未知，前往会话核对 ›");
  await tap("label:返回草稿");
  await app.waitFor("text:核对发送结果");
  await tap("id:receipt");
  await tap("text:查看会话");
  await app.waitFor("text:周五下午见");
}, 60000);
