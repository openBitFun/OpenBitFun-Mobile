import { expect, open, test } from "nsh/test";

async function choice(id: string) {
  const app = await open("./testing/DecisionApp.tsx");
  await app.waitFor("id:" + id);
  await app.press("id:" + id);
  await app.waitFor("id:now-approval-allow-choice");
  expect(app.shows("id:now-progress-review")).toBe(false);
  expect(app.texts()).toContain("不代办");
  return app;
}

test("show the exact response and open its message between older and newer records", async () => {
  const app = await choice("refuse");
  await app.waitFor("text:代你拒绝电脑上的请求");
  expect(app.texts()).toContain("发送拒绝");
  expect(app.texts()).toContain("将一并发送拒绝原因：需要先核对反馈。");
  expect(app.texts().some(t => t.startsWith("先别改发布说明"))).toBe(true);
  const identifiers = "工作电脑 · 会话 launch · 请求 review";
  const label = "工作电脑 · 移动端 · 「发布说明修订」";
  await app.waitFor("text:" + label);
  expect(app.texts()).not.toContain(identifiers);
  await app.screenshot(".nsh/review/decision.png");
  await app.press("id:approval-target-choice");
  await app.waitFor("text:" + identifiers);
  await app.screenshot(".nsh/review/decision-identifiers.png");
  await app.press("id:approval-target-choice");
  await app.waitFor("text:" + identifiers, { state: "gone" });
  await app.press("id:approval-source-choice");
  await app.waitFor("id:chat-history");
  await app.waitFor("text:" + label);
  await app.waitUntil(() => {
    const item = app.layout("id:live-approve-choice");
    const view = app.layout("id:chat-history");
    return !!item && !!view && !item.clipped && !item.hidden && item.height >= 44 &&
      item.y >= view.y && item.y + item.height <= view.y + view.height;
  });
  await app.screenshot(".nsh/review/decision-chat.png");
  await app.press("id:chat-latest");
  await app.waitFor("text:第 60 条 · 项目进度已记录");
}, 60000);

test("an affirmative response is explicit", async () => {
  const app = await choice("agree");
  await app.waitFor("text:代你同意电脑上的请求");
  expect(app.texts()).toContain("发送同意");
  expect(app.texts()).not.toContain("发送拒绝");
}, 60000);

test("a legacy request cannot misrepresent the decision", async () => {
  const app = await choice("unknown");
  await app.waitFor("text:无法核实电脑上的请求");
  expect(app.texts()).toContain("无法确认");
  expect(app.texts()).toContain("工作电脑 · 会话 launch · 请求 review");
  expect(app.shows("id:approval-target-choice")).toBe(false);
  expect(app.texts()).not.toContain("将一并发送拒绝原因：需要先核对反馈。");
}, 60000);

test("paused access explains the block and still permits declining the request", async () => {
  const app = await choice("paused");
  await app.waitFor("text:已暂停访问这台电脑。恢复访问后才能允许本次操作。");
  await expect(app.press("id:now-approval-allow-choice")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  expect(app.shows("text:未能确认处理结果，请核对原对话。")).toBe(false);
  await app.screenshot(".nsh/review/pause-decision.png");
  await app.press("id:now-approval-deny-choice");
  // Isolated event has no real native recipient.
  await app.waitFor("text:未能确认处理结果，请核对原对话。");
}, 60000);
