import { effect, mount, signal, View } from "nsh";
import AppShell from "../AppShell";
import { createCleanState, reduce } from "../domain/model";
import { appState, nativeBootReady } from "../store";

function NowApp() {
  const ready = signal(false);
  effect(() => {
    if (!nativeBootReady()) return;
    const now = Date.now();
    let state = reduce(createCleanState(), { type: "create_topic", id: "launch", title: "产品发布", now });
    state = reduce(state, {
      type: "save_task_draft", id: "notes", conversationId: "launch", title: "准备发布说明",
      objective: "按用户反馈整理三个最重要的变化。", now,
    });
    for (const [id, title, summary, age] of [
      ["check", "上线前的核对清单", "本次更新涉及登录和消息同步，建议先验证离线重连。", 3600000],
      ["report", "本周反馈里，消息同步最值得关注", "有 6 位用户提到换设备后找不到刚发的消息。", 60000],
      ["old", "上月回顾", "回顾上个月的变化。", 30 * 86400000],
    ] as const) {
      state = reduce(state, { type: "publish_space_artifact", conversationId: "launch", artifactId: id,
        spaceId: id, kind: "简报", title, summary, metric: "", body: summary, now: now - age });
    }
    state = reduce(state, { type: "send_message", conversationId: "launch", authorId: "user",
      text: "帮我总结发布前还需要决定的两件事", now });
    const requestId = state.messages.at(-1)!.id;
    state = reduce(state, { type: "stream_start", conversationId: "launch", turnId: "turn",
      messageId: "review", requestId, now });
    appState.set(state);
    ready.set(true);
  });
  return <View class="flex-1">{ready() ? <AppShell/> : null}</View>;
}

mount(NowApp);
