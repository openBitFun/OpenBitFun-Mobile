import { signal, View } from "nsh";
import { agentById, taskById } from "../domain/model";
import type { ExecutionTarget, State, TaskProposal } from "../domain/types";
import { dispatch, hapticSelection, hapticSuccess, hopBifangToTask } from "../store";
import { navigation } from "../navigation";
import { BifangSprite } from "./BifangCompanion";
import { Action, Copy, Status } from "./Primitives";

export function ProposalCard(p: { state: State; proposal: TaskProposal }) {
  const chosenTarget = signal<ExecutionTarget>(p.proposal.suggestedTarget);
  const owner = () => agentById(p.state, p.proposal.ownerAgentId);
  const linkedTask = () => p.proposal.taskId ? taskById(p.state, p.proposal.taskId) : undefined;
  const connectedOnline = () => p.state.runtime.connected;
  const target = () => chosenTarget();
  const canConfirm = () => target() === "mobile" || connectedOnline();

  function selectTarget(next: ExecutionTarget) {
    hapticSelection();
    chosenTarget.set(next);
  }

  function confirm() {
    if (!canConfirm() || p.proposal.status !== "pending") return;
    const now = Date.now();
    const taskId = "task-" + now;
    dispatch({
      type: "accept_proposal",
      proposalId: p.proposal.id,
      taskId,
      runId: "run-" + now,
      approvalId: "approval-" + now,
      targetOverride: target(),
      now
    });
    hopBifangToTask(taskId);
    hapticSuccess();
  }

  function dismiss() {
    if (p.proposal.status !== "pending") return;
    hapticSelection();
    dispatch({ type: "dismiss_proposal", proposalId: p.proposal.id, now: Date.now() });
  }

  if (p.proposal.status === "dismissed") {
    return <View class="w-full max-w-[360px] rounded-2xl border border-border bg-secondary px-4 py-3 gap-1">
      <Copy size={12} muted>任务提案已暂缓 · {p.proposal.title}</Copy>
      <Copy size={13} muted>未创建任务，可继续在对话中补充需求。</Copy>
    </View>;
  }

  if (p.proposal.status === "accepted") {
    const task = linkedTask();
    return <View role="button" focusable onPress={() => task && navigation.push({ name: "task", id: task.id })}
      class="w-full max-w-[360px] rounded-3xl border border-border bg-card p-4 gap-2 active:bg-muted"
      style={{ boxShadow: [{ x: 0, y: 6, blur: 18, color: "rgba(23, 23, 23, 0.06)" }] }}>
      <View class="flex-row items-center justify-between gap-2">
        <Copy size={12} class="text-obf-assistant-ink" bold>已确认转为任务</Copy>
        {task ? <Status value={task.status}/> : null}
      </View>
      <Copy bold size={15}>{p.proposal.title}</Copy>
      <View class="flex-row items-center justify-end">
        <Copy size={13} bold class="text-obf-link">打开任务详情 ›</Copy>
      </View>
    </View>;
  }

  return <View class="w-full max-w-[360px] rounded-3xl border border-border bg-card p-4 gap-3"
    style={{
      borderColor: "rgba(46, 140, 134, 0.35)",
      boxShadow: [{ x: 0, y: 10, blur: 24, color: "rgba(46, 140, 134, 0.12)" }]
    }}>
    <View class="flex-row items-center gap-2.5">
      <BifangSprite agentId={p.proposal.ownerAgentId} state={p.state} mood="awaiting" size={46} interactive/>
      <View class="min-w-0 flex-1">
        <Copy size={11} bold class="text-obf-assistant-ink">结构化任务提案</Copy>
        <Copy size={12} muted>将由 {owner()?.name ?? "毕方"} 负责推进</Copy>
      </View>
      <View class="rounded-full bg-accent px-2.5 py-1"><Copy size={11} bold class="text-accent-foreground">待确认</Copy></View>
    </View>
    <View class="gap-1">
      <Copy bold size={16}>{p.proposal.title}</Copy>
      <Copy muted size={13}>{p.proposal.objective}</Copy>
    </View>
    <View class="gap-1.5">
      <Copy size={12} muted>执行位置</Copy>
      <View class="flex-row gap-2">
        <View role="radio" focusable accessibilityState={{ checked: target() === "mobile" }} onPress={() => selectTarget("mobile")}
          class={`flex-1 min-h-10 items-center justify-center rounded-2xl px-3 py-2 ${target() === "mobile" ? "bg-accent border border-primary" : "bg-secondary"}`}>
          <Copy size={13} bold={target() === "mobile"} class={target() === "mobile" ? "text-accent-foreground" : ""}>此手机</Copy>
        </View>
        <View role="radio" focusable disabled={!connectedOnline()} accessibilityState={{ checked: target() === "connected" }} onPress={() => selectTarget("connected")}
          class={`flex-1 min-h-10 items-center justify-center rounded-2xl px-3 py-2 disabled:opacity-40 ${target() === "connected" ? "bg-accent border border-primary" : "bg-secondary"}`}>
          <Copy size={13} bold={target() === "connected"} class={target() === "connected" ? "text-accent-foreground" : ""}>
            {connectedOnline() ? "设计工作站" : "工作站离线"}
          </Copy>
        </View>
      </View>
    </View>
    {target() === "connected" ? <View class="rounded-2xl bg-obf-warning px-3 py-2.5 gap-0.5">
      <Copy size={12} bold class="text-obf-warning-ink">启动前将请求工作站权限</Copy>
      <Copy size={12} class="text-obf-warning-ink">
        范围：{p.proposal.approval?.resource ?? "项目资料/访谈摘录.md"}（只读）
      </Copy>
    </View> : null}
    <View class="flex-row gap-2 pt-1">
      <View class="flex-1"><Action title="确认并开始" primary disabled={!canConfirm()} onPress={confirm}/></View>
      <View class="flex-1"><Action title="暂不建任务" onPress={dismiss}/></View>
    </View>
  </View>;
}
