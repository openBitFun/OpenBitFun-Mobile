import { Image, keyboardFrame, Scroll, signal, View } from "nsh";
import { Input } from "nsh/base";
import { isAvailable, TabBar } from "nsh/mobile";
import {
  activeTab, appState, bifangColor, bifangFinish, dispatch, focusedTaskId,
  hapticSelection, hopBifangToTask, hopPulse, resetDemo,
  setBifangColor, setBifangFinish, wardrobeBounce, type Tab
} from "../store";
import { navigation, openConversation } from "../navigation";
import { attentionCount, unreadTotal } from "../domain/model";
import { ART, BIFANG_COLORS, moodFromTaskStatus, orbColorForMood, type BifangMood } from "../assets";
import { BifangAvatar, BifangSprite } from "../components/BifangCompanion";
import { ConversationRow } from "../components/ConversationRow";
import { Action, Copy, PageHeader, SectionTitle } from "../components/Primitives";
import type { State, Task, TaskProposal } from "../domain/types";

const TABS: readonly Tab[] = ["毕方", "消息", "我的"];

type FocusCard =
  | { kind: "task"; id: string; task: Task; mood: BifangMood; statusLine: string; title: string; cta: string; speech: string }
  | { kind: "proposal"; id: string; proposal: TaskProposal; mood: BifangMood; statusLine: string; title: string; cta: string; speech: string };

function greetingByHour(): string {
  const hour = new Date().getHours();
  if (hour < 11) return "早安";
  if (hour < 14) return "午安";
  if (hour < 18) return "下午好";
  return "晚上好";
}

function workspaceMood(state: State): BifangMood {
  if (state.tasks.some(t => t.status === "needs_input")) return "awaiting";
  if (state.tasks.some(t => t.status === "running")) return "running";
  if (state.tasks.some(t => t.status === "completed")) return "done";
  return "idle";
}

function LightFocusCard(p: {
  state: State;
  card: FocusCard;
  focused: boolean;
  onFocus: () => void;
  onOpen: () => void;
  onPet: (quip: string) => void;
}) {
  const orb = orbColorForMood(p.card.mood);
  const isUrgent = p.card.mood === "awaiting";

  return <View style={{ position: "relative", paddingTop: p.focused ? 54 : 0, overflow: "visible" }}>
    {/* The ONE living Bifang perched right on top of the focused card's rim */}
    {p.focused ? <View style={{
      position: "absolute",
      top: -6,
      right: 22,
      zIndex: 10
    }}>
      <BifangSprite
        agentId="bifang"
        state={p.state}
        mood={p.card.mood}
        size={72}
        hopTrigger={hopPulse() + wardrobeBounce()}
        interactive
        onPet={p.onPet}
      />
    </View> : null}

    <View
      role="button"
      focusable
      onPress={() => {
        if (!p.focused) {
          p.onFocus();
        } else {
          p.onOpen();
        }
      }}
      class="rounded-3xl bg-card px-5 py-4 active:opacity-85"
      style={{
        borderWidth: p.focused ? 1.5 : 1,
        borderColor: p.focused ? orb : "rgba(128, 128, 120, 0.16)",
        boxShadow: p.focused
          ? [{ x: 0, y: 12, blur: 28, color: "rgba(46, 140, 134, 0.12)" }]
          : [{ x: 0, y: 3, blur: 12, color: "rgba(23, 23, 23, 0.04)" }]
      }}>
      <View class="flex-row items-center gap-3">
        <View class="min-w-0 flex-1 gap-1.5">
          <View class="flex-row items-center gap-1.5">
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: orb }}/>
            <Copy size={12} muted>{p.card.statusLine}</Copy>
          </View>
          <Copy bold size={16}>{p.card.title}</Copy>
        </View>
        <View
          role="button"
          focusable
          onPress={p.onOpen}
          class={`min-h-9 items-center justify-center rounded-full px-3.5 py-1.5 active:opacity-75 ${isUrgent ? "bg-primary" : "bg-secondary"}`}>
          <Copy size={12} bold class={isUrgent ? "text-primary-foreground" : "text-foreground"}>{p.card.cta}</Copy>
        </View>
      </View>
    </View>
  </View>;
}

