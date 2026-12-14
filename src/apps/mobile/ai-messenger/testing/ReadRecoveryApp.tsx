import { effect, mount, signal, View } from "nsh";
import AppShell from "../AppShell";
import { createCleanState, reduce } from "../domain/model";
import { activeTab, appState, nativeBootReady, recoveryItems, skippedLogin } from "../store";

function ReadRecoveryApp() {
  const ready = signal(false);
  effect(() => {
    if (!nativeBootReady()) return;
    const conversationId = "primary";
    const turnId = "lookup";
    const sent = reduce(createCleanState(), { type: "send_message", authorId: "user", conversationId,
      text: "帮我看看电脑上发布说明改到哪了", now: 1 });
    const state = reduce(sent, { type: "stream_start", conversationId, turnId, messageId: "answer",
      requestId: sent.messages.at(-1)!.id, now: 2 });
    appState.set(reduce(state, { type: "clear_stale_streaming" }));
    recoveryItems.set([{ conversationId, turnId, sessionId: "fixture", reconciliationRequired: 1,
      reconciliationToolName: "remote_read_session_digest", reconciliationCallId: "check",
      interruptedRead: true, awaitingApproval: 0 }]);
    skippedLogin.set(true);
    activeTab.set("此刻");
    ready.set(true);
  });
  return <View class="flex-1">{ready() ? <AppShell/> : null}</View>;
}
mount(ReadRecoveryApp);
