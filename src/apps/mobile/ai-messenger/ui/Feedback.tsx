import { View } from "nsh";
import { ControlIcon } from "./ControlIcon";
import { Copy } from "./Copy";

export function Feedback(p: { message: string; tone: "neutral" | "warning" }) {
  const warn = () => p.tone === "warning";
  return <View class={`rounded-2xl px-3.5 py-3 flex-row items-start gap-2.5 ${warn() ? "bg-obf-warning" : "bg-card border border-border"}`}>
    {warn() ? <View class="pt-0.5"><ControlIcon name="alert" size={16} tone="warning"/></View> : null}
    <Copy size={13} class={`flex-1 ${warn() ? "text-obf-warning-ink" : "text-foreground"}`}>{p.message}</Copy>
  </View>;
}
