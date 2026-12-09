import { Image, Scroll, signal, View } from "nsh";
import { Input } from "nsh/base";
import { isAvailable, TabBar } from "nsh/mobile";
import {
  activeTab, appState, bifangColor, bifangFinish, dispatch, focusedTaskId,
  hapticSelection, hopBifangToNextTask, hopBifangToTask, hopPulse, resetDemo,
  setBifangColor, setBifangFinish, wardrobeBounce, type Tab
} from "../store";
import { navigation, openConversation } from "../navigation";
import { attentionCount, unreadTotal } from "../domain/model";
import { ART, BIFANG_COLORS, type BifangMood } from "../assets";
import { BifangAvatar, BifangSprite } from "../components/BifangCompanion";
import { ConversationRow } from "../components/ConversationRow";
import { Action, Copy, PageHeader, SectionTitle } from "../components/Primitives";
import { TaskCard } from "../components/TaskCard";
import type { State } from "../domain/types";

const TABS: readonly Tab[] = ["毕方", "消息", "我的"];

function workspaceMood(state: State): BifangMood {
  if (state.tasks.some(t => t.status === "needs_input")) return "awaiting";
  if (state.tasks.some(t => t.status === "running")) return "running";
  if (state.tasks.some(t => t.status === "completed")) return "done";
  return "idle";
}

