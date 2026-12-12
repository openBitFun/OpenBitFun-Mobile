import { View, type JSX } from "nsh";
import { Button, Input } from "nsh/base";
import { ControlIcon } from "./ControlIcon";

type MessageComposerProps = {
  value: string;
  recipient: string;
  inputID?: string;
  leadingAction?: JSX.Element;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop?: () => void;
};

export function MessageComposer(p: MessageComposerProps) {
  function submit() {
    if (!p.onStop && p.value.trim()) p.onSend();
  }

  return <View class="h-12 flex-row items-center rounded-[24px] border border-border bg-background px-0.5"
    style={{ glassEffect: "regular", overflow: "hidden" }}>
    {p.leadingAction ?? <View class="w-4"/>}
    <Input testID={p.inputID} value={p.value} onChange={({ value }) => p.onChange(value)}
      returnKeyType="send" onSubmit={submit} accessibilityLabel={"发消息给" + p.recipient}
      placeholder="发消息" class="min-w-0 flex-1 h-11 text-foreground" style={{ fontSize: 16 }}/>
    {p.onStop || p.value.trim() ? <Button
      accessibilityLabel={p.onStop ? "停止生成" : "发给" + p.recipient}
      onPress={() => { if (p.onStop) p.onStop(); else submit(); }}
      class="w-11 h-11 items-center justify-center active:opacity-60">
      <View class="w-8 h-8 rounded-full bg-primary items-center justify-center">
        <ControlIcon name={p.onStop ? "stop" : "send"} size={20} inverted/>
      </View>
    </Button> : <View class="w-4"/>}
  </View>;
}
