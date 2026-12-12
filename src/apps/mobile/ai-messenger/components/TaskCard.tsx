import { View } from "nsh";
import { deviceById } from "../domain/model";
import type { State, Task } from "../domain/types";
import { moodFromTaskStatus, orbColorForMood } from "../assets";
import { TaskStatusBadge } from "./TaskStatusBadge";
import { Copy } from "../ui";

export function TaskCard(p: { state: State; task: Task; onPress: () => void }) {
  const device = p.task.effectiveTarget === "connected" ? deviceById(p.state, p.task.deviceId) : undefined;
  const targetLabel = p.task.effectiveTarget === "mobile" ? "此手机" : (device?.name ?? "连接设备");
  const mood = moodFromTaskStatus(p.task.status);
  const orb = orbColorForMood(mood);
  const isUrgent = p.task.status === "needs_input";

  return <View
    role="button"
    focusable
    onPress={p.onPress}
    class="w-full gap-2.5 rounded-3xl bg-card p-4 active:opacity-85"
    style={{
      borderWidth: isUrgent ? 1.5 : 1,
      borderColor: isUrgent ? orb : "rgba(128, 128, 120, 0.16)",
      boxShadow: [{ x: 0, y: 4, blur: 14, color: "rgba(23, 23, 23, 0.05)" }]
    }}>
    <View class="flex-row items-center justify-between gap-2">
      <Copy size={12} muted>毕方 · {targetLabel}</Copy>
      <TaskStatusBadge value={p.task.status}/>
    </View>
    <Copy bold size={16}>{p.task.title}</Copy>
    <Copy muted size={13}>{p.task.objective}</Copy>
    {isUrgent ? <View class="rounded-2xl bg-obf-warning px-3 py-2">
      <Copy size={12} bold class="text-obf-warning-ink">需要你点一下确认设备操作范围 ›</Copy>
    </View> : <View class="flex-row items-center justify-end">
      <Copy size={12} bold class="text-obf-link">查看任务详情 ›</Copy>
    </View>}
  </View>;
}
