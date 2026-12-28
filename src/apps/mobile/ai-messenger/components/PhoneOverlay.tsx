import { platform, safeArea, Scroll, signal, View } from "nsh";
import { Button } from "nsh/base";
import { navigation } from "../navigation";
import {
  communityImIndex,
  communitySnapshot,
  communityStatus,
  currentHousePlate,
  hapticSelection,
  markAllGuestbookRead,
  markAllMailboxRead,
  markAllPhoneAlertsRead,
  phoneInboxAlerts,
  pushPhoneAlert,
  refreshCommunityChat,
  unreadGuestbookCount,
  unreadMailboxCount,
  worldState,
  type PhoneTabKey,
} from "../store";
import { ControlIcon, Copy } from "../ui";
import { CommunitySheet, type CommunityTabKey } from "./CommunitySheet";
import { PhoneAssistantTab } from "./PhoneAssistantTab";
import type { VisitingCabinHost } from "../domain/world.ts";

export type PhonePhase = "closed" | "raising" | "open" | "lowering";

function liveClock(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function PhoneOverlay(p: {
  phase: PhonePhase;
  tab: PhoneTabKey;
  chatSpace: string;
  communityTab: CommunityTabKey;
  clock: number;
  onTabChange: (tab: PhoneTabKey) => void;
  onChatSpaceChange: (space: string) => void;
  onCommunityTabChange: (tab: CommunityTabKey) => void;
  onClose: () => void;
  onLocateAgent: (agentId: string, room: "cabin" | "studio" | "garden") => void;
  onVisitCabin?: (host: VisitingCabinHost) => void;
  onOpenGuestbook: () => void;
}) {
  const localCommunityTab = signal<CommunityTabKey>(p.communityTab);
  const phase = () => p.phase;
  if (phase() === "closed") return null;

  const isExpanded = () => phase() === "open";
  const isIOS = platform.os === "ios";
  const dmUnread = () =>
    communityImIndex().filter(i => i.space.startsWith("dm:") && i.newest > i.read).length;
  const lobbyUnread = () =>
    communityImIndex().filter(i => i.space === "lobby" && i.newest > i.read).length;
  const inboxUnread = () =>
    unreadMailboxCount() + unreadGuestbookCount() + phoneInboxAlerts().filter(a => !a.read).length;

  const tabs: { key: PhoneTabKey; label: string; badge: number }[] = [
    { key: "assistant", label: "毕方", badge: 0 },
    { key: "im", label: "消息", badge: dmUnread() + lobbyUnread() },
    { key: "inbox", label: "通知", badge: inboxUnread() },
    { key: "community", label: "社区", badge: 0 },
  ];

  const effectiveCommunityTab = (): CommunityTabKey =>
    p.tab === "im" ? "lobby" : (localCommunityTab() === "lobby" ? "members" : localCommunityTab());

  return <View
    testID="phone-os-overlay"
    class="absolute inset-0 bg-background"
    style={{
      opacity: isExpanded() ? 1 : 0,
      transform: isExpanded() ? "scale(1) translateY(0px)" : "scale(0.86) translateY(36px)",
      transitionProperty: "opacity, transform",
      transitionTimingFunction: "spring(320, 28)",
      pointerEvents: isExpanded() ? "auto" : "none",
    }}>
    {/* Diegetic Phone OS Top Status Bar */}
    <View
      class="bg-card border-b border-border/50 px-4 pb-2.5 gap-2.5"
      style={{ paddingTop: Math.max(12, safeArea().top + 4) }}>
      <View class="flex-row items-center justify-between gap-2">
        <View class="flex-row items-center gap-2">
          <Copy size={12} bold>{liveClock()}</Copy>
          <View class="h-1.5 w-1.5 rounded-full bg-obf-success"/>
          <Copy size={11} muted>{`${currentHousePlate().number} · ${communityStatus().connected ? "已连社区" : "离线模式"}`}</Copy>
        </View>
        <Button
          testID="phone-put-down"
          accessibilityLabel="放下手机"
          onPress={() => { hapticSelection(); p.onClose(); }}
          class={`h-8 rounded-full px-3 flex-row items-center gap-1 border border-border/70 active:opacity-70 ${
            isIOS ? "bg-secondary/80" : "bg-secondary"
          }`}>
          <ControlIcon name="down" size={13} tone="muted"/>
          <Copy size={11} bold>放下手机</Copy>
        </Button>
      </View>

      {/* 4-tab Phone OS Switcher */}
      <View class="flex-row rounded-2xl bg-secondary p-1 gap-1">
        {tabs.map(t => {
          const active = () => p.tab === t.key;
          return <Button
            testID={`phone-tab-${t.key}`}
            onPress={() => {
              hapticSelection();
              p.onTabChange(t.key);
              if (t.key === "im") {
                p.onCommunityTabChange("lobby");
                void refreshCommunityChat(p.chatSpace, true);
              } else if (t.key === "community") {
                const next: CommunityTabKey =
                  localCommunityTab() === "lobby" ? "members" : localCommunityTab();
                localCommunityTab.set(next);
                p.onCommunityTabChange(next);
              }
            }}
            class={`flex-1 min-h-9 rounded-xl flex-row items-center justify-center gap-1 active:opacity-75 ${
              active() ? "bg-card border border-border/60" : ""
            }`}>
            <Copy size={12} bold={active()} muted={!active()}>{t.label}</Copy>
            {t.badge > 0 ? (
              <View class="min-w-4 h-4 px-1 rounded-full bg-obf-warning-ink items-center justify-center">
                <Copy size={9} bold class="text-primary-foreground">
                  {t.badge > 9 ? "9+" : t.badge}
                </Copy>
              </View>
            ) : null}
          </Button>;
        })}
      </View>
    </View>

    {/* Phone Body */}
    <View class="flex-1">
      {p.tab === "assistant" ? (
        <PhoneAssistantTab
          clock={p.clock}
          onOpenModelSetup={() => {
            p.onClose();
            navigation.push({ name: "settings_model" });
          }}
        />
      ) : p.tab === "inbox" ? (
        <Scroll class="flex-1 bg-background" contentClass="p-4 pb-10 gap-4">
          <View class="flex-row items-center justify-between">
            <Copy size={16} bold>通知与信箱</Copy>
            <Button
              onPress={() => {
                hapticSelection();
                markAllPhoneAlertsRead();
                markAllMailboxRead();
                markAllGuestbookRead();
              }}
              class="rounded-full bg-secondary px-3 py-1 active:opacity-75">
              <Copy size={11} bold class="text-obf-link">全部已读</Copy>
            </Button>
          </View>

          {/* Unread community DMs */}
          {dmUnread() > 0 ? (
            <View class="gap-2">
              <Copy size={12} bold muted>未读私信</Copy>
              {communityImIndex()
                .filter(i => i.space.startsWith("dm:") && i.newest > i.read)
                .map(dm => {
                  const peer = communitySnapshot()?.users.find(u => u.id === dm.space.slice(3));
                  return <Button
                    onPress={() => {
                      hapticSelection();
                      p.onChatSpaceChange(dm.space);
                      p.onTabChange("im");
                      void refreshCommunityChat(dm.space, true);
                    }}
                    class="rounded-2xl border border-obf-warning-ink/30 bg-obf-warning/30 px-3.5 py-3 flex-row items-center justify-between active:opacity-75">
                    <View class="gap-0.5 flex-1 min-w-0">
                      <Copy size={13} bold lines={1}>{peer?.name || "社区伙伴"}</Copy>
                      <Copy size={11} muted>{`${Math.max(1, dm.newest - dm.read)} 条未读私信`}</Copy>
                    </View>
                    <ControlIcon name="chevron" size={14} tone="warning"/>
                  </Button>;
                })}
            </View>
          ) : null}

          {/* Guestbook shortcut */}
          <Button
            onPress={() => {
              hapticSelection();
              p.onClose();
              p.onOpenGuestbook();
            }}
            class="rounded-2xl border border-border bg-card px-3.5 py-3 flex-row items-center justify-between active:opacity-75">
            <View class="gap-0.5">
              <Copy size={13} bold>串门留言本</Copy>
              <Copy size={11} muted>
                {unreadGuestbookCount() > 0 ? `有 ${unreadGuestbookCount()} 条新留言待查看` : "暂无未读留言，点此翻阅或写新便签"}
              </Copy>
            </View>
            <ControlIcon name="chevron" size={14} tone="muted"/>
          </Button>

          {/* Protocol alerts & relays */}
          <View class="gap-2">
            <Copy size={12} bold muted>{`动态提醒（${phoneInboxAlerts().length}）`}</Copy>
            {phoneInboxAlerts().length === 0 ? (
              <View class="rounded-2xl border border-border/60 bg-secondary/40 px-4 py-4 gap-2">
                <Copy size={12} muted>还没有新的 @提及或助理转告。你也可以预览一下前台仿手机通知效果：</Copy>
                <Button
                  testID="phone-preview-banner"
                  onPress={() => {
                    hapticSelection();
                    p.onClose();
                    setTimeout(() => {
                      pushPhoneAlert({
                        id: `preview-${Date.now()}`,
                        kind: "relay_approval",
                        title: "毕方助理 · 模拟请示",
                        body: "邻居刚在海边小屋敲门，是否允许 TA 在留言本打卡？",
                        tab: "inbox",
                        createdAt: Date.now(),
                        notifySystem: false,
                      });
                    }, 360);
                  }}
                  class="self-start rounded-full bg-card border border-border px-3 py-1.5 active:opacity-75">
                  <Copy size={11} bold class="text-obf-link">预览仿手机通知横幅</Copy>
                </Button>
              </View>
            ) : phoneInboxAlerts().map(item => (
              <Button
                onPress={() => {
                  hapticSelection();
                  if (item.space) p.onChatSpaceChange(item.space);
                  p.onTabChange(item.tab === "inbox" ? "inbox" : item.tab);
                }}
                class={`rounded-2xl border p-3 gap-1 ${item.read ? "border-border bg-card" : "border-primary/40 bg-accent/40"}`}>
                <Copy size={12} bold>{item.title}</Copy>
                <Copy size={12} muted lines={2}>{item.body}</Copy>
              </Button>
            ))}
          </View>

          {/* Mailbox paper notes */}
          <View class="gap-2">
            <Copy size={12} bold muted>{`信箱纸条（${worldState().mailboxNotes?.length ?? 0}）`}</Copy>
            {(worldState().mailboxNotes ?? []).length === 0 ? (
              <Copy size={12} muted>门廊信箱暂无纸条。</Copy>
            ) : (worldState().mailboxNotes ?? []).map(n => (
              <View class="rounded-2xl border border-border bg-card p-3 gap-1">
                <Copy size={12} bold>{n.fromName}</Copy>
                <Copy size={12}>{n.body}</Copy>
              </View>
            ))}
          </View>
        </Scroll>
      ) : (
        <CommunitySheet
          embedded
          open={isExpanded()}
          tab={effectiveCommunityTab()}
          chatSpace={p.chatSpace}
          onTabChange={next => {
            localCommunityTab.set(next);
            p.onCommunityTabChange(next);
            if (next === "lobby") {
              p.onTabChange("im");
              void refreshCommunityChat(p.chatSpace, true);
            }
          }}
          onChatSpaceChange={sp => {
            p.onChatSpaceChange(sp);
            void refreshCommunityChat(sp, true);
          }}
          onClose={p.onClose}
          onLocateAgent={(id, room) => {
            p.onClose();
            p.onLocateAgent(id, room);
          }}
          onVisitCabin={host => {
            p.onClose();
            p.onVisitCabin?.(host);
          }}
        />
      )}
    </View>
  </View>;
}
