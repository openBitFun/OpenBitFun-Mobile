import { Scroll, signal, View } from "nsh";
import { Input } from "nsh/base";
import { appState, dispatch, hapticSelection, hapticSuccess } from "../store";
import { navigation, openConversation } from "../navigation";
import { agentById, taskById, taskRunHistory } from "../domain/model";
import { Action, Copy, PageHeader, Status } from "../components/Primitives";

export function TaskDetail(p: { id: string }) {
  const state = () => appState();
  const instructionDraft = signal("");
  const task = () => taskById(state(), p.id);
  const approval = () => state().approvals.find(item => item.id === task()?.approvalId);
  const runs = () => task() ? taskRunHistory(state(), task()!) : [];
  const owner = () => task() ? agentById(state(), task()!.ownerAgentId) : undefined;
  const nextId = (prefix: string) => prefix + "-" + Date.now();
  const act = (type: "pause" | "resume" | "cancel") => {
    if (!task()) return;
    hapticSelection();
    dispatch({ type, taskId: p.id, now: Date.now() });
  };
  function approve() {
    if (!approval()) return;
    dispatch({ type: "approve", approvalId: approval()!.id, runId: nextId("run"), now: Date.now() });
    hapticSuccess();
  }
  function retry() {
    hapticSelection();
    dispatch({ type: "retry", taskId: p.id, runId: nextId("run"), approvalId: nextId("approval"), now: Date.now() });
  }
  function complete() {
    if (!task()) return;
    dispatch({
      type: "complete", taskId: p.id, artifactId: "artifact-" + p.id, title: task()!.title + " · 交付稿",
      body: "## 任务目标\n" + task()!.objective + "\n\n## 评审要点\n本次原型使用同一任务标识串联对话、执行记录和交付物。\n\n## 后续\n可在来源会话中继续补充要求。",
      messageId: "artifact-message-" + p.id, now: Date.now()
    });
    hapticSuccess();
  }
  if (!task()) return <View class="flex-1 bg-background"><PageHeader title="任务不存在" back={() => navigation.pop()}/></View>;
  const current = task()!;
  return <View class="flex-1 bg-background">
    <PageHeader title="任务详情" back={() => navigation.pop()}/>
    <Scroll class="flex-1" keyboardDismissMode="interactive" contentClass="gap-4 px-4 py-4 pb-8">
      <Status value={current.status}/>
      <Copy bold size={23}>{current.title}</Copy>
      <Copy muted size={13}>{owner()?.name}负责 · {current.effectiveTarget === "mobile" ? "此手机" : "设计工作站"}</Copy>
      <View class="rounded-2xl bg-secondary p-4 gap-2"><Copy bold>目标</Copy><Copy>{current.objective}</Copy></View>
      {approval() && approval()!.status === "pending" ? <View class="rounded-2xl bg-obf-warning p-4 gap-3">
        <Copy bold class="text-obf-warning-ink">需要你的授权</Copy>
        <Copy size={14} class="text-obf-warning-ink">{owner()?.name}申请对「{approval()!.resource}」执行{approval()!.operation === "read" ? "只读访问" : approval()!.operation}。</Copy>
        <Copy size={13} class="text-obf-warning-ink">用途：{approval()!.purpose}</Copy>
        <Copy size={12} class="text-obf-warning-ink">仅本次任务有效 · 到期时间由服务端控制</Copy>
        <Action title="允许本次访问" primary onPress={approve}/>
        <Action title="拒绝" destructive onPress={() => { hapticSelection(); dispatch({ type: "deny", approvalId: approval()!.id, now: Date.now() }); }}/>
      </View> : null}
      {current.status === "running" ? <View class="gap-3 rounded-2xl border border-border p-4">
        <Copy bold>执行中</Copy>
        <Copy muted size={13}>演示状态：真实执行进度应由 Runtime 事件提供，本原型不伪造百分比。</Copy>
        <Action title="演示完成并交付" primary onPress={complete}/>
        <View class="flex-row gap-2"><View class="flex-1"><Action title="暂停" onPress={() => act("pause")}/></View><View class="flex-1"><Action title="取消" destructive onPress={() => act("cancel")}/></View></View>
      </View> : null}
      {current.status === "paused" ? <View class="gap-2"><Action title="继续执行" primary onPress={() => act("resume")}/><Action title="取消任务" destructive onPress={() => act("cancel")}/></View> : null}
      {current.status === "waiting_resource" ? <View class="gap-2 rounded-2xl bg-secondary p-4">
        <Copy bold>等待执行资源</Copy><Copy muted size={13}>工作站离线导致本次 Run 中断。恢复连接后需要重新发起执行并再次确认权限。</Copy>
        <Action title="重新尝试" primary disabled={!state().runtime.connected} onPress={retry}/>
      </View> : null}
      {current.status === "completed" && current.artifactId ? <View class="gap-2">
        <Copy bold>交付物</Copy>
        <Action title="阅读交付稿" primary onPress={() => navigation.push({ name: "artifact", id: current.artifactId! })}/>
      </View> : null}
      {!["completed", "cancelled", "failed"].includes(current.status) ? <View class="gap-2 rounded-2xl border border-border p-3"><Copy bold>补充要求</Copy><Input value={instructionDraft()} onChange={({ value }) => instructionDraft.set(value)} placeholder="补充背景或调整交付重点" class="min-h-11 rounded-xl bg-secondary px-3 text-foreground"/><Action title="发送补充要求" disabled={!instructionDraft().trim()} onPress={() => { hapticSelection(); dispatch({ type: "add_instruction", id: "instruction-" + Date.now(), taskId: p.id, authorId: "user", text: instructionDraft(), now: Date.now() }); instructionDraft.set(""); }}/></View> : null}
      {current.instructionIds.length ? <View class="gap-2"><Copy bold>已记录的补充要求</Copy>
        {current.instructionIds.map(id => <Copy size={13}>{state().instructions.find(item => item.id === id)?.text}</Copy>)}
      </View> : null}
      <View class="gap-2"><Copy bold>执行记录</Copy>
        {runs().map(run => <View class="rounded-xl bg-secondary p-3 gap-1">
          <Copy size={13} bold>第 {run.attempt} 次 · {run.target === "connected" ? "设计工作站" : "此手机"}</Copy>
          <Copy size={12} muted>{run.status} · {new Date(run.startedAt).toLocaleString()}</Copy>
          {run.interruptionReason ? <Copy size={12} muted>中断原因：{run.interruptionReason}</Copy> : null}
        </View>)}
        {!runs().length ? <Copy size={12} muted>尚未启动执行 Run。</Copy> : null}
      </View>
      <Action title="回到来源会话" onPress={() => openConversation(current.conversationId)}/>
    </Scroll>
  </View>;
}
