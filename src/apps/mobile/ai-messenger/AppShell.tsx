import { View } from "nsh";
import { NavPage, NavStack } from "nsh/base";
import { isAvailable } from "nsh/mobile";
import { navigation, type Route } from "./navigation";
import { Home } from "./screens/Home";
import { TopicsScreen } from "./screens/Topics";
import { StudioScreen } from "./screens/Studio";
import { SessionInspector } from "./screens/SessionInspector";
import { NewTask } from "./screens/NewTask";
import { TaskDetail } from "./screens/TaskDetail";
import { OutboundPreview } from "./screens/OutboundPreview";
import { ArtifactScreen } from "./screens/Artifact";
import { archiveNotice, archiveReady } from "./store";
import { Copy } from "./components/Primitives";

function Page(p: { route: Route }) {
  switch (p.route.name) {
    case "home": return <Home/>;
    case "topics": return <TopicsScreen/>;
    case "outbound_preview": return <OutboundPreview draft={p.route.draft}/>;
    case "studio": return <StudioScreen/>;
    case "session": return <SessionInspector id={p.route.id}/>;
    case "new_task": return <NewTask conversationId={p.route.conversationId}/>;
    case "task": return <TaskDetail id={p.route.id}/>;
    case "artifact": return <ArtifactScreen id={p.route.id}/>;
  }
}

export default function AppShell() {
  return <View class="flex-1 bg-background">
    {archiveNotice() ? <View class="pt-[env(safe-area-inset-top)] px-4 pb-2 bg-obf-warning">
      <Copy size={13} class="text-obf-warning-ink">{archiveNotice()}</Copy>
    </View> : null}
    {archiveReady() ? <NavStack state={navigation} style={{ flex: 1 }}>
      {(route) => {
        const bleedTop = route.name === "home";
        const padBottom = route.name !== "home" || !isAvailable;
        return <NavPage headerVisible={false}>
          <View class={`flex-1 bg-background ${bleedTop ? "" : "pt-[env(safe-area-inset-top)]"} ${padBottom ? "pb-[env(safe-area-inset-bottom)]" : ""}`}>
            <Page route={route}/>
          </View>
        </NavPage>;
      }}
    </NavStack> : <View class="flex-1 items-center justify-center">
      <Copy size={14} muted>正在打开本机对话…</Copy>
    </View>}
  </View>;
}
