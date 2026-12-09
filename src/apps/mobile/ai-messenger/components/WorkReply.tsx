import { signal, View } from "nsh";
import { Input } from "nsh/base";
import type { Message, State } from "../domain/types";
import { isWorkQuestion, workEvidence, workReplyContext, workSessionId } from "../domain/work-reply";
import { navigation, openChat } from "../navigation";
import { appState, dispatch } from "../store";
import { Action, Card, Copy } from "./Primitives";

export function AskBifangAboutWork(p: { message: Message }) {
  if (!isWorkQuestion(p.message)) return <View/>;
  return <View role="button" focusable class="min-h-11 justify-center self-start px-2"
    onPress={() => {
      dispatch({ type: "consult_work", sourceMessageId: p.message.id, now: Date.now() });
      openChat();
    }}>
    <Copy size={13} class="text-obf-link">引用这条消息，私下问毕方 ›</Copy>
  </View>;
}

interface ReplyPreview {
  summaryId: string;
  suggestion: string;
  threadRevision: number;
}

export function WorkReplyCard(p: { state: State; message: Message }) {
  const preview = signal<ReplyPreview | null>(null);
  const warning = signal("");
  // Keep the native text view and its IME composition alive across keystrokes.
  // Only opening/closing a preview changes its metadata.
  const editedBody = signal("");
  const canSend = signal(false);
  const context = () => workReplyContext(p.state, p.message);
  const evidence = () => workEvidence(p.state, Date.now());
  const session = () => p.state.remoteSessions.find(item => item.id === workSessionId);
  const device = () => p.state.devices.find(item => item.id === session()?.deviceId);

  function prepare() {
    const current = context();
    if (!current || current.sent) return;
    const suggestion = evidence().reply;
    editedBody.set(suggestion);
    canSend.set(!!suggestion.trim());
    preview.set({ summaryId: p.message.id, suggestion, threadRevision: current.thread.revision });
    warning.set("");
  }

  function send() {
    const draft = preview();
    const before = appState();
    const current = workReplyContext(before, p.message);
    if (!draft || !current || current.sent || draft.summaryId !== p.message.id || !editedBody().trim()) return;
    dispatch({ type: "send_work_reply", summaryId: draft.summaryId, body: editedBody(),
      expectedSuggestion: draft.suggestion, threadRevision: draft.threadRevision, now: Date.now() });
    if (workReplyContext(appState(), p.message)?.sent) {
      preview.set(null);
      openChat(current.thread.id);
    } else {
      // A recipient message arrived, or the run changed while the preview was open.
      warning.set("会话有了新进展，这段草稿尚未发出。请重新核对后再拟。");
    }
  }

  return <Card class="gap-2">
    <Copy size={12} muted>毕方 · 回归进展</Copy>
    <Copy size={15}>{p.message.text}</Copy>
    {p.message.text !== evidence().summary ? <View class="gap-1 border-t border-border pt-2">
      <Copy size={12} bold>最新会话状态</Copy>
      <Copy size={14}>{evidence().summary}</Copy>
    </View> : null}
    {session() ? <View role="button" focusable onPress={() => navigation.push({ name: "session", id: workSessionId })}
      class="min-h-11 justify-center self-start">
      <Copy size={13} class="text-obf-link">{device()?.name} · {session()?.title} ›</Copy>
    </View> : null}
    {context()?.sent ? <Action title="查看已发回信" onPress={() => {
      const current = context();
      if (current) openChat(current.thread.id);
    }}/> : context() ? <View class="gap-2">
      {preview()?.summaryId === p.message.id ? <View class="gap-2 border-t border-border pt-2">
        <Copy size={14} bold>回信给{context()?.thread.title}</Copy>
        <Copy size={12} muted>对方只会收到下面这段文字 · 本机演示</Copy>
        <Input multiline accessibilityLabel="回信正文" defaultValue={preview()?.suggestion}
          onChange={({ value }) => {
            editedBody.set(value);
            canSend.set(!!value.trim());
          }} class="min-h-24 rounded-2xl bg-secondary px-3 py-2 text-foreground"/>
        {warning() ? <View class="gap-2">
          <Copy size={13}>{warning()}</Copy>
          <Action title="返回最新进展" onPress={() => { preview.set(null); warning.set(""); }}/>
        </View> : <Action primary title={"确认发给" + context()?.thread.title}
          disabled={!canSend()} onPress={send}/>}
        <Action title="取消回信" onPress={() => { preview.set(null); warning.set(""); }}/>
      </View> : <Action title={"拟一句回给" + context()?.thread.title} onPress={prepare}/>}
    </View> : null}
  </Card>;
}
