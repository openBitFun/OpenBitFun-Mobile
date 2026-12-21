import { View, type JSX } from "nsh";
import { Button } from "nsh/base";
import { ControlIcon, type IconName, type IconTone } from "./ControlIcon";
import { Copy } from "./Copy";

type ListRowProps = {
  title: string;
  subtitle?: string;
  value?: string;
  valueTone?: "muted" | "link" | "warning";
  icon?: IconName;
  iconTone?: IconTone;
  leading?: JSX.Element;
  divider?: boolean;
  testID?: string;
  onPress: () => void;
};

export function ListRow(p: ListRowProps) {
  const valueClass = () => p.valueTone === "link" ? "text-obf-link" : p.valueTone === "warning" ? "text-obf-warning-ink" : "";
  return <Button testID={p.testID} onPress={p.onPress}
    class={`min-h-[60px] bg-card px-4 py-3 flex-row items-center gap-3 active:bg-secondary ${p.divider === false ? "" : "border-b border-border"}`}>
    {p.leading ?? (p.icon ? <View class="h-9 w-9 shrink-0 rounded-xl bg-secondary items-center justify-center">
      <ControlIcon name={p.icon} size={18} tone={p.iconTone ?? "default"}/>
    </View> : null)}
    <View class="min-w-0 flex-1 gap-0.5">
      <Copy size={15} bold>{p.title}</Copy>
      {p.subtitle ? <Copy size={12} muted lines={1}>{p.subtitle}</Copy> : null}
    </View>
    {p.value ? <Copy size={13} bold={p.valueTone === "link"} muted={!p.valueTone || p.valueTone === "muted"} class={valueClass()}>{p.value}</Copy> : null}
    <ControlIcon name="chevron" size={16} tone="muted"/>
  </Button>;
}
