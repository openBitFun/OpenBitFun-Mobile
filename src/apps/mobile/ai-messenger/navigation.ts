import type { ModelMode } from "./runtime/bridge";
import { createNavStack } from "nsh/base";
import { activeConversationId, activeTab, worldDialogueMode } from "./store";

export type OutboundDraft = {
  kind: "direct_im";
  editKey: string;
  login?: string;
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
  | { name: "new_task"; conversationId: string; objective?: string }
  | { name: "task"; id: string }
  | { name: "artifact"; id: string };

export const navigation = createNavStack<Route>([{ name: "home" }]);

export function openChat(conversationId = "primary") {
  activeConversationId.set(conversationId);
  // Chat layer acknowledges unread messages when the destination is mounted.
  activeTab.set("对话");
  worldDialogueMode.set("veil");
  navigation.popToRoot();
}
