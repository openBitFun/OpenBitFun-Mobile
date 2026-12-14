import { effect, mount, signal, View } from "nsh";
import { Button } from "nsh/base";
import AppShell from "../AppShell";
import { createCleanState, reduce } from "../domain/model";
import { activeConversationId, appState, authState, nativeBootReady, directTransport, dispatch } from "../store";
import { defaultPublicAuthState } from "../runtime/bridge";
import { Copy } from "../ui";

function ReceiptApp() {
  const ready = signal(false);
  const threadId = "receipt-peer";
  let clientMsgId = "";
  let text = "";
  directTransport.send = async (_, body, _reply, clientId) => {
    clientMsgId = clientId!;
    text = body;
    throw new Error("Missing receipt");
  };
  function receive(delivered: boolean) {
    dispatch({ type: "receive_live_im_message", threadId, clientMsgId, body: text, authorId: "owner",
      messageId: delivered ? "server" : "local", deliveryStatus: delivered ? "delivered" : "queued_offline",
      isMine: true, createdAt: Date.now(), seq: delivered ? 1 : 0 });
  }
  effect(() => {
    if (!nativeBootReady()) return;
    const state = reduce(createCleanState(), {
      type: "upsert_live_im_thread", threadId, peerUserId: "peer", peerLogin: "lin",
      peerDisplayName: "小林", unreadCount: 0, lastServerSeq: 0,
    });
    appState.set(reduce(state, { type: "suggest_outbound_draft", conversationId: "primary",
      recipient: "@lin", body: "周五下午见", now: Date.now() }));
    activeConversationId.set(threadId);
    authState.set({ ...defaultPublicAuthState, signedIn: true, userId: "owner" });
    ready.set(true);
  });
  return <View class="flex-1">
    {ready() ? <AppShell/> : null}
    <View class="absolute right-2 top-64 flex-row">
      <Button testID="queue" class="min-h-11 min-w-11" onPress={() => receive(false)}><Copy>排队</Copy></Button>
      <Button testID="receipt" class="min-h-11 min-w-11" onPress={() => receive(true)}><Copy>回执</Copy></Button>
    </View>
  </View>;
}
mount(ReceiptApp);
