import { Scroll, signal, View } from "nsh";
import { Input } from "nsh/base";
import { appState, dispatch, ensureAgentConversation, hapticSelection } from "../store";
import { navigation, openConversation } from "../navigation";
import { Avatar, Copy, PageHeader } from "../components/Primitives";

export function Agents() {
  const query = signal("");
  const state = () => appState();
  const filtered = () => state().agents.filter(agent => agent.name.includes(query()) || agent.role.includes(query()));
  return <View class="flex-1 bg-background">
    <PageHeader title="助理通讯录" back={() => navigation.pop()}
      action={<View role="button" focusable onPress={() => navigation.push({ name: "new_group" })} class="min-h-11 justify-center px-2"><Copy size={13} class="text-obf-link">新建群聊</Copy></View>}/>
    <View class="px-4 py-3"><Input value={query()} onChange={({ value }) => query.set(value)} placeholder="搜索助理" class="min-h-11 rounded-xl bg-secondary px-3 text-foreground"/></View>
    <Scroll class="flex-1" keyboardDismissMode="interactive" contentClass="px-4 pb-6">
      {filtered().map(agent => {
        return <View role="button" focusable onPress={() => navigation.push({ name: "agent", id: agent.id })}
          class="min-h-[76px] flex-row items-center gap-3 border-b border-border py-3 active:bg-muted">
          <Avatar id={agent.id} state={state()}/>
          <View class="min-w-0 flex-1 gap-1"><Copy bold>{agent.name}</Copy><Copy muted size={13}>{agent.role} · {agent.description}</Copy></View>
          <Copy muted>›</Copy>
        </View>;
      })}
    </Scroll>
  </View>;
}

export function AgentProfile(p: { id: string }) {
  const state = () => appState();
  const agent = () => state().agents.find(item => item.id === p.id);
  function startChat() {
    if (!agent()) return;
    hapticSelection();
    const convId = ensureAgentConversation(p.id);
    openConversation(convId);
  }
  return <View class="flex-1 bg-background">
    <PageHeader title="助理资料" back={() => navigation.pop()}/>
    <Scroll class="flex-1" contentClass="gap-4 px-4 py-5">
      <View class="items-center gap-2 py-4">
        <Avatar id={p.id} size={76} state={state()}/>
        <Copy bold size={22}>{agent()?.name ?? "Agent"}</Copy>
        <Copy muted>{agent()?.role}</Copy>
      </View>
      <View class="rounded-2xl bg-secondary p-4 gap-2">
        <Copy bold>可以帮你做什么</Copy><Copy size={14}>{agent()?.description}</Copy>
        <Copy muted size={12}>可用能力：{agent()?.capabilities.join("、")}</Copy>
      </View>
      <View class="gap-2">
        <Copy bold>当前状态</Copy>
        <Copy muted size={13}>{agent()?.availability === "available" ? "可用" : agent()?.availability === "busy" ? "忙碌" : "离线"}</Copy>
      </View>
      <View role="button" focusable onPress={startChat}
        class="min-h-12 items-center justify-center rounded-xl bg-primary active:opacity-80"><Copy bold class="text-primary-foreground">发起对话</Copy></View>
    </Scroll>
  </View>;
}

export function NewGroup() {
  const name = signal("");
  const selected = signal<string[]>([]);
  const state = () => appState();
  const candidates = () => state().agents.filter(agent => !agent.isPrimary);
  function create() {
    if (!name().trim() || selected().length < 2) return;
    const id = "group-" + Date.now();
    const participantIds = ["assistant", ...selected()];
    dispatch({ type: "create_group", id, title: name(), participantIds, now: Date.now() });
    hapticSelection();
    openConversation(id);
  }
  return <View class="flex-1 bg-background">
    <PageHeader title="新建群聊" back={() => navigation.pop()}/>
    <Scroll class="flex-1" keyboardDismissMode="interactive" contentClass="gap-4 px-4 py-4 pb-8">
      <Input value={name()} onChange={({ value }) => name.set(value)} placeholder="给项目群起个名字" class="min-h-11 rounded-xl bg-secondary px-3 text-foreground"/>
      <Copy bold>选择至少两位专长助理（主助理默认加入）</Copy>
      {candidates().map(agent => {
        const active = selected().includes(agent.id);
        return <View role="button" focusable onPress={() => { hapticSelection(); selected.set(active ? selected().filter(id => id !== agent.id) : [...selected(), agent.id]); }}
          class="min-h-16 flex-row items-center gap-3 border-b border-border py-2">
          <Avatar id={agent.id} state={state()}/>
          <View class="flex-1"><Copy bold>{agent.name}</Copy><Copy muted size={12}>{agent.role}</Copy></View>
          <Copy bold>{active ? "✓" : "○"}</Copy>
        </View>;
      })}
      <View role="button" focusable disabled={!name().trim() || selected().length < 2} onPress={create}
        class="min-h-12 items-center justify-center rounded-xl bg-primary disabled:opacity-40 active:opacity-80"><Copy bold class="text-primary-foreground">创建群聊</Copy></View>
    </Scroll>
  </View>;
}
