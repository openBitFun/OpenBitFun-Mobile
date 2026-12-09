import { Image, Scroll, signal, View } from "nsh";
import { Input } from "nsh/base";
import { appState, dispatch, ensureAgentConversation, hapticSelection } from "../store";
import { navigation, openConversation } from "../navigation";
import { ART } from "../assets";
import { BifangAvatar, BifangSprite } from "../components/BifangCompanion";
import { Copy, PageHeader } from "../components/Primitives";

export function Agents() {
  const query = signal("");
  const state = () => appState();
  const filtered = () => state().agents.filter(agent => agent.name.includes(query()) || agent.role.includes(query()));
  return <View class="flex-1 bg-background">
    <PageHeader title="联系人与 Agent" back={() => navigation.pop()}
      action={<View role="button" focusable onPress={() => navigation.push({ name: "new_group" })} class="min-h-10 justify-center rounded-full bg-secondary px-3"><Copy size={12} bold class="text-obf-link">＋ 建群</Copy></View>}/>
    <View class="px-4 py-2"><Input value={query()} onChange={({ value }) => query.set(value)} placeholder="搜索联系人或独立 Agent" class="min-h-11 rounded-2xl bg-secondary px-4 text-foreground"/></View>
    <Scroll class="flex-1" keyboardDismissMode="interactive" contentClass="gap-2.5 px-4 pt-2 pb-8">
      {filtered().map(agent => {
        const tag = agent.kind === "self_bifang" ? "你的伙伴" : agent.kind === "human" ? "真人同事" : "独立 Agent";
        return <View role="button" focusable onPress={() => navigation.push({ name: "agent", id: agent.id })}
          class="min-h-[82px] flex-row items-center gap-3.5 rounded-3xl border border-border bg-card px-4 py-3 active:opacity-80"
          style={{ boxShadow: [{ x: 0, y: 4, blur: 14, color: "rgba(23, 23, 23, 0.04)" }] }}>
          <BifangAvatar id={agent.id} size={54} state={state()} mood={agent.isPrimary ? "done" : "idle"} showOrb={agent.kind !== "human"}/>
          <View class="min-w-0 flex-1 gap-1">
            <View class="flex-row items-center gap-2">
              <Copy bold size={16}>{agent.name}</Copy>
              <View class="rounded-full bg-secondary px-2 py-0.5"><Copy size={10} muted>{tag}</Copy></View>
            </View>
            <Copy muted size={13}>{agent.role}</Copy>
          </View>
          <Copy muted size={18}>›</Copy>
        </View>;
      })}
    </Scroll>
  </View>;
}

export function AgentProfile(p: { id: string }) {
  const state = () => appState();
  const agent = () => state().agents.find(item => item.id === p.id);
  const petReply = signal<string | null>(null);
  function startChat() {
    if (!agent()) return;
    hapticSelection();
    const convId = ensureAgentConversation(p.id);
    openConversation(convId);
  }
  const isHuman = () => agent()?.kind === "human";
  return <View class="flex-1 bg-background">
    <PageHeader title={isHuman() ? "联系人资料" : "Agent 资料"} back={() => navigation.pop()}/>
    <Scroll class="flex-1" contentClass="gap-4 px-4 py-3 pb-10">
      <View class="rounded-3xl border border-border overflow-hidden" style={{ position: "relative" }}>
        <Image src={ART.heroCanvas} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, width: "100%", height: "100%", objectFit: "cover" }}/>
        <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(255,255,255,0.58)" }}/>
        <View class="items-center gap-2 py-6 px-4" style={{ position: "relative" }}>
          {isHuman()
            ? <BifangAvatar id={p.id} size={88} state={state()}/>
            : <BifangSprite agentId={p.id} state={state()} mood={agent()?.isPrimary ? "done" : "idle"} size={116} interactive onPet={(q) => petReply.set(q)}/>}
          <Copy bold size={23} class="text-[#162927]">{agent()?.name ?? "联系人"}</Copy>
          <Copy size={13} class="text-[#2C4A46]">{petReply() ?? agent()?.role}</Copy>
        </View>
      </View>
      <View class="rounded-3xl bg-secondary p-4 gap-2">
        <Copy bold>{isHuman() ? "身份说明" : "能力与权限边界"}</Copy>
        <Copy size={14}>{agent()?.description}</Copy>
        <View class="flex-row flex-wrap gap-1.5 pt-1">
          {(agent()?.capabilities ?? []).map(cap =>
            <View class="rounded-full bg-card px-3 py-1 border border-border"><Copy size={11} muted>{cap}</Copy></View>)}
        </View>
      </View>
      <View role="button" focusable onPress={startChat}
        class="min-h-12 items-center justify-center rounded-2xl bg-primary active:opacity-80"><Copy bold class="text-primary-foreground">发起对话</Copy></View>
    </Scroll>
  </View>;
}

