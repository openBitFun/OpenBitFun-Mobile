import { Scroll, signal, View } from "nsh";
import { Input } from "nsh/base";
import { isAvailable, TabBar } from "nsh/mobile";
import { activeTab, appState, dispatch, hapticSelection, resetDemo, type Tab } from "../store";
import { navigation, openConversation } from "../navigation";
import { attentionCount, unreadTotal } from "../domain/model";
import { ConversationRow } from "../components/ConversationRow";
import { Action, Copy, PageHeader, SectionTitle } from "../components/Primitives";
import { TaskCard } from "../components/TaskCard";
import type { State } from "../domain/types";

const TABS: readonly Tab[] = ["消息", "动态", "我的"];

function Messages(p: { state: State; onViewAll: () => void }) {
  const query = signal("");
  const pendingPrimaryProposals = () => p.state.proposals.filter(
    item => item.conversationId === "primary" && item.status === "pending"
  ).length;
  const matches = () => p.state.conversations.filter(item => {
    if (item.id === "primary") return false;
    const last = p.state.messages.filter(message => message.conversationId === item.id).slice(-1)[0];
    return item.title.includes(query()) || (last?.text ?? "").includes(query());
  });
  const matchingTasks = () => p.state.tasks.filter(task =>
    task.title.includes(query()) || task.objective.includes(query()));
  return <Scroll class="flex-1" keyboardDismissMode="interactive" contentClass={`gap-4 px-4 pt-3 ${isAvailable ? "pb-24" : "pb-6"}`}>
    <Input value={query()} onChange={({ value }) => query.set(value)} placeholder="搜索消息、助理和任务" class="min-h-11 rounded-xl bg-secondary px-3 text-foreground"/>
    <View role="button" focusable onPress={() => openConversation("primary")}
      class="gap-3 rounded-2xl bg-accent p-4 active:opacity-80">
      <View class="flex-row items-center gap-3">
        <View class="h-12 w-12 items-center justify-center rounded-2xl bg-background"><Copy bold size={20} class="text-accent-foreground">主</Copy></View>
        <View class="flex-1 gap-0.5"><Copy size={12} class="text-accent-foreground">你的长期个人助理</Copy><Copy bold size={20} class="text-accent-foreground">主助理</Copy></View>
        {pendingPrimaryProposals() > 0 ? <View class="rounded-full bg-background px-2.5 py-1"><Copy size={11} bold>{pendingPrimaryProposals()} 条待确认提案</Copy></View> : null}
        <Copy size={20} class="text-accent-foreground">›</Copy>
      </View>
      <Copy size={14} class="text-accent-foreground">随时交代工作，离开后也能回来接着聊。</Copy>
      <Copy size={12} muted>持续会话 · 对话内确认提案 · 主动跟进</Copy>
    </View>
    <View class="gap-1">
      <SectionTitle title="最近会话" action="助理通讯录" onAction={() => navigation.push({ name: "agents" })}/>
      {matches().map(item => <ConversationRow state={p.state} id={item.id} onPress={() => openConversation(item.id)}/>)}
      {!matches().length ? <Copy muted size={13}>没有匹配的会话。</Copy> : null}
    </View>
    {query().trim() ? <View class="gap-1">
      <SectionTitle title="任务结果"/>
      {matchingTasks().map(task => <TaskCard state={p.state} task={task} onPress={() => navigation.push({ name: "task", id: task.id })}/>)}
      {!matchingTasks().length ? <Copy muted size={13}>没有匹配的任务。</Copy> : null}
    </View> : null}
    <View class="gap-2">
      <SectionTitle title="正在处理" action="查看全部" onAction={p.onViewAll}/>
      {p.state.tasks.filter(task => !["completed", "cancelled"].includes(task.status)).slice(0, 2).map(task =>
        <TaskCard state={p.state} task={task} onPress={() => navigation.push({ name: "task", id: task.id })}/>)}
      {!p.state.tasks.some(task => !["completed", "cancelled"].includes(task.status)) ? <Copy muted size={13}>暂时没有进行中的任务。</Copy> : null}
    </View>
    <View role="button" focusable onPress={() => navigation.push({ name: "new_group" })}
      class="min-h-12 flex-row items-center justify-center gap-2 rounded-xl border border-border active:bg-muted">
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
  }).sort((a, b) => b.updatedAt - a.updatedAt);
  return <Scroll class="flex-1" contentClass={`gap-3 px-4 pt-3 ${isAvailable ? "pb-24" : "pb-6"}`}>
    <Copy muted>需要你决定的事，以及正在推进的工作。</Copy>
    <View class="flex-row flex-wrap gap-2">
      {(["全部", "待处理", "进行中", "已完成"] as const).map(item =>
        <View role="button" focusable onPress={() => { hapticSelection(); filter.set(item); }}
          class={`rounded-full px-3.5 py-2 ${filter() === item ? "bg-primary" : "bg-secondary"}`}>
          <Copy size={12} bold={filter() === item} class={filter() === item ? "text-primary-foreground" : ""}>{item}</Copy>
        </View>)}
    </View>
    {entries().map(task => <TaskCard state={p.state} task={task} onPress={() => navigation.push({ name: "task", id: task.id })}/>)}
    {!entries().length ? <View class="rounded-2xl bg-secondary p-4"><Copy muted>这里暂时没有{filter()}的任务。</Copy></View> : null}
  </Scroll>;
}

