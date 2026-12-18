import { effect, lifecycle, View } from "nsh";
import { NavPage, NavStack } from "nsh/base";
import { navigation, type Route } from "./navigation";
import { Home } from "./screens/Home";
import {
  SettingsAccountScreen,
  SettingsMemoryScreen,
  SettingsModelScreen,
  SettingsNotificationsScreen,
  SettingsWardrobeScreen,
} from "./screens/SettingsScreens";
import { PluginsScreen } from "./screens/Plugins";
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
import { archiveNotice, archiveReady, authState, handleAppBackgrounded, miniAppOrientation, modelConfig, nativeBootReady, skippedLogin } from "./store";
import { Copy } from "./ui";

function Page(p: { route: Route }) {
  switch (p.route.name) {
    case "settings_plugins": return <PluginsScreen/>;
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
  const needsWelcome = () => !authState().signedIn && !modelConfig().ready && !skippedLogin();
  return <View class="flex-1 bg-background">
    {needsWelcome() ? <WelcomeScreen/> : <Home/>}
  </View>;
}

export default function AppShell() {
  effect(() => {
    if (lifecycle() === "background") void handleAppBackgrounded();
  });
  const ready = () => archiveReady() && nativeBootReady();
  const runnerOrientations = () => {
    const mode = miniAppOrientation();
    if (mode === "portrait") return ["portrait"] as const;
    if (mode === "landscape") return ["landscape", "landscape-left", "landscape-right"] as const;
    return undefined;
  };

  return <View class="flex-1 bg-background">
    {archiveNotice() ? <View class="pt-[env(safe-area-inset-top)] px-4 pb-2 bg-obf-warning">
      <Copy size={13} class="text-obf-warning-ink">{archiveNotice()}</Copy>
    </View> : null}
    {!ready() ? <View class="flex-1 items-center justify-center">
      <Copy size={14} muted>正在启动 OpenBitFun…</Copy>
    </View> : <View class="flex-1">
      <NavStack state={navigation} style={{ flex: 1 }}>
        {(route) => {
          if (route.name === "home") return <NavPage headerVisible={false}><StartPage/></NavPage>;
          if (route.name === "miniapp_list") {
            return <NavPage headerVisible={false}><Page route={route}/></NavPage>;
          }
          if (route.name === "miniapp_runner") {
            const orientations = runnerOrientations();
            return <NavPage headerVisible={false}
              ios={orientations ? { supportedOrientations: [...orientations] } : undefined}
              android={orientations ? { supportedOrientations: [...orientations] } : undefined}>
              <Page route={route}/>
            </NavPage>;
          }
          return <NavPage headerVisible={false}>
            <View class="flex-1 bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
              <Page route={route}/>
            </View>
          </NavPage>;
        }}
      </NavStack>
      <MiniAppProbeHost/>
      <AuthWebSheet/>
    </View>}
  </View>;
}
