import { Canvas, colorScheme, computed, Image, Keyboard, keyboardFrame, List, Path2D, signal, token, View } from "nsh";
import { AlertDialog, Button, Input } from "nsh/base";
import { inboxRows, type InboxRow } from "../domain/messenger.ts";
import { formatCommunityDividerTime } from "../domain/communityWorld.ts";
import {
  appState, chatDrafts, communityAvatarMap, communityDrafts, communityImIndex, communityMessagesBySpace,
  communityChatDirectory, communityError, communityRestore, communitySnapshot, communityStatus, communitySyncing, phoneInboxAlerts,
  communityImPaused, communityImState, moveCommunityImHere,
  refreshCommunitySnapshot, restoreCommunity, unreadGuestbookCount, unreadPhoneNotifications, usesHost, worldState,
} from "../store";
import { hostSession } from "../runtime/host";
import { ControlIcon, Copy } from "../ui";
import { IslandPortrait, MessageEmblem } from "../ui/IslandPortrait";
import { BifangSprite } from "./BifangCompanion";

// A small view of the striped lighthouse outside the cabin window.
export function IslandPostmark(p: { width: number }) {
  return <Canvas style={{ width: p.width, height: p.width * 0.5, pointerEvents: "none" }} draw={(c, size) => {
    const night = colorScheme() === "dark";
    c.scale(size.width / 180, size.height / 90);
    function fill(path: string, color: string) {
      c.fillStyle = color;
      c.fill(new Path2D(path));
    }
    function oval(x: number, y: number, w: number, h: number, color: string) {
      c.beginPath();
      c.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
      c.fillStyle = color;
      c.fill();
    }
    const foam = night ? "#93DAD6" : "#FFFFFF";
    const pine = night ? "#276F69" : "#2E907D";
    const red = night ? "#D47153" : "#F37C51";
    oval(67, 39, 28, 28, night ? "#F5E6BD" : "#FFE1A1");
    fill("M14 61 Q28 51 48 57 Q74 39 94 57 Q129 42 168 63Z", night ? "#407983" : "#A4DCD1");
    oval(90, 68, 86, 8, night ? "#285E68" : "#89D7D4");
    oval(92, 74, 59, 8, night ? "#286776" : "#89D7D4");
    oval(84, 82, 32, 2.3, night ? "#285E68" : "#B2E5E1");
    oval(113, 63, 40, 5.5, "#F7CD85");
    fill("M73 63 Q106 45 145 62Z", pine);
    for (const [x, y] of [[129, 39], [140, 46], [86, 44]]) {
      fill(`M${x} ${y}l-8 15h3l-5 8h20l-5 -8h3Z`, pine);
    }
    fill("M100 58L105 24H117L122 58Z", "#FFF8DC");
    fill("M103 35L104 28H118L119 35ZM101 51L102 43H120L121 51Z", red);
    fill("M111 58L114 26H117L122 58Z", "rgba(40,73,76,0.17)");
    fill("M103 25V16H119V25ZM100 24H122V27H100ZM108 58V53Q111 50 114 53V58Z", "#204E55");
    fill("M106 18H116V24H106Z", "#FFD364");
    fill("M99 16L111 8L123 16Z", red);
    oval(111, 8, 2, 2, "#204E55");
    fill("M28 64L40 43V64ZM43 64V51L51 64Z", "#FFFEF1");
    fill("M26 65H53L48 70H31Z", "#B45A36");
    for (const [x, y, w] of [[63,70,9],[121,73,13],[34,73,7],[86,77,14],[148,68,6]]) oval(x,y,w,1,foam);
    c.lineWidth = 2;
    c.lineCap = "round";
    c.strokeStyle = night ? foam : "#427F80";
    c.stroke(new Path2D("M24 26Q29 26 31 30Q33 25 39 25M42 16Q46 16 48 19Q50 15 54 15"));
  }}/>;
}

export function IslandAvatar(p: { id: string; name: string; avatar?: string | null; size: number; agent?: boolean }) {
  return <View class="rounded-full items-center justify-center overflow-hidden bg-im-field"
    style={{ width: p.size, height: p.size, flexShrink: 0 }} accessibilityLabel={p.name}>
    {p.agent ? <BifangSprite size={p.size} mood="idle"/> : p.avatar ? (
      <Image src={p.avatar} style={{ width: p.size, height: p.size, objectFit: "cover" }}/>
    ) : <IslandPortrait id={p.id} size={p.size}/>}
  </View>;
}

