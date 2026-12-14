import { effect, mount, signal, View } from "nsh";
import AppShell from "../AppShell";
import { createCleanState, reduce } from "../domain/model";
import { activeTab, appState, authState, chatDrafts, deviceSource, deviceListStatus, nativeBootReady } from "../store";
import { defaultPublicAuthState } from "../runtime/bridge";
import { sessionSource } from "../components/DeviceSessions";

let refreshes = 0;
deviceSource.refresh = async () => {
  if (++refreshes === 1) throw new Error("Offline");
  return { devices: appState().devices.map(d => ({ ...d, awarenessEnabled: true })), sessions: [] };
};
let saves = 0;
deviceSource.save = async () => {
  if (++saves === 1) {
    await new Promise<void>(resolve => setTimeout(resolve, 1200));
    throw new Error("Local storage unavailable");
  }
};
let attempts = 0;
sessionSource.list = async deviceId => {
  if (saves > 0) await new Promise<void>(resolve => setTimeout(resolve, 1700));
  else if (++attempts === 1) throw new Error("Host stream unavailable");
  return [
    ...["需求讨论", "界面走查", "图标调整", "访谈总结"].map((title, i) => ({
      deviceId, id: "design-" + i, workspaceName: "设计", title, headline: "", recentSteps: [],
      status: "idle" as const, updatedLabel: "",
    })),
    { deviceId, id: "review", workspaceName: "C:\\Work\\移动端", title: "梳理上线前的离线重连与消息送达问题",
      headline: "内部摘要", recentSteps: [], status: "running", updatedLabel: "实时同步" },
    { deviceId: "desk", id: "foreign", workspaceName: "其他", title: "不相关的会话",
      headline: "", recentSteps: [], status: "idle", updatedLabel: "" },
    { deviceId, id: "notes", workspaceName: "产品设计", title: "整理下周用户访谈提纲",
      headline: "", recentSteps: [], status: "idle", updatedLabel: "实时同步" },
  ];
};
function ComputerApp() {
  const ready = signal(false);
  effect(() => {
    if (!nativeBootReady()) return;
    appState.set(reduce(createCleanState(), { type: "sync_remote_devices", devices: [
      { id: "laptop", name: "工作 MacBook", platform: "macOS", online: true, summary: "可按需查看会话" },
      { id: "desk", name: "书房电脑", platform: "Windows", online: false, summary: "个人电脑" },
    ], sessions: [], now: Date.now() }));
    authState.set({ ...defaultPublicAuthState, signedIn: true, userId: "owner" });
    deviceListStatus.set("ready");
    chatDrafts.set({ primary: "周五前要确认的事项" });
    activeTab.set("此刻");
    ready.set(true);
  });
  return <View class="flex-1">{ready() ? <AppShell/> : null}</View>;
}
mount(ComputerApp);
