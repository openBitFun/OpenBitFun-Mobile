import { View } from "nsh";
import { conversationById, latestMessages } from "../domain/model";
import type { State } from "../domain/types";
import { moodFromTaskStatus } from "../assets";
import { BifangAvatar } from "./BifangCompanion";
import { Copy } from "./Primitives";

export function ConversationRow(p: { state: State; id: string; onPress: () => void; last?: boolean }) {
  const conversation = conversationById(p.state, p.id);
  if (!conversation) return null;
  const messages = latestMessages(p.state, p.id);
  const lastMsg = messages[messages.length - 1];
  const preview = lastMsg?.text ?? (conversation.kind === "group" ? "群聊已创建，开始讨论" : "发送第一条消息");
  const author = p.state.agents.find(item => item.id === lastMsg?.authorId);
  const activeTask = p.state.tasks.find(task => task.conversationId === p.id && !["completed", "cancelled"].includes(task.status));
  const avatarId = conversation.kind === "group" ? "group" : conversation.participantIds[0];

  const badgeText = conversation.kind === "topic"
    ? "专题"
    : conversation.kind === "group"
      ? "群聊"
      : conversation.kind === "direct"
        ? "独立 Agent"
        : undefined;

  return <View
    role="button"
    focusable
    onPress={p.onPress}
    class={`min-h-[78px] flex-row items-center gap-3 px-4 py-3 active:bg-muted ${p.last ? "" : "border-b border-border"}`}>
    <BifangAvatar
      id={avatarId}
      size={50}
      state={p.state}
      mood={activeTask ? moodFromTaskStatus(activeTask.status) : "idle"}
      showOrb={!!activeTask || conversation.kind === "direct"}
    />
    <View class="min-w-0 flex-1 gap-1">
      <View class="flex-row items-center gap-2">
        <Copy bold size={15} class="flex-1">{conversation.title}</Copy>
        {badgeText ? <View class="rounded-full bg-secondary px-2 py-0.5"><Copy size={10} muted>{badgeText}</Copy></View> : null}
      </View>
      <Copy muted size={13}>
        {lastMsg && author && lastMsg.authorId !== "user" && conversation.kind === "group" ? author.name + "：" : ""}
        {preview}
      </Copy>
    </View>
    {conversation.unreadCount > 0 ? <View style={{
      minWidth: 20,
      height: 20,
      borderRadius: 10,
      paddingHorizontal: 6,
      backgroundColor: "#E87A5D",
      alignItems: "center",
      justifyContent: "center"
    }}>
      <Copy size={11} bold class="text-white">{String(conversation.unreadCount)}</Copy>
    </View> : null}
  </View>;
}
