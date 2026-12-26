import { Briefing, Digest } from "./screens/Briefing";
import { hostSession } from "./runtime/host";
import { effect, lifecycle, platform, signal, View } from "nsh";
import { NavPage, NavStack } from "nsh/base";
import { navigation, openChat, type Route } from "./navigation";
import { Home } from "./screens/Home";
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
import { WelcomeScreen } from "./screens/Welcome";
import { activeTab, appState, hapticSelection, archiveNotice, archiveReady, authState, handleAppBackgrounded, modelConfig, nativeBootReady, skippedLogin } from "./store";
import { Copy } from "./ui";

function Page(p: { route: Route }) {
  switch (p.route.name) {
    case "automation_activity": return <AutomationActivity session={p.route.session}/>;
    case "briefing": return <Briefing session={p.route.session}/>;
    case "digest": return <Digest session={p.route.session} digest={p.route.digest} preview={p.route.preview}/>;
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
    case "new_task": return <NewTask conversationId={p.route.conversationId}/>;
    case "task": return <TaskDetail id={p.route.id}/>;
    case "artifact": return <ArtifactScreen id={p.route.id}/>;
    case "miniapp_list": return <MiniAppListScreen/>;
    case "miniapp_runner": return <MiniAppRunnerScreen id={p.route.id} source={p.route.source}/>;
  }
}

function StartPage() {
  const needsWelcome = () => !authState().signedIn && !hostSession.remote() && !modelConfig().ready && !skippedLogin();
  const drawer = signal(false);
  const native = () => platform.os === "ios" && !needsWelcome() && activeTab() !== "对话";
  const unread = () => appState().conversations.some(c => c.kind === "direct" && c.unreadCount > 0);
  return <NavPage title={native() ? activeTab() : ""} headerVisible={native()} headerLargeTitle={native()}
    headerTransparent={native()} headerShadowVisible={false} headerBackTitle=""
    headerClass="bg-grouped text-label tint-label"
    ios={{ headerLeftItems: native() ? [{
      key: "open-conversations", symbol: "line.3.horizontal", badge: unread() ? "" : undefined,
      label: unread() ? "会话，有未读消息" : "打开会话列表",
      onPress: () => { hapticSelection(); drawer.set(true); }
    }] : [] }}>
    <View class="flex-1 bg-background">
      {needsWelcome() ? <WelcomeScreen/> : <Home drawer={drawer} nativeHeader={native()}/>}
    </View>
  </NavPage>;
}

export default function AppShell() {
  hostSession.watch(job => {
    const route = navigation.routes().at(-1);
    const name = job.repair && job.repairOptions ? "repair" : "code_task";
    if (route?.name === name && route.id === job.id) return;
    navigation.push({ name, session: hostSession, id: job.id });
  }, () => openChat());
  effect(() => {
    if (lifecycle() === "background") void handleAppBackgrounded();
  });
  const ready = () => archiveReady() && nativeBootReady();
  return <View class="flex-1 bg-background">
    {archiveNotice() ? <View class="pt-[env(safe-area-inset-top)] px-4 pb-2 bg-obf-warning">
      <Copy size={13} class="text-obf-warning-ink">{archiveNotice()}</Copy>
    </View> : null}
    {!ready() ? <View class="flex-1 items-center justify-center">
      <Copy size={14} muted>正在启动 OpenBitFun…</Copy>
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
