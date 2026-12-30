import { mount, platform, signal, View } from "nsh";
import { Button } from "nsh/base";
import { CommunityNpcCard } from "../components/CommunityNpcCard";
import { IslandQuickChat } from "../components/IslandQuickChat";
import { MessageNotifications } from "../components/MessageNotifications";
import { NativeIslandView } from "../components/NativeIslandView";
import { createIslandChat } from "../screens/islandChat";
import {
  communityChatTransport, communityImIndex, communityMessagesBySpace, communityRestore, communitySnapshot,
  currentWorldSnapshot, pushPhoneAlert, setCommunityDraft,
} from "../store";
import { Copy } from "../ui";
import { seedIslandInbox } from "./seedIslandInbox";

function IslandChatTest() {
  const ready = signal(false);
  const actor = signal(false);
  const lastSent = signal("");
  const viewed = signal("");
  const expanded = signal("");
  const chat = createIslandChat(ready, space => { chat.close(); expanded.set(space); });
  const id = "im-9-0123456789abcdef01234567";
  function seed() {
    seedIslandInbox();
    const now = Date.now();
    const history = communityMessagesBySpace();
    communityMessagesBySpace.set({ ...history, lobby: [...history.lobby, {
      id, space: "lobby", senderId: "friend", text: "@小屿 一起去灯塔吗？", time: new Date(now).toISOString(), seq: 9,
    }] });
    communityImIndex.set(communityImIndex().map(i => i.space === "lobby" ? { ...i, newest: 9, time: now } : i));
    setCommunityDraft("lobby", "一起走 ");
    let n = 0;
    communityChatTransport.send = async (space, text, ex) => {
      lastSent.set(space + " / " + (ex ?? text));
      return { ok: true, clientMsgId: String(++n), time: Date.now(), space, text, ex };
    };
    communityChatTransport.revoke = async () => true;
    communityChatTransport.refresh = async (space, options) => {
      if (typeof options === "object" && options.markAsRead && chat.reading() === space) viewed.set(space!);
    };
    ready.set(true);
  }
  function open(space: string, reply?: string, mention?: string) {
    actor.set(false);
    chat.open(space, reply, mention);
  }
  return <View class="flex-1 bg-background">
    {ready() && platform.os === "ios" ? <NativeIslandView snapshot={currentWorldSnapshot()} sceneSpace="island"
      ratio={1} cameraMode="aerial" petSeq={{ seq: 0, celebrate: false }} petActionSeq={{ seq: 0, kind: "pet" }}
      doorplateNumber="102" mailboxAlert={false} guestbookAlert={false} introSeq={{ seq: 1, immediate: true }}
      peerBadges={chat.activity().badges} peerSpeech={chat.activity().speech} onReply={id => open("lobby", id)}
      speech="" showOverlays={!chat.current()} onReady={() => {}} onPet={() => {}}
      onAgentInteract={id => actor.set(id === "community:friend")} onInteract={() => {}}/> : null}
    {!ready() && communityRestore() !== "loading" ?
      <Button class="h-12 mt-20" testID="seed" onPress={seed}><Copy>加载小岛</Copy></Button> : null}
    {ready() && !actor() && !chat.current() ? <View class="absolute left-4 right-4 bottom-12 gap-2">
      <Copy>{lastSent() || "尚未发送"}</Copy>
      <Copy>{viewed() ? "已查看 " + viewed() : "未查看会话"}</Copy>
      <Copy>{expanded()}</Copy>
      <View class="flex-row gap-3">
        <Button class="h-12 bg-card px-3 rounded-full justify-center" testID="actor" onPress={() => actor.set(true)}><Copy>木棉</Copy></Button>
        <Button class="h-12 bg-card px-3 rounded-full justify-center" testID="lobby" onPress={() => open("lobby")}><Copy>聊天</Copy></Button>
        <Button class="h-12 bg-card px-3 rounded-full justify-center" testID="notice" onPress={() => pushPhoneAlert({
          id: "new-dm", source: "community", space: "dm:friend", kind: "dm", seq: 2,
          title: "木棉 发来私信", body: "等你来，我准备了桂花乌龙。", createdAt: Date.now(),
        })}><Copy>收到私信</Copy></Button>
      </View>
    </View> : null}
    {actor() ? <CommunityNpcCard snapshot={communitySnapshot()} agentId="community:friend" activeRoom="garden"
      latestQuote={chat.activity().speech.friend} badge={chat.activity().badges.friend}
      onMention={uid => open("lobby", undefined, uid)} onReply={id => open("lobby", id)}
      onOpenChat={space => open(space)} onClose={() => actor.set(false)}
      onVisitCabin={() => {}} onGoToRoom={() => {}} onGreet={() => {}} onOpenCommunity={() => {}}/> : null}
    <IslandQuickChat chat={chat}/>
    <MessageNotifications inWorld current={chat.reading() ? { source: "community", space: chat.reading()! } : null}
      onWorldChat={space => open(space)} navigate={() => {}}/>
  </View>;
}
mount(IslandChatTest);
