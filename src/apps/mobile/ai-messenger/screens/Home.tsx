import { effect, Image, keyboardFrame, Scroll, signal, View } from "nsh";
import { Input } from "nsh/base";
import { isAvailable, TabBar } from "nsh/mobile";
import {
  activeConversationId, activeTab, appState, bifangColor, dispatch, focusedCardId,
  hapticSelection, hopBifangToCard, hopPulse, wardrobeBounce, type Tab
} from "../store";
import { navigation, openChat } from "../navigation";
import { attentionCount, deviceById, latestMessages, proposalById, taskById } from "../domain/model";
import { ART, BIFANG_COLORS, orbColorForMood, type BifangMood } from "../assets";
import { BifangSprite } from "../components/BifangCompanion";
import { Action, Card, Copy, SectionTitle } from "../components/Primitives";
import { ProposalCard } from "../components/ProposalCard";
import { focusedOutingDraft, OutingActions, OutingNow, startOuting } from "../components/Outing";
import { TaskCard } from "../components/TaskCard";
import type { RemoteSession, RemoteSessionStatus, State } from "../domain/types";

const TABS: readonly Tab[] = ["对话", "此刻"];

function greetingByHour(): string {
  const hour = new Date().getHours();
  if (hour < 11) return "早安";
  if (hour < 14) return "午安";
  if (hour < 18) return "下午好";
  return "晚上好";
}

function moodFromSession(status: RemoteSessionStatus): BifangMood {
  switch (status) {
    case "awaiting_approval": return "awaiting";
    case "running": return "running";
    case "completed": return "done";
    case "offline": return "sleeping";
    default: return "idle";
  }
}

function StudioBadgeButton(p: { onPress: () => void }) {
  const coat = () => BIFANG_COLORS.find(c => c.key === bifangColor()) ?? BIFANG_COLORS[0];
  return <View role="button" focusable onPress={p.onPress}
    class="flex-row items-center gap-2 rounded-full bg-card border border-border px-3 py-1.5 active:opacity-75"
    style={{ boxShadow: [{ x: 0, y: 2, blur: 8, color: "rgba(23, 23, 23, 0.06)" }] }}>
    <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: coat().hex }}/>
    <Copy size={12} bold>{coat().name}</Copy>
  </View>;
}

