import { View } from "nsh";
import type { TaskStatus } from "../domain/types";
import { Copy } from "../ui";

const statusStyles = {
  idle: { dot: "bg-muted-foreground", surface: "bg-secondary", text: "text-secondary-foreground" },
  active: { dot: "bg-obf-link", surface: "bg-secondary", text: "text-secondary-foreground" },
  warning: { dot: "bg-obf-warning-ink", surface: "bg-obf-warning", text: "text-obf-warning-ink" },
  success: { dot: "bg-obf-success", surface: "bg-obf-assistant", text: "text-obf-assistant-ink" },
};

const statuses: Record<TaskStatus, { label: string; tone: keyof typeof statusStyles }> = {
  draft: { label: "草稿", tone: "idle" },
  queued: { label: "排队中", tone: "active" },
  running: { label: "执行中", tone: "active" },
  needs_input: { label: "待你确认", tone: "warning" },
  paused: { label: "已暂停", tone: "idle" },
  waiting_resource: { label: "等待工作站", tone: "warning" },
  completed: { label: "已完成", tone: "success" },
  failed: { label: "执行失败", tone: "warning" },
  cancelled: { label: "已取消", tone: "idle" },
};

export function TaskStatusBadge(p: { value: TaskStatus }) {
  const status = () => statuses[p.value];
  const style = () => statusStyles[status().tone];
  return <View class={`self-start flex-row items-center gap-1.5 rounded-full px-2.5 py-1 ${style().surface}`}>
    <View class={`h-1.5 w-1.5 rounded-full ${style().dot}`}/>
    <Copy size={11} bold class={style().text}>{status().label}</Copy>
  </View>;
}
