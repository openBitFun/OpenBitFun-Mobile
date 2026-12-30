import type { NotificationPreferences } from "./messageNotifications.ts";

export function registration(prefs: NotificationPreferences, active: boolean) {
  const { messages, mentions, assistants, quiet, preview } = prefs;
  return { messages, mentions, assistants, quiet, preview, active };
}

// Never interpret the OS payload as a route. Even an authenticated response
// is restricted to the subset of conversations supported by offline delivery.
export function pushDestination(data: { space?: unknown; messageId?: unknown; seq?: unknown }) {
  const { space, messageId, seq } = data;
  if (typeof space !== "string" || !/^(?:lobby|dm:(?:gh-[1-9]\d{0,19}|chenmo|linche|suqing|zhouyu))$/.test(space)) return null;
  if (typeof messageId !== "string" || typeof seq !== "number" || !Number.isSafeInteger(seq) || seq < 0) return null;
  if (seq ? !new RegExp("^im-" + seq + "-[a-f0-9]{24}$").test(messageId) : !/^[a-f0-9]{32}$/.test(messageId)) return null;
  return { space, messageId };
}
