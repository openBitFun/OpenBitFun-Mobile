import { computed, effect, Keyboard, lifecycle, signal } from "nsh";
import { appendIslandMention, islandChatTitle, islandPeerActivity, ISLAND_SPEECH_MS } from "../domain/islandChat.ts";
import { notificationPreferences } from "../runtime/messageNotifications";
import {
  communityChatTransport, communityDrafts, communityImIndex, communityImPaused, communityMessagesBySpace,
  communitySnapshot, communityStatus, messageAccount, setCommunityDraft,
} from "../store";

export type IslandChatSession = { space: string; account: string; replyId?: string; focus: boolean };

export function createIslandChat(visible: () => boolean, expand: (space: string) => void) {
  const session = signal<IslandChatSession | null>(null);
  const atEnd = signal(true);
  const clock = signal(Date.now());
  const account = computed(() => {
    const snap = communitySnapshot();
    const status = communityStatus();
    return snap && status.connected && status.currentUserId === snap.currentUserId &&
      status.baseUrl === snap.baseUrl && !communityImPaused() ? messageAccount("community") : "";
  });
  const activity = computed(() => islandPeerActivity(
    visible() && account() ? communitySnapshot() : null, communityMessagesBySpace().lobby ?? [],
    communityImIndex(), notificationPreferences(), Math.max(clock(), Date.now()),
  ));
  // Wake once at the earliest expiry, even when no new IM messages arrive.
  effect(() => {
    if (lifecycle() !== "active" || !visible()) return;
    const expiry = Math.min(...Object.values(activity().speech).map(m => m.createdAt + ISLAND_SPEECH_MS));
    if (!Number.isFinite(expiry)) return;
    const timer = setTimeout(() => clock.set(Date.now()), Math.max(1, expiry - Date.now()));
    return () => clearTimeout(timer);
  });

  function close() {
    if (session()) Keyboard.dismiss();
    session.set(null);
  }
  function open(space: string, replyId?: string, mentionId?: string) {
    if (!visible() || !account() || !islandChatTitle(communitySnapshot(), space)) {
      close();
      expand(space);
      return;
    }
    if (mentionId && space === "lobby") {
      const user = communitySnapshot()?.users.find(u => u.id === mentionId && !u.removed);
      if (!user) return;
      setCommunityDraft(space, appendIslandMention(communityDrafts()[space] ?? "", user.name || user.id));
    }
    atEnd.set(true);
    session.set({ space, account: account(), replyId, focus: !!mentionId || !!replyId });
  }

  const current = computed(() => {
    const chat = session();
    return chat && visible() && chat.account === account() && islandChatTitle(communitySnapshot(), chat.space)
      ? chat : null;
  });
  effect(() => {
    const chat = session();
    if (chat && !current()) queueMicrotask(() => {
      if (session() === chat && !current()) close();
    });
  });
  const reading = computed(() => atEnd() ? current()?.space : undefined);
  effect(() => {
    const chat = current();
    if (!chat || lifecycle() !== "active") return;
    const markAsRead = !!reading();
    const refresh = () => {
      if (current() === chat) void communityChatTransport.refresh(chat.space, { markAsRead, silent: true });
    };
    const start = setTimeout(refresh, 0);
    const timer = setInterval(refresh, 3000);
    return () => { clearTimeout(start); clearInterval(timer); };
  });
  return { open, close, current, reading, activity, atEnd, expand };
}

export type IslandChatController = ReturnType<typeof createIslandChat>;