function Tide() {
  return <Canvas class="absolute right-0 bottom-0" style={{ width: 148, height: 60, pointerEvents: "none" }} draw={c => {
    c.fillStyle = colorScheme() === "dark" ? "#214A47" : "#D7F1EC";
    c.fill(new Path2D("M0 60C52 60 83 38 103 43Q124 47 148 28V60Z"));
    c.fillStyle = colorScheme() === "dark" ? "#2C5952" : "#C5E9E3";
    c.fill(new Path2D("M60 60Q94 44 108 50T148 42V60Z"));
  }}/>;
}

export function showCommunityInvitation() {
  return !communitySnapshot() && communityRestore() === "ready" && !communityStatus().connected;
}

export function CommunityInvitation(p: { onOpen: () => void }) {
  return <View class="items-center px-6 pt-12 pb-8 gap-2">
    <View class="flex-row items-center">
      {["otter", "sail", "puff"].map((key, i) => (
        <View class="rounded-full border-[3px] border-im-surface bg-im-surface"
          style={{ marginLeft: i === 0 ? 0 : -13, marginTop: i === 1 ? 0 : 18, zIndex: i === 1 ? 1 : 0 }}>
          <IslandPortrait id={key} size={i === 1 ? 64 : 52}/>
        </View>
      ))}
    </View>
    <Copy size={19} bold class="mt-3 text-im-ink">和岛上的伙伴聊聊</Copy>
    <Copy size={14} class="text-center text-im-muted">加入社区，在大厅打个招呼或发起私信</Copy>
    <Button testID="im-join-community" onPress={p.onOpen}
      class="mt-3 px-7 min-h-11 rounded-full bg-im-tint flex-row items-center justify-center active:opacity-75">
      <Copy size={15} bold class="text-im-surface">加入社区</Copy>
    </Button>
  </View>;
}

export function ImConnectionNotice() {
  async function moveHere() {
    const result = await AlertDialog.show({
      title: "切换到这台设备？",
      description: "切换后，其他页面或设备会暂停收发社区消息。",
      actions: [{ id: "cancel", label: "取消", role: "cancel" }, { id: "move", label: "切换到这里" }],
    });
    if (result.action === "move") await moveCommunityImHere();
  }
  return <View class="flex-row items-center gap-2 mx-4 rounded-xl bg-im-field pl-3 pr-1">
    <ControlIcon name="chat" size={17} tone="subtle"/>
    <Copy size={13} lines={2} class="flex-1 text-im-muted">
      {communityImState() === "connecting" ? "正在连接消息服务…" : "其他设备正在收发消息"}
    </Copy>
    <Button testID="im-move-here" disabled={communityImState() === "connecting"} onPress={() => void moveHere()}
      class="min-h-11 px-2 justify-center active:opacity-60">
      <Copy size={13} bold class="text-im-tint">{communityImState() === "connecting" ? "" : "切换到这里"}</Copy>
    </Button>
  </View>;
}

export function createConversationFilter() {
  return { query: signal(""), unreadOnly: signal(false) };
}

