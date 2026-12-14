import { effect, mount, signal, View } from "nsh";
import AppShell from "../AppShell";
import { createCleanState, reduce } from "../domain/model";
import { appState, authState, nativeBootReady, previewTransport } from "../store";
import { defaultPublicAuthState } from "../runtime/bridge";

let attempts = 0;
previewTransport.send = async (id, body) => {
  if (id !== "preview-peer" || body !== "知远，周五下午三点方便吗？\n我们一起过一下新版的交互流程。我来准备资料。") {
    throw new Error("Unexpected payload");
  }
  attempts++;
  if (attempts === 1) throw new Error("Missing acknowledgement");
};

function OutboundApp() {
  const ready = signal(false);
  effect(() => {
    if (!nativeBootReady()) return;
    const state = reduce(createCleanState(), {
      type: "upsert_live_im_thread", threadId: "preview-peer", peerUserId: "fixture-peer", peerLogin: "lin",
      peerDisplayName: "林知远（杭州产品设计与研发协作项目负责人）", unreadCount: 0, lastServerSeq: 0,
    });
    appState.set(reduce(state, { type: "suggest_outbound_draft", conversationId: "primary",
      recipient: "@lin", body: "知远，周五下午三点方便吗？\n我们一起过一下新版的交互流程。", note: "不要外发", now: Date.now() }));
    authState.set({ ...defaultPublicAuthState, signedIn: true, userId: "fixture-owner" });
    ready.set(true);
  });
  return <View class="flex-1">{ready() ? <AppShell/> : null}</View>;
}
mount(OutboundApp);
