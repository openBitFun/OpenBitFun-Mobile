import { colorScheme, computed, effect, Keyboard, keyboardFrame, platform, safeArea, signal, View, windowSize } from "nsh";
import { Button, createNavStack, NavPage, NavStack, Sheet } from "nsh/base";
import { BackHandler, isAvailable, TabBar } from "nsh/mobile";
import { BifangAvatar } from "../components/BifangCompanion";
import { CommunitySheet, type CommunityTabKey } from "../components/CommunitySheet";
import { CommunityInvitation, createConversationFilter, IslandConversations, IslandPostmark, showCommunityInvitation, UnreadCount } from "../components/IslandMessages";
import { PhoneInbox } from "../components/PhoneInbox";
import { PhoneOverlay, type PhonePhase } from "../components/PhoneOverlay";
import { windowLayout } from "../domain/windowLayout.ts";
import { pendingApprovals } from "../domain/attention";
import type { VisitingCabinHost } from "../domain/world.ts";
import { navigation } from "../navigation";
import {
  activeConversationId, activeTab, appState, communityChatDirectory, communityError, communitySnapshot, communityStatus,
  communityImPaused, communityImState, communityInboxLoading, communitySyncing, refreshCommunitySnapshot,
  hapticSelection, speechState, stopVoiceInput, unreadMessengerCount,
  type PhoneTabKey,
} from "../store";
import { ControlIcon, Copy } from "../ui";
import { ChatTab } from "./ChatTab";
import { MeTab } from "./MeTab";
import { NowTab } from "./NowTab";
import { TopicsScreen } from "./Topics";

