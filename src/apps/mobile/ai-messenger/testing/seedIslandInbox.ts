import { DEFAULT_COMMUNITY_URL } from "../domain/communityWorld.ts";
import {
  communityChatTransport, communityImIndex, communityMessagesBySpace, communitySnapshot, communityStatus, hydrateCommunityInbox,
} from "../store";

// Simulator only. Conversations and read receipts never touch the gateway.
export function seedIslandInbox() {
  const now = Date.now();
  const me = { id: "me", name: "小屿", role: "member", online: true, connected: true, removed: false };
  const peers = ["木棉", "阿远", "小满", "栗子", "风铃", "南瓜", "松果"].map((name, i) => ({
    ...me, name, id: i === 0 ? "friend" : String(i), online: i < 3,
  }));
  communityChatTransport.refresh = async () => {};
  communitySnapshot.set({
    baseUrl: DEFAULT_COMMUNITY_URL, repo: "", version: 1, fetchedAt: now, developer: false,
    currentUserId: me.id, currentUserName: me.name, users: [me, ...peers],
    lobbyAgentMessages: [{
      id: "agent-1", kind: "agent", senderId: "assistant", space: "lobby", seq: 1,
      time: new Date(now - 5000).toISOString(),
      text: [
        "### 海边野餐计划", "太阳下山前，我们还有时间逛逛小岛。",
        "1. **樱花树下集合**，带上野餐垫和橘子。", "2. 沿风车旁的小路走去灯塔。",
        "3. 在海滩铺好垫子，留一点时间等晚霞。", "", "### 出发前", "- 带上相机", "- 记得把合影分享给大家",
      ].join("\n"),
    }],
    issues: [], milestones: [], announcements: [], jobs: [], assistant: null, digestItems: [],
    lobbyDigest: { enabled: false, lastRunAt: null, bugCount: 0, featureCount: 0, praiseCount: 0, summary: "" },
  });
  const lobby = [
    ["friend", "今天小岛上的晚霞好漂亮。"], ["friend", "有人想一起去灯塔那边拍照吗？"],
    ["me", "好呀，我把毕方也带上！"], ["1", "从小屋出来往右走，我在樱花树下等你们。"],
    ["2", "我带了野餐垫和橘子！"], ["me", "那就在海边集合吧"], ["friend", "风车旁边有一条小路，走那边更近。"],
    ["1", "好，一会儿见～"],
  ].map(([senderId, text], i) => ({
    space: "lobby", id: "lobby-" + i, text, senderId, time: new Date(now - (8 - i) * 90000).toISOString(), seq: i + 1,
  }));
  const threads = ["等你来，我准备了桂花乌龙。", "我已经到啦！", "刚才的合照记得发我一份", "明天见！"].map((text, i) => ({
    id: "note-" + i, senderId: peers[i].id, space: "dm:" + peers[i].id, text,
    time: new Date(now - (i + 1) * 240000).toISOString(), seq: 2,
  }));
  const last = [lobby[lobby.length - 1], ...threads];
  communityMessagesBySpace.set({ lobby, ...Object.fromEntries(threads.map(m => [m.space, [m]])) });
  communityImIndex.set(last.map(m => ({
    space: m.space, newest: m.seq, read: m.space === "dm:friend" ? 0 : m.seq, time: Date.parse(m.time),
  })));
  communityStatus.set({ ...communityStatus(), connected: true, currentUserId: me.id });
}

// The simulator can hold the network response until the test releases it.
export function seedCachedInbox() {
  const status = { ...communityStatus(), connected: true, currentUserId: null };
  const time = Date.now() - 300_000;
  communityChatTransport.refresh = async () => {};
  communityStatus.set(status);
  hydrateCommunityInbox(status, {
    currentUserId: "me", currentUserName: "小屿", names: { me: "小屿", friend: "木棉" },
    lobbyAgentMessages: [],
    index: [{ space: "dm:friend", newest: 1, read: 0, time }],
    messages: {
      "dm:friend": [{ space: "dm:friend", senderId: "friend", id: "cached-dm", seq: 1,
        text: "缓存里的旧消息", time: new Date(time).toISOString() }],
    },
  });
}
