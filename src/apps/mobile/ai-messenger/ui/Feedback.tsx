import { View } from "nsh";
import { Copy } from "./Copy";

export function Feedback(p: { message: string; tone: "neutral" | "warning" }) {
  return <View class={`rounded-xl px-3.5 py-2.5 ${p.tone === "warning" ? "bg-obf-warning" : "bg-secondary"}`}>
    <Copy size={12} class={p.tone === "warning" ? "text-obf-warning-ink" : "text-foreground"}>{p.message}</Copy>
  </View>;
}
