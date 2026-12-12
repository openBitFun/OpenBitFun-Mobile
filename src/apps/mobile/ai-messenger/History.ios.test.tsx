import { expect, open, test } from "nsh/test";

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
  const viewport = app.layout(history)!;
  const title = app.layout("text:毕方")!;
  expect(viewport.y >= title.y + title.height).toBe(true);
  expect(viewport.y + viewport.height <= app.layout("id:chat-message-input")!.y).toBe(true);

  await app.scroll(history, -735);
  await app.waitFor(latest);
  const atPrimary = anchor("primary", 60);
  await app.screenshot(".nsh/review/07-reading.png");
  expect(app.layout(history)!.y + app.layout(history)!.height <= app.layout(latest)!.y).toBe(true);
  await app.press("id:receive");
  await app.waitFor("text:2 条新消息 ↓");
  expect(atPrimary()).toBe(true);

  await switchThread("long");
  await app.waitUntil(() => inside(line("long", 499)));
  const checkbox = "id:check-review-scope";
  await app.waitFor("text:☐");
  await app.press(checkbox);
  await app.waitFor("text:☑");
  await switchThread("primary");
  await app.waitUntil(atPrimary);
  await switchThread("long");
  await app.waitFor("text:☑");
  await app.screenshot(".nsh/review/11-checklist.png");
  await app.press(checkbox);
  await app.waitFor("text:☐");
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
}, 90_000);