function ChatTab(p: { state: State }) {
  const drafts = signal<Record<string, string>>({});
  const petQuip = signal<string | null>(null);
  let scroll: import("nsh").ScrollRef | undefined;
  let follow = true;
  let lastThread = "";

  const conversation = () => p.state.conversations.find(c => c.id === activeConversationId()) ?? p.state.conversations[0];
  const direct = () => conversation().kind === "direct";
  const primary = () => conversation().kind === "primary";
  const messages = () => latestMessages(p.state, conversation().id);
  const editingPlan = () => primary() && p.state.outing?.phase === "draft" && focusedOutingDraft() === p.state.outing.id;
  const draftKey = () => editingPlan() ? "private-note-" + p.state.outing?.id : conversation().id;
  const draft = () => drafts()[draftKey()] ?? "";

  function latestMemoCandidate() {
    if (direct()) return undefined;
    const thread = messages();
    const last = thread[thread.length - 1];
    if (last?.authorId === "user" && last.kind === "text" && !last.outingId) return last;
    const note = thread[thread.length - 2];
    if (last?.authorId === "bifang" && note?.authorId === "user" && note.outingId === p.state.outing?.id &&
        p.state.outing?.notes.includes(note.text) && !["我想约上午", "我想约下午", "我想约晚上"].includes(note.text)) return note;
    return undefined;
  }

  function saveMemo() {
    const message = latestMemoCandidate();
    if (!message) return;
    dispatch({ type: "add_memory", id: "memo-" + message.id, scope: "备忘", text: message.text, source: conversation().title + " · 你选择保留的消息" });
  }

  const memoSaved = () => p.state.memories.some(m => m.id === "memo-" + latestMemoCandidate()?.id);

  function editDraft(value: string) {
    drafts.set({ ...drafts(), [draftKey()]: value });
  }

  effect(() => {
    if (lastThread !== conversation().id) {
      lastThread = conversation().id;
      follow = true;
    }
    if (conversation().unreadCount > 0) dispatch({ type: "mark_read", conversationId: conversation().id });
  });

  function send() {
    const text = draft().trim();
    if (!text) return;
    const now = Date.now();
    const id = conversation().id;
    follow = true;
    editDraft("");
    if (editingPlan()) {
      dispatch({ type: "outing_note", outingId: p.state.outing?.id, text, now });
      return;
    }
    if (primary() && (!p.state.outing || p.state.outing.phase === "closed") &&
        ["帮我约小林看展", "周末想和小林去看展", "想约小林看展"].includes(text)) {
      startOuting(text);
      return;
    }
    dispatch({ type: "send_message", conversationId: id, authorId: "user", text, now });
    if (direct()) return;
    if (["你好", "你好呀", "在吗", "在吗？", "嗨"].includes(text)) {
      dispatch({ type: "send_message", conversationId: id, authorId: "bifang", text: "在呢。最近有什么想一起琢磨的？", now: now + 1 });
      return;
    }
    // Unscripted text remains a message. The local prototype has no language model.
  }

  const subtitle = () => {
    if (direct()) return "你和小林 · 本机演示";
    if (petQuip()) return petQuip()!;
    if (!primary()) return "私密专题";
    return "私人对话 · 本机演示";
  };

  return <View class="flex-1 bg-background" style={{ paddingBottom: keyboardFrame().height }}>
    {/* Seamless dawn header with ONE living Bifang */}
    <View style={{ position: "relative" }} class="pt-[env(safe-area-inset-top)]">
      <Image src={ART.heroCanvas} style={{
        position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
        width: "100%", height: "100%", objectFit: "cover", opacity: 0.45,
        maskImage: "linear-gradient(to bottom, black 0%, black 52%, transparent 100%)"
      }}/>
      <View class="px-4 pt-2 pb-3 gap-2.5" style={{ position: "relative" }}>
        <View class="flex-row items-center justify-between gap-2">
          <View role="button" focusable onPress={() => navigation.push({ name: "topics" })}
            class="h-10 min-w-10 flex-row items-center justify-center gap-1.5 rounded-full bg-card border border-border px-3 active:opacity-75"
            style={{ boxShadow: [{ x: 0, y: 2, blur: 8, color: "rgba(23, 23, 23, 0.05)" }] }}>
            <Copy size={13} bold>会话</Copy>
            {conversation().kind === "topic" ? <Copy size={12} bold>{conversation().title.slice(0, 6)}</Copy> : null}
          </View>

          <View class="flex-row items-center gap-2">
            {direct() ? <View class="h-12 w-12 items-center justify-center rounded-full bg-accent">
              <Copy bold size={18} class="text-accent-foreground">林</Copy>
            </View> : <BifangSprite
              mood={p.state.outing?.phase === "closed" ? "done" : "idle"}
              size={48}
              hopTrigger={wardrobeBounce()}
              interactive
              onPet={(q) => { petQuip.set(q); setTimeout(() => petQuip.set(null), 2600); }}
            />}
            <View class="gap-0.5">
              <Copy bold size={16}>{direct() ? "小林" : "毕方"}</Copy>
              <Copy size={11} muted>{subtitle()}</Copy>
            </View>
          </View>

          {direct() ? <View role="button" focusable onPress={() => openChat()} class="min-h-11 justify-center px-2">
            <Copy size={13} class="text-obf-link">找毕方</Copy>
          </View> : <StudioBadgeButton onPress={() => navigation.push({ name: "studio" })}/>}
        </View>

      </View>
    </View>

    <Scroll class="flex-1" keyboardDismissMode="interactive" ref={node => { scroll = node; }}
      onScroll={e => { follow = e.contentSize.height - e.size.height - e.offset.y < 80; }}>
      <View class="gap-3.5 px-4 pt-2 pb-4" onLayout={e => {
        if (follow) scroll?.scrollTo({ y: e.bounds.size.height, animated: false });
      }}>
      {messages().map(message => {
        const mine = message.authorId === "user";
        const linkedTask = message.taskId ? taskById(p.state, message.taskId) : undefined;
        const linkedProposal = message.proposalId ? proposalById(p.state, message.proposalId) : undefined;

        if (message.kind === "system") {
          return <View class="items-center py-0.5">
            <View class="max-w-[92%] rounded-2xl bg-muted px-3.5 py-2 gap-1">
              <Copy size={12} muted>{message.text}</Copy>
              {linkedTask ? <View role="button" focusable onPress={() => navigation.push({ name: "task", id: linkedTask.id })} class="self-start">
                <Copy size={12} bold class="text-obf-link">进入任务「{linkedTask.title}」 ›</Copy>
              </View> : null}
            </View>
          </View>;
        }

        if (message.kind === "task" && linkedTask) {
          return <View class="items-start w-full">
            <View class="w-full max-w-[356px]">
              <TaskCard state={p.state} task={linkedTask} onPress={() => navigation.push({ name: "task", id: linkedTask.id })}/>
            </View>
          </View>;
        }

        return <View class={mine ? "items-end gap-2" : "items-start gap-2"}>
          <View class={`max-w-[86%] rounded-3xl px-4 py-3 ${mine ? "bg-accent" : "bg-card border border-border"}`}
            style={{ boxShadow: [{ x: 0, y: 3, blur: 10, color: "rgba(23, 23, 23, 0.04)" }] }}>
            <Copy class={mine ? "text-accent-foreground" : ""}>{message.text}</Copy>
          </View>
          {message.kind === "proposal" && linkedProposal ? <ProposalCard state={p.state} proposal={linkedProposal}/> : null}
          {message.kind === "artifact" && message.artifactId ? <View role="button" focusable
            onPress={() => navigation.push({ name: "artifact", id: message.artifactId! })}
            class="w-full max-w-[356px] rounded-3xl border border-border bg-card overflow-hidden active:opacity-85"
            style={{ boxShadow: [{ x: 0, y: 6, blur: 18, color: "rgba(23, 23, 23, 0.07)" }] }}>
            <Image src={ART.coverBrief} style={{ width: "100%", height: 104, objectFit: "cover" }}/>
            <View class="p-3.5 gap-0.5">
              <Copy size={11} bold class="text-[#2E8C86]">毕方已交付</Copy>
              <Copy bold size={15}>{p.state.artifacts.find(item => item.id === message.artifactId)?.title ?? "查看交付物"}</Copy>
              <Copy size={12} bold class="text-obf-link">打开阅读 ›</Copy>
            </View>
          </View> : null}
        </View>;
      })}
      {!messages().length ? <View class="items-center py-10 gap-2">
        <Copy bold size={16}>{conversation().title}</Copy>
        <Copy muted size={13}>{direct() ? "这是你和小林的本机演示对话。" : "只有你和毕方能看到这里的消息。"}</Copy>
      </View> : null}
      {latestMemoCandidate() ? <View class="items-start gap-1.5">
        {memoSaved() ? <View role="button" focusable onPress={() => activeTab.set("此刻")} class="min-h-11 justify-center px-2">
          <Copy size={13} class="text-obf-link">已留作备忘 · 去「此刻」回看或删除 ›</Copy>
        </View> : <Action title="把这句留作备忘" onPress={saveMemo}/>}
        {!latestMemoCandidate()?.outingId ? <Copy size={12} muted>本机演示 · 自由输入暂未接入模型</Copy> : null}
      </View> : null}
      {primary() ? <OutingActions state={p.state} direct={false}/> : null}
      {direct() ? <OutingActions state={p.state} direct={true}/> : null}
      </View>
    </Scroll>

    {/* Floating tactile composer pill */}
    <View class="px-4 pt-1" style={{ paddingBottom: isAvailable ? 12 : 10 }}>
      <View class="flex-row items-center gap-2 rounded-full bg-card border border-border pl-2 pr-1.5 py-1.5"
        style={{ boxShadow: [{ x: 0, y: 8, blur: 24, color: "rgba(23, 23, 23, 0.09)" }] }}>
        {!direct() ? <View role="button" focusable accessibilityLabel="创建任务" onPress={() => navigation.push({ name: "new_task", conversationId: conversation().id })}
          class="h-10 w-10 items-center justify-center rounded-full bg-secondary active:opacity-70">
          <Copy size={20}>＋</Copy>
        </View> : null}
        <View class="min-w-0 flex-1">
          <Input
            value={draft()}
            onChange={({ value }) => editDraft(value)}
            onSubmit={send}
            placeholder={direct() ? "写给小林 · 本机演示" : editingPlan() ? "补充时间或私下的考虑…" : "跟毕方说句话…"}
            class="min-h-10 text-foreground"
          />
        </View>
        <View role="button" focusable accessibilityLabel={direct() ? "发给小林（本机演示）" : "发给毕方"} disabled={!draft().trim()} onPress={send}
          class="h-10 w-10 items-center justify-center rounded-full bg-primary disabled:opacity-35 active:opacity-80">
          <Copy bold class="text-primary-foreground">↑</Copy>
        </View>
      </View>
    </View>
  </View>;
}

