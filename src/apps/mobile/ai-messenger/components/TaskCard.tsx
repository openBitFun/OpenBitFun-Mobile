import { View } from "nsh";
import { accessState, deviceListStatus } from "../store";
import { taskContext } from "../domain/task-draft";
import type { State, Task } from "../domain/types";
import { TaskStatusBadge } from "./TaskStatusBadge";
import { Copy } from "../ui";

export function TaskCard(p: { state: State; task: Task; compact?: boolean; onPress: () => void }) {
  const context = () => taskContext(p.state, p.task, deviceListStatus(), !!p.task.deviceId && accessState(p.task.deviceId)?.saving);
  if (p.compact) return <View role="button" focusable accessibilityLabel={"查看任务 " + p.task.title}
    onPress={p.onPress} class="px-5 py-3 flex-row items-center gap-3 border-b border-border active:bg-secondary">
    <View class="min-w-0 flex-1 gap-1">
      <Copy size={16} bold lines={2}>{p.task.title}</Copy>
      <Copy size={13} muted lines={2}>{p.task.status === "draft" ? "本机草稿" : "历史记录"} · {context()}</Copy>
    </View>
    <Copy size={18} muted>›</Copy>
  </View>;
  return <View role="button" focusable accessibilityLabel={"查看任务 " + p.task.title}
    onPress={p.onPress} class="w-full gap-2 rounded-2xl border border-border bg-card p-4 active:bg-secondary">
    <View class="flex-row items-center gap-3">
      <TaskStatusBadge task={p.task}/>
      <View class="min-w-0 flex-1"><Copy size={13} muted lines={1}>{context()}</Copy></View>
      <Copy size={18} muted>›</Copy>
    </View>
    <Copy bold size={17} lines={2}>{p.task.title}</Copy>
    {p.task.title !== p.task.objective ? <Copy muted size={14} lines={3}>{p.task.objective}</Copy> : null}
  </View>;
}
