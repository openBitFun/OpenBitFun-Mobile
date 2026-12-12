import { expect, open, test } from "nsh/test";

test("the chat composer grows for multiline input and keeps Return from sending", async () => {
  const app = await open("./App.tsx");
  await app.waitFor("id:welcome-skip-login");
  await app.press("id:welcome-skip-login");
  const input = "id:chat-message-input";
  const initialHeight = app.layout(input)!.height;

  await app.type(input, "先把问题说清楚");
  await app.submit(input);
  await app.type(input, "补充第二段\n再补第三段");
  await app.waitUntil(() => app.layout(input)!.height > initialHeight + 8);
  expect(app.value(input)).toBe("先把问题说清楚\n补充第二段\n再补第三段");
  expect(app.texts().some(text => text.includes("先把问题说清楚"))).toBe(false);
  await app.screenshot(".nsh/review/09-composer-multiline.png");

  await app.type(input, "\n第四段\n第五段\n第六段\n第七段\n第八段");
  await app.waitUntil(() => app.layout(input)!.height >= 108);
  expect(app.layout(input)!.height).toBeLessThanOrEqual(116);
  expect(app.value(input)).toContain("第八段");
  await app.clear(input);
  await app.waitUntil(() => app.layout(input)!.height <= initialHeight + 2);
  expect(app.value(input)).toBe("");
}, 120_000);
