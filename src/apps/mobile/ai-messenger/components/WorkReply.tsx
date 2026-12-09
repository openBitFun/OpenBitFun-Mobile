import { View } from "nsh";
import type { Message, State } from "../domain/types";
import { isWorkQuestion, workEvidence, workReplyContext, workSessionId } from "../domain/work-reply";
import { navigation, openChat } from "../navigation";
import { dispatch } from "../store";
import { Action, Card, Copy } from "./Primitives";

export function AskBifangAboutWork(p: { message: Message }) {
  if (!isWorkQuestion(p.message)) return <View/>;
  return <View role="button" focusable accessibilityLabel="引用这条消息，私下问毕方 ›" class="min-h-11 justify-center self-start px-2"
    onPress={() => {
      dispatch({ type: "consult_work", sourceMessageId: p.message.id, now: Date.now() });
      openChat();
    }}>
    <Copy size={13} class="text-obf-link">引用这条消息，私下问毕方 ›</Copy>
  </View>;
}

export function WorkReplyCard(p: { state: State; message: Message }) {
  const context = () => workReplyContext(p.state, p.message);
  const evidence = () => workEvidence(p.state, Date.now());
  const session = () => p.state.remoteSessions.find(item => item.id === workSessionId);
  const device = () => p.state.devices.find(item => item.id === session()?.deviceId);

  function prepare() {
    const current = context();
    if (!current || current.sent) return;
    navigation.push({ name: "outbound_preview", draft: {
      kind: "work", summaryId: p.message.id, recipient: current.thread.title,
      initialText: evidence().reply, threadRevision: current.thread.revision
    } });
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
    }}/> : context() ? <Action title={"拟一句回给" + context()?.thread.title} onPress={prepare}/> : null}
  </Card>;
}
