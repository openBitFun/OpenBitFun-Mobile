import { computed, Keyboard, reduceMotion, safeArea, Scroll, signal, View } from "nsh";
import { Button } from "nsh/base";
import { navigation } from "../navigation";
import {
  communityImIndex,
  communitySnapshot,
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
import { UnreadCount } from "./IslandMessages";
import { PhoneAssistantTab } from "./PhoneAssistantTab";
import { totalCommunityUnread } from "../domain/communityWorld.ts";
import type { VisitingCabinHost } from "../domain/world.ts";

export type PhonePhase = "closed" | "raising" | "open" | "lowering";

// Native frames own the hand-off. A suspended or replaced surface must
// never leave the player stuck waiting for the last frame.
export function createPhoneTransition() {
  const phase = signal<PhonePhase>("closed");
  let timer: ReturnType<typeof setTimeout> | undefined;
  function cancelTimer() {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  }
  function ready() {
    if (phase() !== "raising") return;
    cancelTimer();
    phase.set("open");
  }
  function closed() {
    if (phase() !== "lowering") return;
    cancelTimer();
    phase.set("closed");
  }
  function open(animated: boolean) {
    if (phase() === "open" || phase() === "raising") return;
    cancelTimer();
    phase.set(animated ? "raising" : "open");
    if (animated) timer = setTimeout(ready, 3600);
  }
  function close(animated: boolean) {
    if (phase() === "closed" || phase() === "lowering") return;
    cancelTimer();
    phase.set(animated ? "lowering" : "closed");
    if (animated) timer = setTimeout(closed, 3900);
  }
  return { phase, open, close, ready, closed, dispose: cancelTimer };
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
  const mounted = computed(() => p.phase !== "closed");
  const isExpanded = () => p.phase === "open";
  const communityVisible = computed(() => p.tab === "im" || p.tab === "community");
  const dmUnread = () =>
    communityImIndex().filter(i => i.space.startsWith("dm:") && i.newest > i.read).length;
  const inboxUnread = () =>
    unreadMailboxCount() + unreadGuestbookCount() + phoneInboxAlerts().filter(a => !a.read).length;

  const tabs: { key: PhoneTabKey; label: string; badge: () => number }[] = [
    { key: "assistant", label: "毕方", badge: () => 0 },
    { key: "im", label: "消息", badge: () => totalCommunityUnread(communityImIndex()) },
    { key: "inbox", label: "通知", badge: inboxUnread },
    { key: "community", label: "社区", badge: () => 0 },
  ];

  const effectiveCommunityTab = (): CommunityTabKey =>
    p.tab === "im" ? "lobby" : (p.communityTab === "lobby" ? "members" : p.communityTab);

  const renderPhone = () => <View testID="phone-os-overlay" class="flex-1 bg-background">
    <View
      class="flex-row items-center px-3 gap-1 bg-card border-b border-border/50"
      style={{ paddingTop: Math.max(8, safeArea().top + 2) }}>
      <View class="flex-1 flex-row">
        {tabs.map(t => {
          const active = () => p.tab === t.key;
          return <Button
            testID={`phone-tab-${t.key}`}
            onPress={() => {
              hapticSelection();
              Keyboard.dismiss();
              p.onTabChange(t.key);
              if (t.key === "im") {
                p.onCommunityTabChange("lobby");
                void refreshCommunityChat(p.chatSpace, true);
              } else if (t.key === "community" && p.communityTab === "lobby") {
                p.onCommunityTabChange("members");
              }
            }}
            class="flex-1 h-12 flex-row items-center justify-center gap-1 active:opacity-60"
            style={{ position: "relative" }}>
            <Copy size={15} bold={active()} muted={!active()} class={active() ? "text-obf-link" : ""}>{t.label}</Copy>
            {t.badge() > 0 ? <UnreadCount count={t.badge()}/> : null}
            {active() ? <View class="h-[3px] w-6 rounded-full bg-obf-link" style={{ position: "absolute", bottom: 0 }}/> : null}
          </Button>;
        })}
      </View>
      <Button testID="phone-put-down" accessibilityLabel="放下手机"
        onPress={() => { hapticSelection(); p.onClose(); }}
        class="min-h-11 justify-center active:opacity-60">
        <View class="rounded-full px-2.5 h-8 bg-accent flex-row items-center gap-1">
          <ControlIcon name="down" size={14} tone="accent"/>
          <Copy size={12} bold class="text-accent-foreground">放下手机</Copy>
        </View>
      </Button>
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
      ) : null}
      {communityVisible() ? (
        <CommunitySheet
          embedded
          open={isExpanded()}
          tab={effectiveCommunityTab()}
          chatSpace={p.chatSpace}
          onTabChange={next => {
            p.onCommunityTabChange(next);
            if (next === "lobby") {
              p.onTabChange("im");
              void refreshCommunityChat(p.chatSpace, true);
            } else if (p.tab === "im") {
              p.onTabChange("community");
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
      ) : null}
    </View>
  </View>;

  // Keep the fading layer mounted across frame events. Recreating it on
  // "open" would draw the first frame of the UI at full opacity.
  return <View class="absolute inset-0" style={{
    opacity: isExpanded() ? 1 : 0,
    transform: p.phase === "lowering" && !reduceMotion() ? "scale(0.70)" : "scale(1)",
    transitionProperty: reduceMotion() ? "none" : "opacity, transform",
    transitionDuration: reduceMotion() ? 0 : isExpanded() ? 320 : 360,
    transitionDelay: p.phase === "lowering" && !reduceMotion() ? 35 : 0,
    transitionTimingFunction: isExpanded() ? "ease-out" : "ease-in-out",
    pointerEvents: isExpanded() ? "auto" : "none",
  }}>
    {mounted() ? renderPhone() : null}
  </View>;
}
