import { View } from "nsh";
import { Button } from "nsh/base";
import { Copy } from "./Copy";

type SegmentProps<T extends string> = {
  options: readonly T[];
  value: T;
  onChange: (next: T) => void;
  appearance?: "inset" | "underline";
};

export function SegmentedControl<T extends string>(p: SegmentProps<T>) {
  const line = () => p.appearance === "underline";
  return <View role="tablist" class={line() ? "flex-row border-b border-border bg-background px-2" : "flex-row rounded-2xl bg-secondary p-1"}>
    {p.options.map(option => {
      const selected = () => option === p.value;
      return <Button role="tab" accessibilityLabel={option} selected={selected()}
        onPress={() => p.onChange(option)}
        class={`min-h-11 flex-1 items-center justify-center ${!line() && selected() ? "rounded-xl bg-card" : ""}`}>
        <Copy size={14} bold={selected()} muted={!selected()}>{option}</Copy>
        {line() && selected() ? <View class="absolute bottom-0 h-[2.5px] w-8 rounded-full bg-obf-link"/> : null}
      </Button>;
    })}
  </View>;
}