function SessionFocusCard(p: {
  state: State;
  session: RemoteSession;
  focused: boolean;
  onFocus: () => void;
  onInspect: () => void;
  onPet: (q: string) => void;
}) {
  const device = deviceById(p.state, p.session.deviceId);
  const mood = moodFromSession(p.session.status);
  const orb = orbColorForMood(mood);
  const isUrgent = p.session.status === "awaiting_approval";
  const statusLabel = p.session.status === "awaiting_approval"
    ? "等待确认"
    : p.session.status === "running"
      ? "运行中"
      : p.session.status === "completed"
        ? "已完成"
        : p.session.status === "offline"
          ? "设备离线"
          : "空闲";
  const cta = isUrgent ? "让毕方处理" : "看态势";

  return <View style={{ position: "relative", paddingTop: p.focused ? 54 : 0, overflow: "visible" }}>
    {p.focused ? <View style={{ position: "absolute", top: -6, right: 22, zIndex: 10 }}>
      <BifangSprite
        mood={mood}
        size={72}
        hopTrigger={hopPulse() + wardrobeBounce()}
        interactive
        onPet={p.onPet}
      />
    </View> : null}

    <View role="button" focusable
      onPress={() => p.focused ? p.onInspect() : p.onFocus()}
      class="rounded-3xl bg-card px-5 py-4 gap-2 active:opacity-85"
      style={{
        borderWidth: p.focused ? 1.5 : 1,
        borderColor: p.focused ? orb : "rgba(128, 128, 120, 0.16)",
        boxShadow: p.focused
          ? [{ x: 0, y: 12, blur: 26, color: "rgba(46, 140, 134, 0.12)" }]
          : [{ x: 0, y: 3, blur: 12, color: "rgba(23, 23, 23, 0.04)" }]
      }}>
      <View class="flex-row items-center gap-3">
        <View class="min-w-0 flex-1 gap-1">
          <View class="flex-row items-center gap-1.5">
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: orb }}/>
            <Copy size={12} muted>{device?.name} · {statusLabel}</Copy>
          </View>
          <Copy bold size={16}>{p.session.title}</Copy>
        </View>
        <View role="button" focusable onPress={p.onInspect}
          class={`min-h-9 items-center justify-center rounded-full px-3.5 py-1.5 active:opacity-75 ${isUrgent ? "bg-primary" : "bg-secondary"}`}>
          <Copy size={12} bold class={isUrgent ? "text-primary-foreground" : "text-foreground"}>{cta}</Copy>
        </View>
      </View>
      <Copy size={13} muted>{p.session.headline}</Copy>
    </View>
  </View>;
}