export function NewTopic() {
  const title = signal("");
  function create() {
    if (!title().trim()) return;
    const id = "topic-" + Date.now();
    dispatch({ type: "create_topic", id, title: title(), now: Date.now() });
    hapticSelection();
    openConversation(id);
  }
  return <View class="flex-1 bg-background">
    <PageHeader title="新建专题会话" subtitle="按事情分线程，还是你的毕方" back={() => navigation.pop()}/>
    <Scroll class="flex-1" keyboardDismissMode="interactive" contentClass="gap-4 px-4 py-4 pb-8">
      <View class="rounded-3xl bg-secondary p-4 flex-row items-center gap-3">
        <BifangSprite agentId="bifang" state={appState()} mood="idle" size={56} interactive/>
        <Copy size={13} muted class="flex-1">开一个新专题可以把某件事的讨论、任务和交付物收纳在一起，不会把主对话刷乱。</Copy>
      </View>
      <Input value={title()} onChange={({ value }) => title.set(value)} placeholder="例如：下周发版准备 / 家庭旅行计划" class="min-h-11 rounded-2xl bg-secondary px-4 text-foreground"/>
      <View role="button" focusable disabled={!title().trim()} onPress={create}
        class="min-h-12 items-center justify-center rounded-2xl bg-primary disabled:opacity-40 active:opacity-80">
        <Copy bold class="text-primary-foreground">创建专题并开始聊</Copy>
      </View>
    </Scroll>
  </View>;
}

export function NewGroup() {
  const name = signal("");
  const selected = signal<string[]>([]);
  const state = () => appState();
  const candidates = () => state().agents.filter(agent => !agent.isPrimary);
  function create() {
    if (!name().trim() || selected().length < 1) return;
    const id = "group-" + Date.now();
    const participantIds = ["bifang", ...selected()];
    dispatch({ type: "create_group", id, title: name(), participantIds, now: Date.now() });
    hapticSelection();
    openConversation(id);
  }
  return <View class="flex-1 bg-background">
    <PageHeader title="发起协作群聊" subtitle="你的毕方默认加入" back={() => navigation.pop()}/>
    <Scroll class="flex-1" keyboardDismissMode="interactive" contentClass="gap-4 px-4 py-4 pb-8">
      <Input value={name()} onChange={({ value }) => name.set(value)} placeholder="给群聊起个名字" class="min-h-11 rounded-2xl bg-secondary px-4 text-foreground"/>
      <Copy bold>选择加入的同事或独立 Agent</Copy>
      <View class="rounded-3xl border border-border bg-card overflow-hidden">
        {candidates().map((agent, idx) => {
          const active = selected().includes(agent.id);
          return <View role="button" focusable onPress={() => { hapticSelection(); selected.set(active ? selected().filter(id => id !== agent.id) : [...selected(), agent.id]); }}
            class={`min-h-[72px] flex-row items-center gap-3 px-4 py-3 ${idx === candidates().length - 1 ? "" : "border-b border-border"}`}>
            <BifangAvatar id={agent.id} size={48} state={state()}/>
            <View class="flex-1"><Copy bold>{agent.name}</Copy><Copy muted size={12}>{agent.role}</Copy></View>
            <View class={`h-6 w-6 items-center justify-center rounded-full ${active ? "bg-primary" : "border border-border"}`}>
              <Copy size={12} bold class={active ? "text-primary-foreground" : "text-transparent"}>✓</Copy>
            </View>
          </View>;
        })}
      </View>
      <View role="button" focusable disabled={!name().trim() || selected().length < 1} onPress={create}
        class="min-h-12 items-center justify-center rounded-2xl bg-primary disabled:opacity-40 active:opacity-80"><Copy bold class="text-primary-foreground">创建群聊</Copy></View>
    </Scroll>
  </View>;
}
