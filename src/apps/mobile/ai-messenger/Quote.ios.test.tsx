import { expect, open, test } from "nsh/test";

test("quoting a received message preserves both drafts and waits for explicit send", async () => {
  const app = await open("./testing/QuoteApp.tsx");
  const input = "id:chat-message-input";
  const original = "整理一下明天的日程";
  const reply = "我先看看";
  async function tap(selector: string) {
    await app.waitFor(selector);
    await app.press(selector);
  }
  await tap("id:welcome-skip-login");
  await app.waitFor(input);
  await app.paste(input, { text: original });
  for (let i = 0; i < 2; i++) {
    await tap("id:open-conversations");
    await tap("id:thread-peer");
    await app.waitFor("id:message-actions-invite");
    if (!i) await app.paste(input, { text: reply });
    expect(app.value(input)).toBe(reply);
    await tap("id:message-actions-invite");
    await tap("id:quote-to-draft");
    await app.waitFor("label:发给毕方");
    await app.screenshot(".nsh/review/quote-draft.png");
    expect(app.value(input)).toBe(original + "\n\n帮我私下核对小林发来的这条消息（不要回写给对方）：「周五下午有空吗？」");
    expect(app.shows("id:configure-model-from-chat")).toBe(false);
  }
}, 60_000);
