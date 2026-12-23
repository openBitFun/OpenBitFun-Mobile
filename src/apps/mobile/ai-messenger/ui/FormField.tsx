import { View, type JSX } from "nsh";
import { Input } from "nsh/base";
import { Copy } from "./Copy";

type FieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  masked?: boolean;
  placeholder?: string;
  testID?: string;
  action?: JSX.Element;
};

export function FormField(p: FieldProps) {
  return <View class="gap-1.5">
    <View class="flex-row items-center justify-between">
      <Copy muted size={13} class="px-1">{p.label}</Copy>
      {p.action}
    </View>
    <Input testID={p.testID} accessibilityLabel={p.label} value={p.value} masked={p.masked}
      autoCapitalize={"none"} autoCorrect={false} autoComplete={p.masked ? "off" : undefined}
      onChange={({ value }) => p.onChange(value)} placeholder={p.placeholder}
      class="min-h-12 rounded-xl border border-border bg-card ios:border-0 ios:bg-grouped-row px-4 text-[17px] text-foreground android:placeholder:text-muted-foreground"/>
  </View>;
}
