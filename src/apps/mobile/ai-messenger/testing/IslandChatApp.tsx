import { mount, signal, View } from "nsh";
import { Button } from "nsh/base";
import { CommunitySheet } from "../components/CommunitySheet";
import { DEFAULT_COMMUNITY_URL } from "../domain/communityWorld.ts";
import {
  communityChatTransport, communityMessagesBySpace, communityRestore, communitySnapshot, communityStatus,
} from "../store";
import { Copy } from "../ui";

function IslandChatApp() {
  const space = signal("lobby");
  const loaded = signal(false);
  const requested = signal(0);
  let respond: ((success: boolean) => void) | undefined;
  // The test explicitly releases each receipt. No real server or credentials.
  communityChatTransport.send = (space, text, ex) => new Promise((resolve, reject) => {
    const n = requested() + 1;
    requested.set(n);
    respond = ok => {
      respond = undefined;
      if (ok) resolve({ ok, clientMsgId: String(n), time: Date.now(), space, text, ex });
      else reject(new Error("发送确认超时"));
    };
  });
  communityChatTransport.refresh = async () => {};
  function seed() {
    const me = { id: "me", name: "小屿", role: "member", online: true, connected: true, removed: false };
    communitySnapshot.set({
      baseUrl: DEFAULT_COMMUNITY_URL, repo: "", version: 1, fetchedAt: Date.now(), developer: false,
      currentUserId: me.id, currentUserName: me.name,
      users: [me, { ...me, id: "friend", name: "木棉" }],
      issues: [], milestones: [], announcements: [], jobs: [], assistant: null, digestItems: [],
      lobbyDigest: { enabled: false, lastRunAt: null, bugCount: 0, featureCount: 0, praiseCount: 0, summary: "" },
    });
    const message = { senderId: "friend", time: new Date().toISOString(), seq: 1 };
    communityMessagesBySpace.set({
      lobby: [{ ...message, id: "lobby-msg", space: "lobby", text: "在灯塔集合" }],
      "dm:friend": [{ ...message, id: "dm-msg", space: "dm:friend", text: "私信里的约定" }],
    });
    communityStatus.set({ ...communityStatus(), connected: true, currentUserId: me.id });
    loaded.set(true);
  }

  // Embedded mode renders without starting the live chat poll.
  return <View class="flex-1">
    {loaded() ? <View class="flex-row pt-12">
      <Button testID="ack" onPress={() => respond?.(true)}><Copy>确认</Copy></Button>
      <Button testID="fail" onPress={() => respond?.(false)}><Copy>超时</Copy></Button>
      <Copy>{String(requested()) + " 次请求"}</Copy>
    </View> : null}
    {loaded() ? (
      <CommunitySheet embedded open={false} tab="lobby" chatSpace={space()}
        onChatSpaceChange={next => space.set(next)} onTabChange={() => {}} onClose={() => {}}/>
    ) : communityRestore() !== "loading" ? (
      <Button testID="seed-chat" onPress={seed}><Copy>测试会话</Copy></Button>
    ) : null}
  </View>;
}
mount(IslandChatApp);
