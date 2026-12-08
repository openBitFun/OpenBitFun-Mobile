import { Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";

type Tab = "消息" | "动态" | "我的";
type Thread = { id: string; name: string; role: string; preview: string; kind: "assistant" | "agent" | "group"; unread?: number };
type Message = { id: number; author: string; text: string; mine?: boolean };
type Task = { id: string; title: string; owner: string; target: string; status: "进行中" | "待授权" | "已完成" | "已暂停"; detail: string };

const palette = {
  page: "#FFFFFF", ink: "#171717", muted: "#77756F", line: "#EAE8E2",
  soft: "#F5F4F0", accent: "#16B9CE", green: "#EAF3EE", greenInk: "#285443",
  amber: "#FBF0D9", amberInk: "#825817", blue: "#2563EB"
};
const agents: Thread[] = [
  { id: "main", name: "主助理", role: "个人助理", preview: "我会继续跟进你的工作。", kind: "assistant" },
  { id: "research", name: "研究助理", role: "资料研究", preview: "访谈提纲已经整理好。", kind: "agent" },
  { id: "writing", name: "写作助理", role: "文稿编辑", preview: "可以帮你整理评审简报。", kind: "agent" },
  { id: "code", name: "代码助理", role: "工程协作", preview: "把需要评审的实现发给我。", kind: "agent" },
  { id: "group", name: "移动端设计小组", role: "你和 3 位助理", preview: "研究助理：等待你确认资料读取范围。", kind: "group", unread: 1 }
];

function Label(p: { children: string; size?: number; color?: string; bold?: boolean }) {
  return <Text style={{ fontSize: p.size ?? 15, color: p.color ?? palette.ink, fontWeight: p.bold ? "600" : "400" }}>{p.children}</Text>;
}
function Action(p: { title: string; onPress: () => void; primary?: boolean; disabled?: boolean }) {
  return <View role="button" focusable disabled={p.disabled} onPress={p.onPress}
    style={{ minHeight: 44, paddingHorizontal: 15, paddingVertical: 10, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: p.primary ? palette.ink : palette.soft, opacity: p.disabled ? .4 : 1 }}>
    <Label color={p.primary ? "#FFFFFF" : palette.ink} bold>{p.title}</Label>
  </View>;
}
function Avatar(p: { id: string; size?: number }) {
  const color = p.id === "main" ? palette.green : p.id === "research" ? "#EAF0F3" : p.id === "writing" ? "#F6EAE0" : p.id === "code" ? "#E2F0F2" : palette.soft;
  const glyph = p.id === "main" ? "✳" : p.id === "research" ? "◎" : p.id === "writing" ? "Aa" : p.id === "code" ? "</>" : "群";
  return <View style={{ width: p.size ?? 46, height: p.size ?? 46, borderRadius: 16, backgroundColor: color, alignItems: "center", justifyContent: "center" }}>
    <Label size={p.size ? 17 : 18} bold>{glyph}</Label>
  </View>;
}
function Row(p: { thread: Thread; onPress: () => void }) {
  return <View role="button" focusable onPress={p.onPress} activeStyle={{ backgroundColor: palette.soft }}
    style={{ minHeight: 76, flexDirection: "row", alignItems: "center", gap: 12, borderBottomWidth: 1, borderColor: palette.line, paddingVertical: 10 }}>
    <Avatar id={p.thread.id} />
    <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
      <Label bold>{p.thread.name}</Label>
      <Label size={13} color={palette.muted}>{p.thread.preview}</Label>
    </View>
    {p.thread.unread ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: palette.ink }} /> : null}
  </View>;
}

