import { Canvas, colorScheme, computed, Image, keyboardFrame, List, Path2D, signal, View } from "nsh";
import { Button, Input } from "nsh/base";
import { communityConversations, formatCommunityDividerTime } from "../domain/communityWorld.ts";
import { communityAvatarMap, communityImIndex, communityMessagesBySpace, communitySnapshot } from "../store";
import { ControlIcon, Copy } from "../ui";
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
  const colors = ["#FBE8C9", "#CEEEE7", "#D9E4FA", "#FADBDC", "#E1DDF6"];
  const tint = () => colors[Array.from(p.id).reduce((a, b) => a + b.charCodeAt(0), 0) % colors.length];
  return <View class="rounded-full items-center justify-center overflow-hidden"
    style={{ width: p.size, height: p.size, backgroundColor: tint() }}>
    {p.agent ? <BifangSprite size={p.size} mood="idle"/> : p.avatar ? (
      <Image src={p.avatar} style={{ width: p.size, height: p.size, objectFit: "cover" }}/>
    ) : <Copy size={Math.round(p.size * 0.43)} class="text-[#294C50]" bold>
      {(Array.from(p.name.trim())[0] ?? "?").toUpperCase()}
    </Copy>}
  </View>;
}

export function IslandConversations(p: { onBack: () => void; onSelect: (space: string) => void }) {
  const query = signal("");
  const all = computed(() => {
    const snapshot = communitySnapshot();
    return snapshot ? communityConversations(snapshot, communityImIndex(), communityMessagesBySpace()) : [];
  });
  const results = computed(() => all().filter(item => item.name.toLowerCase().includes(query().trim().toLowerCase())));
  function renderConversation(item: ReturnType<typeof communityConversations>[number]) {
    const peer = item.peer;
    const lobby = item.space === "lobby";
    return <Button testID={`im-space-${item.space}`} onPress={() => p.onSelect(item.space)}
      class="flex-row items-center px-4 gap-3 active:opacity-60">
      <View style={{ position: "relative" }}>
        {lobby ? <View class="rounded-full bg-accent h-12 w-12 items-center justify-center">
          <ControlIcon name="home" size={23} tone="link"/>
        </View> : <IslandAvatar name={item.name} size={48} id={item.space}
          avatar={peer?.avatarVersion ? communityAvatarMap()[peer.avatarVersion] : null}/>}
        {peer?.online ? <View class="w-3.5 h-3.5 rounded-full border-2 border-card bg-obf-success"
          style={{ position: "absolute", right: 0, bottom: 0 }}/> : null}
      </View>
      <View class="flex-1 min-w-0 py-3.5 border-b border-border/50 gap-1">
        <View class="flex-row items-center gap-2">
          <Copy size={16} bold lines={1} class="flex-1">{item.name}</Copy>
          {item.time > 0 ? <Copy size={11} muted>{formatCommunityDividerTime(new Date(item.time).toISOString())}</Copy> : null}
        </View>
        <View class="flex-row items-center gap-2">
          <Copy size={13} muted lines={1} class="flex-1">
            {item.preview || (item.unread ? "有新消息" : lobby ? "和岛上的伙伴聊聊天" : item.time ? "查看私信" : "发起私信")}
          </Copy>
          {item.unread > 0 ? <UnreadCount count={item.unread}/> : null}
        </View>
      </View>
    </Button>;
  }

  return <View testID="im-conversations" class="flex-1 bg-card" style={{ paddingBottom: keyboardFrame().height }}>
    <View class="flex-row items-center gap-2 px-3 pt-2 pb-1">
      <Button testID="im-back" accessibilityLabel="返回聊天" onPress={p.onBack}
        class="h-11 w-11 rounded-full items-center justify-center active:opacity-60">
        <ControlIcon name="back" size={22}/>
      </Button>
      <Copy size={21} bold class="flex-1">会话</Copy>
      <IslandPostmark width={95}/>
    </View>
    <View class="flex-row items-center gap-2 mx-4 my-2 px-3.5 rounded-2xl bg-background">
      <ControlIcon name="search" size={17} tone="muted"/>
      <Input testID="im-search" value={query()} placeholder="搜索岛上伙伴"
        onChange={event => query.set(event.value)} class="flex-1 min-w-0 h-11 text-foreground"/>
      {query() ? <Button accessibilityLabel="清空搜索" onPress={() => query.set("")} class="h-9 w-9 items-center justify-center">
        <ControlIcon name="close" size={17} tone="muted"/>
      </Button> : null}
    </View>
    {results().length ? (
      <List class="flex-1" each={results()} estimatedItemSize={75}
        keyExtractor={item => item.space} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
        {entry => <>{renderConversation(entry())}</>}
      </List>
    ) : <View class="py-8 items-center gap-2"><BifangSprite size={72} mood="awaiting"/><Copy muted>没找到这位伙伴</Copy></View>}
  </View>;
}

export function UnreadCount(p: { count: number }) {
  return <View class="rounded-full min-w-[18px] h-[18px] px-1 items-center justify-center bg-[#C94535]">
    <Copy size={10} bold class="text-white">{p.count > 99 ? "99+" : String(p.count)}</Copy>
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
