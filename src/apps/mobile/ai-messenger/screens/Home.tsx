import { Scroll, signal, View } from "nsh";
import { Input } from "nsh/base";
import { appState, dispatch } from "../store";
import { navigation } from "../navigation";
import { ConversationRow } from "../components/ConversationRow";
import { Copy, PageHeader, SectionTitle } from "../components/Primitives";
import { TaskCard } from "../components/TaskCard";
import type { State } from "../domain/types";

type Tab = "消息" | "动态" | "我的";
function Messages(p: { state: State; onViewAll: () => void }) {
  const query = signal("");
  const matches = () => p.state.conversations.filter(item => {
    if (item.id === "primary") return false;
    const last = p.state.messages.filter(message => message.conversationId === item.id).slice(-1)[0];
    return item.title.includes(query()) || (last?.text ?? "").includes(query());
  });
  const matchingTasks = () => p.state.tasks.filter(task =>
    task.title.includes(query()) || task.objective.includes(query()));
  return <Scroll class="flex-1" contentClass="gap-4 px-4 pb-6 pt-3">
    <Input value={query()} onChange={({value}) => query.set(value)} placeholder="搜索消息、助理和任务" class="min-h-11 rounded-xl bg-secondary px-3 text-foreground"/>
    <View role="button" focusable onPress={() => navigation.push({ name: "conversation", id: "primary" })}
      class="gap-3 rounded-2xl bg-accent p-4 active:opacity-80">
      <View class="flex-row items-center gap-3">
        <View class="h-12 w-12 items-center justify-center rounded-2xl bg-background"><Copy bold size={22}>✳</Copy></View>
        <View class="flex-1 gap-1"><Copy size={12} muted>你的长期个人助理</Copy><Copy bold size={20}>主助理</Copy></View>
        <Copy size={20}>›</Copy>
      </View>
      <Copy size={14}>随时交代工作，离开后也能回来接着聊。</Copy>
      <Copy size={12} muted>持续会话 · 任务跟进 · 主动反馈</Copy>
    </View>
    <View class="gap-1">
      <SectionTitle title="最近会话" action="助理通讯录" onAction={() => navigation.push({ name: "agents" })}/>
      {matches().map(item => <ConversationRow state={p.state} id={item.id} onPress={() => navigation.push({ name: "conversation", id: item.id })}/>)}
      {!matches().length ? <Copy muted size={13}>没有匹配的会话。</Copy> : null}
    </View>
    {query().trim() ? <View class="gap-1">
      <SectionTitle title="任务结果"/>
      {matchingTasks().map(task => <TaskCard state={p.state} task={task} onPress={() => navigation.push({ name: "task", id: task.id })}/>)}
      {!matchingTasks().length ? <Copy muted size={13}>没有匹配的任务。</Copy> : null}
    </View> : null}
    <View class="gap-1">
      <SectionTitle title="正在处理" action="查看全部" onAction={p.onViewAll}/>
      {p.state.tasks.filter(task => !["completed", "cancelled"].includes(task.status)).slice(0,2).map(task =>
        <TaskCard state={p.state} task={task} onPress={() => navigation.push({ name: "task", id: task.id })}/>)}
      {!p.state.tasks.some(task => !["completed", "cancelled"].includes(task.status)) ? <Copy muted size={13}>暂时没有进行中的任务。</Copy> : null}
    </View>
    <View role="button" focusable onPress={() => navigation.push({ name: "new_group" })}
      class="min-h-12 flex-row items-center justify-center gap-2 rounded-xl border border-border">
      <Copy bold>＋</Copy><Copy size={13} bold>创建项目群聊</Copy>
    </View>
  </Scroll>;
}
function Activity(p: { state: State }) {
  const filter = signal<"全部" | "待处理" | "进行中" | "已完成">("全部");
  const entries = () => [...p.state.tasks].filter(task => {
    if (filter() === "待处理") return ["needs_input", "waiting_resource"].includes(task.status);
    if (filter() === "进行中") return ["queued", "running", "paused"].includes(task.status);
    if (filter() === "已完成") return task.status === "completed";
    return true;
  }).sort((a,b) => b.updatedAt-a.updatedAt);
  return <Scroll class="flex-1" contentClass="gap-3 px-4 pb-6 pt-3">
    <Copy muted>需要你决定的事，以及正在推进的工作。</Copy>
    <View class="flex-row flex-wrap gap-2">
      {(["全部","待处理","进行中","已完成"] as const).map(item =>
        <View role="button" focusable onPress={() => filter.set(item)}
          class={`rounded-full px-3 py-2 ${filter() === item ? "bg-primary" : "bg-secondary"}`}>
          <Copy size={12} bold={filter() === item} class={filter() === item ? "text-primary-foreground" : ""}>{item}</Copy>
        </View>)}
    </View>
    {entries().map(task => <TaskCard state={p.state} task={task} onPress={() => navigation.push({ name: "task", id: task.id })}/>)}
    {!entries().length ? <View class="rounded-2xl bg-secondary p-4"><Copy muted>这里暂时没有{filter()}的任务。</Copy></View> : null}
  </Scroll>;
}
function Me(p: { state: State }) {
  return <Scroll class="flex-1" contentClass="gap-4 px-4 pb-6 pt-4">
    <View class="items-center gap-2 py-5">
      <View class="h-16 w-16 items-center justify-center rounded-3xl bg-accent"><Copy bold size={26}>✳</Copy></View>
      <Copy bold size={20}>OpenBitFun Mobile</Copy>
      <Copy muted size={13}>独立 AI 助理与协作平台</Copy>
    </View>
    <View class="gap-2">
      <SectionTitle title="执行资源"/>
      <View class="rounded-2xl border border-border p-4 gap-1"><Copy bold>此手机</Copy><Copy muted size={13}>前台交互与轻量任务 · {p.state.runtime.mobile ? "可用" : "不可用"}</Copy></View>
      <View class="rounded-2xl border border-border p-4 gap-1"><Copy bold>Cloud Runtime</Copy><Copy muted size={13}>{p.state.runtime.cloud ? "可用" : "尚未接入 · 原型不会模拟云端执行"}</Copy></View>
      <View class="rounded-2xl border border-border p-4 gap-2">
        <Copy bold>{p.state.runtime.connectedLabel}</Copy>
        <Copy muted size={13}>{p.state.runtime.connected ? "已连接 · 本地演示状态" : "已离线 · 本地演示状态"}</Copy>
        <View role="switch" focusable accessibilityState={{ checked: p.state.runtime.connected }}
          onPress={() => dispatch({ type: "set_connected_online", online: !p.state.runtime.connected, now: Date.now() })}
          class={`min-h-11 items-center justify-center rounded-xl px-3 ${p.state.runtime.connected ? "bg-secondary" : "bg-obf-warning"}`}>
          <Copy size={13} bold>{p.state.runtime.connected ? "模拟断开工作站" : "模拟重新连接"}</Copy>
        </View>
        <Copy muted size={11}>切换仅用于验证 Connected Run 中断与重试，不会实际连接或控制设备。</Copy>
      </View>
    </View>
    <View class="gap-2">
      <SectionTitle title="助理"/>
      {p.state.agents.map(agent => <View role="button" focusable onPress={() => navigation.push({ name: "agent", id: agent.id })} class="min-h-14 flex-row items-center gap-3 border-b border-border">
        <Copy bold>{agent.name}</Copy><View class="flex-1"/><Copy size={12} muted>{agent.role}</Copy><Copy muted>›</Copy>
      </View>)}
    </View>
    <Copy muted size={12}>模型配置、云端服务和账号安全将在相应服务接入后开放。首次使用不要求先配 API Key 或连接桌面。</Copy>
  </Scroll>;
}
export function Home() {
  const tab = signal<Tab>("消息");
  const state = () => appState();
  const title = () => tab();
  return <View class="flex-1 bg-background">
    <PageHeader title={title()} action={<View role="button" focusable onPress={() => navigation.push({ name: "agents" })} class="h-11 justify-center px-2"><Copy size={13} muted>发起对话</Copy></View>}/>
    <View class="flex-1">
      {tab() === "消息" ? <Messages state={state()} onViewAll={() => tab.set("动态")}/> : null}
      {tab() === "动态" ? <Activity state={state()}/> : null}
      {tab() === "我的" ? <Me state={state()}/> : null}
    </View>
    <View role="tablist" class="flex-row border-t border-border bg-background px-2">
      {(["消息","动态","我的"] as const).map(item =>
        <View role="tab" focusable accessibilityState={{ selected: tab() === item }} onPress={() => tab.set(item)}
          class="min-h-14 flex-1 items-center justify-center gap-1">
          <Copy size={16} bold={tab() === item}>{item === "消息" ? "◉" : item === "动态" ? "↗" : "○"}</Copy>
          <Copy size={12} bold={tab() === item} muted={tab() !== item}>{item}</Copy>
        </View>)}
    </View>
  </View>;
}
