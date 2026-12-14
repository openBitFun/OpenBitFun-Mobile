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
import { SessionInspector } from "./screens/SessionInspector";
import { NewTask } from "./screens/NewTask";
import { TaskDetail } from "./screens/TaskDetail";
import { OutboundPreview } from "./screens/OutboundPreview";
import { ArtifactScreen } from "./screens/Artifact";
import { WelcomeScreen } from "./screens/Welcome";
import { archiveNotice, archiveReady, authState, handleAppBackgrounded, modelConfig, nativeBootReady, skippedLogin } from "./store";
import { Copy } from "./ui";

function Page(p: { route: Route }) {
  switch (p.route.name) {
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

  return <View class="flex-1 bg-background">
    {archiveNotice() ? <View class="pt-[env(safe-area-inset-top)] px-4 pb-2 bg-obf-warning">
      <Copy size={13} class="text-obf-warning-ink">{archiveNotice()}</Copy>
    </View> : null}
    {!ready() ? <View class="flex-1 items-center justify-center">
      <Copy size={14} muted>正在启动 OpenBitFun…</Copy>
    </View> : <NavStack state={navigation} style={{ flex: 1 }}>
      {(route) => {
        if (route.name === "home") return <NavPage headerVisible={false}><StartPage/></NavPage>;
        return <NavPage headerVisible={false}>
          <View class="flex-1 bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
            <Page route={route}/>
          </View>
        </NavPage>;
      }}
    </NavStack>}
  </View>;
}
