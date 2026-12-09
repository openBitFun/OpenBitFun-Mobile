import { View } from "nsh";
import { agentById } from "../domain/model";
import type { State, Task } from "../domain/types";
import { moodFromTaskStatus, orbColorForMood, quipForTaskStatus } from "../assets";
import { hopPulse } from "../store";
import { BifangAvatar, BifangSprite, SpeechPill } from "./BifangCompanion";
import { Copy, Status } from "./Primitives";

export function TaskCard(p: {
  state: State;
  task: Task;
  onPress: () => void;
  perched?: boolean;
  onSummonBifang?: () => void;
}) {
  const owner = agentById(p.state, p.task.ownerAgentId);
  const mood = moodFromTaskStatus(p.task.status);
  const orb = orbColorForMood(mood);
  const teamLabel = p.task.collaboratorAgentIds.length > 0
    ? `${owner?.name ?? "助理"} 等 ${p.task.collaboratorAgentIds.length + 1} 位`
    : (owner?.name ?? "助理");
  const targetLabel = p.task.effectiveTarget === "mobile" ? "此手机" : "设计工作站";
  const quip = quipForTaskStatus(p.task.status, owner?.name ?? "助理");

  return <View style={{ position: "relative", paddingTop: p.perched ? 22 : 0, overflow: "visible" }}>
    {p.perched ? <View style={{
      position: "absolute",
      top: -6,
      right: 12,
      zIndex: 10,
      flexDirection: "row",
      alignItems: "flex-end",
      gap: 6,
      pointerEvents: "box-none"
    }}>
      <SpeechPill text={quip} accent={p.task.status === "needs_input"}/>
      <BifangSprite
        agentId="assistant"
        mood={mood}
        size={60}
        hopTrigger={hopPulse()}
        interactive
      />
    </View> : null}

    <View
      role="button"
      focusable
      onPress={p.onPress}
      class="w-full gap-3 rounded-3xl border bg-card p-4 active:opacity-85"
      style={{
        borderColor: p.perched ? orb : undefined,
        borderWidth: p.perched ? 1.5 : 1,
        boxShadow: p.perched
          ? [{ x: 0, y: 10, blur: 24, color: "rgba(46, 140, 134, 0.14)" }]
          : [{ x: 0, y: 4, blur: 14, color: "rgba(23, 23, 23, 0.05)" }]
      }}>
      <View class="flex-row items-center gap-2.5" style={{ paddingRight: p.perched ? 58 : 0 }}>
        <BifangAvatar id={p.task.ownerAgentId} size={34} state={p.state} mood={mood} showOrb/>
        <View class="min-w-0 flex-1">
          <Copy size={12} bold>{teamLabel}</Copy>
          <Copy size={11} muted>{targetLabel}</Copy>
        </View>
        {!p.perched ? <Status value={p.task.status}/> : null}
      </View>

      <View class="gap-1">
        <View class="flex-row items-center gap-2">
          <Copy bold size={16} class="flex-1">{p.task.title}</Copy>
          {p.perched ? <Status value={p.task.status}/> : null}
        </View>
        <Copy muted size={13}>{p.task.objective}</Copy>
      </View>

      {p.task.status === "needs_input" ? <View class="rounded-2xl bg-obf-warning px-3 py-2">
        <Copy size={12} bold class="text-obf-warning-ink">需要你确认工作站访问范围 · 点击进入审批</Copy>
      </View> : null}

      {p.task.status === "waiting_resource" ? <View class="rounded-2xl bg-secondary px-3 py-2">
        <Copy size={12} muted>工作站离线 · 任务和历史记录已完整保留</Copy>
      </View> : null}

      <View class="flex-row items-center justify-between pt-0.5">
        {p.onSummonBifang && !p.perched ? <View
          role="button"
          focusable
          onPress={p.onSummonBifang}
          class="rounded-full bg-accent px-3 py-1.5 active:opacity-75">
          <Copy size={11} bold class="text-accent-foreground">叫毕方跳过来</Copy>
        </View> : <Copy size={11} muted>{p.perched ? "毕方正在此任务上巡检" : ""}</Copy>}
        <Copy size={13} bold class="text-obf-link">进入任务 ›</Copy>
      </View>
    </View>
  </View>;
}
