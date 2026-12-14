import { TopicsScreen } from "./Topics";
import { computed, createAnimatedValue, effect, Keyboard, keyboardFrame, reduceMotion, safeArea, signal, View, windowSize } from "nsh";
import { Button, Sheet } from "nsh/base";
import { isAvailable, TabBar } from "nsh/mobile";
import { activeConversationId, activeTab, activeTurnId, appState, hapticSelection, type Tab } from "../store";
import { navigation } from "../navigation";
import { pendingApprovals } from "../domain/attention";
import { conversationById } from "../domain/model";
import { HeaderCompanion } from "../components/HeaderCompanion";
import { ControlIcon, Copy } from "../ui";
import { ChatTab } from "./ChatTab";
import { NowTab } from "./NowTab";
import { MeTab } from "./MeTab";

const TABS: readonly Tab[] = ["对话", "此刻", "我的"];

export function Home() {
  const state = () => appState();
  const drawer = signal(false);
  let drawerRevision = 0;
  function closeDrawer() {
    drawerRevision++;
    drawer.set(false);
  }
  const current = () => conversationById(state(), activeConversationId());
  const peer = () => tab() === "对话" && current()?.kind === "direct";
  const title = () => tab() === "对话" && current()?.kind !== "primary" ? current()?.title : "毕方";
  const unread = () => state().conversations.some(c => c.kind === "direct" && c.unreadCount > 0);
  function openDrawer() {
    Keyboard.dismiss();
    hapticSelection();
    drawer.set(true);
  }
  const tab = () => activeTab();
  const typing = () => tab() === "对话" && keyboardFrame().height > 0;
  const selectedIndex = () => TABS.indexOf(tab());
  const attentionClock = signal(Date.now());
  const approvals = computed(() => pendingApprovals(state(), Math.max(Date.now(), attentionClock())));
  const attention = () => approvals().length;

  const tabOffset = createAnimatedValue(0);
  let previousTab = selectedIndex();
  effect(() => {
    const next = selectedIndex();
    if (next !== previousTab && !reduceMotion()) {
      tabOffset.set(next > previousTab ? 14 : -14);
      void tabOffset.timing(0, { duration: 190, easing: "easeOut" });
    } else {
      tabOffset.set(0);
    }
    previousTab = next;
  });

  function switchTab(next: Tab) {
    if (next === tab()) return;
    hapticSelection();
    activeTab.set(next);
  }

  const drawerWidth = () => Math.min(360, Math.round(windowSize().width * 0.79));
  const headerHeight = signal(88);
  const tabBarHeight = signal(80);
  effect(() => {
    const next = approvals()[0]?.liveApproval.expiresAt;
    if (!next) return;
    const timer = setTimeout(() => attentionClock.set(Date.now()), Math.max(1, next - Date.now()));
    return () => clearTimeout(timer);
  });
  return <View class={isAvailable ? "flex-1 bg-muted" : "flex-1 bg-muted pb-[env(safe-area-inset-bottom)]"}>
    <View class="flex-1 bg-background overflow-hidden" style={{
      transform: drawer() ? `translateX(${drawerWidth()}px)` : "translateX(0px)",
      borderRadius: drawer() ? 28 : 0, transitionProperty: "transform, border-radius",
      transitionDuration: reduceMotion() ? 0 : 240, transitionTimingFunction: "ease-out",
    }}>
    <View class="flex-1" style={{ transform: [{ translateX: tabOffset }],
      paddingTop: tab() === "对话" ? 0 : safeArea().top + headerHeight(),
      paddingBottom: tab() === "对话" || keyboardFrame().height ? 0 : tabBarHeight(),
    }}>
      {tab() === "对话" ? <ChatTab clock={attentionClock()} headerHeight={headerHeight()} tabBarHeight={tabBarHeight()} state={state()}/> : null}
      {tab() === "此刻" ? <NowTab approvals={approvals()} state={state()}/> : null}
      {tab() === "我的" ? <MeTab state={state()}/> : null}
    </View>
    <View class="absolute left-0 right-0" style={{ top: safeArea().top, pointerEvents: "box-none" }}
      onLayout={e => headerHeight.set(e.bounds.size.height)}>
      <View class="px-4 flex-row items-start" style={{ pointerEvents: "box-none" }}>
        <Button testID="open-conversations" accessibilityLabel={unread() ? "会话，有未读消息" : "打开会话列表"}
          onPress={openDrawer} expanded={drawer()} hasPopup
          class="w-11 h-11 rounded-full bg-background items-center justify-center gap-1.5 active:opacity-60"
          style={{ glassEffect: "regular" }}>
          <View class="w-5 h-[2px] rounded-full bg-foreground"/>
          <View class="w-5 h-[2px] rounded-full bg-foreground"/>
          {unread() ? <View class="absolute top-1 right-1 h-2 w-2 rounded-full bg-obf-brand-dot"/> : null}
        </Button>
        {tab() === "对话" && !typing() ? <View class="flex-1 items-center min-w-0 pb-1" style={{ pointerEvents: "box-none" }}>
          {peer() ? <View class="w-11 h-11 rounded-full bg-secondary items-center justify-center"><Copy bold>{current()?.title.slice(0, 1)}</Copy></View>
            : <HeaderCompanion running={Boolean(activeTurnId())} visible={!drawer() && navigation.routes().length === 1}/>}
          <View class="rounded-lg bg-background px-1.5"><Copy size={13} bold lines={1}>{title()}</Copy></View>
        </View> : <View class="flex-1 min-h-11 items-center justify-center">
          <Copy bold size={typing() ? 16 : 18} lines={1}>{typing() ? title() : tab()}</Copy>
        </View>}
        {typing() ? <Button testID="dismiss-chat-keyboard" accessibilityLabel="收起键盘"
          class="w-11 h-11 items-center justify-center rounded-full active:bg-secondary" onPress={() => Keyboard.dismiss()}>
          <ControlIcon name="down"/>
        </Button> : <View class="w-11"/>}
      </View>
    </View>
    {keyboardFrame().height > 0 ? null : <View class="absolute bottom-0 left-0 right-0"
      style={{ pointerEvents: "box-none" }} onLayout={e => tabBarHeight.set(e.bounds.size.height)}>
      {isAvailable ? <TabBar
      testID="main-tab-bar"
      selectedIndex={selectedIndex()}
      items={[
        { title: "对话", icon: "message.fill", badge: null },
        { title: "此刻", icon: "sparkles", badge: attention() > 0 ? String(attention()) : null },
        { title: "我的", icon: "person.crop.circle", badge: null }
      ]}
      onChange={({ index }) => switchTab(TABS[index] ?? "对话")}
    /> : <View role="tablist" class="flex-row border-t border-border bg-background px-2">
      {TABS.map(item =>
        <View role="tab" focusable testID={"tab-" + item} accessibilityState={{ selected: tab() === item }}
          onPress={() => switchTab(item)}
          class="min-h-14 flex-1 items-center justify-center gap-1">
          <Copy size={16} bold={tab() === item}>{item === "对话" ? "◉" : item === "此刻" ? "✦" : "○"}</Copy>
          <Copy size={12} bold={tab() === item} muted={tab() !== item}>{item}</Copy>
        </View>)}
    </View>}
    </View>}
    </View>
    <Sheet open={drawer()} side="left" accessibilityLabel="会话" onOpenChange={e => e.open ? drawer.set(true) : closeDrawer()}
      popupClass="bg-muted" popupStyle={{ width: drawerWidth() }}
      backdropStyle={{ backgroundColor: "transparent" }}>
      <TopicsScreen close={closeDrawer} revision={() => drawerRevision}/>
    </Sheet>
  </View>;
}
