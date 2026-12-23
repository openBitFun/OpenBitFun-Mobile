import { fontScale, View, type JSX } from "nsh";
import { Button } from "nsh/base";
import { ControlIcon, type IconName, type IconTone } from "./ControlIcon";
import { Copy } from "./Copy";

export function ListGroup(p: { title?: string; footer?: string; children?: JSX.Element }) {
  return <View class="gap-2">
    {p.title ? <Copy size={13} muted class="px-4">{p.title}</Copy> : null}
    <View class="rounded-[14px] bg-card ios:bg-grouped-row overflow-hidden" style={{ borderCurve: "continuous" }}>
      {p.children}
    </View>
    {p.footer ? <Copy size={13} muted class="px-4">{p.footer}</Copy> : null}
  </View>;
}

type ListRowProps = {
  title: string;
  subtitle?: string;
  value?: string;
  valueTone?: "muted" | "link" | "warning";
  icon?: IconName;
  iconTone?: IconTone;
  leading?: JSX.Element;
  leadingWidth?: number;
  divider?: boolean;
  testID?: string;
  onPress?: () => void;
};

export function ListRow(p: ListRowProps) {
  const valueClass = () => p.valueTone === "link" ? "text-obf-link" : p.valueTone === "warning" ? "text-obf-warning-ink" : "";
  const value = () => p.value ? <Copy size={14} muted class={valueClass()}>{p.value}</Copy> : null;
  const content = () => <View class={`flex-row items-center px-4 gap-3 ${p.subtitle ? "min-h-[68px] py-2.5" : "min-h-[52px] py-2"}`}>
    {p.leading ?? (p.icon ? <View class="w-6 items-center">
      <ControlIcon name={p.icon} size={23} tone={p.iconTone}/>
    </View> : null)}
    <View class="min-w-0 flex-1 gap-0.5">
      <Copy size={17}>{p.title}</Copy>
      {p.subtitle ? <Copy size={13} muted>{p.subtitle}</Copy> : null}
      {fontScale() > 1.25 ? value() : null}
    </View>
    <View class="flex-row items-center gap-1.5">
      {fontScale() <= 1.25 ? value() : null}
      {p.onPress ? <View class="opacity-60"><ControlIcon name="chevron" size={16} tone="muted"/></View> : null}
    </View>
    {p.divider === false ? null : <View class="absolute right-0 bottom-0 bg-border ios:bg-separator"
      style={{ height: 0.5, left: p.leading ? 28 + (p.leadingWidth ?? 40) : p.icon ? 52 : 16 }}/>}
  </View>;
  return p.onPress ? <Button testID={p.testID} onPress={p.onPress} class="active:bg-secondary ios:active:bg-grouped-fill">
    {content()}
  </Button> : <View testID={p.testID}>{content()}</View>;
}
