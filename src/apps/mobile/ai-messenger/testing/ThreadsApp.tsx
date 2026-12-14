import { effect, mount, signal, View } from "nsh";
import AppShell from "../AppShell";
import { createCleanState, reduce } from "../domain/model";
import { appState, chatDrafts, nativeBootReady } from "../store";

function ThreadsApp() {
  const ready = signal(false);
  effect(() => {
    if (!nativeBootReady()) return;
    let state = reduce(createCleanState(), {
      type: "upsert_live_im_thread", threadId: "peer", peerUserId: "friend", peerLogin: "friend",
      peerDisplayName: "小林", unreadCount: 1, lastServerSeq: 2,
    });
    for (const seq of [1, 2]) {
      state = reduce(state, {
        type: "receive_live_im_message", threadId: "peer", messageId: "invite-" + seq, clientMsgId: "invite-" + seq,
        seq, authorId: "friend", body: seq === 1 ? "明天见" : "周五下午有空吗？",
        deliveryStatus: "delivered", createdAt: seq, isMine: false,
      });
    }
    appState.set(reduce(state, { type: "create_topic", id: "trip", title: "杭州周末的行程和雨天备选计划", now: 3 }));
    chatDrafts.set({ peer: "等我核对日程", trip: "备选路线" });
    ready.set(true);
  });
  return <View class="flex-1">{ready() ? <AppShell/> : null}</View>;
}

mount(ThreadsApp);