function Me(p: { state: State }) {
  return <Scroll class="flex-1" contentClass={`gap-4 px-4 pt-4 ${isAvailable ? "pb-24" : "pb-8"}`}>
    <View class="items-center gap-2 py-4">
      <View class="h-16 w-16 items-center justify-center rounded-3xl bg-accent"><Copy bold size={26} class="text-accent-foreground">主</Copy></View>
      <Copy bold size={20}>OpenBitFun Mobile</Copy>
      <Copy muted size={13}>独立 AI 助理与多 Agent 协作原型</Copy>
    </View>
    <View class="gap-2.5">
      <SectionTitle title="执行资源"/>
      <View class="rounded-2xl border border-border bg-card p-4 gap-1">
        <View class="flex-row items-center justify-between">
          <Copy bold>此手机</Copy>
          <Copy size={12} bold class="text-obf-assistant-ink">可用</Copy>
        </View>
        <Copy muted size={13}>无需配对桌面即可对话、确认提案并执行轻量前台任务</Copy>
      </View>
      <View class="rounded-2xl border border-border bg-card p-4 gap-2.5">
        <View class="flex-row items-center justify-between">
          <Copy bold>{p.state.runtime.connectedLabel}</Copy>
          <Copy size={12} bold class={p.state.runtime.connected ? "text-obf-assistant-ink" : "text-obf-warning-ink"}>
            {p.state.runtime.connected ? "● 已连接" : "○ 已离线"}
          </Copy>
        </View>
        <Copy muted size={13}>用于访问工作站文件、代码仓和本地工具，每次访问前请求精确授权。</Copy>
        <View role="switch" focusable accessibilityState={{ checked: p.state.runtime.connected }}
          onPress={() => { hapticSelection(); dispatch({ type: "set_connected_online", online: !p.state.runtime.connected, now: Date.now() }); }}
          class={`min-h-11 items-center justify-center rounded-xl px-3 active:opacity-75 ${p.state.runtime.connected ? "bg-secondary" : "bg-obf-warning"}`}>
          <Copy size={13} bold class={p.state.runtime.connected ? "" : "text-obf-warning-ink"}>
            {p.state.runtime.connected ? "模拟断开工作站" : "模拟重新连接工作站"}
          </Copy>
        </View>
        <Copy muted size={11}>此处为本地演示开关，用于验证 Connected Run 中断与重试，不会实际连接设备。</Copy>
      </View>
    </View>
    <View class="gap-1">
      <SectionTitle title="我的助理"/>
      {p.state.agents.map(agent => <View role="button" focusable onPress={() => navigation.push({ name: "agent", id: agent.id })}
        class="min-h-14 flex-row items-center gap-3 border-b border-border active:bg-muted">
        <Copy bold>{agent.name}</Copy><View class="flex-1"/><Copy size={12} muted>{agent.role}</Copy><Copy muted>›</Copy>
      </View>)}
    </View>
    <View class="gap-2 pt-2">
      <Action title="重置演示数据" onPress={() => { hapticSelection(); resetDemo(); }}/>
      <Copy muted size={12}>首次使用无需连接桌面。跨平台目标：iOS / Android（NSH 内置）及 HarmonyOS（nsh-platform-harmonyos）。</Copy>
    </View>
  </Scroll>;
}

export function Home() {
  const state = () => appState();
  const tab = () => activeTab();
  const selectedIndex = () => TABS.indexOf(tab());
  const unread = () => unreadTotal(state());
  const attention = () => attentionCount(state());

  function switchTab(next: Tab) {
    if (next === tab()) return;
    hapticSelection();
    activeTab.set(next);
  }

  return <View class="flex-1 bg-background">
    <PageHeader title={tab()} large action={<View role="button" focusable onPress={() => navigation.push({ name: "agents" })} class="h-11 justify-center px-2"><Copy size={14} class="text-obf-link">发起对话</Copy></View>}/>
    <View class="flex-1">
      {tab() === "消息" ? <Messages state={state()} onViewAll={() => switchTab("动态")}/> : null}
      {tab() === "动态" ? <Activity state={state()}/> : null}
      {tab() === "我的" ? <Me state={state()}/> : null}
    </View>
    {isAvailable ? <TabBar
      selectedIndex={selectedIndex()}
      items={[
        { title: "消息", icon: "message.fill", badge: unread() > 0 ? String(unread()) : null },
        { title: "动态", icon: "checklist", badge: attention() > 0 ? String(attention()) : null },
        { title: "我的", icon: "person.crop.circle", badge: null }
      ]}
      onChange={({ index }) => switchTab(TABS[index] ?? "消息")}
    /> : <View role="tablist" class="flex-row border-t border-border bg-background px-2">
      {TABS.map(item =>
        <View role="tab" focusable accessibilityState={{ selected: tab() === item }} onPress={() => switchTab(item)}
          class="min-h-14 flex-1 items-center justify-center gap-1">
          <Copy size={16} bold={tab() === item}>{item === "消息" ? "◉" : item === "动态" ? "↗" : "○"}</Copy>
          <Copy size={12} bold={tab() === item} muted={tab() !== item}>{item}</Copy>
        </View>)}
    </View>}
  </View>;
}
