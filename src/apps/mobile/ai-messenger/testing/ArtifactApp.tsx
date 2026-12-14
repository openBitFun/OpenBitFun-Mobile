import { effect, mount, signal, View } from "nsh";
import AppShell from "../AppShell";
import { createCleanState, reduce } from "../domain/model";
import { appState, nativeBootReady } from "../store";

function ArtifactApp() {
  const ready = signal(false);
  effect(() => {
    if (!nativeBootReady()) return;
    const state = reduce(createCleanState(), { type: "create_topic", id: "trip", title: "杭州周末", now: 1 });
    const title = "西湖半日步行路线与雨天备选方案";
    appState.set(reduce(state, {
      type: "publish_space_artifact", conversationId: "trip", artifactId: "walk", spaceId: "plan",
      kind: "简报", title, summary: "上午沿北山街走到孤山，午后下雨就去看展。", metric: "",
      body: `# ${title}\n\n从断桥出发，沿湖慢走，留半小时在平湖秋月休息。\n\n## 上午路线\n沿白堤向西走，过锦带桥后继续前往孤山。\n## 下雨时\n如果雨势变大，可以缩短步行路程。\n\n` +
        "出门前先确认展馆开放时间，留意临时闭馆通知。\n\n".repeat(16) + "终点在孤山。", now: Date.now(),
    }));
    ready.set(true);
  });
  return <View class="flex-1">{ready() ? <AppShell/> : null}</View>;
}

mount(ArtifactApp);
