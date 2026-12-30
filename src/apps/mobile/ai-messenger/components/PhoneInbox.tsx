import { openNotification } from "./MessageNotifications";
import { computed, Scroll, View } from "nsh";
import { Button } from "nsh/base";
import { formatCommunityDividerTime } from "../domain/communityWorld.ts";
import {
  communityAvatarMap, communityImIndex, communityChatDirectory, hapticSelection, markInboxRead,
  phoneInboxAlerts, unreadGuestbookCount, unreadPhoneNotifications, worldState, type PhoneTabKey,
} from "../store";
import { ControlIcon, Copy } from "../ui";
import { IslandAvatar, UnreadCount } from "./IslandMessages";

export function PhoneInbox(p: {
  onNavigate: (tab: PhoneTabKey, space?: string) => void;
  onOpenGuestbook: () => void;
}) {
  const unreadDms = computed(() => communityImIndex().filter(i => i.space.startsWith("dm:") && i.newest > i.read));
  const notes = () => worldState().mailboxNotes ?? [];
  const lastEntry = () => worldState().guestbook?.[0];
  const time = (at: number) => formatCommunityDividerTime(new Date(at).toISOString());

  return <Scroll class="flex-1 bg-im-surface" contentClass="px-5 pb-12 pt-3 gap-4">
    <View class="flex-row items-center justify-between">
      <Copy size={17} bold class="text-im-ink">最近动态</Copy>
      <Button testID="inbox-mark-read" accessibilityLabel="标记所有通知、留言和纸条为已读"
        disabled={!unreadPhoneNotifications()} onPress={markInboxRead}
        class="min-h-11 px-1 flex-row items-center gap-1 active:opacity-65 disabled:opacity-50">
        <ControlIcon name="check" size={17} tone="tint"/>
        <Copy size={13} bold class="text-im-tint">{unreadPhoneNotifications() ? "通知标为已读" : "通知已读"}</Copy>
      </Button>
    </View>
    <Button testID="inbox-guestbook" onPress={() => { hapticSelection(); p.onOpenGuestbook(); }}
      class="rounded-[20px] bg-im-pinned p-4 gap-2.5 active:opacity-75">
      <View class="flex-row items-center gap-2">
        <ControlIcon name="edit" size={19} tone="tint"/>
        <Copy size={16} bold class="text-im-ink">串门留言本</Copy>
        {unreadGuestbookCount() ? <UnreadCount count={unreadGuestbookCount()}/> : null}
        <View class="flex-1"/>
        <ControlIcon name="chevron" size={17} tone="tint"/>
      </View>
      <Copy size={15} lines={3} class="text-im-ink">{lastEntry()?.message || "给来小屋做客的伙伴留句话"}</Copy>
      {lastEntry() ? <Copy size={13} lines={1} class="text-im-muted">
        {lastEntry()!.authorName + " · " + time(lastEntry()!.createdAt)}
      </Copy> : null}
    </Button>

    <View class="gap-3 pt-2">
      <View class="flex-row items-center gap-2">
        <ControlIcon name="bell" tone="subtle" size={20}/>
        <Copy size={16} bold class="text-im-ink">动态提醒</Copy>
      </View>
      {phoneInboxAlerts().length === 0 ? <Copy size={14} class="text-im-muted">有人提及你或助理转告消息时，会显示在这里。</Copy>
        : phoneInboxAlerts().map(item => (
          <Button onPress={() => openNotification(item, p.onNavigate)}
            class="gap-1.5 py-2 active:opacity-65">
            <View class="flex-row items-center gap-2">
              {!item.read ? <View class="h-2 w-2 rounded-full bg-im-tint"/> : null}
              <Copy size={15} bold class="text-im-ink flex-1" lines={1}>{item.title}</Copy>
              <Copy size={12} class="text-im-time">{time(item.createdAt)}</Copy>
            </View>
            <Copy size={14} class="text-im-muted" lines={2}>{item.body}</Copy>
          </Button>
        ))}
    </View>
    <View class="gap-3 border-t border-im-line pt-5">
      <View class="flex-row items-center gap-2">
        <ControlIcon name="mail" tone="subtle" size={20}/>
        <Copy size={16} bold class="text-im-ink">信箱纸条</Copy>
      </View>
      {!notes().length ? <Copy size={14} class="text-im-muted">信箱里还没有纸条。</Copy> : notes().map(n => (
        <View class="gap-1.5 py-2">
          <View class="flex-row items-center gap-2">
            {!n.read ? <View class="h-2 w-2 rounded-full bg-im-tint"/> : null}
            <Copy size={15} bold class="text-im-ink flex-1" lines={1}>{n.fromName}</Copy>
            <Copy size={12} class="text-im-time">{time(n.createdAt)}</Copy>
          </View>
          <Copy size={14} class="text-im-muted">{n.body}</Copy>
        </View>
      ))}
    </View>

    {unreadDms().length ? (
      <View class="gap-2 border-t border-im-line pt-5">
        <Copy size={16} bold class="text-im-ink">未读私信</Copy>
        {unreadDms().map(dm => {
          const peer = communityChatDirectory()?.users.find(u => u.id === dm.space.slice(3));
          const name = peer?.name || "社区伙伴";
          return <Button onPress={() => p.onNavigate("im", dm.space)}
            class="py-2 flex-row items-center gap-3 active:opacity-75">
            <IslandAvatar id={dm.space} name={name} size={38}
              avatar={peer?.avatarVersion ? communityAvatarMap()[peer.avatarVersion] : null}/>
            <Copy size={15} bold lines={1} class="text-im-ink flex-1">{name}</Copy>
            <UnreadCount count={dm.newest - dm.read}/>
            <ControlIcon name="chevron" size={16} tone="subtle"/>
          </Button>;
        })}
      </View>
    ) : null}
  </Scroll>;
}
