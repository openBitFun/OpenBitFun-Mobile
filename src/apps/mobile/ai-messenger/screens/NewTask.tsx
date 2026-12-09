import { Scroll, signal, View } from "nsh";
import { Input } from "nsh/base";
import { appState, dispatch, hapticSelection, hapticSuccess } from "../store";
import { navigation } from "../navigation";
import { Copy, PageHeader } from "../components/Primitives";
import type { ExecutionTarget } from "../domain/types";

export function NewTask(p: { conversationId: string }) {
  const title = signal("");
  const objective = signal("");
  const target = signal<ExecutionTarget>("mobile");
  const owner = signal("");
  const state = () => appState();
  const conversation = () => state().conversations.find(item => item.id === p.conversationId);
  const eligibleOwners = () => (conversation()?.participantIds ?? []).filter(id => {
    const agent = state().agents.find(item => item.id === id);
    return agent && agent.kind !== "human";
  });
  const selectedOwner = () => owner() || eligibleOwners()[0] || "";
  const canCreate = () => !!title().trim() && !!objective().trim() && !!selectedOwner() &&
    (target() !== "connected" || state().runtime.connected);

  function create() {
    if (!canCreate()) return;
    const now = Date.now();
    const id = "task-" + now;
    dispatch({
      type: "delegate_task", id, runId: "run-" + id, approvalId: "approval-" + id,
      conversationId: p.conversationId, title: title(), objective: objective(),
      ownerAgentId: selectedOwner(), target: target(), now,
      approval: target() === "connected" ? {
        resource: "项目资料/访谈摘录.md", operation: "read",
        purpose: objective(), expiresAt: now + 30 * 60 * 1000
      } : undefined
    });
    hapticSuccess();
    navigation.replace({ name: "task", id });
  }

  return <View class="flex-1 bg-background">
    <PageHeader title="手动创建任务" subtitle="明确目标后再交给毕方" back={() => navigation.pop()}/>
    <Scroll class="flex-1" keyboardDismissMode="interactive" contentClass="gap-4 px-4 py-4 pb-8">
      <View class="gap-2"><Copy bold>任务名称</Copy>
        <Input value={title()} onChange={({ value }) => title.set(value)} placeholder="例如：整理本周产品讨论" class="min-h-11 rounded-2xl bg-secondary px-3 text-foreground"/>
      </View>
      <View class="gap-2"><Copy bold>希望完成什么？</Copy>
        <Input value={objective()} onChange={({ value }) => objective.set(value)} placeholder="描述预期结果和交付形式" class="min-h-11 rounded-2xl bg-secondary px-3 text-foreground"/>
      </View>
      <View class="gap-2"><Copy bold>负责 Agent</Copy>
        {eligibleOwners().map(id => {
          const agent = state().agents.find(item => item.id === id);
          const selected = selectedOwner() === id;
          return <View role="radio" focusable accessibilityState={{ checked: selected }} onPress={() => { hapticSelection(); owner.set(id); }}
            class={`min-h-11 flex-row items-center justify-between rounded-2xl px-3.5 ${selected ? "bg-accent border border-primary" : "bg-secondary"}`}>
            <Copy size={13} bold class={selected ? "text-accent-foreground" : ""}>{agent?.name ?? id}</Copy>
            <Copy class={selected ? "text-accent-foreground" : ""}>{selected ? "●" : "○"}</Copy>
          </View>;
        })}
      </View>
      <View class="gap-2"><Copy bold>执行位置</Copy>
        <View role="radio" focusable accessibilityState={{ checked: target() === "mobile" }} onPress={() => { hapticSelection(); target.set("mobile"); }}
          class={`rounded-2xl p-3.5 gap-1 ${target() === "mobile" ? "bg-accent border border-primary" : "bg-secondary"}`}>
          <Copy bold size={14} class={target() === "mobile" ? "text-accent-foreground" : ""}>此手机 · 前台处理</Copy>
          <Copy muted size={12}>适合当前会话整理、摘要和轻量任务</Copy>
        </View>
        <View role="radio" focusable disabled={!state().runtime.connected} accessibilityState={{ checked: target() === "connected" }} onPress={() => { hapticSelection(); target.set("connected"); }}
          class={`rounded-2xl p-3.5 gap-1 disabled:opacity-40 ${target() === "connected" ? "bg-accent border border-primary" : "bg-secondary"}`}>
          <Copy bold size={14} class={target() === "connected" ? "text-accent-foreground" : ""}>设计工作站 · 外部资源</Copy>
          <Copy muted size={12}>{state().runtime.connected ? "需要本地文件或工作站工具；执行前会请求授权" : "工作站当前离线"}</Copy>
        </View>
      </View>
      {target() === "connected" ? <View class="rounded-2xl bg-obf-warning p-3.5 gap-1">
        <Copy bold class="text-obf-warning-ink">本次需要授权</Copy>
        <Copy size={12} class="text-obf-warning-ink">将请求只读访问「项目资料/访谈摘录.md」，仅用于本次任务。你可以拒绝，任务不会读取文件。</Copy>
      </View> : null}
      <View role="button" focusable disabled={!canCreate()} onPress={create}
        class="mt-2 min-h-12 items-center justify-center rounded-2xl bg-primary disabled:opacity-40 active:opacity-80">
        <Copy bold class="text-primary-foreground">创建并交给毕方</Copy>
      </View>
    </Scroll>
  </View>;
}