function BifangHome(p: { state: State; onOpenWardrobe: () => void }) {
  const quickText = signal("");
  const petQuip = signal<string | null>(null);
  const showCompleted = signal(false);

  const cards = (): FocusCard[] => {
    const list: FocusCard[] = [];
    for (const task of p.state.tasks) {
      if (task.status === "cancelled") continue;
      if (task.status === "completed" && !showCompleted()) continue;
      const target = task.effectiveTarget === "mobile" ? "此手机" : "设计工作站";
      const statusText = task.status === "needs_input"
        ? `待你确认 · ${target}`
        : task.status === "waiting_resource"
          ? `工作站离线 · ${target}`
          : task.status === "paused"
            ? `已暂停 · ${target}`
            : task.status === "completed"
              ? "已完成 · 可阅读交付稿"
              : `进行中 · ${target}`;
      const speech = task.status === "needs_input"
        ? "工作站文件读取等你点一下确认"
        : task.status === "waiting_resource"
          ? "工作站离线了，重连就能继续"
          : task.status === "completed"
            ? "交付稿已经整理好，随时可以看看"
            : "正在专心帮你推进这件事";
      const cta = task.status === "needs_input" ? "去确认" : task.status === "completed" ? "阅读" : "查看";
      list.push({
        kind: "task",
        id: task.id,
        task,
        mood: moodFromTaskStatus(task.status),
        statusLine: statusText,
        title: task.title,
        cta,
        speech
      });
    }
    for (const proposal of p.state.proposals) {
      if (proposal.status !== "pending") continue;
      list.push({
        kind: "proposal",
        id: proposal.id,
        proposal,
        mood: "idle",
        statusLine: "新提案 · 等你拍板",
        title: proposal.title,
        cta: "看看",
        speech: "我帮你拟了个新提案，点开就能一键开始"
      });
    }
    return list;
  };

  const completedCount = () => p.state.tasks.filter(t => t.status === "completed").length;
  const latestArtifact = () => p.state.artifacts[p.state.artifacts.length - 1];
  const currentFocusId = () => {
    const list = cards();
    if (!list.length) return undefined;
    return list.some(c => c.id === focusedTaskId()) ? focusedTaskId() : list[0].id;
  };
  const focusedCard = () => cards().find(c => c.id === currentFocusId());
  const coatMeta = () => BIFANG_COLORS.find(c => c.key === bifangColor()) ?? BIFANG_COLORS[0];

  const topSentence = () => petQuip() ?? focusedCard()?.speech ?? "今天很安静，有想法随时告诉我";
  const topOrb = () => orbColorForMood(focusedCard()?.mood ?? "idle");

  function handleFocus(id: string) {
    petQuip.set(null);
    hopBifangToTask(id);
  }

  function handleOpen(card: FocusCard) {
    hopBifangToTask(card.id);
    if (card.kind === "task") {
      navigation.push({ name: "task", id: card.task.id });
    } else {
      openConversation(card.proposal.conversationId);
    }
  }

  function quickSend() {
    const text = quickText().trim();
    if (!text) return;
    const now = Date.now();
    dispatch({ type: "send_message", conversationId: "primary", authorId: "user", text, now });
    dispatch({
      type: "send_message", conversationId: "primary", authorId: "bifang",
      text: "收到！我记下了，如果想让我正式立项推进，点下方「整理成任务提案」就好。",
      now: now + 1
    });
    quickText.set("");
    openConversation("primary");
  }

  return <View class="flex-1 bg-background" style={{ paddingBottom: keyboardFrame().height }}>
    <Scroll class="flex-1" keyboardDismissMode="interactive" contentClass={isAvailable ? "pb-32" : "pb-24"}>
      {/* Seamless, borderless dawn atmosphere header with feathered bottom fade */}
      <View style={{ position: "relative" }} class="pt-[env(safe-area-inset-top)]">
        <Image src={ART.heroCanvas} style={{
          position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
          width: "100%", height: "100%", objectFit: "cover", opacity: 0.45,
          maskImage: "linear-gradient(to bottom, black 0%, black 48%, transparent 100%)"
        }}/>
        <View class="px-5 pt-4 pb-8 gap-2.5" style={{ position: "relative" }}>
          <View class="flex-row items-center justify-between">
            <Copy bold size={28}>{greetingByHour()}</Copy>
            <View role="button" focusable onPress={p.onOpenWardrobe}
              class="flex-row items-center gap-2 rounded-full bg-card border border-border px-3 py-1.5 active:opacity-75"
              style={{ boxShadow: [{ x: 0, y: 2, blur: 8, color: "rgba(23, 23, 23, 0.06)" }] }}>
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: coatMeta().hex }}/>
              <Copy size={12} bold>{coatMeta().name}</Copy>
            </View>
          </View>
          <View class="flex-row items-center gap-2">
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: topOrb() }}/>
            <Copy size={15} muted class="flex-1">{topSentence()}</Copy>
          </View>
        </View>
      </View>

      {/* Main airy card stream — ONLY ONE living Bifang on the entire screen */}
      <View class="px-5 pt-2 gap-3.5">
        {cards().length > 0 ? cards().map(card =>
          <LightFocusCard
            state={p.state}
            card={card}
            focused={currentFocusId() === card.id}
            onFocus={() => handleFocus(card.id)}
            onOpen={() => handleOpen(card)}
            onPet={(q) => petQuip.set(q)}
          />) : <View class="items-center py-10 gap-3">
          <BifangSprite agentId="bifang" state={p.state} mood="idle" size={124} interactive onPet={(q) => petQuip.set(q)}/>
          <Copy bold size={17}>所有事情都处理完啦</Copy>
          <Copy muted size={13}>点下方输入框，随时跟我聊点新的</Copy>
        </View>}

        {/* Progressive disclosure: completed items & latest artifact tucked quietly below */}
        {completedCount() > 0 ? <View role="button" focusable onPress={() => { hapticSelection(); showCompleted.set(!showCompleted()); }}
          class="self-center rounded-full px-4 py-2 active:opacity-70">
          <Copy size={12} muted>{showCompleted() ? "收起已完成" : `还有 ${completedCount()} 项已完成 ›`}</Copy>
        </View> : null}

        {latestArtifact() ? <View role="button" focusable onPress={() => navigation.push({ name: "artifact", id: latestArtifact()!.id })}
          class="mt-2 rounded-3xl border border-border bg-card overflow-hidden active:opacity-85"
          style={{ boxShadow: [{ x: 0, y: 6, blur: 18, color: "rgba(23, 23, 23, 0.06)" }] }}>
          <Image src={ART.coverBrief} style={{ width: "100%", height: 112, objectFit: "cover" }}/>
          <View class="px-4 py-3 flex-row items-center justify-between">
            <View class="gap-0.5 flex-1">
              <Copy size={11} bold class="text-[#2E8C86]">最新交付</Copy>
              <Copy bold size={15}>{latestArtifact()!.title}</Copy>
            </View>
            <Copy size={16} muted>›</Copy>
          </View>
        </View> : null}
      </View>
    </Scroll>

    {/* Calm floating Muse-style quick-say composer */}
    <View class="px-5 pt-2" style={{ paddingBottom: isAvailable ? 14 : 10 }}>
      <View class="flex-row items-center gap-2 rounded-full bg-card border border-border pl-4 pr-1.5 py-1.5"
        style={{ boxShadow: [{ x: 0, y: 8, blur: 24, color: "rgba(23, 23, 23, 0.09)" }] }}>
        <View class="min-w-0 flex-1">
          <Input
            value={quickText()}
            onChange={({ value }) => quickText.set(value)}
            onSubmit={quickSend}
            placeholder="跟毕方说句话…"
            class="min-h-10 text-foreground"
          />
        </View>
        <View role="button" focusable onPress={() => quickText().trim() ? quickSend() : openConversation("primary")}
          class="h-10 w-10 items-center justify-center rounded-full bg-primary active:opacity-80">
          <Copy bold class="text-primary-foreground">{quickText().trim() ? "↑" : "›"}</Copy>
        </View>
      </View>
    </View>
  </View>;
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
      <SectionTitle title="专题会话" action="＋ 新建专题" onAction={() => navigation.push({ name: "new_topic" })}/>
      <View class="rounded-3xl border border-border bg-card overflow-hidden"
        style={{ boxShadow: [{ x: 0, y: 4, blur: 14, color: "rgba(23, 23, 23, 0.05)" }] }}>
        {topics().map((item, idx) =>
          <ConversationRow state={p.state} id={item.id} last={idx === topics().length - 1} onPress={() => openConversation(item.id)}/>)}
        {!topics().length ? <View class="p-4"><Copy muted size={13}>没有匹配的专题会话。</Copy></View> : null}
      </View>
    </View>

    {/* Real People + External / Scoped Agents */}
    <View class="gap-2">
      <SectionTitle title="协作群聊与联系人" action="＋ 拉群" onAction={() => navigation.push({ name: "new_group" })}/>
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
  const petMsg = signal("挑一个喜欢的配色和质感，全 App 同步换装");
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
            <Copy size={11} bold class="text-[#1D4E4A]">毕方装扮工坊</Copy>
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
    {tab() !== "毕方" ? <PageHeader
      title={tab()}
      large
      action={tab() === "消息"
        ? <View role="button" focusable onPress={() => navigation.push({ name: "agents" })}
            class="h-10 items-center justify-center rounded-full bg-secondary px-3.5 active:opacity-75">
            <Copy size={13} bold class="text-obf-link">联系人</Copy>
          </View>
        : undefined}
    /> : null}
    <View class="flex-1">
      {tab() === "毕方" ? <BifangHome state={state()} onOpenWardrobe={() => switchTab("我的")}/> : null}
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
