import { effect, mount, signal, View } from "nsh";
import AppShell from "../AppShell";
import { createCleanState, reduce } from "../domain/model";
import { appState, nativeBootReady, recoveryItems } from "../store";

function RecoveryApp() {
  const ready = signal(false);
  effect(() => {
    if (!nativeBootReady()) return;
    const topic = reduce(createCleanState(), { type: "create_topic", id: "review", title: "发布核对", now: 1 });
    let state = reduce(topic, { type: "send_message", conversationId: "review", authorId: "user",
      text: "让电脑继续检查发布说明", now: 2 });
    state = reduce(state, { type: "stream_start", conversationId: "review", turnId: "interrupted",
      messageId: "answer", requestId: state.messages.at(-1)!.id, now: 3 });
    state = reduce(state, { type: "live_approval_requested", conversationId: "review",
      turnId: "interrupted", approvalId: "review-approval", toolCallId: "review-action",
      toolName: "remote_send_session_input", deviceId: "fixture", deviceName: "工作电脑",
      resource: "工作电脑 · 发布核对", operation: "write", purpose: "检查发布说明",
      argumentsPreview: "发送指令：核对发布说明里的日期和版本号，列出不一致的地方。", expiresAt: 100, now: 4 });
    state = reduce(state, { type: "live_approval_resolved", approvalId: "review-approval", status: "approved" });
    appState.set(reduce(state, { type: "clear_stale_streaming" }));
    recoveryItems.set([{
      conversationId: "review", sessionId: "fixture", turnId: "interrupted",
      reconciliationRequired: 1, awaitingApproval: 0, reconciliationJournalStatus: "dispatched",
      reconciliationCallId: "review-action", recordedAt: Date.now() - 60000,
      reconciliationToolName: "remote_send_session_input",
    }]);
    ready.set(true);
  });
  return <View class="flex-1">{ready() ? <AppShell/> : null}</View>;
}
mount(RecoveryApp);