export function IslandConversations(p: {
  filter?: ReturnType<typeof createConversationFilter>;
  sidebar?: boolean;
  selected?: (row: InboxRow) => boolean;
  onBack?: () => void;
  onSelect: (space: string) => void;
  onOpenConversation?: (id: string) => void;
  onOpenInbox?: () => void;
  onOpenMembers?: () => void;
  bottomInset?: number;
}) {
  const { query, unreadOnly } = p.filter ?? createConversationFilter();
  const search = () => query().trim().toLowerCase();
  const inbox = computed(() => {
    const notes = worldState().mailboxNotes ?? [];
    const alerts = phoneInboxAlerts();
    const note = notes[0];
    const alert = alerts[0];
    const preview = note && (!alert || note.createdAt > alert.createdAt)
      ? note.fromName + " · " + note.body : alert?.body;
    const guests = unreadGuestbookCount();
    return {
      preview: guests ? `有 ${guests} 条新留言` : preview || "查看提醒、留言和信箱纸条",
      time: Math.max(note?.createdAt ?? 0, alert?.createdAt ?? 0, worldState().guestbook?.[0]?.createdAt ?? 0),
      unread: unreadPhoneNotifications(),
    };
  });
  function restoringLobby() {
    if (communityRestore() === "unavailable") return "登录状态暂不可用，轻点重试";
    if (!communityStatus().connected || communityChatDirectory()) return undefined;
    if (communityError() && !communitySyncing()) return "暂时无法同步，轻点重试";
    return "正在同步社区消息…";
  }
  const all = computed(() => inboxRows(
    appState(), chatDrafts(), communityChatDirectory(), communityImIndex(), communityMessagesBySpace(), inbox(),
    usesHost("primary") ? hostSession.items() : undefined, restoringLobby(),
  ));
  const results = computed(() => all().filter(item =>
    (!p.onBack || item.source === "community") && (!unreadOnly() || item.unread > 0)
    && (!item.contactOnly || p.onBack || search() || communityDrafts()[item.id]?.trim())
    && item.name.toLowerCase().includes(search())));
  function select(item: InboxRow) {
    Keyboard.dismiss();
    if (item.source === "community" && item.id === "lobby" && !communityChatDirectory()) {
      if (communityRestore() === "unavailable") return void restoreCommunity();
      if (communityError() && !communitySyncing()) return void refreshCommunitySnapshot();
    }
    if (!p.onBack) {
      query.set("");
      unreadOnly.set(false);
    }
    if (item.source === "community") p.onSelect(item.id);
    else if (item.source === "inbox") p.onOpenInbox?.();
    else p.onOpenConversation?.(item.id);
  }

  function footer() {
    if (p.onBack || search() || unreadOnly()) return null;
    if (!communitySnapshot()) return !p.sidebar && showCommunityInvitation()
      ? <CommunityInvitation onOpen={() => { Keyboard.dismiss(); p.onSelect("lobby"); }}/> : null;
    const contacts = all().filter(item => item.contactOnly);
    if (!contacts.length || !p.onOpenMembers) return null;
    return <Button testID="im-new-dm" onPress={p.onOpenMembers}
      class="flex-row items-center justify-center gap-2 py-5 active:opacity-60">
      <View class="flex-row items-center">
        {contacts.slice(0, 3).map((item, i) => <View class="rounded-full border-2 border-im-surface"
          style={{ marginLeft: i ? -9 : 0 }}>
          <IslandAvatar id={item.id} name={item.name} size={26}
            avatar={item.avatarVersion ? communityAvatarMap()[item.avatarVersion] : null}/>
        </View>)}
      </View>
      <Copy size={14} bold class="text-im-tint">找伙伴聊天</Copy>
      <ControlIcon name="chevron" size={14} tone="tint"/>
    </Button>;
  }

  function renderConversation(item: InboxRow) {
    const assistant = item.source === "assistant";
    const inbox = item.source === "inbox";
    const lobby = item.source === "community" && item.id === "lobby";
    const draft = item.source === "community" ? communityDrafts()[item.id]?.trim() : "";
    const preview = draft ? "[草稿] " + draft : item.preview.replace(/\s+/g, " ");
    return <Button testID={assistant ? "phone-tab-assistant" : inbox ? "phone-tab-inbox"
      : item.source === "community" ? "im-space-" + item.id : "im-thread-" + item.id}
      onPress={() => select(item)}
      accessibilityState={{ selected: p.selected?.(item) ?? false }}
      class={assistant ? "mx-3 my-1 rounded-[22px] overflow-hidden bg-im-pinned active:opacity-75" : "active:bg-im-field"}>
      {assistant ? <Tide/> : null}
      {p.selected?.(item) ? <View class="absolute left-0 top-4 bottom-4 w-1 rounded-full bg-im-tint"/> : null}
      <View class={assistant ? "flex-row items-center px-2.5 gap-3.5" : "flex-row items-center px-[22px] gap-3.5"}>
        <View style={{ position: "relative" }}>
          {assistant ? <BifangSprite size={52}/> : inbox || lobby ? (
            <MessageEmblem kind={inbox ? "inbox" : "lobby"} size={52}/>
          ) : item.source === "topic" ? (
            <View class="h-[52px] w-[52px] rounded-full bg-im-pinned items-center justify-center">
              <ControlIcon name="topic" size={26} tone="tint"/>
            </View>
          ) : <IslandAvatar name={item.name} size={52} id={item.id}
            avatar={item.avatarVersion ? communityAvatarMap()[item.avatarVersion] : null}/>}
          {item.online ? <View class="w-[13px] h-[13px] rounded-full border-2 border-im-surface bg-[#23BC85]"
            style={{ position: "absolute", right: 0, bottom: 0 }}/> : null}
        </View>
        <View class="flex-1 min-w-0 py-4 gap-1.5">
          {!assistant ? <View class="absolute left-0 bottom-0 right-0 bg-im-line" style={{ height: 0.5 }}/> : null}
          <View class="flex-row items-center gap-2">
            <Copy size={17} bold lines={1} class="shrink text-im-ink">{item.name}</Copy>
            {assistant ? <View class="flex-row items-center gap-0.5">
              <ControlIcon name="now" size={14} tone="tint" selected/>
              <Copy size={12} bold class="text-im-tint">助理</Copy>
            </View> : null}
            <View class="flex-1"/>
            {item.time > 0 ? <Copy size={12} class="text-im-time">{formatCommunityDividerTime(new Date(item.time).toISOString())}</Copy> : null}
            {assistant ? <View style={{ transform: "rotate(35deg)" }}><ControlIcon name="pin" size={17} tone="tint"/></View> : null}
          </View>
          <View class="flex-row items-center gap-2">
            <Copy size={14.5} lines={1}
              class={preview.startsWith("[草稿]") ? "flex-1 text-im-tint" : "flex-1 text-im-muted"}>{preview}</Copy>
            {item.unread > 0 ? <UnreadCount count={item.unread}/> : null}
          </View>
        </View>
      </View>
    </Button>;
  }

  return <View testID="im-conversations" class="flex-1 bg-im-surface" style={{ paddingBottom: keyboardFrame().height }}>
    {p.onBack ? <View class="flex-row items-center gap-2 px-3 pt-2 pb-1">
      <Button testID="im-back" accessibilityLabel="返回聊天" onPress={p.onBack}
        class="h-11 w-11 rounded-full items-center justify-center active:opacity-60">
        <ControlIcon name="back" size={21}/>
      </Button>
      <Copy size={21} bold class="flex-1 text-im-ink">会话</Copy>
      <IslandPostmark width={95}/>
    </View> : null}
    <View class="flex-row items-center gap-2 mx-5 mt-2 mb-2.5 pl-3.5 rounded-[15px] bg-im-field">
      <ControlIcon name="search" size={19} tone="subtle"/>
      <Input testID="im-search" value={query()} returnKeyType="search" submitBehavior="blurAndSubmit"
        autoCorrect={false} autoCapitalize="none" placeholder={unreadOnly() ? "搜索未读会话" : "搜索会话或伙伴"}
        style={{ fontSize: 15, placeholderColor: token("im-muted") }}
        onChange={event => query.set(event.value)} class="flex-1 min-w-0 h-11 text-im-ink"/>
      {query() ? <Button accessibilityLabel="清空搜索" onPress={() => query.set("")} class="h-11 w-10 items-center justify-center">
        <ControlIcon name="close" size={18} tone="subtle"/>
      </Button> : null}
      <View class="w-px h-4 bg-im-muted/20"/>
      <Button testID="im-filter-unread" accessibilityLabel={unreadOnly() ? "显示所有会话" : "只看未读"}
        accessibilityState={{ selected: unreadOnly() }} onPress={() => { Keyboard.dismiss(); unreadOnly.set(!unreadOnly()); }}
        class="h-11 min-w-11 pr-1.5 items-center justify-center active:opacity-60">
        {unreadOnly() ? <View class="flex-row items-center rounded-[10px] bg-im-tint px-2 py-1 gap-0.5">
          <Copy size={12} bold class="text-im-surface">未读</Copy>
          <ControlIcon name="close" size={15} inverted/>
        </View> : <ControlIcon name="filter" size={21} tone="subtle"/>}
      </Button>
    </View>
    {communityImPaused() ? <ImConnectionNotice/> : null}
    {results().length ? (
      <List class="flex-1" each={results()} estimatedItemSize={80}
        keyExtractor={item => item.source + ":" + item.id} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
        contentStyle={{ paddingBottom: p.bottomInset ?? 0 }} footer={footer}>
        {entry => <>{renderConversation(entry())}</>}
      </List>
    ) : <View class="py-12 items-center gap-3">
      <BifangSprite size={76} mood={search() ? "awaiting" : "done"}/>
      <Copy size={15} class="text-im-muted">{search() ? "没找到匹配的会话或伙伴" : "消息都读完了"}</Copy>
      <Button class="min-h-11 px-5 justify-center active:opacity-70" onPress={() => {
        Keyboard.dismiss();
        query.set("");
        unreadOnly.set(false);
      }}>
        <Copy size={15} bold class="text-im-tint">显示全部会话</Copy>
      </Button>
    </View>}
  </View>;
}

