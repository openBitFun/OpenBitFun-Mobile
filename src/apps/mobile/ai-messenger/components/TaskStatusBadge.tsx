import { View } from "nsh";
import type { Task } from "../domain/types";
import { Copy } from "../ui";

export function TaskStatusBadge(p: { task: Task }) {
  const label = () => p.task.status === "draft" ? (p.task.archivedAt === undefined ? "本机草稿" : "已收起")
    : p.task.status === "cancelled" ? "已取消" : "历史记录";
  return <View class="flex-row items-center gap-1.5 rounded-full bg-secondary px-2.5 py-1">
    <View class="h-1.5 w-1.5 rounded-full bg-muted-foreground"/>
    <Copy size={12} bold>{label()}</Copy>
  </View>;
}
