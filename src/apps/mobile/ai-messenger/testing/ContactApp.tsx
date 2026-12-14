import { effect, mount, signal, View } from "nsh";
import AppShell from "../AppShell";
import { createCleanState } from "../domain/model";
import { appState, authState, directTransport, nativeBootReady } from "../store";
import { defaultPublicAuthState } from "../runtime/bridge";

directTransport.open = async handle => {
  if (handle === "missing") throw new Error("Relay HTTP 503: upstream unavailable");
  await new Promise<void>(resolve => setTimeout(resolve, 1400));
  if (handle === "switch") authState.set({ ...authState(), userId: "other" });
  return { threadId: handle, peerUserId: "peer-" + handle, peerLogin: handle, peerDisplayName: "小林",
    unreadCount: 0, lastSeq: 0, readSeq: 0, updatedAt: Date.now() };
};
directTransport.pull = async () => [];

function ContactApp() {
  const ready = signal(false);
  effect(() => {
    if (!nativeBootReady()) return;
    appState.set(createCleanState());
    authState.set({ ...defaultPublicAuthState, signedIn: true, userId: "owner" });
    ready.set(true);
  });
  return <View class="flex-1">{ready() ? <AppShell/> : null}</View>;
}
mount(ContactApp);
