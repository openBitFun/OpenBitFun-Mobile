import { keyboardFrame, signal, View } from "nsh";
import { Input } from "nsh/base";
import { Copy } from "../components/Primitives";
import { focusedOutingDraft } from "../components/Outing";
import { outingConversationId } from "../domain/outings";
import { workReplyContext } from "../domain/work-reply";
import { navigation, openChat, type OutboundDraft } from "../navigation";
import { appState, dispatch } from "../store";

export function OutboundPreview(p: { draft: OutboundDraft }) {
  const draft = p.draft;
  const isOuting = draft.kind === "outing";
  const cancelTitle = isOuting ? "取消，回去再想想" : "取消回信";
  const sendTitle = (isOuting ? "确认分享给" : "确认发给") + draft.recipient;
  const canSend = signal(!!draft.initialText.trim());
  const error = signal("");
  const editedBody = signal(draft.initialText);

  function send() {
    const body = editedBody().trim();
    if (!body || error()) return;
    if (draft.kind === "outing") {
      const current = appState().outing;
      if (current?.id === draft.outingId && current.phase === "draft") {
        dispatch({ type: "share_outing", outingId: current.id, body, now: Date.now() });
        const result = appState().outing;
        if (result?.id === current.id && result.phase === "shared") {
          focusedOutingDraft.set(null);
          openChat(outingConversationId);
          return;
        }
      }
    } else {
      const before = appState();
      const summary = before.messages.find(message => message.id === draft.summaryId);
      const source = summary && workReplyContext(before, summary);
      if (source && !source.sent) {
        dispatch({ type: "send_work_reply", summaryId: draft.summaryId, body,
          expectedSuggestion: draft.initialText, threadRevision: draft.threadRevision, now: Date.now() });
        if (workReplyContext(appState(), summary)?.sent) {
          openChat(source.thread.id);
          return;
        }
      }
    }
    error.set("这件事有了新进展。请返回对话，重新核对后再发。");
  }

  const cancel = () => navigation.pop();
  return <View class="flex-1 bg-background">
    <View class="min-h-14 flex-row items-center justify-between gap-2 border-b border-border px-4 py-1">
      <View role="button" focusable accessibilityLabel={cancelTitle} onPress={cancel}
        class="min-h-11 justify-center px-1">
        <Copy size={14} class="text-obf-link">{cancelTitle}</Copy>
      </View>
      <View role="button" focusable testID="send-outbound-preview" accessibilityLabel={sendTitle}
        disabled={!canSend() || !!error()} onPress={send}
        class="min-h-11 justify-center rounded-full bg-primary px-4 disabled:opacity-40">
        <Copy size={14} bold class="text-primary-foreground">{sendTitle}</Copy>
      </View>
    </View>
    <View class="flex-1 gap-3 p-4" style={{ paddingBottom: keyboardFrame().height + 8 }}>
      <Copy size={12} muted>发给{draft.recipient} · 本机演示</Copy>
      <Copy size={20} bold>{isOuting ? "邀请预览" : "回信给" + draft.recipient}</Copy>
      <Copy size={14} muted>{isOuting
        ? "小林只会看到下面这段。对这份邀请的回复，毕方会带回来给你。"
        : "对方只会收到下面这段文字。"}</Copy>
      {error() ? <Copy size={14} class="text-obf-warning-ink">{error()}</Copy> : null}
      <Input multiline testID="outbound-preview-body" accessibilityLabel={isOuting ? "写给小林的邀请" : "回信正文"}
        placeholder={isOuting ? "写给小林的邀请" : "回信正文"} defaultValue={draft.initialText}
        onChange={({ value }) => { editedBody.set(value); canSend.set(!!value.trim()); }}
        class="flex-1 min-h-12 rounded-2xl bg-secondary px-3 py-2 text-foreground"/>
    </View>
  </View>;
}
