import { Image, Scroll, signal, View } from "nsh";
import { Input } from "nsh/base";
import { isAvailable, TabBar } from "nsh/mobile";
import {
  activeTab, appState, dispatch, ensureAgentConversation, focusedTaskId,
  hapticSelection, hopBifangToNextTask, hopBifangToTask, hopPulse, resetDemo, type Tab
} from "../store";
import { navigation, openConversation } from "../navigation";
import { attentionCount, unreadTotal } from "../domain/model";
import { ART, moodFromTaskStatus, type BifangMood } from "../assets";
import { BifangAvatar, BifangSprite } from "../components/BifangCompanion";
import { ConversationRow } from "../components/ConversationRow";
import { Action, Copy, PageHeader, SectionTitle } from "../components/Primitives";
import { TaskCard } from "../components/TaskCard";
import type { State } from "../domain/types";

const TABS: readonly Tab[] = ["消息", "动态", "我的"];

function workspaceMood(state: State): BifangMood {
  if (state.tasks.some(t => t.status === "needs_input")) return "awaiting";
  if (state.tasks.some(t => t.status === "running")) return "running";
  if (state.tasks.some(t => t.status === "completed")) return "done";
  return "idle";
}

function Messages(p: { state: State; onViewAll: () => void }) {
  const query = signal("");
  const petQuip = signal<string | null>(null);

  const pendingProposals = () => p.state.proposals.filter(item => item.status === "pending").length;
  const pendingApprovals = () => p.state.tasks.filter(t => t.status === "needs_input").length;
  const activeTasks = () => p.state.tasks.filter(t => !["completed", "cancelled"].includes(t.status));
  const latestArtifact = () => p.state.artifacts[p.state.artifacts.length - 1];

  const heroHeadline = () => {
    if (pendingApprovals() > 0 && pendingProposals() > 0) {
      return `${pendingApprovals()} 项待确认 · ${pendingProposals()} 个新提案`;
    }
    if (pendingApprovals() > 0) return `有 ${pendingApprovals()} 件事等你点确认`;
    if (pendingProposals() > 0) return `毕方整理了 ${pendingProposals()} 个新任务提案`;
    if (activeTasks().length > 0) return `${activeTasks().length} 项任务正在顺利推进`;
    return "一切就绪，随时告诉我下一步";
  };

  const heroBubble = () => petQuip() ?? (
    pendingApprovals() > 0
      ? "点我揉揉毛，或点下面让我跳去巡检任务～"
      : "我在主会话等你，随时回来接着聊"
  );

  const matches = () => p.state.conversations.filter(item => {
    if (item.id === "primary") return false;
    const last = p.state.messages.filter(message => message.conversationId === item.id).slice(-1)[0];
    return item.title.includes(query()) || (last?.text ?? "").includes(query());
  });
  const matchingTasks = () => p.state.tasks.filter(task =>
    task.title.includes(query()) || task.objective.includes(query()));

  const currentFocus = () => {
    const tasks = activeTasks();
    if (!tasks.length) return undefined;
    return tasks.some(t => t.id === focusedTaskId()) ? focusedTaskId() : tasks[0].id;
  };

  return <Scroll class="flex-1" keyboardDismissMode="interactive" contentClass={`gap-5 px-4 pt-2 ${isAvailable ? "pb-28" : "pb-8"}`}>
    {/* Living Bifang Hero Stage */}
    <View class="rounded-3xl border border-border overflow-hidden"
      style={{
        position: "relative",
        boxShadow: [{ x: 0, y: 12, blur: 28, color: "rgba(46, 140, 134, 0.14)" }]
      }}>
      <Image src={ART.heroCanvas} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, width: "100%", height: "100%", objectFit: "cover" }}/>
      <View style={{
        position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
        backgroundImage: "linear-gradient(155deg, rgba(255,255,255,0.42) 0%, rgba(234,243,238,0.68) 100%)"
      }}/>
      <View class="p-4 gap-3.5" style={{ position: "relative" }}>
        <View class="flex-row items-center gap-3">
          <View class="min-w-0 flex-1 gap-1.5">
            <View class="self-start flex-row items-center gap-1.5 rounded-full px-2.5 py-1"
              style={{ backgroundColor: "rgba(255, 255, 255, 0.82)" }}>
              <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: "#2E8C86" }}/>
              <Copy size={11} bold class="text-[#1D4E4A]">OPENBITFUN · 毕方</Copy>
            </View>
            <Copy bold size={20} class="text-[#162927]">{heroHeadline()}</Copy>
            <View class="self-start rounded-2xl px-3 py-1.5" style={{ backgroundColor: "rgba(255, 255, 255, 0.86)" }}>
              <Copy size={12} class="text-[#2C4A46]">{heroBubble()}</Copy>
            </View>
          </View>
          <BifangSprite
            agentId="assistant"
            mood={workspaceMood(p.state)}
            size={96}
            hopTrigger={hopPulse()}
            interactive
            onPet={(quip) => petQuip.set(quip)}
          />
        </View>

        <View class="flex-row gap-2">
          <View role="button" focusable onPress={() => openConversation("primary")}
            class="flex-1 min-h-10 items-center justify-center rounded-2xl px-3 py-2 active:opacity-80"
            style={{ backgroundColor: "#162927" }}>
            <Copy size={12} bold class="text-white">和毕方聊聊</Copy>
          </View>
          <View role="button" focusable onPress={() => hopBifangToNextTask()}
            class="flex-1 min-h-10 items-center justify-center rounded-2xl px-3 py-2 active:opacity-80"
            style={{ backgroundColor: "rgba(255, 255, 255, 0.88)" }}>
            <Copy size={12} bold class="text-[#162927]">跳去巡检</Copy>
          </View>
          <View role="button" focusable onPress={() => navigation.push({ name: "new_group" })}
            class="min-h-10 items-center justify-center rounded-2xl px-3 py-2 active:opacity-80"
            style={{ backgroundColor: "rgba(255, 255, 255, 0.88)" }}>
            <Copy size={12} bold class="text-[#162927]">＋ 建群</Copy>
          </View>
        </View>
      </View>
    </View>

    {/* Plush Specialist Quick Strip */}
    <View class="gap-2">
      <SectionTitle title="我的毛绒助理" action="通讯录" onAction={() => navigation.push({ name: "agents" })}/>
      <Scroll horizontal contentClass="flex-row gap-3 py-1">
        {p.state.agents.map(agent => {
          const convId = agent.isPrimary ? "primary" : agent.id;
          const conv = p.state.conversations.find(c => c.id === convId);
          return <View role="button" focusable onPress={() => { hapticSelection(); openConversation(ensureAgentConversation(agent.id)); }}
            class="items-center gap-1.5 w-[74px] active:opacity-75">
            <View style={{ position: "relative" }}>
              <BifangAvatar id={agent.id} size={58} state={p.state} mood={agent.isPrimary ? workspaceMood(p.state) : "idle"} showOrb/>
              {(conv?.unreadCount ?? 0) > 0 ? <View style={{
                position: "absolute", top: -3, right: -3, minWidth: 18, height: 18, borderRadius: 9,
                backgroundColor: "#E87A5D", alignItems: "center", justifyContent: "center", paddingHorizontal: 4
              }}>
                <Copy size={10} bold class="text-white">{String(conv!.unreadCount)}</Copy>
              </View> : null}
            </View>
            <Copy size={12} bold>{agent.name}</Copy>
          </View>;
        })}
        <View role="button" focusable onPress={() => navigation.push({ name: "new_group" })}
          class="items-center gap-1.5 w-[74px] active:opacity-75">
          <View style={{
            width: 58, height: 58, borderRadius: 20,
            borderWidth: 1.5, borderStyle: "dashed", borderColor: "#2E8C86",
            alignItems: "center", justifyContent: "center"
          }}>
            <Copy size={22} class="text-[#2E8C86]">＋</Copy>
          </View>
          <Copy size={12} muted>新建群聊</Copy>
        </View>
      </Scroll>
    </View>

    {/* Search */}
    <Input value={query()} onChange={({ value }) => query.set(value)} placeholder="搜索消息、助理或任务…" class="min-h-11 rounded-2xl bg-secondary px-4 text-foreground"/>

    {/* Interactive Task-Hopping Stage */}
    {!query().trim() ? <View class="gap-3">
      <SectionTitle title="毕方巡检台" subtitle="点击任务可召唤毕方跳过去查看进度" action="全部动态" onAction={p.onViewAll}/>
      {activeTasks().slice(0, 3).map(task =>
        <TaskCard
          state={p.state}
          task={task}
          perched={currentFocus() === task.id}
          onSummonBifang={() => hopBifangToTask(task.id)}
          onPress={() => { hopBifangToTask(task.id); navigation.push({ name: "task", id: task.id }); }}
        />)}
      {!activeTasks().length ? <View class="rounded-3xl border border-border bg-card p-4 flex-row items-center gap-3">
        <BifangSprite agentId="assistant" mood="done" size={56} interactive/>
        <View class="flex-1 gap-0.5">
          <Copy bold>当前没有进行中的任务</Copy>
          <Copy size={12} muted>在任意会话里和毕方聊聊，需要落地时一键确认提案。</Copy>
        </View>
      </View> : null}
    </View> : null}

    {/* Recent Conversations */}
    <View class="gap-2">
      <SectionTitle title="最近会话"/>
      <View class="rounded-3xl border border-border bg-card overflow-hidden"
        style={{ boxShadow: [{ x: 0, y: 6, blur: 18, color: "rgba(23, 23, 23, 0.05)" }] }}>
        {matches().map((item, idx) =>
          <ConversationRow state={p.state} id={item.id} last={idx === matches().length - 1} onPress={() => openConversation(item.id)}/>)}
        {!matches().length ? <View class="p-4"><Copy muted size={13}>没有匹配的会话。</Copy></View> : null}
      </View>
    </View>

    {query().trim() ? <View class="gap-2">
      <SectionTitle title="任务结果"/>
      {matchingTasks().map(task => <TaskCard state={p.state} task={task} onPress={() => navigation.push({ name: "task", id: task.id })}/>)}
      {!matchingTasks().length ? <Copy muted size={13}>没有匹配的任务。</Copy> : null}
    </View> : null}

    {/* Editorial Artifact / Brief Preview Card */}
    <View class="gap-2">
      <SectionTitle title="交付与简报"/>
      <View role="button" focusable
        onPress={() => latestArtifact() ? navigation.push({ name: "artifact", id: latestArtifact()!.id }) : navigation.push({ name: "task", id: "task-brief" })}
        class="rounded-3xl border border-border bg-card overflow-hidden active:opacity-85"
        style={{ boxShadow: [{ x: 0, y: 8, blur: 22, color: "rgba(23, 23, 23, 0.07)" }] }}>
        <Image src={ART.coverBrief} style={{ width: "100%", height: 124, objectFit: "cover" }}/>
        <View class="p-4 flex-row items-center gap-3">
          <View class="flex-1 gap-0.5">
            <Copy size={11} bold class="text-[#2E8C86]">{latestArtifact() ? "最新交付文稿" : "正在整理中 · 主助理"}</Copy>
            <Copy bold size={16}>{latestArtifact()?.title ?? "独立手机端评审简报"}</Copy>
            <Copy size={12} muted>点击查看完整结构、进度和来源会话</Copy>
          </View>
          <Copy size={18} class="text-obf-link">›</Copy>
        </View>
      </View>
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

  const focusedInList = () => {
    const list = entries();
    if (!list.length) return undefined;
    return list.some(t => t.id === focusedTaskId()) ? focusedTaskId() : list[0].id;
  };
  const focusedTask = () => p.state.tasks.find(t => t.id === focusedInList());

  return <Scroll class="flex-1" contentClass={`gap-4 px-4 pt-2 ${isAvailable ? "pb-28" : "pb-8"}`}>
    {/* Bifang Patrol Banner */}
    <View class="rounded-3xl border border-border overflow-hidden"
      style={{ position: "relative", boxShadow: [{ x: 0, y: 8, blur: 20, color: "rgba(46, 140, 134, 0.10)" }] }}>
      <Image src={ART.heroCanvas} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, width: "100%", height: "100%", objectFit: "cover" }}/>
      <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(255,255,255,0.62)" }}/>
      <View class="p-4 flex-row items-center gap-3" style={{ position: "relative" }}>
        <BifangSprite
          agentId="assistant"
          mood={focusedTask() ? moodFromTaskStatus(focusedTask()!.status) : "idle"}
          size={66}
          hopTrigger={hopPulse()}
          interactive
        />
        <View class="min-w-0 flex-1 gap-1">
          <Copy bold size={16} class="text-[#162927]">毕方任务巡检</Copy>
          <Copy size={12} class="text-[#2C4A46]">点击任意卡片「叫毕方跳过来」，状态灯会实时跟着变。</Copy>
        </View>
        {entries().length > 1 ? <View role="button" focusable onPress={() => hopBifangToNextTask()}
          class="rounded-2xl px-3 py-2 active:opacity-80" style={{ backgroundColor: "#162927" }}>
          <Copy size={12} bold class="text-white">跳下一项</Copy>
        </View> : null}
      </View>
    </View>

    <View class="flex-row flex-wrap gap-2">
      {(["全部", "待处理", "进行中", "已完成"] as const).map(item =>
        <View role="button" focusable onPress={() => { hapticSelection(); filter.set(item); }}
          class={`rounded-full px-3.5 py-2 ${filter() === item ? "bg-primary" : "bg-secondary"}`}>
          <Copy size={12} bold={filter() === item} class={filter() === item ? "text-primary-foreground" : ""}>{item}</Copy>
        </View>)}
    </View>

    <View class="gap-3">
      {entries().map(task =>
        <TaskCard
          state={p.state}
          task={task}
          perched={focusedInList() === task.id}
          onSummonBifang={() => hopBifangToTask(task.id)}
          onPress={() => { hopBifangToTask(task.id); navigation.push({ name: "task", id: task.id }); }}
        />)}
      {!entries().length ? <View class="rounded-3xl bg-secondary p-5 items-center gap-2">
        <BifangSprite agentId="assistant" mood="idle" size={64} interactive/>
        <Copy muted>这里暂时没有{filter()}的任务。</Copy>
      </View> : null}
    </View>
  </Scroll>;
}

