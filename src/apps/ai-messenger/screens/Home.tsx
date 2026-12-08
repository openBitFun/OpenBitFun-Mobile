import { Scroll, View } from "nsh";
import { Input } from "nsh/base";
import { appState } from "../store";
import { navigation } from "../navigation";
import { ConversationRow } from "../components/ConversationRow";
import { Copy, SectionTitle } from "../components/Primitives";
import { TaskCard } from "../components/TaskCard";
import { PageHeader } from "../components/Primitives";
import type { State } from "../domain/types";

function Messages(p: { state: State }) {
  return <Scroll class="flex-1" contentClass="gap-4 px-4 pb-6 pt-3">
    <View class="rounded-2xl bg-accent p-4 gap-3" role="button" focusable onPress={() => navigation.push({ name: "conversation", id: "primary" })}>
      <View class="flex-row items-center gap-3">
        <View class="h-12 w-12 items-center justify-center rounded-2xl bg-background"><Copy bold size={22}>✳</Copy></View>
        <View class="flex-1 gap-1"><Copy size={12} muted>你的长期个人助理</Copy><Copy bold size={20}>主助理</Copy></View>
        <Copy size={20}>›</Copy>
      </View>
      <Copy size={14}>随时交代工作，离开后也会继续跟进。</Copy>
    </View>
    <View class="gap-1">
      <SectionTitle title="最近会话" action="助理通讯录" onAction={() => navigation.push({ name: "agents" })}/>
      {p.state.conversations.filter(item => item.id !== "primary").map(item =>
        <ConversationRow state={p.state} id={item.id} onPress={() => navigation.push({ name: "conversation", id: item.id })}/>
      )}
    </View>
    <View class="gap-1">
      <SectionTitle title="正在处理"/>
      {p.state.tasks.filter(task => !["completed", "cancelled"].includes(task.status)).slice(0,2).map(task =>
        <TaskCard state={p.state} task={task} onPress={() => navigation.push({ name: "task", id: task.id })}/>
      )}
    </View>
  </Scroll>;
}
function Activity(p: { state: State }) {
  const tasks = [...p.state.tasks].sort((a,b) => b.updatedAt-a.updatedAt);
  return <Scroll class="flex-1" contentClass="gap-3 px-4 pb-6 pt-3">
    <Copy muted>需要你决定的事，以及正在推进的工作。</Copy>
    {tasks.map(task => <TaskCard state={p.state} task={task} onPress={() => navigation.push({ name: "task", id: task.id })}/>)}
    {!tasks.length ? <Copy muted>目前没有任务。可以从主助理对话开始。</Copy> : null}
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
      <View class="rounded-2xl border border-border p-4 gap-1">
        <Copy bold>此手机</Copy><Copy muted size={13}>前台交互与轻量任务 · 可用</Copy>
      </View>
      <View class="rounded-2xl border border-border p-4 gap-1">
        <Copy bold>Cloud Runtime</Copy><Copy muted size={13}>{p.state.runtime.cloud ? "可用" : "尚未接入 · 原型不模拟云端执行"}</Copy>
      </View>
      <View class="rounded-2xl border border-border p-4 gap-1">
        <Copy bold>{p.state.runtime.connectedLabel}</Copy><Copy muted size={13}>{p.state.runtime.connected ? "已连接 · 演示状态" : "已离线 · 演示状态"}</Copy>
        <Copy size={12} muted>仅用于演示资源审批和中断恢复，不会实际连接设备。</Copy>
      </View>
    </View>
    <View class="gap-2">
      <SectionTitle title="助理"/>
      {p.state.agents.map(agent => <View class="flex-row items-center gap-3 py-2">
        <Copy bold>{agent.name}</Copy><View class="flex-1"/><Copy size={12} muted>{agent.role}</Copy>
      </View>)}
    </View>
    <Copy muted size={12}>模型与账号配置将在接入托管服务和安全凭据存储后开放。</Copy>
  </Scroll>;
}
export function Home() {
  const state = () => appState();
  const tab = appState().conversations.length >= 0 ? undefined : undefined;
  return <View class="flex-1 bg-background">
    <PageHeader title="OpenBitFun"/>
    <View class="flex-1">
      <Messages state={state()}/>
    </View>
  </View>;
}
