import { effect, mount, signal, View } from "nsh";
import AppShell from "../AppShell";
import { createCleanState, reduce } from "../domain/model";
import { appState, nativeBootReady } from "../store";

function CardApp() {
  const ready = signal(false);
  effect(() => {
    if (!nativeBootReady()) return;
    const state = reduce(createCleanState(), {
      type: "publish_space_artifact", conversationId: "primary", artifactId: "route", spaceId: "travel",
      title: "周末路线", body: "从北门进馆。", summary: "步行到展馆", metric: "", kind: "简报", now: 1,
    });
    appState.set(reduce(state, {
      type: "publish_genui_card", conversationId: "primary", cardId: "trip", fallbackText: "出发前核对", now: 2,
      payloadJson: JSON.stringify({ schemaVersion: 1, title: "周末看展，出发前核对", blocks: [
        { type: "section", title: "入馆准备", children: [
          { type: "checklist", items: [
            { id: "ticket", label: "确认预约时段", detail: "下午两点前入馆", checked: false },
            { id: "id", label: "带上身份证", checked: true },
          ] },
        ] },
        { type: "action_bar", actions: [
          { id: "read", label: "查看路线", intent: "open_artifact", payload: { artifactId: "route" } },
          { id: "plan", label: "整理任务提案", intent: "propose_task", payload: { title: "检查路线", objective: "核对展馆开放时间" } },
        ] },
      ] }),
    }));
    ready.set(true);
  });
  return <View class="flex-1">{ready() ? <AppShell/> : null}</View>;
}
mount(CardApp);