function Me(p: { state: State }) {
  const petMsg = signal("点我揉揉毛，我可以陪你一起工作～");
  return <Scroll class="flex-1" contentClass={`gap-5 px-4 pt-2 ${isAvailable ? "pb-28" : "pb-8"}`}>
    {/* Plush Bifang Profile Card */}
    <View class="rounded-3xl border border-border overflow-hidden" style={{ position: "relative" }}>
      <Image src={ART.heroCanvas} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, width: "100%", height: "100%", objectFit: "cover" }}/>
      <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(255,255,255,0.58)" }}/>
      <View class="items-center gap-2 py-5 px-4" style={{ position: "relative" }}>
        <BifangSprite agentId="assistant" mood={workspaceMood(p.state)} size={98} interactive onPet={(q) => petMsg.set(q)}/>
        <Copy bold size={21} class="text-[#162927]">OpenBitFun · 毕方</Copy>
        <View class="rounded-full px-3 py-1" style={{ backgroundColor: "rgba(255,255,255,0.85)" }}>
          <Copy size={12} class="text-[#2C4A46]">{petMsg()}</Copy>
        </View>
      </View>
    </View>

    {/* Illustrated Workstation Resource Card */}
    <View class="gap-3">
      <SectionTitle title="执行资源"/>
      <View class="rounded-3xl border border-border bg-card overflow-hidden"
        style={{ boxShadow: [{ x: 0, y: 8, blur: 22, color: "rgba(23, 23, 23, 0.07)" }] }}>
        <View style={{ position: "relative", height: 152 }}>
          <Image src={ART.coverWorkstation} style={{ width: "100%", height: 152, objectFit: "cover" }}/>
          <View style={{
            position: "absolute", top: 12, left: 12,
            borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6,
            backgroundColor: p.state.runtime.connected ? "rgba(22, 41, 39, 0.82)" : "rgba(130, 88, 23, 0.90)"
          }}>
            <Copy size={11} bold class="text-white">
              {p.state.runtime.connected ? "● 设计工作站 · 已连接" : "○ 设计工作站 · 已离线"}
            </Copy>
          </View>
          <View style={{ position: "absolute", right: 10, bottom: -6 }}>
            <BifangSprite agentId="code" mood={p.state.runtime.connected ? "running" : "sleeping"} size={64} interactive/>
          </View>
        </View>
        <View class="p-4 gap-2.5">
          <Copy bold size={16}>{p.state.runtime.connectedLabel}</Copy>
          <Copy muted size={13}>用于访问工作站文件、代码仓和本地工具，每次访问前都会请求精确授权。</Copy>
          <View role="switch" focusable accessibilityState={{ checked: p.state.runtime.connected }}
            onPress={() => { hapticSelection(); dispatch({ type: "set_connected_online", online: !p.state.runtime.connected, now: Date.now() }); }}
            class={`min-h-11 items-center justify-center rounded-2xl px-3 active:opacity-75 ${p.state.runtime.connected ? "bg-secondary" : "bg-obf-warning"}`}>
            <Copy size={13} bold class={p.state.runtime.connected ? "" : "text-obf-warning-ink"}>
              {p.state.runtime.connected ? "模拟断开工作站" : "模拟重新连接工作站"}
            </Copy>
          </View>
          <Copy muted size={11}>此处为本地演示开关，用于验证 Connected Run 中断与重试，不会实际连接设备。</Copy>
        </View>
      </View>

      <View class="rounded-3xl border border-border bg-card p-4 flex-row items-center gap-3">
        <BifangAvatar id="assistant" size={44} state={p.state} mood="idle" showOrb/>
        <View class="flex-1 gap-0.5">
          <Copy bold>此手机 · 前台独立执行</Copy>
          <Copy muted size={12}>无需配对桌面即可对话、确认提案并执行轻量任务</Copy>
        </View>
        <View class="rounded-full bg-accent px-2.5 py-1"><Copy size={11} bold class="text-accent-foreground">可用</Copy></View>
      </View>
    </View>

    {/* Plush Bifang Family Gallery */}
    <View class="gap-2.5">
      <SectionTitle title="毕方毛绒家族" action="查看全部" onAction={() => navigation.push({ name: "agents" })}/>
      <View class="flex-row flex-wrap gap-3">
        {p.state.agents.map(agent =>
          <View role="button" focusable onPress={() => navigation.push({ name: "agent", id: agent.id })}
            class="rounded-3xl border border-border bg-card p-3.5 items-center gap-2 active:opacity-80"
            style={{ width: "48%", boxShadow: [{ x: 0, y: 4, blur: 14, color: "rgba(23, 23, 23, 0.05)" }] }}>
            <BifangAvatar id={agent.id} size={64} state={p.state} mood={agent.isPrimary ? "done" : "idle"} showOrb/>
            <Copy bold size={14}>{agent.name}</Copy>
            <Copy size={11} muted>{agent.role}</Copy>
          </View>)}
      </View>
    </View>

    <View class="gap-2 pt-1">
      <Action title="重置演示数据" onPress={() => { hapticSelection(); resetDemo(); }}/>
      <Copy muted size={12}>跨平台架构：NSH 0.8.1 原生 iOS / Android，以及 HarmonyOS（nsh-platform-harmonyos）。</Copy>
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
    <PageHeader
      title={tab()}
      large
      action={<View role="button" focusable onPress={() => navigation.push({ name: "agents" })}
        class="h-10 items-center justify-center rounded-full bg-secondary px-3.5 active:opacity-75">
        <Copy size={13} bold class="text-obf-link">＋ 发起对话</Copy>
      </View>}
    />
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
