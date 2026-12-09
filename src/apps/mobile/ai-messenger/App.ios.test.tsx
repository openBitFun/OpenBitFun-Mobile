import { expect, open, test } from "nsh/test";

type PreviewApp = Awaited<ReturnType<typeof open>>;

async function runWithScreen(name: string, scenario: (app: PreviewApp) => Promise<void>) {
  const app = await open("./App.tsx");
  try {
    await scenario(app);
  } catch (error) {
    console.log("Failure screen " + name, JSON.stringify({
      texts: app.texts(),
      composer: app.value("id:chat-message-input"),
      workReply: app.value("label:回信正文"),
      invitation: app.value("label:写给小林的邀请")
    }));
    try {
      await app.screenshot(".nsh/review/" + name + "-failed.png");
    } catch (captureError) {
      console.log("Screenshot unavailable", String(captureError));
    }
    throw error;
  }
}

async function openColleague(app: PreviewApp) {
  await app.press("id:open-conversations");
  await app.press("id:thread-im-chen");
  await app.waitFor("label:发给陈工（本机演示）");
}

async function previewWorkReply(app: PreviewApp) {
  await app.press("id:message-actions-work-dark-question");
  await app.press("role:button[引用这条消息，私下问毕方 ›]");
  await app.waitFor("label:发给毕方");
  await app.press("role:button[拟一句回给陈工]");
  await app.waitFor("label:回信正文");
}

async function replaceDraft(app: PreviewApp, editor: string, body: string) {
  await app.clear(editor);
  expect(app.value(editor)).toEqual("");
  await app.type(editor, body);
  expect(app.value(editor)).toEqual(body);
}

test("a private status question shows the source without picking a recipient", async () => {
  await runWithScreen("mac-question", async app => {
    const editor = "id:chat-message-input";
    const question = "昨晚 Mac 上那个回归怎么样了？";
    await app.waitFor(editor);
    await app.screenshot(".nsh/review/home.png");
    await app.type(editor, question);
    expect(app.value(editor)).toEqual(question);
    await app.press("label:发给毕方");
    await app.waitFor("text:毕方 · 回归进展");
    await app.waitFor("text:/公司 MacBook Pro.*iOS 截图回归修复/");
    expect(app.texts()).not.toContain("拟一句回给陈工");
    await app.screenshot(".nsh/review/mac-question.png");
  });
}, 60_000);

test("consult on one IM message, cancel a preview, then send the edited reply", async () => {
  await runWithScreen("colleague-chat", async app => {
    const editor = "label:回信正文";
    const discarded = "暂时留在草稿";
    const reply = "已定位，等复验后我再告诉你。";
    await openColleague(app);
    await previewWorkReply(app);
    await replaceDraft(app, editor, discarded);
    await app.press("role:button[取消回信]");
    await app.waitFor(editor, { state: "gone" });
    await openColleague(app);
    expect(app.texts()).not.toContain(discarded);

    await previewWorkReply(app);
    await replaceDraft(app, editor, reply);
    await app.screenshot(".nsh/review/reply-preview.png");
    await app.press("role:button[确认发给陈工]");
    await app.waitFor("label:发给陈工（本机演示）");
    await app.waitFor("text:" + reply);
    expect(app.value(editor)).toEqual(null);
    expect(app.texts()).not.toContain("毕方 · 回归进展");
    expect(app.texts()).not.toContain(discarded);
    await app.screenshot(".nsh/review/colleague-chat.png");
  });
}, 180_000);

test("a multi-character edit survives in the outing invitation and reaches the contact intact", async () => {
  await runWithScreen("outing", async app => {
    const editor = "label:写给小林的邀请";
    const invitation = "小林，周六三点在展厅见吗？";
    await app.press("role:button[帮我约小林看展]");
    await app.press("role:radio[下午]");
    await app.press("role:button[预览给小林的邀请]");
    await replaceDraft(app, editor, invitation);
    await app.screenshot(".nsh/review/outing-preview.png");
    await app.press("role:button[确认分享给小林]");
    await app.waitFor("label:发给小林（本机演示）");
    await app.waitFor("role:button[模拟小林回复]");
    await app.waitFor("text:" + invitation);
    expect(app.value(editor)).toEqual(null);
  });
}, 120_000);
