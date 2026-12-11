import { keyboardFrame, signal, View } from "nsh";
import { Input } from "nsh/base";
import { Copy } from "../components/Primitives";
import { navigation, openChat, type OutboundDraft } from "../navigation";
import { resolveDraftRecipient } from "../domain/model";
import { appState, authState, sendDirectImMessage } from "../store";

export function OutboundPreview(p: { draft: OutboundDraft }) {
  const draft = p.draft;
  const sendTitle = "确认发给" + draft.recipient;
  const canSend = signal(!!draft.initialText.trim());
  const busy = signal(false);
  const error = signal("");
  const editedBody = signal(draft.initialText);

  async function send() {
    const body = editedBody().trim();
    if (!body || busy()) return;
    const thread = resolveDraftRecipient(appState().conversations, draft.requestedRecipient);
    if (!authState().signedIn || authState().userId !== draft.accountId ||
        thread?.id !== draft.threadId || thread.peerUserId !== draft.peerUserId) {
      error.set("账号或联系人已变更，请返回重新核对。");
      return;
    }
    busy.set(true);
    error.set("");
    try {
      await sendDirectImMessage(draft.threadId, body, draft.replyToId);
      openChat(draft.threadId);
    } catch (err) {
      error.set("发送失败：" + String(err));
    } finally {
      busy.set(false);
    }
  }

  return <View class="flex-1 bg-background">
    <View class="min-h-14 flex-row items-center justify-between gap-2 border-b border-border px-4 py-1">
      <View role="button" focusable accessibilityLabel="取消发送" onPress={() => navigation.pop()}
        class="min-h-11 justify-center px-1">
        <Copy size={14} class="text-obf-link">取消</Copy>
      </View>
      <View role="button" focusable testID="send-outbound-preview" accessibilityLabel={sendTitle}
        disabled={!canSend() || busy()} onPress={() => void send()}
        class="h-10 justify-center rounded-full bg-primary px-4 disabled:opacity-40">
        <Copy size={13} bold class="text-primary-foreground">{busy() ? "发送中…" : sendTitle}</Copy>
      </View>
    </View>
    <View class="flex-1 gap-3 p-4" style={{ paddingBottom: keyboardFrame().height + 8 }}>
      <Copy size={12} muted>站内单聊 · 收件人：{draft.recipient}</Copy>
      <Copy size={20} bold>发给 {draft.recipient}</Copy>
      <Copy size={13} muted>请核对下面的正文。确认后，这段文字会发送到对方的站内会话。</Copy>
      {error() ? <Copy size={13} class="text-obf-warning-ink">{error()}</Copy> : null}
      <Input multiline testID="outbound-preview-body" accessibilityLabel="消息正文"
        placeholder="输入要发出的完整正文" defaultValue={draft.initialText}
        onChange={({ value }) => { editedBody.set(value); canSend.set(!!value.trim()); }}
        class="flex-1 min-h-12 rounded-2xl border border-border bg-card px-3.5 py-2.5 text-foreground"/>
    </View>
  </View>;
}
