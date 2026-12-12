import { View, type JSX } from "nsh";
import { Button } from "nsh/base";
import { Copy } from "./Copy";

export function PageHeader(p: { title: string; subtitle?: string; large?: boolean; back?: () => void; action?: JSX.Element }) {
  return <View class="min-h-14 flex-row items-center gap-3 px-4 py-2">
    {p.back ? <Button accessibilityLabel="返回" onPress={p.back} class="h-11 w-11 items-center justify-center rounded-full bg-secondary active:opacity-70"><Copy size={22}>‹</Copy></Button> : null}
    <View class="min-w-0 flex-1 gap-0.5">
      <Copy bold size={p.large ? 24 : 17}>{p.title}</Copy>
      {p.subtitle ? <Copy size={12} muted>{p.subtitle}</Copy> : null}
    </View>
    {p.action}
  </View>;
}
