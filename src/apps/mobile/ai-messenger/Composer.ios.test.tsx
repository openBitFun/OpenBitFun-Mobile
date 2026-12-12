import { expect, open, test } from "nsh/test";

test("the chat composer grows for multiline input and keeps Return from sending", async () => {
  const app = await open("./App.tsx");
  await app.waitFor("id:welcome-skip-login");
  await app.press("id:welcome-skip-login");
  const input = "id:chat-message-input";
  await app.waitFor(input);
  const initialHeight = app.layout(input)!.height;

  await app.type(input, "先把问题说清楚");
  await app.submit(input);
  // UIKit may still mark the last character of app.type. Paste establishes
  // a committed suffix before explicitly starting a new composition.
  await app.paste(input, { text: "补充第二段\n再补第三段" });
  await app.waitUntil(() => app.layout(input)!.height > initialHeight + 8);
  const draft = "先把问题说清楚\n补充第二段\n再补第三段";
  expect(app.value(input)).toBe(draft);
  expect(app.texts().some(text => text.includes("先把问题说清楚"))).toBe(false);
  await app.screenshot(".nsh/review/09-composer-multiline.png");

  const pinyin = "mingtianwomengongtongqueren";
  expect(app.enabled("label:发给毕方")).toBe(true);
  await app.compose(input, pinyin);
  expect(app.value(input)).toBe(draft + pinyin);
  expect(app.enabled("label:发给毕方")).toBe(false);
  await app.screenshot(".nsh/review/18-ime-composition.png");
  await app.compose(input, "");
  expect(app.enabled("label:发给毕方")).toBe(true);
  expect(app.value(input)).toBe(draft);
  await app.paste(input, { text: "明天" });
  expect(app.value(input)).toBe(draft + "明天");
  expect(app.enabled("label:发给毕方")).toBe(true);

  await app.press("id:chat-new-task");
  await app.waitFor("id:task-title");
  await app.press("label:返回");
  await app.waitFor(input);
  expect(app.value(input)).toBe(draft + "明天");
  await app.screenshot(".nsh/review/19-ime-restored.png");

  await app.type(input, "\n第四段\n第五段\n第六段\n第七段\n第八段");
  await app.waitUntil(() => app.layout(input)!.height >= 108);
  expect(app.layout(input)!.height).toBeLessThanOrEqual(116);
  expect(app.value(input)).toContain("第八段");
  await app.clear(input);
  await app.waitUntil(() => app.layout(input)!.height <= initialHeight + 2);
  expect(app.value(input)).toBe("");
}, 120_000);
