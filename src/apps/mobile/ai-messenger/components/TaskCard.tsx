import { View } from "nsh";
import { taskContext } from "../domain/task-draft";
import type { State, Task } from "../domain/types";
import { TaskStatusBadge } from "./TaskStatusBadge";
import { Copy } from "../ui";

export function TaskCard(p: { state: State; task: Task; onPress: () => void }) {
  return <View role="button" focusable accessibilityLabel={"查看任务 " + p.task.title}
    onPress={p.onPress} class="w-full gap-2 rounded-2xl border border-border bg-card p-4 active:bg-secondary">
    <View class="flex-row items-center gap-3">
      <TaskStatusBadge task={p.task}/>
      <View class="min-w-0 flex-1"><Copy size={13} muted lines={1}>{taskContext(p.state, p.task)}</Copy></View>
      <Copy size={18} muted>›</Copy>
    </View>
    <Copy bold size={17} lines={2}>{p.task.title}</Copy>
    <Copy muted size={14} lines={3}>{p.task.objective}</Copy>
  </View>;
}
