import { View } from "nsh";
import { conversationById, latestMessages } from "../domain/model";
import type { State } from "../domain/types";
import { Avatar, Copy } from "./Primitives";

export function ConversationRow(p: { state: State; id: string; onPress: () => void }) {
  const conversation = conversationById(p.state, p.id);
  if (!conversation) return null;
  const messages = latestMessages(p.state, p.id);
  const last = messages[messages.length - 1];
  const preview = last?.text ?? (conversation.kind === "group" ? "群聊已创建，开始讨论" : "发送第一条消息");
  const agent = p.state.agents.find(item => item.id === last?.authorId);
  return <View role="button" focusable onPress={p.onPress} activeClass="bg-muted"
    class="min-h-[76px] flex-row items-center gap-3 border-b border-border py-3">
    <Avatar id={conversation.kind === "group" ? "group" : conversation.participantIds[0]} state={p.state}/>
    <View class="min-w-0 flex-1 gap-1">
      <Copy bold>{conversation.title}</Copy>
      <Copy muted size={13}>{last && agent && last.authorId !== "user" && conversation.kind === "group" ? agent.name + " · " : ""}{preview}</Copy>
    </View>
    {conversation.unreadCount > 0 ? <View class="h-2 w-2 rounded-full bg-primary"/> : null}
  </View>;
}