function BifangHome(p: { state: State; onOpenWardrobe: () => void; onOpenMessages: () => void }) {
  const quickText = signal("");
  const petQuip = signal<string | null>(null);
  const filter = signal<"全部" | "待确认" | "进行中" | "已完成">("全部");

  const pendingProposals = () => p.state.proposals.filter(item => item.status === "pending").length;
  const pendingApprovals = () => p.state.tasks.filter(t => t.status === "needs_input").length;
  const latestArtifact = () => p.state.artifacts[p.state.artifacts.length - 1];

  const entries = () => [...p.state.tasks].filter(task => {
    if (filter() === "待确认") return ["needs_input", "waiting_resource"].includes(task.status);
    if (filter() === "进行中") return ["queued", "running", "paused"].includes(task.status);
    if (filter() === "已完成") return task.status === "completed";
    return true;
  }).sort((a, b) => b.updatedAt - a.updatedAt);

  const currentFocus = () => {
    const list = entries();
    if (!list.length) return undefined;
    return list.some(t => t.id === focusedTaskId()) ? focusedTaskId() : list[0].id;
  };

  const heroHeadline = () => {
    if (pendingApprovals() > 0 && pendingProposals() > 0) {
      return `${pendingApprovals()} 项待确认 · ${pendingProposals()} 个新提案`;
    }
    if (pendingApprovals() > 0) return `有 ${pendingApprovals()} 件事等你点确认`;
    if (pendingProposals() > 0) return `毕方整理了 ${pendingProposals()} 个新提案`;
    if (p.state.tasks.some(t => t.status === "running")) return "毕方正在专心推进你的事";
    return "一切就绪，随时告诉我下一步";
  };

  const heroBubble = () => petQuip() ?? (
    pendingApprovals() > 0
      ? "点我揉揉毛，或点下方让我跳去巡检任务～"
      : "有想法直接说，我会一直帮你记着并推进"
  );

  function quickSend() {
    const text = quickText().trim();
    if (!text) return;
    const now = Date.now();
    dispatch({ type: "send_message", conversationId: "primary", authorId: "user", text, now });
    dispatch({
      type: "send_message", conversationId: "primary", authorId: "bifang",
      text: "收到！我已经在主对话记下了，需要我整理成任务提案时告诉我一声就好。",
      now: now + 1
    });
    quickText.set("");
    openConversation("primary");
  }

  return <Scroll class="flex-1" keyboardDismissMode="interactive" contentClass={`gap-5 px-4 pt-2 ${isAvailable ? "pb-28" : "pb-8"}`}>
    {/* Living Bifang Hero Stage (Muse-style personal companion canvas) */}
    <View class="rounded-3xl border border-border overflow-hidden"
      style={{
        position: "relative",
        boxShadow: [{ x: 0, y: 12, blur: 28, color: "rgba(46, 140, 134, 0.14)" }]
      }}>
      <Image src={ART.heroCanvas} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, width: "100%", height: "100%", objectFit: "cover" }}/>
      <View style={{
        position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
        backgroundImage: "linear-gradient(155deg, rgba(255,255,255,0.44) 0%, rgba(234,243,238,0.72) 100%)"
      }}/>
      <View class="p-4 gap-3.5" style={{ position: "relative" }}>
        <View class="flex-row items-center gap-3">
          <View class="min-w-0 flex-1 gap-1.5">
            <View class="self-start flex-row items-center gap-1.5 rounded-full px-2.5 py-1"
              style={{ backgroundColor: "rgba(255, 255, 255, 0.84)" }}>
              <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: "#2E8C86" }}/>
              <Copy size={11} bold class="text-[#1D4E4A]">你的专属毕方</Copy>
            </View>
            <Copy bold size={20} class="text-[#162927]">{heroHeadline()}</Copy>
            <View class="self-start rounded-2xl px-3 py-1.5" style={{ backgroundColor: "rgba(255, 255, 255, 0.88)" }}>
              <Copy size={12} class="text-[#2C4A46]">{heroBubble()}</Copy>
            </View>
          </View>
          <BifangSprite
            agentId="bifang"
            state={p.state}
            mood={workspaceMood(p.state)}
            size={102}
            hopTrigger={hopPulse() + wardrobeBounce()}
            interactive
            onPet={(quip) => petQuip.set(quip)}
          />
        </View>

        {/* Direct Muse-style quick chat bar right on the companion stage */}
        <View class="flex-row items-center gap-2 rounded-2xl bg-card border border-border p-1.5">
          <View class="min-w-0 flex-1">
            <Input
              value={quickText()}
              onChange={({ value }) => quickText.set(value)}
              onSubmit={quickSend}
              placeholder="跟毕方说句话，随时交代新想法…"
              class="min-h-10 px-2.5 text-foreground"
            />
          </View>
          <View role="button" focusable disabled={!quickText().trim()} onPress={quickSend}
            class="h-10 w-10 items-center justify-center rounded-xl bg-primary disabled:opacity-35 active:opacity-80">
            <Copy bold class="text-primary-foreground">↑</Copy>
          </View>
        </View>

        <View class="flex-row gap-2">
          <View role="button" focusable onPress={() => openConversation("primary")}
            class="flex-1 min-h-9 items-center justify-center rounded-2xl px-3 py-2 active:opacity-80"
            style={{ backgroundColor: "#162927" }}>
            <Copy size={12} bold class="text-white">进入主对话</Copy>
          </View>
          <View role="button" focusable onPress={() => hopBifangToNextTask()}
            class="flex-1 min-h-9 items-center justify-center rounded-2xl px-3 py-2 active:opacity-80"
            style={{ backgroundColor: "rgba(255, 255, 255, 0.86)" }}>
            <Copy size={12} bold class="text-[#162927]">跳去巡检</Copy>
          </View>
          <View role="button" focusable onPress={p.onOpenWardrobe}
            class="min-h-9 items-center justify-center rounded-2xl px-3 py-2 active:opacity-80"
            style={{ backgroundColor: "rgba(255, 255, 255, 0.86)" }}>
            <Copy size={12} bold class="text-[#162927]">换装</Copy>
          </View>
        </View>
      </View>
    </View>

    {/* Interactive Task-Hopping Stage */}
    <View class="gap-3">
      <SectionTitle title="毕方巡检台" subtitle="你的毕方会在不同任务间跳跃汇报状态" action="看消息" onAction={p.onOpenMessages}/>
      <View class="flex-row flex-wrap gap-2">
        {(["全部", "待确认", "进行中", "已完成"] as const).map(item =>
          <View role="button" focusable onPress={() => { hapticSelection(); filter.set(item); }}
            class={`rounded-full px-3.5 py-1.5 ${filter() === item ? "bg-primary" : "bg-secondary"}`}>
            <Copy size={12} bold={filter() === item} class={filter() === item ? "text-primary-foreground" : ""}>{item}</Copy>
          </View>)}
      </View>
      {entries().map(task =>
        <TaskCard
          state={p.state}
          task={task}
          perched={currentFocus() === task.id}
          onSummonBifang={() => hopBifangToTask(task.id)}
          onPress={() => { hopBifangToTask(task.id); navigation.push({ name: "task", id: task.id }); }}
        />)}
      {!entries().length ? <View class="rounded-3xl border border-border bg-card p-5 items-center gap-2">
        <BifangSprite agentId="bifang" state={p.state} mood="done" size={62} interactive/>
        <Copy muted size={13}>这里暂时没有{filter()}的任务。</Copy>
      </View> : null}
    </View>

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
            <Copy size={11} bold class="text-[#2E8C86]">{latestArtifact() ? "最新交付文稿" : "正在整理中 · 毕方"}</Copy>
            <Copy bold size={16}>{latestArtifact()?.title ?? "独立手机端评审简报"}</Copy>
            <Copy size={12} muted>点击查看完整内容、执行记录与来源会话</Copy>
          </View>
          <Copy size={18} class="text-obf-link">›</Copy>
        </View>
      </View>
    </View>
  </Scroll>;
}

