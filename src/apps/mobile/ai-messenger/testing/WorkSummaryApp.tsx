import { effect, mount, signal, View } from "nsh";
import AppShell from "../AppShell";
import { createDemoState } from "../fixtures/demo";
import { reduce } from "../domain/model";
import { workQuestionId } from "../domain/work-reply";
import { appState, nativeBootReady } from "../store";

function WorkSummaryApp() {
  const ready = signal(false);
  effect(() => {
    if (!nativeBootReady()) return;
    appState.set(reduce(createDemoState(1_800_000_000_000), {
      type: "consult_work", sourceMessageId: workQuestionId, now: 1_800_000_000_000,
    }));
    ready.set(true);
  });
  return <View class="flex-1">{ready() ? <AppShell/> : null}</View>;
}

mount(WorkSummaryApp);