export function UnreadCount(p: { count: number }) {
  return <View class="rounded-full min-w-[18px] h-[18px] px-1 items-center justify-center bg-im-unread">
    <Copy size={11} bold class="text-white">{p.count > 99 ? "99+" : String(p.count)}</Copy>
  </View>;
}

// Quick reactions keep their original Unicode values even on platforms
// without color emoji fonts.
const reactionShapes: Record<string, [string, string][]> = {
  "👍": [
    ["#F3AF32", "M7 10C12 8 11 2 14 2C17 2 16 7 15 9H20Q23 9 22 13L20 19Q19 22 16 22H7Z"],
    ["#388BAA", "M2 10H6V22H2Z"],
  ],
  "❤️": [["#EB635F", "M12 22L3 13C-3 5 7-1 12 6C17-1 27 5 21 13Z"]],
  "🔥": [
    ["#F77238", "M10 1Q19 5 18 12L20 9C26 24 7 27 4 17Q2 12 7 8L8 12Q12 8 10 1"],
    ["#FFD15B", "M12 11C27 26 0 26 12 11"],
  ],
  "🎉": [
    ["#ECA632", "M2 22L7 8L16 17Z"],
    ["#EC6153", "M4 16L5 13L11 19L8 20Z"],
    ["#388BAA", "M10 7L12 1L15 2L12 8ZM16 10L21 4L23 6L18 12Z"],
    ["#E56257", "M17 14L23 13V16L18 16Z"],
  ],
  "👀": [
    ["#5A8597", "M1 12C1 1 11 1 11 12C11 23 1 23 1 12M13 12C13 1 23 1 23 12C23 23 13 23 13 12"],
    ["#FFFFFF", "M3 12C3 4 9 4 9 12C9 20 3 20 3 12M15 12C15 4 21 4 21 12C21 20 15 20 15 12"],
    ["#123448", "M2 13C2 7 7 7 7 13C7 19 2 19 2 13M14 13C14 7 19 7 19 13C19 19 14 19 14 13"],
  ],
  "✅": [
    ["#2B9B75", "M6 2H18Q22 2 22 6V18Q22 22 18 22H6Q2 22 2 18V6Q2 2 6 2"],
    ["#FFFFFF", "M5 12L7 10L11 14L17 7L19 9L11 18Z"],
  ],
};
const reactionLabels: Record<string, string> = {
  "🚀": "冲呀", "🙌": "击掌", "🤔": "思考", "😂": "笑哭", "👏": "鼓掌",
  "🙏": "感谢", "💡": "灵感", "👋": "招手", "😊": "微笑",
};

export function ReactionMark(p: { symbol: string; size: number }) {
  const paths = reactionShapes[p.symbol];
  if (!paths) return <Copy size={12} bold>{reactionLabels[p.symbol] ?? p.symbol}</Copy>;
  return <Canvas style={{ width: p.size, height: p.size, pointerEvents: "none" }} draw={(c, size) => {
    c.scale(size.width / 24, size.height / 24);
    for (const [color, path] of paths) {
      c.fillStyle = color;
      c.fill(new Path2D(path));
    }
  }}/>;
}
