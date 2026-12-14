import { mount, signal, View } from "nsh";
import { Button } from "nsh/base";
import AppShell from "../AppShell";
import { createCleanState, reduce } from "../domain/model";
import { activeTab, appState, chatDrafts, deviceListStatus, nativeBootReady, skippedLogin } from "../store";
import { Copy } from "../ui";

function DiscussionApp() {
  const ready = signal(false);
  function start(reason: "offline" | "paused" | "stale" | "missing") {
    const now = Date.now();
    let state = reduce(createCleanState(), { type: "create_topic", id: "launch", title: "产品发布", now });
    const device = { id: "desk", name: "工作电脑", online: true, platform: "macOS" as const, summary: "" };
    state = reduce({ ...state, devices: [device] }, { type: "save_task_draft", conversationId: "launch",
      id: "plan", title: "核对发布计划", objective: "接着昨天的发布检查，列出需要我决定的事。", deviceId: "desk", now });
    state = reduce(state, { type: "add_instruction", id: "extra", taskId: "plan", authorId: "user",
      text: "先说可能影响上线时间的风险。", now });
    state = reduce(state, { type: "sync_remote_devices", sessions: [], now, devices: [
      ...(reason === "missing" ? [] : [{ ...device, online: reason !== "offline", awarenessEnabled: reason !== "paused" }]),
      { ...device, id: "other", name: "家用电脑" },
    ] });
    appState.set(state);
    deviceListStatus.set(reason === "stale" ? "failed" : "ready");
    chatDrafts.set({ primary: "主对话草稿", launch: reason === "offline" ? "计划周五发布。" : "" });
    activeTab.set("此刻");
    skippedLogin.set(true);
    ready.set(true);
  }
  return <View class="flex-1">{ready() ? <AppShell/> : nativeBootReady() ? <View class="pt-20">
    {(["offline", "paused", "stale", "missing"] as const).map(reason =>
      <Button testID={reason} onPress={() => start(reason)} class="min-h-11"><Copy>{reason}</Copy></Button>)}
  </View> : null}</View>;
}

mount(DiscussionApp);
