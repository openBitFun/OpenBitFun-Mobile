import { open, test } from "nsh/test";

test("open the private chat and ask about the Mac regression", async () => {
  const app = await open("./App.tsx");
  await app.waitFor("text:跟毕方说句话…");
  await app.screenshot(".nsh/review/home.png");
  await app.type("text:跟毕方说句话…", "昨晚 Mac 上那个回归怎么样了？");
  await app.press("label:发给毕方");
  await app.waitFor("text:昨晚 Mac 上那个回归怎么样了？");
  await app.screenshot(".nsh/review/mac-question.png");
});