function MessagesInbox(p: { state: State }) {
  const query = signal("");
  const q = () => query().trim();
  const pendingPrimaryProposals = () => p.state.proposals.filter(
    item => item.conversationId === "primary" && item.status === "pending"
  ).length;

  const filterConv = (kindList: string[]) => p.state.conversations.filter(item => {
    if (!kindList.includes(item.kind)) return false;
    if (!q()) return true;
    const last = p.state.messages.filter(m => m.conversationId === item.id).slice(-1)[0];
    return item.title.includes(q()) || (last?.text ?? "").includes(q());
  });

  const topics = () => filterConv(["topic"]);
  const social = () => filterConv(["group", "direct"]);

  return <Scroll class="flex-1" keyboardDismissMode="interactive" contentClass={`gap-4 px-4 pt-2 ${isAvailable ? "pb-28" : "pb-8"}`}>
    <Input value={query()} onChange={({ value }) => query.set(value)} placeholder="搜索消息、专题或联系人…" class="min-h-11 rounded-2xl bg-secondary px-4 text-foreground"/>

    {/* Pinned 1-on-1 with YOUR Bifang */}
    <View role="button" focusable onPress={() => openConversation("primary")}
      class="rounded-3xl border border-border bg-accent p-4 gap-2.5 active:opacity-85"
      style={{ boxShadow: [{ x: 0, y: 6, blur: 18, color: "rgba(46, 140, 134, 0.10)" }] }}>
      <View class="flex-row items-center gap-3">
        <BifangAvatar id="bifang" size={54} state={p.state} mood={workspaceMood(p.state)} showOrb/>
        <View class="min-w-0 flex-1 gap-0.5">
          <View class="flex-row items-center gap-2">
            <Copy bold size={17} class="text-accent-foreground">毕方</Copy>
            <View class="rounded-full bg-background px-2 py-0.5"><Copy size={10} bold>置顶</Copy></View>
          </View>
          <Copy size={13} class="text-accent-foreground">你的专属伙伴 · 永不关闭的主对话</Copy>
        </View>
        {pendingPrimaryProposals() > 0 ? <View class="rounded-full bg-background px-2.5 py-1">
          <Copy size={11} bold>{pendingPrimaryProposals()} 条提案</Copy>
        </View> : null}
        <Copy size={18} class="text-accent-foreground">›</Copy>
      </View>
    </View>

    {/* Focused Topic Threads with Bifang */}
    <View class="gap-2">
      <SectionTitle title="专题会话" subtitle="按事情分线程，还是同一只毕方陪你聊" action="＋ 新建专题" onAction={() => navigation.push({ name: "new_topic" })}/>
      <View class="rounded-3xl border border-border bg-card overflow-hidden"
        style={{ boxShadow: [{ x: 0, y: 4, blur: 14, color: "rgba(23, 23, 23, 0.05)" }] }}>
        {topics().map((item, idx) =>
          <ConversationRow state={p.state} id={item.id} last={idx === topics().length - 1} onPress={() => openConversation(item.id)}/>)}
        {!topics().length ? <View class="p-4"><Copy muted size={13}>没有匹配的专题会话。</Copy></View> : null}
      </View>
    </View>

    {/* Real People + External / Scoped Agents */}
    <View class="gap-2">
      <SectionTitle title="协作群聊与联系人" subtitle="真实同事、他们的毕方，以及独立权限的值守 Agent" action="＋ 拉群" onAction={() => navigation.push({ name: "new_group" })}/>
      <View class="rounded-3xl border border-border bg-card overflow-hidden"
        style={{ boxShadow: [{ x: 0, y: 4, blur: 14, color: "rgba(23, 23, 23, 0.05)" }] }}>
        {social().map((item, idx) =>
          <ConversationRow state={p.state} id={item.id} last={idx === social().length - 1} onPress={() => openConversation(item.id)}/>)}
        {!social().length ? <View class="p-4"><Copy muted size={13}>没有匹配的群聊或联系人。</Copy></View> : null}
      </View>
    </View>
  </Scroll>;
}

