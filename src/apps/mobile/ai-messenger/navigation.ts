import type { ModelMode } from "./runtime/bridge";
import { createNavStack } from "nsh/base";
import { activeConversationId, activeTab, dispatch } from "./store";

export type OutboundDraft = {
  kind: "direct_im";
  threadId: string;
  recipient: string;
  requestedRecipient: string;
  peerUserId: string;
  accountId: string;
  initialText: string;
  replyToId?: string;
};

export type Route =
  | { name: "home" }
  | { name: "settings_account" }
  | { name: "settings_model" }
  | { name: "model_setup"; initialMode?: ModelMode }
  | { name: "settings_memory" }
  | { name: "settings_wardrobe" }
  | { name: "settings_notifications" }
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
