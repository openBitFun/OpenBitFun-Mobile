import { View } from "nsh";
import { agentById } from "../domain/model";
import type { State, Task } from "../domain/types";
import { Avatar, Copy, Status } from "./Primitives";

export function TaskCard(p: { state: State; task: Task; onPress: () => void }) {
  const owner = agentById(p.state, p.task.ownerAgentId);
  return <View role="button" focusable onPress={p.onPress} class="w-full gap-3 rounded-2xl border border-border bg-card p-4 active:bg-muted">
    <View class="flex-row items-center gap-2">
      <Avatar id={p.task.ownerAgentId} size={30} state={p.state}/>
      <Copy size={12} muted>{owner?.name ?? "Agent"} · {p.task.effectiveTarget === "mobile" ? "此手机" : p.task.effectiveTarget === "cloud" ? "Cloud Runtime" : "设计工作站"}</Copy>
      <View class="flex-1"/>
      <Status value={p.task.status}/>
    </View>
    <Copy bold size={16}>{p.task.title}</Copy>
    <Copy muted size={13}>{p.task.objective}</Copy>
    {p.task.status === "needs_input" ? <Copy size={13} class="text-obf-warning-ink">需要你确认访问范围</Copy> : null}
    {p.task.status === "waiting_resource" ? <Copy size={13} muted>执行资源暂时不可用；任务和历史记录已保留</Copy> : null}
    <View class="flex-row items-center justify-end"><Copy size={13} class="text-obf-link">查看任务详情 ›</Copy></View>
  </View>;
}
