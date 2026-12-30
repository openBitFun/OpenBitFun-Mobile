import { platform, signal, token, View, type JSX } from "nsh";
import { Button, Input } from "nsh/base";
import { androidGlass, hasAndroidGlass } from "./androidGlass";
import { ControlIcon } from "./ControlIcon";

type MessageComposerProps = {
  value: string;
  recipient: string;
  inputID?: string;
  leadingAction?: JSX.Element;
  trailingAction?: JSX.Element;
  canSend?: boolean;
  onVoice?: () => void;
  voicePreview?: JSX.Element;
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

  const hasSend = () => !!(p.onStop || p.value.trim() || p.canSend);
  // Keep the same native Input mounted through IME edits. Once there is a
  // draft, give it the same full-width line as the dictation preview.
  const stacked = () => !!p.onVoice && !!p.value;
  const isGlass = platform.os === "ios" || hasAndroidGlass;
  return <View class={`min-h-[52px] rounded-[26px] px-1 pb-1 ${stacked() ? "pt-2" : "pt-1 flex-row items-end"} ${isGlass ? "" : "border border-border bg-card"}`}
    style={{ overflow: "hidden", glassEffect: platform.os === "ios" ? "regular" : undefined, ...androidGlass() }}>
    {p.voicePreview ?? <>
      {stacked() ? null : p.leadingAction ?? <View class="w-3.5"/>}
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
        placeholder={placeholder()} class={`min-w-0 text-foreground android:placeholder:text-muted-foreground ${stacked() ? "mx-4" : "flex-1"}`}
        style={{ placeholderColor: token("im-muted"), fontSize: stacked() ? 17 : 16, lineHeight: 22, height: inputHeight(), textAlignVertical: "top", paddingTop: stacked() ? 5 : 9 }}/>
      <View class="flex-row items-center">
        {stacked() ? <>{p.leadingAction}<View class="flex-1"/></> : null}
        {p.trailingAction ?? null}
        {p.onVoice ? <Button testID="chat-voice" accessibilityLabel="语音输入"
          disabled={composing()} onPress={() => p.onVoice?.()}
          class="w-11 h-11 items-center justify-center active:opacity-60 disabled:opacity-40">
          {hasSend() ? <ControlIcon name="waveform" size={22}/> :
            <View class="w-10 h-10 rounded-full bg-im-tint items-center justify-center">
              <ControlIcon name="waveform" size={21} inverted/>
            </View>}
        </Button> : null}
        {hasSend() ? <Button
          accessibilityLabel={p.onStop ? "停止生成" : "发给" + p.recipient}
          disabled={!p.onStop && (p.sending || composing())}
          onPress={() => { if (p.onStop) p.onStop(); else submit(); }}
          class="w-11 h-11 items-center justify-center active:opacity-60 disabled:opacity-40">
          <View class="w-10 h-10 rounded-full bg-im-tint items-center justify-center">
            <ControlIcon name={p.onStop ? "stop" : "send"} size={18} inverted/>
          </View>
        </Button> : p.onVoice ? null : <View class="w-3.5"/>}
      </View>
    </>}
  </View>;
}
