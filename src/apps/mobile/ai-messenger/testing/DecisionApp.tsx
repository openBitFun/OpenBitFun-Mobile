import { mount, signal, View } from "nsh";
import { Button } from "nsh/base";
import AppShell from "../AppShell";
import { createCleanState, reduce } from "../domain/model";
import { activeTab, appState, chatReadingPositions, nativeBootReady, skippedLogin } from "../store";
import { Copy } from "../ui";

function DecisionApp() {
  const ready = signal(false);
  function start(hostDecision?: boolean, paused = false) {
    const now = Date.now();
    const conversationId = "primary";
    let state = createCleanState();
    if (paused) state.devices.push({ id: "desk", name: "工作电脑", online: true,
      platform: "macOS", awarenessEnabled: false, summary: "" });
    function addHistory(start: number) {
      for (let n = start; n < start + 60; n++) {
        const id = "note-" + n;
        state.conversations.find(c => c.id === conversationId)!.messageIds.push(id);
        state.messages.push({ id, conversationId, authorId: "bifang", kind: "text",
          text: "第 " + n + " 条 · 项目进度已记录", createdAt: now + n });
      }
    }
    addHistory(-60);
    state = reduce(state, { type: "send_message", conversationId, authorId: "user",
      text: hostDecision ? "同意电脑上这一次的检查" : "先别改发布说明，帮我拒绝这次修改，等我和同事核对完今天的反馈后再说。", now });
    state = reduce(state, { type: "stream_start", conversationId, turnId: "turn",
      messageId: "review", requestId: state.messages.at(-1)!.id, now });
    state = reduce(state, { type: "live_approval_requested", conversationId, approvalId: "choice",
      turnId: "turn", toolName: "remote_decide_host_permission", hostDecision,
      workLabel: hostDecision === undefined ? undefined : "移动端 · 「发布说明修订」",
      deviceId: "desk", deviceName: "工作电脑", resource: "工作电脑 · 会话 launch · 请求 review",
      operation: "execute", purpose: hostDecision ? "允许检查发布说明" : "暂停修改发布说明",
      argumentsPreview: hostDecision ? "电脑将收到同意答复，相关操作可以继续。" : "将一并发送拒绝原因：需要先核对反馈。",
      expiresAt: now + 60000, now });
    addHistory(1);
    chatReadingPositions.set(conversationId, { firstId: "note--48", offset: 0, lastId: "note-60" });
    appState.set(state);
    activeTab.set("此刻");
    skippedLogin.set(true);
    ready.set(true);
  }
  return <View class="flex-1">{ready() ? <AppShell/> : nativeBootReady() ? <View class="pt-20">
    <Button testID="refuse" onPress={() => start(false)}><Copy>拒绝</Copy></Button>
    <Button testID="agree" onPress={() => start(true)}><Copy>同意</Copy></Button>
    <Button testID="paused" onPress={() => start(true, true)}><Copy>已暂停访问</Copy></Button>
    <Button testID="unknown" onPress={() => start()}><Copy>旧版</Copy></Button>
  </View> : null}</View>;
}

mount(DecisionApp);
