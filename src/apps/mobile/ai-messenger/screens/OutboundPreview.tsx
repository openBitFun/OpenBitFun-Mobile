import { keyboardFrame, signal, View } from "nsh";
import { AlertDialog, Input } from "nsh/base";
import { Copy } from "../ui";
import { navigation, openChat, type OutboundDraft } from "../navigation";
import { resolveDraftRecipient } from "../domain/model";
import { messageAttempt, appState, authState, previewEdits, directTransport } from "../store";

export function OutboundPreview(p: { draft: OutboundDraft }) {
  const draft = p.draft;
  const key = draft.editKey;
  const edit = () => previewEdits()[key];
  const busy = () => edit()?.status === "sending";
  const unknown = () => edit()?.status === "unknown";
  const initial = edit()?.body ?? draft.initialText;
  const body = () => edit()?.body ?? initial;
  const composing = signal(false);
  let pending: string | undefined;
  const current = () => {
    const thread = resolveDraftRecipient(appState().conversations, draft.requestedRecipient);
    return authState().signedIn && authState().userId === draft.accountId &&
      thread?.id === draft.threadId && thread.peerUserId === draft.peerUserId &&
      thread.title === draft.recipient && thread.peerLogin === draft.login;
  };
  function update(text: string) {
    if (!current() || busy()) return;
    previewEdits.set({ ...previewEdits(), [key]: { threadId: draft.threadId, attempt: edit()?.attempt, body: text, status: unknown() ? "unknown" : "editing" } });
  }
  const enabled = () => current() && !busy() && !composing() && !!body().trim() && edit()?.status !== "submitted";
  async function send() {
    if (!enabled()) return;
    if (unknown()) {
      const result = await AlertDialog.show({
        title: "确认再次发送？", description: "上一条消息可能已发出。请先核对会话，避免重复发送。",
        actions: [{ id: "cancel", label: "取消", role: "cancel" }, { id: "retry", label: "再次发送" }],
      });
      if (result.action !== "retry" || !enabled() || !unknown()) return;
    }
    const attempt = { threadId: draft.threadId, attempt: messageAttempt(body().trim(), edit()?.attempt), body: body(), status: "sending" as const };
    previewEdits.set({ ...previewEdits(), [key]: attempt });
    let submitted = false;
    try {
      await directTransport.send(draft.threadId, attempt.body.trim(), draft.replyToId, attempt.attempt.clientId);
      submitted = true;
    } catch {
      // The native event can arrive before the transport promise rejects.
      submitted = appState().messages.some(m => m.conversationId === draft.threadId &&
        m.authorId === "user" && m.clientMsgId === attempt.attempt.clientId && (m.deliveryStatus === "delivered" || m.deliveryStatus === "queued_offline"));
    }
    if (edit() !== attempt) return;
    previewEdits.set({ ...previewEdits(), [key]: { ...attempt, status: submitted ? "submitted" : "unknown" } });
    const top = navigation.routes().at(-1);
    if (submitted && current() && top?.name === "outbound_preview" && top.draft.editKey === key) openChat(draft.threadId);
  }

  return <View class="flex-1 bg-background">
    <View class="min-h-14 flex-row items-center justify-between px-4 py-1">
      <View role="button" focusable accessibilityLabel="返回草稿" onPress={() => navigation.pop()}
        class="min-h-11 min-w-16 justify-center">
        <Copy size={16} class="text-obf-link">返回</Copy>
      </View>
      <Copy size={17} bold>站内单聊</Copy>
      <View role="button" focusable testID="send-outbound-preview" accessibilityLabel={"确认发给" + draft.recipient}
        disabled={!enabled()} onPress={() => void send()}
        class="min-h-11 min-w-16 items-center justify-center rounded-full bg-primary px-3 disabled:opacity-40">
        <Copy size={15} bold class="text-primary-foreground">{busy() ? "提交中" : unknown() ? "重发" : "发送"}</Copy>
      </View>
    </View>
    <View class="mx-5 flex-row gap-3 border-b border-border py-4">
      <Copy size={16} muted>收件人</Copy>
      <View class="flex-1 min-w-0 gap-1">
        <Copy size={16} bold lines={2}>{draft.recipient}</Copy>
        {draft.login ? <Copy size={14} muted>@{draft.login}</Copy> : null}
      </View>
    </View>
    {edit()?.status === "submitted" && current() ? <View role="button" focusable class="mx-5 min-h-11 justify-center" onPress={() => openChat(draft.threadId)}>
      <Copy size={14} class="text-obf-link">已提交，查看会话 ›</Copy>
    </View> : !current() ? <Copy size={14} class="px-5 pt-3 text-obf-warning-ink">账号或联系人已变更，请返回重新核对。</Copy>
      : unknown() ? <View role="button" focusable class="mx-5 min-h-11 justify-center" onPress={() => openChat(draft.threadId)}>
        <Copy size={14} class="text-obf-warning-ink">发送结果未知，前往会话核对 ›</Copy>
      </View> : null}
    <View class="flex-1 px-5 pt-4" style={{ paddingBottom: keyboardFrame().height + 8 }}>
      {!current() ? null : busy() || edit()?.status === "submitted" ? <Copy size={17}>{body()}</Copy> : <Input multiline testID="outbound-preview-body" accessibilityLabel="消息正文"
        placeholder="输入消息正文" defaultValue={body()}
        onChange={({ value }) => { if (composing()) pending = value; else update(value); }}
        onCompositionChange={({ composing: active }) => {
          if (!active && pending !== undefined) { update(pending); pending = undefined; }
          composing.set(active);
        }}
        style={{ fontSize: 17, lineHeight: 26, textAlignVertical: "top" }}
        class="flex-1 min-h-12 text-foreground"/>}
    </View>
  </View>;
}