export function MessengerScreen(p: {
  phase: PhonePhase;
  tab: PhoneTabKey;
  chatSpace: string | null;
  communityTab: CommunityTabKey;
  clock: number;
  onTabChange: (tab: PhoneTabKey) => void;
  onChatSpaceChange: (space: string | null) => void;
  onCommunityTabChange: (tab: CommunityTabKey) => void;
  onClose: () => void;
  onLocateAgent: (agentId: string, room: "cabin" | "studio" | "garden") => void;
  onVisitCabin?: (host: VisitingCabinHost) => void;
  onOpenGuestbook: () => void;
}) {
  const isExpanded = () => p.phase === "open";
  const directory = () => p.tab === "im" && !p.chatSpace;
  const main = () => directory() || p.tab === "now" || p.tab === "me" || p.tab === "community";
  const connected = () => communityStatus().connected && !!communityChatDirectory();
  const current = () => appState().conversations.find(c => c.id === activeConversationId());
  const approvals = computed(() => pendingApprovals(appState(), Math.max(Date.now(), p.clock)));
  const drawer = signal(false);
  let drawerRevision = 0;
  function closeDrawer() {
    drawerRevision++;
    drawer.set(false);
  }
  const nativeIOS = isAvailable && platform.os === "ios";
  const barHeight = signal(0);
  const bottomInset = () => nativeIOS && !keyboardFrame().height ? barHeight() : 0;
  const tabs = [
    { key: "im", label: "消息", icon: "chat", symbol: "bubble.left.and.bubble.right" },
    { key: "community", label: "社区", icon: "people", symbol: "person.2" },
    { key: "now", label: "此刻", icon: "now", symbol: "sparkles" },
    { key: "me", label: "我的", icon: "person", symbol: "person.crop.circle" },
  ] as const;
  const homeTab = () => main() ? p.tab : "im";
  // Keep the detail stack mounted across folds. Only the list moves between
  // its root page and the sidebar, so a resize never pushes or pops a chat.
  const filter = createConversationFilter();
  const sidebar = computed(() => nativeIOS && homeTab() === "im" ? windowLayout(windowSize()).sidebarWidth : 0);
  const title = () => tabs.find(t => t.key === homeTab())?.label;
  const badge = (tab: PhoneTabKey) => tab === "now" ? approvals().length : tab === "im" ? unreadMessengerCount() : 0;

  function go(tab: PhoneTabKey, space: string | null = null) {
    hapticSelection();
    Keyboard.dismiss();
    p.onChatSpaceChange(space);
    p.onTabChange(tab);
    activeTab.set(tab === "me" ? "我的" : tab === "now" ? "此刻" : "对话");
  }
  function openMembers() {
    p.onCommunityTabChange("members");
    go("community");
  }
  if (platform.os === "android") {
    BackHandler.on("press", () => {
      if (!isExpanded() || directory() || navigation.routes().length !== 1) return false;
      go("im");
      return true;
    });
  }

  // The topic manager and saved messages use the original workspace tabs.
  effect(() => {
    const tab = activeTab();
    if (tab === "对话") return;
    queueMicrotask(() => {
      if (activeTab() === tab) p.onTabChange(tab === "我的" ? "me" : "now");
    });
  });
  effect(() => {
    if (speechState().active && (drawer() || p.tab !== "assistant" || !isExpanded() || navigation.routes().length > 1)) {
      stopVoiceInput();
    }
  });

  const safeEdges = () => ({ paddingTop: safeArea().top, paddingLeft: safeArea().left, paddingRight: sidebar() ? 0 : safeArea().right });

  function renderCommunity(chat: boolean) {
    return <CommunitySheet
      embedded nativePage={chat && nativeIOS} pageWidth={windowSize().width - sidebar()}
      bottomInset={chat ? 0 : bottomInset()}
      open={isExpanded() && (chat ? destination() === "chat" : p.tab === "community") && navigation.routes().length === 1}
      tab={chat ? "lobby" : p.communityTab === "lobby" ? "members" : p.communityTab}
      chatSpace={p.chatSpace ?? "lobby"}
      onTabChange={next => {
        if (next === "lobby") go("im", p.chatSpace ?? "lobby");
        else { p.onCommunityTabChange(next); go("community"); }
      }}
      onChatSpaceChange={p.onChatSpaceChange}
      onBackToList={backToList}
      onClose={() => go("im")}
      onLocateAgent={(id, room) => {
        p.onClose();
        p.onLocateAgent(id, room);
      }}
      onVisitCabin={host => {
        p.onClose();
        p.onVisitCabin?.(host);
      }}
    />;
  }

  function backToList() {
    if (!main()) go("im");
  }

  const renderHome = () => <View class="flex-1 bg-im-surface" style={safeEdges()}>
    {homeTab() === "im" ? <View class="absolute top-0 left-0 right-0" style={{
      height: safeArea().top + 56, pointerEvents: "none",
      backgroundImage: colorScheme() === "dark" ? "linear-gradient(#193232, #151D22)" : "linear-gradient(#E1F5F2, #FFFFFF)",
    }}/> : null}
    <View class="flex-row items-center pl-5 pr-4 pt-1.5 pb-1 gap-2 min-h-14">
      <Copy size={30} bold class="flex-1 text-im-ink">{title()}</Copy>
      {homeTab() === "im" ? <>
        {connected() && !communityImPaused() && (!communitySnapshot() || communityInboxLoading() || communityImState() === "offline") ? (
          (communityImState() === "offline" || communityError()) && !communitySyncing() ? <Button testID="im-retry-sync" onPress={() => void refreshCommunitySnapshot()}
            class="min-h-11 justify-center active:opacity-65">
            <Copy size={13} class="text-im-tint">离线 · 重试</Copy>
          </Button> : <Copy size={13} class="text-im-muted">同步中…</Copy>
        ) : null}
        <Button testID="phone-put-down" accessibilityLabel="进入小岛游戏"
          onPress={() => { hapticSelection(); Keyboard.dismiss(); p.onClose(); }}
          class="min-h-11 justify-center active:opacity-65">
          <View class="flex-row items-center pl-1 pr-3 gap-0.5 h-10 rounded-full bg-im-surface/85 border border-im-tint/15"
            style={nativeIOS ? { glassEffect: "regular interactive" } : undefined}>
            <IslandPostmark width={55}/>
            <Copy size={13} bold class="text-im-tint">小岛</Copy>
          </View>
        </Button>
        <Button testID="open-conversations" accessibilityLabel="新建或管理会话"
          onPress={() => { hapticSelection(); showDrawer(); }}
          class="w-11 h-11 items-center justify-center active:opacity-60">
          <View class="w-10 h-10 items-center justify-center rounded-full bg-im-surface/85 border border-im-tint/15"
            style={nativeIOS ? { glassEffect: "regular interactive" } : undefined}>
            <ControlIcon name="plus" size={24}/>
          </View>
        </Button>
      </> : null}
    </View>
    <View class="flex-1 min-h-0">
      {homeTab() === "im" ? (
        <IslandConversations bottomInset={bottomInset()} filter={filter} sidebar={!!sidebar()}
          selected={row => !!sidebar() && (row.source === "community" ? p.tab === "im" && row.id === p.chatSpace
            : row.source === "inbox" ? p.tab === "inbox" : p.tab === "assistant" && row.id === activeConversationId())}
          onOpenMembers={openMembers}
          onOpenConversation={id => { activeConversationId.set(id); go("assistant"); }}
          onOpenInbox={() => go("inbox")}
          onSelect={space => go("im", space)}/>
      ) : homeTab() === "me" ? (
        <MeTab state={appState()} bottomInset={bottomInset()} onOpenMembers={openMembers}/>
      ) : homeTab() === "now" ? (
        <NowTab state={appState()} bottomInset={bottomInset()} clock={p.clock} approvals={approvals()}/>
      ) : renderCommunity(false)}
    </View>
    {!keyboardFrame().height ? nativeIOS ? (
      <View class="absolute bottom-0 left-0 right-0" style={{ pointerEvents: "box-none" }}
        onLayout={e => barHeight.set(e.bounds.size.height)}>
        <TabBar testID="main-tab-bar" selectedIndex={tabs.findIndex(t => t.key === homeTab())}
          items={tabs.map(t => ({
            title: t.label, icon: t.symbol, selectedIcon: t.key === "now" ? t.symbol : t.symbol + ".fill",
            badge: badge(t.key) > 0 ? String(badge(t.key)) : null,
          }))}
          onChange={({ index }) => go(tabs[index]?.key ?? "im")}/>
      </View>
    ) : (
      <View role="tablist" class="flex-row border-t border-im-line bg-im-surface px-2 pt-1"
        style={{ paddingBottom: Math.max(6, safeArea().bottom) }}>
        {tabs.map(t => {
          const active = () => homeTab() === t.key;
          return <View role="tab" focusable testID={"phone-tab-" + t.key} accessibilityState={{ selected: active() }}
            onPress={() => go(t.key)} class="min-h-14 flex-1 items-center justify-center gap-0.5 active:opacity-65">
            <View class="relative">
              <ControlIcon name={t.icon} size={26} selected={active()} tone={active() ? "tint" : "subtle"}/>
              {badge(t.key) > 0 ? <View class="absolute -top-1 -right-3 rounded-full bg-im-surface p-[1.5px]"><UnreadCount count={badge(t.key)}/></View> : null}
            </View>
            <Copy size={11} bold={active()} muted={!active()} class={active() ? "text-im-tint" : "text-im-muted"}>{t.label}</Copy>
          </View>;
        })}
      </View>
    ) : null}
  </View>;

  type Detail = "assistant" | "inbox" | "chat";
  function destination(): Detail | "home" {
    if (main()) return "home";
    return p.tab === "im" ? "chat" : p.tab === "inbox" ? "inbox" : "assistant";
  }
  const showDrawer = () => { Keyboard.dismiss(); drawer.set(true); };

  function renderDetail(tab: Detail) {
    if (nativeIOS && tab === "chat") return renderCommunity(true);
    const detailTitle = () => tab === "assistant" ? current()?.title || "毕方" : tab === "inbox" ? "通知与信箱" : "社区大厅";
    const body = <View class="flex-1 bg-im-surface" style={nativeIOS ? undefined : safeEdges()}>
      {!nativeIOS && (tab !== "chat" || !connected()) ? (
        <View class="flex-row items-center gap-2 pl-2 pr-5 border-b border-im-line min-h-16">
          <Button testID="im-chat-back" accessibilityLabel="返回消息" onPress={() => go("im")}
            class="h-11 w-11 items-center justify-center active:opacity-60">
            <ControlIcon name="back" size={22}/>
          </Button>
          {tab === "assistant" && current()?.kind !== "direct" ? <BifangAvatar size={38}/> : null}
          <Copy bold size={18} class="flex-1 text-im-ink" lines={1}>
            {detailTitle()}
          </Copy>
          {tab === "assistant" ? <Button accessibilityLabel="管理会话" onPress={showDrawer}
            class="h-11 w-11 items-center justify-center active:opacity-60">
            <ControlIcon name="more" size={22}/>
          </Button> : null}
        </View>
      ) : null}
      {tab === "assistant" ? (
        <View class="flex-1" testID="phone-assistant-tab">
          <ChatTab embedded clock={p.clock} state={appState()} headerHeight={0} tabBarHeight={Math.max(safeArea().bottom, 8)}/>
        </View>
      ) : tab === "inbox" ? (
        <PhoneInbox onNavigate={go} onOpenGuestbook={p.onOpenGuestbook}/>
      ) : renderCommunity(true)}
    </View>;
    if (!nativeIOS) return body;
    return <NavPage title={detailTitle()} headerClass="bg-im-surface text-im-ink tint-im-ink"
      headerShadowVisible={false} onDismiss={backToList} hidesBottomBarWhenPushed
      ios={{ headerRightItems: tab === "assistant" ? [
        { key: "manage-topics", label: "管理会话", symbol: "ellipsis", onPress: showDrawer },
      ] : [] }}>
      {body}
    </NavPage>;
  }

  // World shortcuts may open a conversation directly. Keep the same root page
  // while UIKit pushes details or restores the list after an interactive pop.
  const pages = createNavStack<"home" | Detail>(["home"]);
  if (nativeIOS) effect(() => {
    const target = destination();
    queueMicrotask(() => {
      if (destination() !== target || pages.routes().at(-1) === target) return;
      if (target === "home") pages.popToRoot();
      else if (pages.routes().length === 1) pages.push(target);
      else pages.replace(target);
    });
  });

  const renderPlaceholder = () => <View class="flex-1 items-center justify-center bg-im-paper"
    testID="im-detail-placeholder" style={{ paddingTop: safeArea().top, paddingRight: safeArea().right, paddingBottom: safeArea().bottom }}>
    {showCommunityInvitation()
      ? <CommunityInvitation onOpen={() => go("im", "lobby")}/>
      : <View class="items-center gap-4">
        <IslandPostmark width={148}/>
        <Copy size={16} class="text-im-muted">选择左侧会话开始聊天</Copy>
      </View>}
  </View>;

  function renderPage(route: Detail | "home") {
    if (route !== "home") return renderDetail(route);
    if (nativeIOS) return <NavPage headerVisible={false} headerBackTitle="">{sidebar() ? renderPlaceholder() : renderHome()}</NavPage>;
    return renderHome();
  }

  const renderPhone = () => <View testID={isExpanded() ? "phone-os-overlay" : "phone-transition"} class="flex-1 bg-im-surface">
    {nativeIOS ? <View class="flex-1 flex-row">
      {sidebar() ? <View testID="im-sidebar" class="border-r border-im-line" style={{ width: sidebar() }}>
        {renderHome()}
      </View> : null}
      <NavStack state={pages} style={{ flex: 1 }}>{renderPage}</NavStack>
    </View> : renderPage(destination())}
    <Sheet open={drawer()} side="right" accessibilityLabel="管理会话" onOpenChange={e => e.open ? drawer.set(true) : closeDrawer()}
      popupClass="bg-muted" popupStyle={{ width: Math.min(360, windowSize().width * 0.86) }}>
      <TopicsScreen close={closeDrawer} revision={() => drawerRevision}/>
    </Sheet>
  </View>;

  return <PhoneOverlay phase={p.phase} content={renderPhone}/>;
}
