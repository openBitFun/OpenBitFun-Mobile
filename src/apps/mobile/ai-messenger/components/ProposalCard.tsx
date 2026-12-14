import { signal, View } from "nsh";
import { taskById } from "../domain/model";
import type { State, TaskProposal } from "../domain/types";
import { appState, dispatch, hapticSelection } from "../store";
import { navigation } from "../navigation";
import { TaskCard } from "./TaskCard";
import { TaskContextPicker } from "./TaskContextPicker";
import { Action, Copy } from "../ui";

export function ProposalCard(p: { state: State; proposal: TaskProposal }) {
  const deviceId = signal(p.proposal.suggestedTarget === "connected" ? p.proposal.deviceId : undefined);
  const failed = signal(false);
  const choosing = signal(false);
  const linked = () => p.proposal.taskId ? taskById(p.state, p.proposal.taskId) : undefined;

  function save() {
    if (p.proposal.status !== "pending") return;
    const now = Date.now();
    const id = "task-" + now;
    const before = appState();
    dispatch({
      type: "save_task_draft", id, proposalId: p.proposal.id, conversationId: p.proposal.conversationId,
      title: p.proposal.title, objective: p.proposal.objective, deviceId: deviceId(), now,
    });
    if (appState() === before) {
      failed.set(true);
      return;
    }
    hapticSelection();
    navigation.push({ name: "task", id });
  }

  return <View class="w-full max-w-[360px]">
    {linked() ? <TaskCard state={p.state} task={linked()!}
      onPress={() => navigation.push({ name: "task", id: linked()!.id })}/>
      : p.proposal.status !== "pending" ? <Copy size={13} muted>
        {p.proposal.status === "dismissed" ? "已暂缓" : "找不到对应的任务"} · {p.proposal.title}
      </Copy> : <View class="rounded-2xl border border-border bg-card p-4 gap-3">
        <View class="self-start rounded-full bg-accent px-2.5 py-0.5">
          <Copy size={12} bold class="text-accent-foreground">建议下一步</Copy>
        </View>
        <Copy bold size={17}>{p.proposal.title}</Copy>
        {p.proposal.objective !== p.proposal.title ? <Copy size={14} muted>{p.proposal.objective}</Copy> : null}
        {p.proposal.approval ? <Copy size={12} muted>建议范围 · {p.proposal.approval.resource}</Copy> : null}
        {p.state.devices.length && !deviceId() && !choosing() ?
          <View role="button" focusable onPress={() => choosing.set(true)} class="min-h-11 justify-center">
            <Copy size={13} bold class="text-obf-link">指定电脑（可选）</Copy>
          </View> : <TaskContextPicker state={p.state} selected={deviceId()} pinned={p.proposal.deviceId}
          choose={id => { deviceId.set(id); failed.set(false); }}/>}
        {failed() ? <Copy size={13} class="text-obf-warning-ink">未能保存，请检查设备选择。</Copy> : null}
        <View class="flex-row gap-2.5">
          <Action grow title="暂缓" onPress={() => dispatch({ type: "dismiss_proposal", proposalId: p.proposal.id, now: Date.now() })}/>
          <Action grow title="存为草稿" variant="primary" onPress={save}/>
        </View>
      </View>}
  </View>;
}
