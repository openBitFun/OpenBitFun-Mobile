import { watchNotifications } from "./components/MessageNotifications";
import { hostSession } from "./runtime/host";
import { effect, lifecycle, View } from "nsh";
import { NavPage, NavStack } from "nsh/base";
import { navigation, type Route } from "./navigation";
import { WorldScreen } from "./screens/WorldScreen";
import {
  SettingsAccountScreen,
  SettingsMemoryScreen,
  SettingsModelScreen,
  SettingsNotificationsScreen,
  SettingsWardrobeScreen,
} from "./screens/SettingsScreens";
import { AutomationActivity, ConnectorDetail, PluginsScreen } from "./screens/Plugins";
import { RepairScreen } from "./screens/Repair";
import { CodeTask } from "./screens/CodeTask";
import { SessionInspector } from "./screens/SessionInspector";
import { NewTask } from "./screens/NewTask";
import { TaskDetail } from "./screens/TaskDetail";
import { OutboundPreview } from "./screens/OutboundPreview";
import { ArtifactScreen } from "./screens/Artifact";
import { AuthWebSheet } from "./components/AuthWebSheet";
import { MiniAppProbeHost } from "./components/MiniAppProbeHost";
import { MiniAppListScreen } from "./screens/MiniAppList";
import { MiniAppRunnerScreen } from "./screens/MiniAppRunner";
import { BifangSprite } from "./components/BifangCompanion";
import { archiveNotice, archiveReady, handleAppBackgrounded, nativeBootReady } from "./store";
import { Copy } from "./ui";

function Page(p: { route: Route }) {
  switch (p.route.name) {
    case "automation_activity": return <AutomationActivity session={p.route.session}/>;
    case "repair": return <RepairScreen session={p.route.session} id={p.route.id}/>;
    case "code_task": return <CodeTask session={p.route.session} id={p.route.id}/>;
    case "connector_detail": return <ConnectorDetail service={p.route.service} session={p.route.session}/>;
    case "settings_plugins": return <PluginsScreen setupHost={p.route.setupHost}/>;
    case "settings_account": return <SettingsAccountScreen/>;
    case "settings_model": return <SettingsModelScreen/>;
    case "model_setup": return <SettingsModelScreen onboarding initialMode={p.route.initialMode}/>;
    case "settings_memory": return <SettingsMemoryScreen/>;
    case "settings_wardrobe": return <SettingsWardrobeScreen/>;
    case "settings_notifications": return <SettingsNotificationsScreen/>;
    case "outbound_preview": return <OutboundPreview draft={p.route.draft}/>;
    case "session": return <SessionInspector id={p.route.id}/>;
    case "new_task": return <NewTask conversationId={p.route.conversationId} initialObjective={p.route.objective}/>;
    case "task": return <TaskDetail id={p.route.id}/>;
    case "artifact": return <ArtifactScreen id={p.route.id}/>;
    case "miniapp_list": return <MiniAppListScreen/>;
    case "miniapp_runner": return <MiniAppRunnerScreen id={p.route.id} source={p.route.source}/>;
  }
}

function StartPage() {
  return <NavPage headerVisible={false}><WorldScreen/></NavPage>;
}

export default function AppShell() {
  watchNotifications();
  hostSession.watch(job => {
    const route = navigation.routes().at(-1);
    const name = job.repair && job.repairOptions ? "repair" : "code_task";
    if (route?.name === name && route.id === job.id) return;
    navigation.push({ name, session: hostSession, id: job.id });
  });
  let wasBackground = false;
  effect(() => {
    const isBg = lifecycle() === "background";
    if (isBg && !wasBackground) {
      wasBackground = true;
      queueMicrotask(() => { void handleAppBackgrounded(); });
    } else if (!isBg) {
      wasBackground = false;
    }
  });
  const ready = () => archiveReady() && nativeBootReady();
  return <View class="flex-1 bg-background">
    {archiveNotice() ? <View class="pt-[env(safe-area-inset-top)] px-4 pb-2 bg-obf-warning">
      <Copy size={13} class="text-obf-warning-ink">{archiveNotice()}</Copy>
    </View> : null}
    {!ready() ? <View class="flex-1 bg-card items-center justify-center">
      <BifangSprite size={80} mood="idle"/>
    </View> : <View class="flex-1">
      <NavStack state={navigation} style={{ flex: 1 }}>
        {(route) => {
          if (route.name === "home") return <StartPage/>;
          return <Page route={route}/>;
        }}
      </NavStack>
      <MiniAppProbeHost/>
      <AuthWebSheet/>
    </View>}
  </View>;
}