function PersonalMemos(p: { state: State }) {
  const open = signal(false);
  const notes = () => p.state.memories.filter(item => item.scope === "备忘");
  return <Card class="gap-2">
    <View role="button" focusable accessibilityState={{ expanded: open() }} onPress={() => open.set(!open())}
      class="min-h-11 flex-row items-center justify-between">
      <Copy bold size={16}>我的备忘</Copy>
      <Copy size={13} class="text-obf-link">{open() ? "收起" : "回看 · " + notes().length}</Copy>
    </View>
    {open() && !notes().length ? <Copy size={13} muted>在私聊里选择「把这句留作备忘」，就可以在这里找到它。</Copy> : null}
    {open() ? notes().map(note => <View class="border-t border-border pt-2 gap-1">
      <Copy size={15}>{note.text}</Copy>
      <View class="flex-row items-center justify-between gap-2">
        <Copy size={12} muted>{note.source}</Copy>
        <View role="button" focusable accessibilityLabel={"删除备忘：" + note.text} onPress={() => dispatch({ type: "forget_memory", memoryId: note.id })}
          class="min-h-11 justify-center px-2"><Copy size={13} class="text-obf-link">删除</Copy></View>
      </View>
    </View>) : null}
  </Card>;
}

function NowSpacesTab(p: { state: State }) {
  const petQuip = signal<string | null>(null);
  const onlineDevices = () => p.state.devices.filter(d => d.online);
  const sessions = () => p.state.remoteSessions;
  const currentFocusId = () => {
    const allIds = [...sessions().map(s => s.id), ...p.state.spaces.map(sp => sp.id)];
    return allIds.includes(focusedCardId()) ? focusedCardId() : allIds[0];
  };
  return <Scroll class="flex-1" contentClass={isAvailable ? "pb-28" : "pb-10"}>
    {/* Seamless feathered dawn header */}
    <View style={{ position: "relative" }} class="pt-[env(safe-area-inset-top)]">
      <Image src={ART.heroCanvas} style={{
        position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
        width: "100%", height: "100%", objectFit: "cover", opacity: 0.45,
        maskImage: "linear-gradient(to bottom, black 0%, black 48%, transparent 100%)"
      }}/>
      <View class="px-5 pt-4 pb-6 gap-2" style={{ position: "relative" }}>
        <View class="flex-row items-center justify-between">
          <Copy bold size={28}>{greetingByHour()}</Copy>
          <StudioBadgeButton onPress={() => navigation.push({ name: "studio" })}/>
        </View>
        {petQuip() ? <Copy size={14} muted>{petQuip()}</Copy> : null}
      </View>
    </View>

    <View class="px-5 gap-6">
      <OutingNow state={p.state}/>
      <PersonalMemos state={p.state}/>

      {/* 2. Personal Spaces, MiniApps & Artifacts (Muse Spaces + OpenBitFun GenUI) */}
      <View class="gap-3">
        <SectionTitle title="我的空间与交付" subtitle="毕方帮你沉淀的简报与轻量小工具"/>
        {p.state.spaces.map(space => {
          const isFocused = currentFocusId() === space.id;
          const openSpace = () => {
            hopBifangToCard(space.id);
            if (space.linkedArtifactId) {
              navigation.push({ name: "artifact", id: space.linkedArtifactId });
            } else if (space.linkedTaskId) {
              navigation.push({ name: "task", id: space.linkedTaskId });
            } else {
              openChat();
            }
          };
          return <View style={{ position: "relative", paddingTop: isFocused ? 54 : 0, overflow: "visible" }}>
            {isFocused ? <View style={{ position: "absolute", top: -6, right: 22, zIndex: 10 }}>
              <BifangSprite mood="running" size={72} hopTrigger={hopPulse() + wardrobeBounce()} interactive onPet={(q) => petQuip.set(q)}/>
            </View> : null}
            <View role="button" focusable onPress={() => isFocused ? openSpace() : hopBifangToCard(space.id)}
              class="rounded-3xl border border-border bg-card overflow-hidden active:opacity-85"
              style={{
                borderColor: isFocused ? "#2563EB" : undefined,
                borderWidth: isFocused ? 1.5 : 1,
                boxShadow: [{ x: 0, y: 6, blur: 18, color: "rgba(23, 23, 23, 0.05)" }]
              }}>
              {space.kind === "简报" ? <Image src={ART.coverBrief} style={{ width: "100%", height: 104, objectFit: "cover" }}/> : null}
              <View class="px-5 py-4 flex-row items-center gap-3">
                <View class="min-w-0 flex-1 gap-1">
                  <Copy size={11} bold class="text-[#2E8C86]">{space.kind} · {space.metric}</Copy>
                  <Copy bold size={16}>{space.title}</Copy>
                  <Copy size={13} muted>{space.summary}</Copy>
                </View>
                <View role="button" focusable onPress={openSpace}
                  class="min-h-9 items-center justify-center rounded-full bg-secondary px-3.5 py-1.5">
                  <Copy size={12} bold>打开</Copy>
                </View>
              </View>
            </View>
          </View>;
        })}
      </View>

      <View class="gap-3">
        <SectionTitle title="设备与 OpenBitFun 会话" subtitle="本机演示 · 按需查看工作站进展" action={`${onlineDevices().length} 台在线`} onAction={() => navigation.push({ name: "studio" })}/>
        {sessions().map(session =>
          <SessionFocusCard
            state={p.state}
            session={session}
            focused={currentFocusId() === session.id}
            onFocus={() => { petQuip.set(null); hopBifangToCard(session.id); }}
            onInspect={() => { hopBifangToCard(session.id); navigation.push({ name: "session", id: session.id }); }}
            onPet={(q) => petQuip.set(q)}
          />)}
      </View>

      {/* Proactive personal routines */}
      <View class="gap-2.5">
        <SectionTitle title="自动跟进" subtitle="让毕方按习惯主动照看你的工作与设备"/>
        <View class="rounded-3xl border border-border bg-card overflow-hidden"
          style={{ boxShadow: [{ x: 0, y: 4, blur: 14, color: "rgba(23, 23, 23, 0.04)" }] }}>
          {p.state.routines.map((rt, idx) =>
            <View role="switch" focusable accessibilityState={{ checked: rt.enabled }}
              onPress={() => { hapticSelection(); dispatch({ type: "toggle_routine", routineId: rt.id }); }}
              class={`px-4 py-3.5 flex-row items-center gap-3 active:bg-muted ${idx === p.state.routines.length - 1 ? "" : "border-b border-border"}`}>
              <View class="min-w-0 flex-1 gap-0.5">
                <Copy bold size={15}>{rt.title}</Copy>
                <Copy size={12} muted>{rt.trigger} · {rt.detail}</Copy>
              </View>
              <View class={`rounded-full px-3 py-1 ${rt.enabled ? "bg-accent" : "bg-secondary"}`}>
                <Copy size={11} bold class={rt.enabled ? "text-accent-foreground" : "text-muted-foreground"}>
                  {rt.enabled ? "已开启" : "已关闭"}
                </Copy>
              </View>
            </View>)}
        </View>
      </View>
    </View>
  </Scroll>;
}