const PREVIEW_MOODS: readonly { key: BifangMood; label: string }[] = [
  { key: "idle", label: "待命" },
  { key: "running", label: "执行中" },
  { key: "awaiting", label: "待确认" },
  { key: "done", label: "完成" },
  { key: "sleeping", label: "休眠" }
];

function MeWardrobe(p: { state: State }) {
  const previewMood = signal<BifangMood>("idle");
  const petMsg = signal("挑一个你喜欢的配色和质感，全 App 会立刻同步换装！");
  const selectedMeta = () => BIFANG_COLORS.find(c => c.key === bifangColor()) ?? BIFANG_COLORS[0];

  return <Scroll class="flex-1" contentClass={`gap-5 px-4 pt-2 ${isAvailable ? "pb-28" : "pb-8"}`}>
    {/* Interactive PR #4041 Bifang Wardrobe Studio */}
    <View class="rounded-3xl border border-border bg-card overflow-hidden"
      style={{ boxShadow: [{ x: 0, y: 10, blur: 24, color: "rgba(46, 140, 134, 0.12)" }] }}>
      <View style={{ position: "relative" }}>
        <Image src={ART.heroCanvas} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, width: "100%", height: "100%", objectFit: "cover" }}/>
        <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(255,255,255,0.54)" }}/>
        <View class="items-center gap-2 py-5 px-4" style={{ position: "relative" }}>
          <View class="self-start rounded-full px-2.5 py-1" style={{ backgroundColor: "rgba(255,255,255,0.85)" }}>
            <Copy size={11} bold class="text-[#1D4E4A]">毕方装扮工坊 · PR #4041</Copy>
          </View>
          <BifangSprite
            agentId="bifang"
            state={p.state}
            mood={previewMood()}
            size={126}
            hopTrigger={wardrobeBounce()}
            interactive
            onPet={(q) => petMsg.set(q)}
          />
          <Copy bold size={20} class="text-[#162927]">
            {selectedMeta().name} · {bifangFinish() === "plush" ? "3D 毛绒" : "3D 光滑"}
          </Copy>
          <Copy size={12} class="text-[#2C4A46]">{petMsg()}</Copy>
        </View>
      </View>

      <View class="p-4 gap-4">
        {/* Finish Toggle */}
        <View class="gap-1.5">
          <Copy size={12} bold muted>材质质感</Copy>
          <View class="flex-row gap-2">
            {(["plush", "smooth"] as const).map(item =>
              <View role="radio" focusable accessibilityState={{ checked: bifangFinish() === item }}
                onPress={() => setBifangFinish(item)}
                class={`flex-1 min-h-10 items-center justify-center rounded-2xl px-3 py-2 ${bifangFinish() === item ? "bg-primary" : "bg-secondary"}`}>
                <Copy size={13} bold class={bifangFinish() === item ? "text-primary-foreground" : ""}>
                  {item === "plush" ? "3D 毛绒" : "3D 光滑"}
                </Copy>
              </View>)}
          </View>
        </View>

        {/* Official Color Swatches */}
        <View class="gap-2">
          <View class="flex-row items-center justify-between">
            <Copy size={12} bold muted>身体配色</Copy>
            <Copy size={11} muted>{selectedMeta().note}</Copy>
          </View>
          <View class="flex-row flex-wrap gap-2">
            {BIFANG_COLORS.map(opt => {
              const active = bifangColor() === opt.key;
              return <View role="radio" focusable accessibilityState={{ checked: active }}
                onPress={() => setBifangColor(opt.key)}
                class={`flex-row items-center gap-2 rounded-2xl px-3 py-2 ${active ? "bg-accent border border-primary" : "bg-secondary"}`}
                style={{ width: "31%" }}>
                <View style={{
                  width: 16, height: 16, borderRadius: 8, backgroundColor: opt.hex,
                  borderWidth: 1.5, borderColor: "rgba(255,255,255,0.8)"
                }}/>
                <Copy size={12} bold={active} class={active ? "text-accent-foreground" : ""}>{opt.name}</Copy>
              </View>;
            })}
          </View>
        </View>

        {/* Antenna Orb / Expression Preview */}
        <View class="gap-1.5">
          <Copy size={12} bold muted>状态天线球预览</Copy>
          <View class="flex-row flex-wrap gap-1.5">
            {PREVIEW_MOODS.map(m =>
              <View role="button" focusable onPress={() => { hapticSelection(); previewMood.set(m.key); }}
                class={`rounded-full px-3 py-1.5 ${previewMood() === m.key ? "bg-primary" : "bg-secondary"}`}>
                <Copy size={11} bold={previewMood() === m.key} class={previewMood() === m.key ? "text-primary-foreground" : ""}>{m.label}</Copy>
              </View>)}
          </View>
        </View>
      </View>
    </View>

    {/* Illustrated Workstation Resource Card */}
    <View class="gap-3">
      <SectionTitle title="我的执行设备"/>
      <View class="rounded-3xl border border-border bg-card overflow-hidden"
        style={{ boxShadow: [{ x: 0, y: 8, blur: 22, color: "rgba(23, 23, 23, 0.07)" }] }}>
        <View style={{ position: "relative", height: 152 }}>
          <Image src={ART.coverWorkstation} style={{ width: "100%", height: 152, objectFit: "cover" }}/>
          <View style={{
            position: "absolute", top: 12, left: 12,
            borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6,
            backgroundColor: p.state.runtime.connected ? "rgba(22, 41, 39, 0.84)" : "rgba(130, 88, 23, 0.90)"
          }}>
            <Copy size={11} bold class="text-white">
              {p.state.runtime.connected ? "● 设计工作站 · 已连接" : "○ 设计工作站 · 已离线"}
            </Copy>
          </View>
          <View style={{ position: "absolute", right: 10, bottom: -6 }}>
            <BifangSprite agentId="repo-guard" state={p.state} mood={p.state.runtime.connected ? "running" : "sleeping"} size={64} interactive/>
          </View>
        </View>
        <View class="p-4 gap-2.5">
          <Copy bold size={16}>{p.state.runtime.connectedLabel}</Copy>
          <Copy muted size={13}>当你的毕方需要读取电脑文件、代码仓或本地工具时使用，每次访问前请求精确授权。</Copy>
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
        <BifangAvatar id="bifang" size={44} state={p.state} mood="idle" showOrb/>
        <View class="flex-1 gap-0.5">
          <Copy bold>此手机 · 独立前台执行</Copy>
          <Copy muted size={12}>不连电脑也能直接与毕方对话、确认提案和整理简报</Copy>
        </View>
        <View class="rounded-full bg-accent px-2.5 py-1"><Copy size={11} bold class="text-accent-foreground">可用</Copy></View>
      </View>
    </View>

    <View class="gap-2 pt-1">
      <Action title="重置演示数据" onPress={() => { hapticSelection(); resetDemo(); }}/>
      <Copy muted size={12}>跨平台目标：NSH 0.8.1 原生 iOS / Android，以及 HarmonyOS（nsh-platform-harmonyos）。</Copy>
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
      action={tab() === "消息"
        ? <View role="button" focusable onPress={() => navigation.push({ name: "agents" })}
            class="h-10 items-center justify-center rounded-full bg-secondary px-3.5 active:opacity-75">
            <Copy size={13} bold class="text-obf-link">联系人</Copy>
          </View>
        : tab() === "毕方"
          ? <View role="button" focusable onPress={() => navigation.push({ name: "new_topic" })}
              class="h-10 items-center justify-center rounded-full bg-secondary px-3.5 active:opacity-75">
              <Copy size={13} bold class="text-obf-link">＋ 新专题</Copy>
            </View>
          : undefined}
    />
    <View class="flex-1">
      {tab() === "毕方" ? <BifangHome state={state()} onOpenWardrobe={() => switchTab("我的")} onOpenMessages={() => switchTab("消息")}/> : null}
      {tab() === "消息" ? <MessagesInbox state={state()}/> : null}
      {tab() === "我的" ? <MeWardrobe state={state()}/> : null}
    </View>
    {isAvailable ? <TabBar
      selectedIndex={selectedIndex()}
      items={[
        { title: "毕方", icon: "sparkles", badge: attention() > 0 ? String(attention()) : null },
        { title: "消息", icon: "message.fill", badge: unread() > 0 ? String(unread()) : null },
        { title: "我的", icon: "person.crop.circle", badge: null }
      ]}
      onChange={({ index }) => switchTab(TABS[index] ?? "毕方")}
    /> : <View role="tablist" class="flex-row border-t border-border bg-background px-2">
      {TABS.map(item =>
        <View role="tab" focusable accessibilityState={{ selected: tab() === item }} onPress={() => switchTab(item)}
          class="min-h-14 flex-1 items-center justify-center gap-1">
          <Copy size={16} bold={tab() === item}>{item === "毕方" ? "✦" : item === "消息" ? "◉" : "○"}</Copy>
          <Copy size={12} bold={tab() === item} muted={tab() !== item}>{item}</Copy>
        </View>)}
    </View>}
  </View>;
}
