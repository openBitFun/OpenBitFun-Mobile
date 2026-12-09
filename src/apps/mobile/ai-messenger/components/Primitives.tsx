import { Text, View } from "nsh";
import type { JSX } from "nsh";
import { agentById } from "../domain/model";
import type { State, TaskStatus } from "../domain/types";

export function Copy(p: { children?: JSX.Element; size?: number; muted?: boolean; bold?: boolean; class?: string }) {
  return <Text class={`${p.muted ? "text-muted-foreground" : "text-foreground"} ${p.class ?? ""}`} style={{
    fontSize: p.size ?? 15, fontWeight: p.bold ? "600" : "400", lineHeight: (p.size ?? 15) * 1.45
  }}>{p.children}</Text>;
}
export function Avatar(p: { id: string; size?: number; state: State }) {
  const agent = agentById(p.state, p.id);
  const initials = agent?.isPrimary ? "主" : agent?.name.slice(0, 1) ?? "群";
  const tone = p.id === "assistant" ? "bg-accent text-accent-foreground" :
    p.id === "research" ? "bg-secondary text-secondary-foreground" :
    p.id === "writing" ? "bg-obf-warning text-obf-warning-ink" :
    p.id === "code" ? "bg-obf-assistant text-obf-assistant-ink" : "bg-muted text-foreground";
  return <View class={`shrink-0 items-center justify-center rounded-2xl ${tone}`}
    style={{ width: p.size ?? 46, height: p.size ?? 46 }}>
    <Copy bold size={(p.size ?? 46) * .38}>{initials}</Copy>
  </View>;
}
export function Action(p: { title: string; onPress: () => void; primary?: boolean; disabled?: boolean; destructive?: boolean }) {
  const tone = p.primary ? "bg-primary text-primary-foreground" :
    p.destructive ? "border border-destructive text-destructive" : "bg-secondary text-secondary-foreground";
  return <View role="button" focusable disabled={p.disabled} onPress={p.onPress}
    class={`min-h-11 items-center justify-center rounded-xl px-4 py-3 active:opacity-70 disabled:opacity-40 ${tone}`}>
    <Text class={p.primary ? "text-primary-foreground font-semibold" : p.destructive ? "text-destructive font-semibold" : "text-secondary-foreground font-semibold"}>{p.title}</Text>
  </View>;
}
export function Status(p: { value: TaskStatus }) {
  const warning = ["needs_input", "waiting_resource", "failed"].includes(p.value);
  const success = p.value === "completed";
  const text: Record<TaskStatus,string> = {
    draft: "草稿", queued: "排队中", running: "进行中", needs_input: "待你处理",
    paused: "已暂停", waiting_resource: "等待工作站", completed: "已完成",
    failed: "执行失败", cancelled: "已取消"
  };
  const tone = warning ? "bg-obf-warning text-obf-warning-ink" : success ? "bg-obf-assistant text-obf-assistant-ink" : "bg-secondary text-secondary-foreground";
  return <View class={`self-start rounded-full px-2.5 py-1 ${tone}`}><Copy size={12} bold>{text[p.value]}</Copy></View>;
}
export function SectionTitle(p: { title: string; action?: string; onAction?: () => void }) {
  return <View class="min-h-11 flex-row items-center justify-between">
    <Copy bold size={17}>{p.title}</Copy>
    {p.action ? <View role="button" focusable onPress={p.onAction} class="min-h-11 justify-center px-2"><Copy size={13} muted>{p.action}</Copy></View> : null}
  </View>;
}
export function Card(p: { children?: JSX.Element; class?: string }) {
  return <View class={`rounded-2xl border border-border bg-card p-4 ${p.class ?? ""}`}>{p.children}</View>;
}
export function PageHeader(p: { title: string; subtitle?: string; large?: boolean; back?: () => void; action?: JSX.Element }) {
  return <View class="min-h-14 flex-row items-center gap-3 border-b border-border px-4 py-2">
    {p.back ? <View role="button" focusable onPress={p.back} class="h-11 w-10 justify-center"><Copy size={25}>‹</Copy></View> : null}
    <View class="min-w-0 flex-1 gap-0.5">
      <Copy bold size={p.large ? 22 : 16}>{p.title}</Copy>
      {p.subtitle ? <Copy size={12} muted>{p.subtitle}</Copy> : null}
    </View>
    {p.action}
  </View>;
}
