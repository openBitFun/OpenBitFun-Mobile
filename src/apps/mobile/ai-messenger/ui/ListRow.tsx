import { View } from "nsh";
import { Button } from "nsh/base";
import { Copy } from "./Copy";

type ListRowProps = {
  title: string;
  subtitle?: string;
  value?: string;
  testID?: string;
  onPress: () => void;
};

export function ListRow(p: ListRowProps) {
  return <Button testID={p.testID} onPress={p.onPress}
    class="min-h-14 bg-secondary px-4 py-2.5 flex-row items-center gap-3 active:opacity-70">
    <View class="min-w-0 flex-1 gap-0.5">
      <Copy bold>{p.title}</Copy>
      {p.subtitle ? <Copy size={12} muted>{p.subtitle}</Copy> : null}
    </View>
    {p.value ? <Copy size={13} muted>{p.value}</Copy> : null}
    <Copy size={16} muted>›</Copy>
  </Button>;
}
