import { mount, signal, View, windowSize } from "nsh";
import { windowLayout } from "../domain/windowLayout.ts";
import { Button } from "nsh/base";
import { MessageNotifications } from "../components/MessageNotifications";
import { MessageNotificationSettings } from "../components/MessageNotificationSettings";
import { notificationPreferences } from "../runtime/messageNotifications";
import { MessengerScreen } from "../screens/MessengerScreen";
import { createPhoneTransition } from "../components/PhoneOverlay";
import { seedCachedInbox, seedIslandInbox } from "./seedIslandInbox";
import { communityImState, communityRestore, phoneInboxAlerts, pushPhoneAlert, unreadMessengerCount, worldState, type PhoneTabKey } from "../store";
import type { CommunityTabKey } from "../components/CommunitySheet";
import { Copy } from "../ui";

function WorldPhonePreview() {
  const phone = createPhoneTransition();
  const tab = signal<PhoneTabKey>("im");
  const space = signal<string | null>(null);
  const communityTab = signal<CommunityTabKey>("lobby");
  // Only a simulated renderer that delivered the first frame sends the last.
  const rendered = signal(false);
  const cached = signal(false);
  const notices = signal(false);
  const preferences = signal(false);
  let event = 0;
  function receive() {
    const message = { id: "sample-" + event++, kind: "dm" as const, source: "community" as const, space: "dm:friend",
      title: "木棉 发来私信", body: "等你来，我准备了桂花乌龙。", createdAt: Date.now(), seq: 2 };
    pushPhoneAlert(message);
    pushPhoneAlert(message);
  }
  function closePhone() {
    phone.close(true);
    if (rendered()) setTimeout(phone.closed, 480);
  }
  return <View class="flex-1">
    {phone.phase() === "closed" ? (
      <View class="pt-16">
        <Button testID="open-phone" onPress={() => { rendered.set(false); phone.open(true); }}><Copy>手机</Copy></Button>
        {communityRestore() === "ready" ? <Button testID="seed-cache" onPress={() => {
          seedCachedInbox();
          cached.set(true);
          phone.open(false);
        }}><Copy>本地消息</Copy></Button> : null}
        <Button testID="seed-displaced" onPress={() => {
          seedIslandInbox();
          communityImState.set("elsewhere");
          phone.open(false);
        }}><Copy>其他设备已连接</Copy></Button>
        <Button testID="seed-notices" onPress={() => {
          seedIslandInbox();
          worldState.set({ ...worldState(), guestbook: [], mailboxNotes: [] });
          notices.set(true);
          phone.open(false);
        }}><Copy>消息提醒</Copy></Button>
        <Button testID="notification-preferences" onPress={() => preferences.set(true)}><Copy>通知选项</Copy></Button>
        <Button testID="instant-phone" onPress={() => phone.open(false)}><Copy>减少动态效果</Copy></Button>
        {communityRestore() !== "loading" ? <Button testID="seed-inbox" onPress={() => {
          seedIslandInbox();
          phone.open(false);
        }}><Copy>测试会话</Copy></Button> : null}
      </View>
    ) : null}
    <MessengerScreen
      phase={phone.phase()}
      tab={tab()}
      communityTab={communityTab()}
      chatSpace={space()}
      clock={0}
      onTabChange={next => tab.set(next)}
      onCommunityTabChange={next => communityTab.set(next)}
      onChatSpaceChange={next => space.set(next)}
      onLocateAgent={() => {}}
      onOpenGuestbook={() => {}}
      onClose={closePhone}
    />
    {notices() ? <Button testID="simulate-dm" class="absolute right-4 top-44 p-2 bg-card" onPress={receive}>
      <Copy>{"动态 " + phoneInboxAlerts().length + " · 未读 " + unreadMessengerCount()}</Copy>
    </Button> : null}
    {preferences() ? <View class="absolute inset-0 bg-background px-4 pt-20">
      <MessageNotificationSettings/>
      <Copy>{notificationPreferences().quiet ? "提醒暂停" : "提醒正常"}</Copy>
    </View> : null}
    <MessageNotifications current={tab() === "im" && space() ? { source: "community", space: space()! } : null}
      navigate={(next, id) => { space.set(id ?? null); tab.set(next); }}/>
    {cached() ? <Button testID="sync-inbox" class="absolute left-4 top-36 p-2 bg-card" onPress={() => {
      seedIslandInbox();
      cached.set(false);
    }}><Copy>完成同步</Copy></Button> : null}
    {/* A coordinate for nsh/test's edge drag. UIKit receives the gesture underneath. */}
    <View testID="phone-swipe-edge" style={{ position: "absolute", left: windowLayout(windowSize()).sidebarWidth, top: 200, width: 4, height: 100, pointerEvents: "none" }}/>
    {phone.phase() === "raising" ? (
      <Button testID="phone-ready" class="absolute top-24 left-8 w-24 h-12" onPress={() => { rendered.set(true); phone.ready(); }}><Copy>亮屏</Copy></Button>
    ) : null}
    {phone.phase() === "lowering" ? (
      <View testID="phone-lowering" class="absolute top-24 left-8"><Copy>收起</Copy></View>
    ) : null}
  </View>;
}

mount(WorldPhonePreview);