export default function MessengerScreen() {
  const tab = signal<Tab>("消息");
  const active = signal<string | null>(null);
  const draft = signal("");
  const query = signal("");
  const workstation = signal(true);
  const messages = signal<Record<string, Message[]>>({
    main: [
      { id: 1, author: "我", mine: true, text: "下午要评审独立手机端，帮我把昨天的讨论整理成一页简报。" },
      { id: 2, author: "主助理", text: "我会把随时交代、回来接着聊、在对话里收结果放在简报第一页。" }
    ],
    group: [
      { id: 3, author: "我", mine: true, text: "@研究助理 帮我提炼访谈里的两个典型场景。" },
      { id: 4, author: "主助理", text: "研究助理负责归纳场景，写作助理会在这里接着讨论表达。" },
      { id: 5, author: "研究助理", text: "需要读取设计工作站上的访谈摘录，请先确认本次读取范围。" }
    ],
    research: [{ id: 6, author: "研究助理", text: "访谈提纲已经整理好，包含三个可以直接提问的问题。" }],
    writing: [{ id: 7, author: "写作助理", text: "告诉我读者和用途，我可以帮你起草一份提纲。" }],
    code: [{ id: 8, author: "代码助理", text: "可以把需要评审的实现思路发给我。" }]
  });
  const tasks = signal<Task[]>([
    { id: "brief", title: "独立手机端评审简报", owner: "主助理", target: "此手机", status: "进行中", detail: "正在整理讨论要点，完成后会把文稿发回主助理会话。" },
    { id: "notes", title: "归纳访谈中的两个使用场景", owner: "研究助理", target: "设计工作站", status: "待授权", detail: "申请只读访问 项目资料/访谈摘录.md，仅用于本次任务。" },
    { id: "outline", title: "首轮用户访谈提纲", owner: "研究助理", target: "此手机", status: "已完成", detail: "已整理三个访谈问题。" }
  ]);
  const selected = () => agents.find(item => item.id === active());
  function send() {
    const text = draft().trim();
    if (!text || !active()) return;
    const id = active()!;
    const current = messages()[id] ?? [];
    messages.set({ ...messages(), [id]: [...current, { id: Date.now(), author: "我", mine: true, text }] });
    draft.set("");
    const response = id === "main" ? "收到。我会把这条要求放进当前讨论，并继续跟进。" :
      id === "group" ? "主助理：我记下了，会由对应负责人继续处理。" :
      "收到。你可以继续补充目标、背景或交付格式。";
    messages.set({ ...messages(), [id]: [...(messages()[id] ?? []), { id: Date.now() + 1, author: id === "group" ? "主助理" : selected()?.name ?? "助理", text: response }] });
  }
  function open(id: string) { active.set(id); tab.set("消息"); }
  const filtered = () => agents.filter(item => item.name.includes(query()) || item.preview.includes(query()));

  return <View style={{ flex: 1, backgroundColor: palette.page, paddingTop: 12, paddingHorizontal: 18, gap: 10 }}>
    {active() ? <View style={{ flex: 1, gap: 10 }}>
      <View style={{ minHeight: 54, flexDirection: "row", alignItems: "center", gap: 10, borderBottomWidth: 1, borderColor: palette.line }}>
        <View role="button" focusable onPress={() => active.set(null)} style={{ width: 42, height: 44, justifyContent: "center" }}><Label size={22}>‹</Label></View>
        <Avatar id={active()!} size={38} />
        <View style={{ flex: 1, gap: 2 }}><Label bold>{selected()?.name}</Label><Label size={12} color={palette.muted}>{selected()?.role}</Label></View>
        <View role="button" focusable onPress={() => tab.set("动态")}><Label color={palette.muted}>任务</Label></View>
      </View>
      <Scroll style={{ flex: 1 }} contentStyle={{ gap: 14, paddingVertical: 12 }}>
        {(messages()[active()!] ?? []).map(message => <View key={message.id} style={{ alignItems: message.mine ? "flex-end" : "flex-start", gap: 4 }}>
          <Label size={12} color={palette.muted}>{message.author}</Label>
          <View style={{ maxWidth: "88%", padding: 13, borderRadius: 16, backgroundColor: message.mine ? palette.green : palette.soft }}>
            <Label>{message.text}</Label>
          </View>
        </View>)}
        {active() === "group" && <View style={{ borderWidth: 1, borderColor: palette.line, borderRadius: 16, padding: 14, gap: 9 }}>
          <Label bold>归纳访谈中的两个使用场景</Label><Label size={13} color={palette.muted}>负责人：研究助理 · 设计工作站</Label>
          <Label size={13} color={palette.amberInk}>待授权 · 需要读取一份项目资料</Label>
          <Action title="查看授权请求" onPress={() => tab.set("动态")} />
        </View>}
      </Scroll>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 7, paddingVertical: 8 }}>
        <Input value={draft()} onChange={e => draft.set(e.value)} onSubmit={() => send()} placeholder="发消息…" style={{ flex: 1, minHeight: 46, paddingHorizontal: 12, borderRadius: 14, backgroundColor: palette.soft, color: palette.ink }} />
        <Action title="发送" primary onPress={send} disabled={!draft().trim()} />
      </View>
    </View> : <>
      <View style={{ paddingTop: 8, paddingBottom: 4 }}>
        <Label size={12} color={palette.muted} bold>OPENBITFUN</Label>
        <Label size={32} bold>{tab()}</Label>
      </View>
      {tab() === "消息" ? <View style={{ flex: 1, gap: 12 }}>
        <Input value={query()} onChange={e => query.set(e.value)} placeholder="搜索消息和助理" style={{ minHeight: 46, paddingHorizontal: 14, borderRadius: 14, backgroundColor: palette.soft, color: palette.ink }} />
        <View role="button" focusable onPress={() => open("main")} style={{ borderRadius: 20, padding: 16, backgroundColor: palette.green, gap: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 11 }}><Avatar id="main" size={50} /><View style={{ flex: 1 }}><Label size={12} color={palette.greenInk}>个人助理</Label><Label size={21} bold>主助理</Label></View><Label color={palette.greenInk}>›</Label></View>
          <Label color={palette.greenInk} size={14}>我会继续跟进你的工作，随时回来接着聊。</Label>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}><Label bold>最近会话</Label><View role="button" focusable onPress={() => query.set("")}><Label size={13} color={palette.blue}>助理通讯录</Label></View></View>
        <Scroll style={{ flex: 1 }} contentStyle={{ paddingBottom: 16 }}>
          {filtered().filter(item => item.id !== "main").map(item => <Row key={item.id} thread={item} onPress={() => open(item.id)} />)}
        </Scroll>
      </View> : tab() === "动态" ? <Scroll style={{ flex: 1 }} contentStyle={{ gap: 12, paddingBottom: 20 }}>
        <Label color={palette.muted}>需要你决定的事，以及正在推进的工作。</Label>
        {tasks().map(task => <View key={task.id} style={{ padding: 15, borderRadius: 17, borderWidth: 1, borderColor: palette.line, gap: 9 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}><Label size={12} color={palette.muted}>{task.owner} · {task.target}</Label><Label size={12} color={task.status === "待授权" ? palette.amberInk : palette.greenInk} bold>{task.status}</Label></View>
          <Label size={18} bold>{task.title}</Label><Label size={14} color={palette.muted}>{task.detail}</Label>
          {task.status === "待授权" ? <View style={{ gap: 8 }}>
            <View style={{ padding: 11, backgroundColor: palette.amber, borderRadius: 12 }}><Label size={13} color={palette.amberInk}>只读范围：项目资料/访谈摘录.md</Label><Label size={12} color={palette.amberInk}>仅本次任务有效；拒绝后不会读取。</Label></View>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}><Action title="允许本次读取" primary onPress={() => tasks.set(tasks().map(t => t.id === task.id ? { ...t, status: "进行中", detail: "已授权本次只读访问，正在归纳访谈场景。" } : t))} /></View>
              <View style={{ flex: 1 }}><Action title="拒绝" onPress={() => tasks.set(tasks().map(t => t.id === task.id ? { ...t, status: "已暂停", detail: "你拒绝了本次读取，资料不会被访问。" } : t))} /></View>
            </View>
          </View> : task.status === "进行中" ? <Action title="演示完成任务" onPress={() => tasks.set(tasks().map(t => t.id === task.id ? { ...t, status: "已完成", detail: "交付物已返回来源会话，可继续补充要求。" } : t))} /> : null}
        </View>)}
      </Scroll> : <Scroll style={{ flex: 1 }} contentStyle={{ gap: 14 }}>
        <View style={{ alignItems: "center", paddingVertical: 20, gap: 8 }}><Avatar id="main" size={66} /><Label size={21} bold>OpenBitFun Mobile</Label><Label color={palette.muted}>独立 AI 助理与协作平台</Label></View>
        <Label bold>执行资源</Label>
        <View style={{ padding: 15, borderRadius: 15, backgroundColor: palette.soft, gap: 4 }}><Label bold>此手机</Label><Label size={13} color={palette.muted}>可独立处理对话、简报和轻量任务</Label></View>
        <View role="switch" focusable accessibilityState={{ checked: workstation() }} onPress={() => workstation.set(!workstation())} style={{ padding: 15, borderRadius: 15, backgroundColor: palette.soft, flexDirection: "row", alignItems: "center" }}>
          <View style={{ flex: 1, gap: 4 }}><Label bold>设计工作站</Label><Label size={13} color={palette.muted}>{workstation() ? "已连接 · 演示设备" : "已离线 · 演示设备"}</Label></View><Label bold color={workstation() ? palette.greenInk : palette.muted}>{workstation() ? "● 已连接" : "○ 离线"}</Label>
        </View>
        <Label size={13} color={palette.muted}>此处连接状态为本地演示数据，不会实际连接或控制设备。</Label>
      </Scroll>}
      <View style={{ flexDirection: "row", borderTopWidth: 1, borderColor: palette.line, paddingVertical: 8 }}>
        {(["消息", "动态", "我的"] as Tab[]).map(item => <View key={item} role="tab" focusable accessibilityState={{ selected: tab() === item }} onPress={() => tab.set(item)} style={{ flex: 1, minHeight: 48, alignItems: "center", justifyContent: "center" }}>
          <Label bold={tab() === item} color={tab() === item ? palette.ink : palette.muted}>{item}</Label>
        </View>)}
      </View>
    </>}
  </View>;
}
