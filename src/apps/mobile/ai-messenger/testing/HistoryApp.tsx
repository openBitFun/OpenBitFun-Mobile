import { effect, mount, signal, View } from "nsh";
import { Button } from "nsh/base";
import { createCleanState, reduce } from "../domain/model";
import { appState, nativeBootReady } from "../store";
import AppShell from "../AppShell";
import { Copy } from "../ui";

function HistoryApp() {
  const ready = signal(false);
  effect(() => {
    if (!nativeBootReady()) return;
    const state = reduce(createCleanState(), { type: "create_topic", id: "long", title: "项目进度", now: 0 });
    for (const thread of state.conversations) {
      const count = thread.id === "primary" ? 60 : 500;
      for (let n = 1; n <= count; n++) {
        const id = thread.id + "-" + n;
        thread.messageIds.push(id);
        state.messages.push({
          id, conversationId: thread.id, authorId: n % 2 ? "user" : "bifang",
          text: "第 " + n + " 条 · " + (n % 3 ? "进度已记录" : "今天讨论了三个问题，明天继续核对细节和交付时间。"),
          kind: "text", createdAt: n,
        });
      }
    }
    appState.set(reduce(state, {
      type: "publish_genui_card", conversationId: "long", cardId: "review",
      fallbackText: "核对清单", now: 501,
      payloadJson: JSON.stringify({
        schemaVersion: 1, title: "交付前核对",
        blocks: [{ type: "checklist", items: [{ id: "scope", label: "确认范围", checked: false }] }],
      }),
    }));
    ready.set(true);
  });
  function stream() {
    const messageId = "stream-test";
    appState.update(state => reduce(state, { type: "stream_start", conversationId: "primary", turnId: "test", messageId, now: Date.now() }));
    const text = "流式回复".repeat(60) + "结束";
    setTimeout(() => appState.update(state => reduce(state, { type: "stream_text_delta", messageId, delta: text })), 100);
    setTimeout(() => appState.update(state => reduce(state, { type: "stream_finish", messageId, status: "completed", text })), 250);
  }

  function receive() {
    let state = appState();
    for (const text of ["第一条更新", "第二条更新"]) {
      state = reduce(state, { type: "send_message", conversationId: "primary", authorId: "bifang", text, now: Date.now() });
    }
    appState.set(state);
  }
  return <View class="flex-1">
    {ready() ? <AppShell/> : null}
    <Button testID="stream" class="absolute right-20 top-20 h-11 px-2 bg-secondary" onPress={stream}>
      <Copy>流式</Copy>
    </Button>
    <Button testID="receive" class="absolute right-4 top-20 h-11 px-3 bg-secondary" onPress={receive}>
      <Copy>接收</Copy>
    </Button>
  </View>;
}

mount(HistoryApp);
