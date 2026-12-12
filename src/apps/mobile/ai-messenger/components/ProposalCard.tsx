import { signal, View } from "nsh";
import { deviceById, taskById } from "../domain/model";
import type { ExecutionTarget, State, TaskProposal } from "../domain/types";
import { dispatch, hapticSelection, hapticSuccess } from "../store";
import { navigation } from "../navigation";
import { TaskStatusBadge } from "./TaskStatusBadge";
import { Action, Copy } from "../ui";

export function ProposalCard(p: { state: State; proposal: TaskProposal }) {
  const chosenTarget = signal<ExecutionTarget>(p.proposal.suggestedTarget);
  const linkedTask = () => p.proposal.taskId ? taskById(p.state, p.proposal.taskId) : undefined;
  const device = () => deviceById(p.state, p.proposal.deviceId);
  const connectedOnline = () => device()?.online ?? p.state.runtime.connected;
  const target = () => chosenTarget();
  const canConfirm = () => target() === "mobile" || connectedOnline();

  function selectTarget(next: ExecutionTarget) {
    hapticSelection();
    chosenTarget.set(next);
  }

  function confirm() {
    if (!canConfirm() || p.proposal.status !== "pending") return;
    const now = Date.now();
    dispatch({
      type: "accept_proposal",
      proposalId: p.proposal.id,
      taskId: "task-" + now,
      runId: "run-" + now,
      approvalId: "approval-" + now,
      targetOverride: target(),
      now
    });
    hapticSuccess();
  }

  function dismiss() {
    if (p.proposal.status !== "pending") return;
    hapticSelection();
    dispatch({ type: "dismiss_proposal", proposalId: p.proposal.id, now: Date.now() });
  }

  if (p.proposal.status === "dismissed") {
    return <View class="w-full max-w-[360px] rounded-2xl border border-border bg-secondary px-4 py-3 gap-1">
      <Copy size={12} muted>提案已暂缓 · {p.proposal.title}</Copy>
      <Copy size={13} muted>未立项，可继续在对话里聊。</Copy>
    </View>;
  }

  if (p.proposal.status === "accepted") {
    const task = linkedTask();
    return <View role="button" focusable onPress={() => task && navigation.push({ name: "task", id: task.id })}
      class="w-full max-w-[360px] rounded-3xl border border-border bg-card p-4 gap-2 active:bg-muted">
      <View class="flex-row items-center justify-between gap-2">
        <Copy size={12} class="text-obf-assistant-ink" bold>已确认转为任务</Copy>
        {task ? <TaskStatusBadge value={task.status}/> : null}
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
      boxShadow: [{ x: 0, y: 8, blur: 20, color: "rgba(46, 140, 134, 0.10)" }]
    }}>
    <View class="flex-row items-center justify-between gap-2">
      <Copy size={11} bold class="text-obf-assistant-ink">毕方任务提案</Copy>
      <View class="rounded-full bg-accent px-2.5 py-0.5"><Copy size={11} bold class="text-accent-foreground">待确认</Copy></View>
    </View>
    <View class="gap-1">
      <Copy bold size={16}>{p.proposal.title}</Copy>
      <Copy muted size={13}>{p.proposal.objective}</Copy>
    </View>
    <View class="flex-row gap-2">
      <View role="radio" focusable accessibilityState={{ checked: target() === "mobile" }} onPress={() => selectTarget("mobile")}
        class={`flex-1 min-h-10 items-center justify-center rounded-2xl px-3 py-2 ${target() === "mobile" ? "bg-accent border border-primary" : "bg-secondary"}`}>
        <Copy size={13} bold={target() === "mobile"} class={target() === "mobile" ? "text-accent-foreground" : ""}>此手机</Copy>
      </View>
      <View role="radio" focusable disabled={!connectedOnline()} accessibilityState={{ checked: target() === "connected" }} onPress={() => selectTarget("connected")}
        class={`flex-1 min-h-10 items-center justify-center rounded-2xl px-3 py-2 disabled:opacity-40 ${target() === "connected" ? "bg-accent border border-primary" : "bg-secondary"}`}>
        <Copy size={13} bold={target() === "connected"} class={target() === "connected" ? "text-accent-foreground" : ""}>
          {connectedOnline() ? (device()?.name ?? "已连接电脑") : "电脑离线"}
        </Copy>
      </View>
    </View>
    {target() === "connected" ? <View class="rounded-2xl bg-obf-warning px-3 py-2 gap-0.5">
      <Copy size={12} bold class="text-obf-warning-ink">启动前将请求设备权限</Copy>
      <Copy size={12} class="text-obf-warning-ink">范围：{p.proposal.approval?.resource ?? device()?.name ?? "目标设备"}</Copy>
    </View> : null}
    <View class="flex-row gap-2 pt-0.5">
      <View class="flex-1"><Action title="确认并开始" variant="primary" disabled={!canConfirm()} onPress={confirm}/></View>
      <View class="flex-1"><Action title="先聊聊" onPress={dismiss}/></View>
    </View>
  </View>;
}
