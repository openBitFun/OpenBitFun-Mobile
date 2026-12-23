import type { Task } from "../domain/types";
import { Copy } from "../ui";

export function TaskStatusBadge(p: { task: Task }) {
  const label = () => p.task.status === "draft" ? (p.task.archivedAt === undefined ? "本机草稿" : "已收起")
    : p.task.status === "cancelled" ? "已取消" : "历史记录";
  return <Copy size={14} muted>{label()}</Copy>;
}