export function Home() {
  const state = () => appState();
  const tab = () => activeTab();
  const selectedIndex = () => TABS.indexOf(tab());
  const attention = () => attentionCount(state()) + (state().outing?.phase === "replied" ? 1 : 0);

  function switchTab(next: Tab) {
    if (next === tab()) return;
    hapticSelection();
    activeTab.set(next);
  }

  return <View class="flex-1 bg-background">
    <View class="flex-1">
      {tab() === "对话" ? <ChatTab state={state()}/> : null}
      {tab() === "此刻" ? <NowSpacesTab state={state()}/> : null}
    </View>
    {isAvailable ? <TabBar
      selectedIndex={selectedIndex()}
      items={[
        { title: "对话", icon: "message.fill", badge: null },
        { title: "此刻", icon: "sparkles", badge: attention() > 0 ? String(attention()) : null }
      ]}
      onChange={({ index }) => switchTab(TABS[index] ?? "对话")}
    /> : <View role="tablist" class="flex-row border-t border-border bg-background px-2">
      {TABS.map(item =>
        <View role="tab" focusable accessibilityState={{ selected: tab() === item }} onPress={() => switchTab(item)}
          class="min-h-14 flex-1 items-center justify-center gap-1">
          <Copy size={16} bold={tab() === item}>{item === "对话" ? "◉" : "✦"}</Copy>
          <Copy size={12} bold={tab() === item} muted={tab() !== item}>{item}</Copy>
        </View>)}
    </View>}
  </View>;
}
