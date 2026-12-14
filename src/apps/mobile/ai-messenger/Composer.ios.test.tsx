import { expect, open, test } from "nsh/test";

test("the chat composer grows for multiline input and keeps Return from sending", async () => {
  const app = await open("./App.tsx");
  await app.waitFor("id:welcome-skip-login");
  await app.press("id:welcome-skip-login");
  const input = "id:chat-message-input";
  await app.waitFor(input);
  const initialHeight = app.layout(input)!.height;

  // app.type can leave the entire phrase marked on iOS. Check Return on
  // committed text, then exercise marked input separately below.
  await app.paste(input, { text: "先确认" });
  await app.submit(input);
  expect(app.value(input)).toBe("先确认\n");
  await app.paste(input, { text: "补充第二段\n再补第三段" });
  await app.waitUntil(() => app.layout(input)!.height > initialHeight + 8);
  const draft = "先确认\n补充第二段\n再补第三段";
  expect(app.value(input)).toBe(draft);
  expect(app.texts().some(text => text.includes("先确认"))).toBe(false);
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

  await app.waitFor("id:dismiss-chat-keyboard");
  expect(app.layout("id:dismiss-chat-keyboard")!.height).toBeGreaterThanOrEqual(44);
  await app.press("id:dismiss-chat-keyboard");
  await app.waitFor("id:dismiss-chat-keyboard", { state: "gone" });
  await app.waitFor("id:main-tab-bar");
  expect(app.value(input)).toBe(draft + "明天");
  await app.press("id:chat-new-task");
  await app.waitFor("id:task-objective");
  await app.press("label:返回");
  await app.waitFor(input);
  expect(app.value(input)).toBe(draft + "明天");
  await app.screenshot(".nsh/review/19-ime-restored.png");

  await app.paste(input, { text: "\n第四段\n第五段\n第六段\n第七段\n第八段" });
  await app.waitUntil(() => app.layout(input)!.height >= 108);
  expect(app.layout(input)!.height).toBeLessThanOrEqual(116);
  expect(app.value(input)).toContain("第八段");
  await app.clear(input);
  await app.waitUntil(() => app.layout(input)!.height <= initialHeight + 2);
  expect(app.value(input)).toBe("");
}, 120_000);

test("switching topics while composing keeps each draft and input height separate", async () => {
  const app = await open("./testing/ArtifactApp.tsx");
  const input = "id:chat-message-input";
  async function switchThread(id: string) {
    await app.press("id:open-conversations");
    await app.waitFor("id:thread-" + id);
    await app.press("id:thread-" + id);
    await app.waitFor("id:thread-" + id, { state: "gone" });
    await app.waitFor(input);
  }
  await app.waitFor("id:welcome-skip-login");
  await app.press("id:welcome-skip-login");
  await app.waitFor(input);
  const short = "主对话里的草稿";
  const long = "周末路线\n第一站\n第二站\n第三站\n午饭\n下午\n返程";
  await app.paste(input, { text: short });
  const height = app.layout(input)!.height;
  await switchThread("trip");
  expect(app.value(input)).toBe("");
  await app.paste(input, { text: long });
  await app.compose(input, "mingtian");
  expect(app.enabled("label:发给毕方")).toBe(false);
  await app.screenshot(".nsh/review/composer-long.png");
  const history = app.layout("id:chat-history")!;
  const send = app.layout("label:发给毕方")!;
  expect(!send.clipped && send.height >= 44).toBe(true);
  expect(history.y + history.height <= app.layout(input)!.y).toBe(true);
  await switchThread("primary");
  await app.screenshot(".nsh/review/composer-short.png");
  expect(app.value(input)).toBe(short);
  expect(app.enabled("label:发给毕方")).toBe(true);
  await app.waitUntil(() => app.layout(input)!.height <= height + 1);
  await switchThread("trip");
  // UIKit ends composition on dismissal and may commit the marked suffix.
  // Only the original topic can receive it.
  const restored = app.value(input);
  expect(restored === long || restored === long + "mingtian").toBe(true);
  expect(app.enabled("label:发给毕方")).toBe(true);
  await app.clear(input);
  await app.paste(input, { text: long + "已修改" });
  await switchThread("primary");
  expect(app.value(input)).toBe(short);
  await switchThread("trip");
  expect(app.value(input)).toBe(long + "已修改");
  await app.waitUntil(() => app.layout(input)!.height >= 108);
}, 60_000);

test("Return in a long Chinese draft preserves all committed characters", async () => {
  const app = await open("./App.tsx");
  await app.waitFor("id:welcome-skip-login");
  await app.press("id:welcome-skip-login");
  const input = "id:chat-message-input";
  await app.waitFor(input);
  const phrase = "先把问题说清楚";
  await app.paste(input, { text: phrase });
  await app.screenshot(".nsh/review/composer-caret.png");
  await app.keyboard.press("enter");
  const edited = app.value(input)!;
  expect(edited).toBe(phrase + "\n");
  expect(edited.split("\n").length).toBe(2);
  expect(edited.replace("\n", "")).toBe(phrase);
  expect(app.texts().includes(phrase)).toBe(false);
}, 60_000);
