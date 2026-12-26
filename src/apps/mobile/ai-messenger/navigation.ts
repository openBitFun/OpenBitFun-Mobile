import type { ConnectorSession } from "./runtime/host";
import type { DailyDigest, PluginIntent } from "./domain/plugins";
import type { ModelMode } from "./runtime/bridge";
import { createNavStack } from "nsh/base";
import { activeConversationId, activeTab, removeChatReadingPosition, saveChatReadingPosition } from "./store";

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
  | { name: "settings_plugins"; setupHost?: boolean }
  | { name: "automation_activity"; session: ConnectorSession }
  | { name: "briefing"; session: ConnectorSession }
  | { name: "digest"; session: ConnectorSession; digest: DailyDigest; preview?: boolean }
  | { name: "repair"; session: ConnectorSession; id: string }
  | { name: "code_task"; session: ConnectorSession; id: string }
  | { name: "connector_detail"; service: PluginIntent; session: ConnectorSession }
  | { name: "settings_model" }
  | { name: "model_setup"; initialMode?: ModelMode }
  | { name: "settings_memory" }
  | { name: "settings_wardrobe" }
  | { name: "settings_notifications" }
  | { name: "outbound_preview"; draft: OutboundDraft }
  | { name: "session"; id: string }
  | { name: "new_task"; conversationId: string }
  | { name: "task"; id: string }
  | { name: "artifact"; id: string }
  | { name: "miniapp_list" }
  | { name: "miniapp_runner"; id: string; source?: "drawer" | "now" | "list" | "chat" };

export const navigation = createNavStack<Route>([{ name: "home" }]);

export function openChat(conversationId = "primary") {
  activeConversationId.set(conversationId);
  // ChatTab acknowledges unread messages when the destination is mounted.
  activeTab.set("对话");
  navigation.popToRoot();
}

export function openMessage(threadId: string, messageId: string, messageIds?: readonly string[]) {
  const lastId = messageIds?.at(-1);
  if (lastId && lastId !== messageId && messageIds?.includes(messageId)) {
    saveChatReadingPosition(threadId, { firstId: messageId, offset: 0, lastId });
  } else {
    removeChatReadingPosition(threadId);
  }
  openChat(threadId);
}
