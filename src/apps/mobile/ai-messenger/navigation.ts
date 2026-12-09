import { createNavStack } from "nsh/base";
import { activeConversationId, activeTab, dispatch } from "./store";

export type OutboundDraft =
  | { kind: "outing"; outingId: string; recipient: string; initialText: string }
  | { kind: "work"; summaryId: string; threadRevision: number; recipient: string; initialText: string };

export type Route =
  | { name: "home" }
  | { name: "topics" }
  | { name: "studio" }
  | { name: "outbound_preview"; draft: OutboundDraft }
  | { name: "session"; id: string }
  | { name: "new_task"; conversationId: string }
  | { name: "task"; id: string }
  | { name: "artifact"; id: string };

export const navigation = createNavStack<Route>([{ name: "home" }]);

export function openChat(conversationId = "primary") {
  activeConversationId.set(conversationId);
  dispatch({ type: "mark_read", conversationId });
  activeTab.set("对话");
  navigation.popToRoot();
}
