import { View } from "nsh";
import { NavPage, NavStack } from "nsh/base";
import { isAvailable } from "nsh/mobile";
import { navigation, type Route } from "./navigation";
import { activeTab } from "./store";
import { Home } from "./screens/Home";
import { Conversation } from "./screens/Conversation";
import { Agents, AgentProfile, NewGroup, NewTopic } from "./screens/Agents";
import { NewTask } from "./screens/NewTask";
import { TaskDetail } from "./screens/TaskDetail";
import { ArtifactScreen } from "./screens/Artifact";

function Page(p: { route: Route }) {
  switch (p.route.name) {
    case "home": return <Home/>;
    case "conversation": return <Conversation id={p.route.id}/>;
    case "agents": return <Agents/>;
    case "agent": return <AgentProfile id={p.route.id}/>;
    case "new_topic": return <NewTopic/>;
    case "new_group": return <NewGroup/>;
    case "new_task": return <NewTask conversationId={p.route.conversationId}/>;
    case "task": return <TaskDetail id={p.route.id}/>;
    case "artifact": return <ArtifactScreen id={p.route.id}/>;
  }
}

export default function AppShell() {
  return <View class="flex-1 bg-background">
    <NavStack state={navigation} style={{ flex: 1 }}>
      {(route) => {
        const bleedTop = route.name === "home" && activeTab() === "毕方";
        const padBottom = route.name !== "home" || !isAvailable;
        return <NavPage headerVisible={false}>
          <View class={`flex-1 bg-background ${bleedTop ? "" : "pt-[env(safe-area-inset-top)]"} ${padBottom ? "pb-[env(safe-area-inset-bottom)]" : ""}`}>
            <Page route={route}/>
          </View>
        </NavPage>;
      }}
    </NavStack>
  </View>;
}
