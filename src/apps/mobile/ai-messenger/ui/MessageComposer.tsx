import { platform, signal, View, type JSX } from "nsh";
import { Button, Input } from "nsh/base";
import { ControlIcon } from "./ControlIcon";

type MessageComposerProps = {
  value: string;
  recipient: string;
  inputID?: string;
  leadingAction?: JSX.Element;
  trailingAction?: JSX.Element;
  canSend?: boolean;
  onChange: (value: string) => void;
  onSend: () => void;
  sending?: boolean;
  expandedDraft?: boolean;
  onStop?: () => void;
};

export function MessageComposer(p: MessageComposerProps) {
  const inputContentHeight = signal(40);
  const composing = signal(false);
  // UIKit delivers the final edit before ending composition. Keep marked
  // text out of the conversation draft until that last edit has arrived.
  let pendingEdit: string | undefined;
  const inputHeight = () => Math.min(p.expandedDraft ? 142 : 116, Math.max(40, inputContentHeight()));
  const placeholder = () => p.recipient === "毕方" ? "告诉毕方想做什么…" : "发给 " + p.recipient + "…";

  function submit() {
    if (!p.sending && !composing() && !p.onStop && (p.value.trim() || p.canSend)) p.onSend();
  }

  const isGlass = platform.os === "ios";
  return <View class={`min-h-[52px] flex-row items-end rounded-[26px] px-1 py-1 ${isGlass ? "" : "border border-border bg-card"}`}
    style={{ glassEffect: "regular", overflow: "hidden" }}>
    {p.leadingAction ?? <View class="w-3.5"/>}
    <Input testID={p.inputID} value={p.value}
      multiline submitBehavior="newline" onSubmit={submit}
      onChange={({ value }) => {
        if (composing()) pendingEdit = value;
        else p.onChange(value);
      }}
      onCompositionChange={({ composing: active }) => {
        if (!active && pendingEdit !== undefined) {
          p.onChange(pendingEdit);
          pendingEdit = undefined;
        }
        composing.set(active);
      }}
      onContentSizeChange={({ size }) => inputContentHeight.set(size.height)}
      accessibilityLabel={"发消息给" + p.recipient}
      placeholder={placeholder()} class="min-w-0 flex-1 text-foreground"
      style={{ fontSize: 16, lineHeight: 22, height: inputHeight(), textAlignVertical: "top", paddingTop: 9 }}/>
    {p.trailingAction ?? null}
    {p.onStop || p.value.trim() || p.canSend ? <Button
      accessibilityLabel={p.onStop ? "停止生成" : "发给" + p.recipient}
      disabled={!p.onStop && (p.sending || composing())}
      onPress={() => { if (p.onStop) p.onStop(); else submit(); }}
      class="w-11 h-11 items-center justify-center active:opacity-60 disabled:opacity-40">
      <View class="w-9 h-9 rounded-full bg-primary items-center justify-center">
        <ControlIcon name={p.onStop ? "stop" : "send"} size={18} inverted/>
      </View>
    </Button> : <View class="w-3.5"/>}
  </View>;
}
