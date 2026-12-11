import { Text, View } from "nsh";
import type { JSX } from "nsh";
import type { State, TaskStatus } from "../domain/types";
import { BifangAvatar } from "./BifangCompanion";

export function Copy(p: { children?: JSX.Element; size?: number; muted?: boolean; lines?: number; bold?: boolean; class?: string }) {
  return <Text class={`${p.muted ? "text-muted-foreground" : "text-foreground"} ${p.class ?? ""}`} style={{
    numberOfLines: p.lines, fontSize: p.size ?? 15, fontWeight: p.bold ? "600" : "400", lineHeight: (p.size ?? 15) * 1.45
  }}>{p.children}</Text>;
}

export function Avatar(p: { id: string; size?: number; state: State }) {
  return <BifangAvatar id={p.id} size={p.size ?? 46} state={p.state}/>;
}

export function Action(p: { title: string; onPress: () => void; primary?: boolean; disabled?: boolean; destructive?: boolean }) {
  const tone = p.primary ? "bg-primary text-primary-foreground" :
    p.destructive ? "border border-destructive text-destructive" : "bg-secondary text-secondary-foreground";
  return <View role="button" focusable accessibilityLabel={p.title} disabled={p.disabled} onPress={p.onPress}
    class={`min-h-11 items-center justify-center rounded-2xl px-4 py-3 active:opacity-70 disabled:opacity-40 ${tone}`}>
    <Text class={p.primary ? "text-primary-foreground font-semibold" : p.destructive ? "text-destructive font-semibold" : "text-secondary-foreground font-semibold"}>{p.title}</Text>
  </View>;
}

export function Status(p: { value: TaskStatus }) {
  const warning = ["needs_input", "waiting_resource", "failed"].includes(p.value);
  const success = p.value === "completed";
  const active = p.value === "running" || p.value === "queued";
  const text: Record<TaskStatus, string> = {
    draft: "草稿", queued: "排队中", running: "执行中", needs_input: "待你确认",
    paused: "已暂停", waiting_resource: "等待工作站", completed: "已完成",
    failed: "执行失败", cancelled: "已取消"
  };
  const dotColor = warning ? "#D97706" : success ? "#10B981" : active ? "#2563EB" : "#8E8D87";
  const tone = warning ? "bg-obf-warning" : success ? "bg-obf-assistant" : "bg-secondary";
  const labelClass = warning ? "text-obf-warning-ink" : success ? "text-obf-assistant-ink" : "text-secondary-foreground";
  return <View class={`self-start flex-row items-center gap-1.5 rounded-full px-2.5 py-1 ${tone}`}>
    <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: dotColor }}/>
    <Copy size={11} bold class={labelClass}>{text[p.value]}</Copy>
  </View>;
}

export function SectionTitle(p: { title: string; subtitle?: string; action?: string; onAction?: () => void }) {
  return <View class="min-h-10 flex-row items-center justify-between pt-1">
    <View class="gap-0.5">
      <Copy bold size={17}>{p.title}</Copy>
      {p.subtitle ? <Copy size={12} muted>{p.subtitle}</Copy> : null}
    </View>
    {p.action ? <View role="button" focusable onPress={p.onAction} class="min-h-10 justify-center px-2 active:opacity-70"><Copy size={13} class="text-obf-link">{p.action}</Copy></View> : null}
  </View>;
}

export function Card(p: { children?: JSX.Element; class?: string }) {
  return <View class={`rounded-3xl border border-border bg-card p-4 ${p.class ?? ""}`}
    style={{ boxShadow: [{ x: 0, y: 6, blur: 18, color: "rgba(23, 23, 23, 0.05)" }] }}>{p.children}</View>;
}

export function PageHeader(p: { title: string; subtitle?: string; large?: boolean; back?: () => void; action?: JSX.Element }) {
  return <View class="min-h-14 flex-row items-center gap-3 px-4 py-2">
    {p.back ? <View role="button" focusable onPress={p.back} class="h-10 w-10 items-center justify-center rounded-full bg-secondary active:opacity-70"><Copy size={22}>‹</Copy></View> : null}
    <View class="min-w-0 flex-1 gap-0.5">
      <Copy bold size={p.large ? 24 : 17}>{p.title}</Copy>
      {p.subtitle ? <Copy size={12} muted>{p.subtitle}</Copy> : null}
    </View>
    {p.action}
  </View>;
}
