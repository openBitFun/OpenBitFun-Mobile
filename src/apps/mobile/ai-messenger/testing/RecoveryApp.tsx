import { effect, mount, signal, View } from "nsh";
import AppShell from "../AppShell";
import { createCleanState, reduce } from "../domain/model";
import { appState, nativeBootReady, recoveryItems } from "../store";

function RecoveryApp() {
  const ready = signal(false);
  effect(() => {
    if (!nativeBootReady()) return;
    const topic = reduce(createCleanState(), { type: "create_topic", id: "review", title: "发布核对", now: 1 });
    appState.set(reduce(topic, { type: "send_message", conversationId: "review", authorId: "user",
      text: "让电脑继续检查发布说明", now: 2 }));
    recoveryItems.set([{
      conversationId: "review", sessionId: "fixture", turnId: "interrupted",
      reconciliationRequired: 1, awaitingApproval: 0, reconciliationJournalStatus: "dispatched",
      reconciliationToolName: "remote_send_session_input",
    }]);
    ready.set(true);
  });
  return <View class="flex-1">{ready() ? <AppShell/> : null}</View>;
}
mount(RecoveryApp);
