import { effect, mount, signal, View } from "nsh";
import AppShell from "../AppShell";
import { createCleanState, reduce } from "../domain/model";
import { appState, nativeBootReady } from "../store";

function QuoteApp() {
  const ready = signal(false);
  effect(() => {
    if (!nativeBootReady()) return;
    const state = reduce(createCleanState(), {
      type: "upsert_live_im_thread", threadId: "peer", peerUserId: "friend", peerLogin: "friend",
      peerDisplayName: "小林", unreadCount: 0, lastServerSeq: 0,
    });
    appState.set(reduce(state, {
      type: "receive_live_im_message", threadId: "peer", messageId: "invite", clientMsgId: "invite",
      seq: 0, authorId: "friend", body: "周五下午有空吗？", deliveryStatus: "delivered", createdAt: Date.now(), isMine: false,
    }));
    ready.set(true);
  });
  return <View class="flex-1">{ready() ? <AppShell/> : null}</View>;
}

mount(QuoteApp);
