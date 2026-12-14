import { expect, open, test } from "nsh/test";

function messageSelector(messageId: string) {
  const n = Number(messageId.slice(messageId.lastIndexOf("-") + 1));
  const text = n % 3
    ? `第 ${n} 条 · 进度已记录`
    : `第 ${n} 条 · 今天讨论了三个问题，明天继续核对细节和交付时间。`;
  return "text:" + text;
}

test("chat history keeps the reading line across incoming messages, threads and navigation", async () => {
  const app = await open("./testing/HistoryApp.tsx");
  const history = "id:chat-history";
  const latest = "id:chat-latest";
  const line = (thread: string, n: number) => "id:message-actions-" + thread + "-" + n;

  function inside(selector: string) {
    const box = app.layout(selector);
    const viewport = app.layout(history);
    return !!box && !!viewport && box.y >= viewport.y - 1 && box.y + box.height <= viewport.y + viewport.height + 1;
  }

  function anchor(thread: string, count: number) {
    for (let n = count - 1; n > 0; n -= 2) {
      const selector = line(thread, n);
      if (inside(selector)) {
        const y = app.layout(selector)!.y;
        return () => {
          const box = app.layout(selector);
          return !!box && Math.abs(box.y - y) < 2;
        };
      }
    }
    throw new Error("No visible reading line in " + thread);
  }

  async function switchThread(id: string) {
    await app.press("id:open-conversations");
    await app.waitFor("id:thread-" + id);
    await app.press("id:thread-" + id);
    await app.waitFor("id:thread-" + id, { state: "gone" });
    await app.waitFor(history);
  }

  await app.waitFor("id:welcome-skip-login");
  await app.press("id:welcome-skip-login");
  await app.waitFor(history);
  await app.waitUntil(() => inside(line("primary", 59)));
  expect(app.shows(latest)).toBe(false);
  await app.screenshot(".nsh/review/history-start.png");
  const lastMsg = app.layout(line("primary", 59))!;
  const title = app.layout("text:毕方")!;
  expect(lastMsg.y >= title.y + title.height).toBe(true);
  expect(lastMsg.y + lastMsg.height <= app.layout("id:chat-message-input")!.y).toBe(true);

  await app.scroll(history, -735);
  await app.waitFor(latest);
  const atPrimary = anchor("primary", 60);
  await app.screenshot(".nsh/review/07-reading.png");
  expect(app.layout(latest)!.y + app.layout(latest)!.height <= app.layout("id:chat-message-input")!.y).toBe(true);
  await app.press("id:receive");
  await app.waitFor("text:2 条新消息 ↓");
  expect(atPrimary()).toBe(true);

  await switchThread("long");
  await app.waitUntil(() => inside(line("long", 499)));
  expect(app.shows(latest)).toBe(false);
  const checkbox = "id:check-review-scope";
  await app.waitFor("text:0/1 已核对");
  expect(app.layout(checkbox)!.height).toBeGreaterThanOrEqual(48);
  expect(app.layout(checkbox)!.width).toBeGreaterThanOrEqual(300);
  await app.press(checkbox);
  await app.waitFor("text:1/1 已核对");
  await switchThread("primary");
  await app.waitUntil(atPrimary);
  await switchThread("long");
  await app.waitFor("text:1/1 已核对");
  await app.screenshot(".nsh/review/11-checklist.png");
  await app.press(checkbox);
  await app.waitFor("text:0/1 已核对");
  await app.scroll(history, -994);
  await app.waitFor(latest);
  const atTopic = anchor("long", 500);
  await switchThread("primary");
  await app.waitFor("text:2 条新消息 ↓");
  await app.waitUntil(atPrimary);
  await app.screenshot(".nsh/review/08-return.png");
  await switchThread("long");
  await app.waitUntil(atTopic);
  await switchThread("primary");
  await app.waitUntil(atPrimary);
  await app.press("id:chat-new-task");
  await app.waitFor("id:task-create");
  await app.press("label:返回");
  await app.waitUntil(atPrimary);
  await app.press(latest);
  await app.waitUntil(() => inside("text:第二条更新"));
  await app.waitFor(latest, { state: "gone" });
  await app.press("id:stream");
  await app.waitUntil(() => inside("text:" + "流式回复".repeat(60) + "结束"));
  expect(app.shows(latest)).toBe(false);
  await app.scroll(history, -735);
  await app.waitFor(latest);
  await app.press("id:flush-reading-position");
  await app.waitUntil(() => app.texts().some(text => text.startsWith("已保存阅读位置：primary-")));
  const savedAnchor = app.texts().find(text => text.startsWith("已保存阅读位置："))!.slice("已保存阅读位置：".length);
  const selector = messageSelector(savedAnchor);
  const savedY = app.layout(selector)!.y;
  const viewBox = app.layout(history)!;
  expect(savedY + app.layout(selector)!.height > viewBox.y && savedY < viewBox.y + viewBox.height).toBe(true);
  await app.press("id:reload-reading-position");
  await app.waitFor("text:已恢复阅读位置：" + savedAnchor);
  await app.waitUntil(() => {
    const message = app.layout(selector);
    const viewport = app.layout("id:chat-history");
    return !!message && !!viewport && message.y + message.height > viewport.y && message.y < viewport.y + viewport.height;
  });
  expect(Math.abs(app.layout(selector)!.y - savedY)).toBeLessThan(2);
  await app.screenshot(".nsh/review/20-reading-restored.png");
}, 90_000);
