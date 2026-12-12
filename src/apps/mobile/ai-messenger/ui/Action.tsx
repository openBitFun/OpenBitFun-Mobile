import { Button } from "nsh/base";
import { Copy } from "./Copy";

type ActionProps = {
  title: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "destructive" | "quiet";
  disabled?: boolean;
  busy?: boolean;
  testID?: string;
  grow?: boolean;
};

const colors = {
  primary: { background: "bg-primary", text: "text-primary-foreground" },
  secondary: { background: "bg-secondary", text: "text-secondary-foreground" },
  destructive: { background: "border border-destructive", text: "text-destructive" },
  quiet: { background: "", text: "text-muted-foreground" },
} as const;

export function Action(p: ActionProps) {
  const tone = () => colors[p.variant ?? "secondary"];
  return <Button testID={p.testID} accessibilityLabel={p.title} disabled={p.disabled || p.busy} busy={p.busy}
    onPress={p.onPress} class={`min-h-11 items-center justify-center rounded-[14px] px-4 py-2.5 active:opacity-70 disabled:opacity-40 ${p.grow ? "flex-1" : ""} ${tone().background}`}>
    <Copy bold={p.variant !== "quiet"} class={tone().text}>{p.title}</Copy>
  </Button>;
}
