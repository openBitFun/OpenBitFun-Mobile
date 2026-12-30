import { computed, effect, lifecycle, platform, signal } from "nsh";
import { parseCommunityEx } from "../domain/communityWorld.ts";
import { resolvePress, type MessageTarget, type PostedMessage } from "../domain/messageNotifications.ts";
import { navigation } from "../navigation";
import {
  acknowledgeMessages, activeConversationId, activeTab, appState, communityRestore, dismissPhoneBanner,
  communityMessagesBySpace, communityStatus, messageAccount, refreshCommunityChat, totalPhoneBadgeCount, type PhoneTabKey,
} from "../store";
import {
  checkNotifications, closePosted, notificationPermission, notificationPreferences,
  notificationSettingsReady, updateSystemBadge, visibleChat, watchMessagePress,
} from "../runtime/messageNotifications";
import { remotePress, watchRemote } from "../runtime/remotePush";
import { PhoneNotificationBanner } from "./PhoneNotificationBanner";

const pendingPress = signal<PostedMessage | null>(null);

export function watchNotifications() {
  const remoteAccount = computed(() => {
    const status = communityStatus();
    return status.connected ? status.currentUserId || "" : "";
  });
  effect(() => {
    if (platform.os === "web" || !notificationSettingsReady() || notificationPermission() === "loading" ||
        communityRestore() === "loading") return;
    const account = remoteAccount();
    const prefs = notificationPreferences();
    return watchRemote({ account, prefs, active: lifecycle() === "active",
      enabled: !!account && prefs.system && notificationPermission() === "granted" });
  });
  effect(() => watchMessagePress(row => pendingPress.set(row)));
  effect(() => {
    if (lifecycle() === "active") void checkNotifications();
  });
}

type Navigate = (tab: PhoneTabKey, space?: string) => void;
export function openNotification(target: MessageTarget, navigate: Navigate) {
  acknowledgeMessages(target);
  navigation.popToRoot();
  activeTab.set("对话");
  if (target.source === "direct") {
    if (!appState().conversations.some(t => t.id === target.space)) return navigate("im");
    activeConversationId.set(target.space);
    navigate("assistant");
  } else {
    navigate("im", target.space);
  }
}

export function MessageNotifications(p: {
  hidden?: boolean;
  inWorld?: boolean;
  onWorldChat?: (space: string) => void;
  current: MessageTarget | null;
  navigate: Navigate;
}) {
  effect(() => {
    const active = lifecycle() === "active";
    const visible = active && !p.hidden && navigation.routes().length === 1 ? p.current : null;
    const quiet = notificationPreferences().quiet;
    let current = true;
    queueMicrotask(() => {
      if (!current) return;
      visibleChat.set(visible);
      if (visible) acknowledgeMessages(visible);
      if (!active || quiet) dismissPhoneBanner();
    });
    return () => { current = false; };
  });
  effect(() => {
    const tap = remotePress();
    if (!tap || lifecycle() !== "active" || communityRestore() === "loading") return;
    queueMicrotask(() => {
      if (remotePress() !== tap) return;
      remotePress.set(null);
      if (!tap.space || communityStatus().currentUserId !== tap.account) {
        navigation.popToRoot();
        activeTab.set("对话");
        p.navigate("im");
        return;
      }
      openNotification({ source: "community", space: tap.space }, p.navigate);
      void refreshCommunityChat(tap.space, { silent: true });
    });
  });
  const badgeCount = computed(() => notificationPreferences().system ? totalPhoneBadgeCount() : 0);
  effect(() => {
    if (!notificationSettingsReady() || notificationPermission() !== "granted" || communityRestore() === "loading") return;
    updateSystemBadge(badgeCount());
  });
  effect(() => {
    const row = pendingPress();
    if (!row || lifecycle() !== "active" || (row.source === "community" && communityRestore() === "loading")) return;
    const accounts = { community: messageAccount("community"), direct: messageAccount("direct") };
    queueMicrotask(() => {
      if (row !== pendingPress()) return;
      pendingPress.set(null);
      closePosted(item => item.id === row.id);
      const target = resolvePress([row], row.id, accounts);
      if (target && messageAccount(row.source) === row.account) openNotification(target, p.navigate);
    });
  });
  return <PhoneNotificationBanner hidden={p.hidden || navigation.routes().length !== 1} inWorld={p.inWorld}
    onOpenAlert={alert => {
      if (p.inWorld && p.onWorldChat && alert.source === "community" &&
          (alert.space === "lobby" || alert.space.startsWith("dm:")) &&
          (alert.kind === "dm" || alert.kind === "mention" || alert.kind === "assistant")) {
        // Thread-only replies are deliberately absent from the compact timeline.
        const message = communityMessagesBySpace()[alert.space]?.find(m => "im:" + m.id === alert.id);
        if (parseCommunityEx(message?.ex)?.kind !== "thread") return p.onWorldChat(alert.space);
      }
      openNotification(alert, p.navigate);
    }}/>;
}
