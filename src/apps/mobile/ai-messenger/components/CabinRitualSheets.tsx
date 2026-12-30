import { signal, View } from "nsh";
import { Button } from "nsh/base";
import type { GuestbookStamp } from "../domain/world.ts";
import {
  addLocalMailboxNote,
  communityImIndex,
  communitySnapshot,
  communityStatus,
  currentHousePlate,
  friendGuestbooks,
  hapticSelection,
  leaveFriendCabin,
  markAllGuestbookRead,
  markAllMailboxRead,
  postGuestbookEntry,
  replyToGuestbookEntry,
  sendFriendGuestbookEntry,
  updateHouseMotto,
  visitingHost,
  worldState,
} from "../store";
import { Action, ControlIcon, Copy, FormField } from "../ui";
import type { CommunityTabKey } from "./CommunitySheet";

const STAMPS: readonly { key: GuestbookStamp; emoji: string; label: string }[] = [
  { key: "flower", emoji: "🌸", label: "打卡" },
  { key: "tea", emoji: "☕", label: "喝茶" },
  { key: "star", emoji: "⭐", label: "点赞" },
  { key: "paw", emoji: "🐾", label: "撸团子" },
];

function stampBadge(stamp: GuestbookStamp): string {
  const found = STAMPS.find(s => s.key === stamp);
  return found ? `${found.emoji} ${found.label}` : "🌸 打卡";
}

function formatShortTime(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}

export function DoorplateSheetBody(p: {
  onClose: () => void;
  onGoOutside: () => void;
  onOpenTarget: (target: "mailbox" | "guestbook") => void;
}) {
  const host = () => visitingHost();
  const plate = () => currentHousePlate();
  const mottoDraft = signal(plate().motto);
  const savedHint = signal(false);

  if (host()) {
    const h = host()!;
    return <View class="gap-4">
      <View class="rounded-3xl border border-amber-700/30 bg-card p-4 gap-2"
        style={{ boxShadow: "0 8px 20px rgba(82,52,28,0.12)" }}>
        <View class="flex-row items-center justify-between">
          <View class="rounded-full bg-amber-900/90 px-3 py-1">
            <Copy size={12} bold class="text-amber-100">{h.houseNumber}</Copy>
          </View>
          <Copy size={11} muted>{h.online ? "主人在线 · 正在串门" : "毕方代理接待中"}</Copy>
        </View>
        <Copy size={18} bold>{`${h.name} 的小屋`}</Copy>
        <Copy size={12} muted lines={2}>欢迎来串门！走之前别忘了在茶几留言本盖个章～</Copy>
      </View>

      <Action
        variant="secondary"
        title="去 TA 的串门留言本盖章"
        onPress={() => { hapticSelection(); p.onOpenTarget("guestbook"); }}
      />
      <Action
        title="回到我的小屋"
        onPress={() => {
          hapticSelection();
          leaveFriendCabin();
          p.onClose();
        }}
      />
    </View>;
  }

  const guestCount = () => worldState().guestbook?.length ?? 0;
  const mailUnread = () =>
    (worldState().mailboxNotes?.filter(m => !m.read).length ?? 0) +
    communityImIndex().filter(i => i.space.startsWith("dm:") && i.newest > i.read).length;

  function saveMotto() {
    updateHouseMotto(mottoDraft());
    savedHint.set(true);
    setTimeout(() => savedHint.set(false), 1800);
  }

  return <View class="gap-4">
    <View class="rounded-3xl border border-amber-700/30 bg-card p-4 gap-2"
      style={{ boxShadow: "0 8px 20px rgba(82,52,28,0.12)" }}>
      <View class="flex-row items-center justify-between">
        <View class="rounded-full bg-amber-900/90 px-3 py-1">
          <Copy size={12} bold class="text-amber-100">{plate().number}</Copy>
        </View>
        <Copy size={11} muted>私人海景小屋</Copy>
      </View>
      <Copy size={18} bold>{`${plate().ownerName} 的小屋`}</Copy>
      <Copy size={12} muted lines={2}>{plate().motto}</Copy>
    </View>

    <View class="flex-row gap-2">
      <Button
        onPress={() => { hapticSelection(); p.onOpenTarget("mailbox"); }}
        class="flex-1 rounded-2xl border border-border bg-card px-3 py-3 gap-1 active:opacity-75">
        <Copy size={11} muted>信箱未读</Copy>
        <Copy size={16} bold class={mailUnread() > 0 ? "text-obf-warning-ink" : ""}>
          {`${mailUnread()} 封`}
        </Copy>
      </Button>
      <Button
        onPress={() => { hapticSelection(); p.onOpenTarget("guestbook"); }}
        class="flex-1 rounded-2xl border border-border bg-card px-3 py-3 gap-1 active:opacity-75">
        <Copy size={11} muted>串门留言</Copy>
        <Copy size={16} bold>{`${guestCount()} 条`}</Copy>
      </Button>
      <View class="flex-1 rounded-2xl border border-border bg-card px-3 py-3 gap-1">
        <Copy size={11} muted>撸团子</Copy>
        <Copy size={16} bold>{`${worldState().petCount} 次`}</Copy>
      </View>
    </View>

    <View class="gap-2">
      <FormField
        label="门口欢迎语"
        value={mottoDraft()}
        onChange={v => mottoDraft.set(v)}
        placeholder="写一句给来串门朋友的欢迎词…"
      />
      <Action
        variant="secondary"
        title={savedHint() ? "已挂上门牌 ✓" : "保存欢迎语"}
        onPress={saveMotto}
      />
    </View>

    <Action
      title="推开木门，去公共小岛"
      onPress={() => {
        hapticSelection();
        p.onClose();
        p.onGoOutside();
      }}
    />
  </View>;
}

export function MailboxSheetBody(p: {
  onClose: () => void;
  onOpenCommunity?: (tab?: CommunityTabKey, chatSpace?: string) => void;
}) {
  const draft = signal("");
  const notes = () => worldState().mailboxNotes ?? [];
  const unreadDms = () =>
    communityImIndex().filter(item => item.space.startsWith("dm:") && item.newest > item.read);
  const unreadLocalCount = () => notes().filter(n => !n.read).length;

  function dropNote() {
    const text = draft().trim();
    if (!text) return;
    addLocalMailboxNote("我自己", text, "note");
    draft.set("");
  }

  return <View class="gap-4">
    <View class="flex-row items-center justify-between">
      <Copy size={12} muted>私信纸条、助理转告与日常备忘都会投递到这里</Copy>
      {unreadLocalCount() > 0 ? (
        <Button
          onPress={() => { hapticSelection(); markAllMailboxRead(); }}
          class="rounded-full bg-secondary px-2.5 py-1 active:opacity-70">
          <Copy size={11} bold class="text-obf-link">全部已读</Copy>
        </Button>
      ) : null}
    </View>

    {communityStatus().connected && p.onOpenCommunity ? (
      <View class="gap-2">
        <Copy size={12} bold muted>社区私信</Copy>
        {unreadDms().length > 0 ? unreadDms().map(dm => {
          const peerId = dm.space.slice(3);
          const peer = communitySnapshot()?.users.find(u => u.id === peerId);
          return <Button
            onPress={() => {
              hapticSelection();
              p.onClose();
              p.onOpenCommunity?.("lobby", dm.space);
            }}
            class="rounded-2xl border border-obf-warning-ink/30 bg-obf-warning/35 px-3.5 py-2.5 flex-row items-center justify-between gap-2 active:opacity-75">
            <View class="gap-0.5 flex-1 min-w-0">
              <Copy size={13} bold lines={1}>{peer?.name || "社区伙伴"}</Copy>
              <Copy size={11} muted lines={1}>{`有 ${Math.max(1, dm.newest - dm.read)} 条未读私信`}</Copy>
            </View>
            <ControlIcon name="chevron" size={14} tone="warning"/>
          </Button>;
        }) : (
          <Button
            onPress={() => {
              hapticSelection();
              p.onClose();
              p.onOpenCommunity?.("lobby", "lobby");
            }}
            class="rounded-2xl border border-border bg-card px-3.5 py-2.5 flex-row items-center justify-between active:opacity-75">
            <Copy size={12} muted>暂无未读私信，点击前往社区大厅</Copy>
            <ControlIcon name="chevron" size={14} tone="muted"/>
          </Button>
        )}
      </View>
    ) : null}

    <View class="gap-2">
      <Copy size={12} bold muted>{`信箱纸条（${notes().length}）`}</Copy>
      {notes().length === 0 ? (
        <View class="rounded-2xl border border-border/60 bg-secondary/40 px-4 py-3">
          <Copy size={12} muted>信箱空空的，红旗安静垂着。</Copy>
        </View>
      ) : notes().map(note => (
        <View class={`rounded-2xl border p-3 gap-1 ${note.read ? "border-border bg-card" : "border-primary/50 bg-accent/40"}`}>
          <View class="flex-row items-center justify-between gap-2">
            <Copy size={12} bold>{note.fromName}</Copy>
            <Copy size={10} muted>{formatShortTime(note.createdAt)}</Copy>
          </View>
          <Copy size={13}>{note.body}</Copy>
        </View>
      ))}
    </View>

    <View class="gap-2">
      <FormField
        label="往信箱投一张纸条"
        value={draft()}
        onChange={v => draft.set(v)}
        placeholder="写个提醒或待办纸条…"
      />
      <Action variant="secondary" title="投进信箱" disabled={!draft().trim()} onPress={dropNote}/>
    </View>
  </View>;
}

export function GuestbookSheetBody() {
  const stamp = signal<GuestbookStamp>("flower");
  const draft = signal("");
  const replyingId = signal<string | null>(null);
  const replyDraft = signal("");
  const host = () => visitingHost();

  const entries = () => (host() ? friendGuestbooks()[host()!.userId] ?? [] : worldState().guestbook ?? []);
  const hasUnread = () => !host() && entries().some(e => !e.read);

  async function submitEntry() {
    const text = draft().trim();
    if (!text) return;
    if (host()) {
      await sendFriendGuestbookEntry(host()!, stamp(), text);
    } else {
      postGuestbookEntry(currentHousePlate().ownerName, stamp(), text);
    }
    draft.set("");
  }

  function submitReply(id: string) {
    const text = replyDraft().trim();
    if (!text) return;
    replyToGuestbookEntry(id, text);
    replyingId.set(null);
    replyDraft.set("");
  }

  return <View class="gap-4">
    <View class="flex-row items-center justify-between gap-2">
      <Copy size={12} muted class="flex-1">
        {host()
          ? `${host()!.name} 的串门留言本 · ${host()!.houseNumber}`
          : "留下一枚印章和一句便签，朋友来串门都会看到"}
      </Copy>
      {hasUnread() ? (
        <Button
          onPress={() => { hapticSelection(); markAllGuestbookRead(); }}
          class="rounded-full bg-secondary px-2.5 py-1 active:opacity-70">
          <Copy size={11} bold class="text-obf-link">标为已阅</Copy>
        </Button>
      ) : null}
    </View>

    <View class="gap-2.5">
      {entries().map(item => (
        <View class={`rounded-2xl border p-3.5 gap-2 ${item.read ? "border-border bg-card" : "border-rose-400/50 bg-rose-500/5"}`}>
          <View class="flex-row items-center justify-between gap-2">
            <View class="flex-row items-center gap-2">
              <Copy size={13} bold>{item.authorName}</Copy>
              <View class="rounded-full bg-secondary px-2 py-0.5">
                <Copy size={10}>{stampBadge(item.stamp)}</Copy>
              </View>
            </View>
            <Copy size={10} muted>{formatShortTime(item.createdAt)}</Copy>
          </View>
          <Copy size={13}>{item.message}</Copy>
          {item.reply ? (
            <View class="rounded-xl bg-secondary/70 px-3 py-2 gap-0.5">
              <Copy size={10} bold muted>主人回复</Copy>
              <Copy size={12}>{item.reply}</Copy>
            </View>
          ) : replyingId() === item.id ? (
            <View class="gap-2 pt-1">
              <FormField
                label="回复访客"
                value={replyDraft()}
                onChange={v => replyDraft.set(v)}
                placeholder="写一句回复…"
              />
              <View class="flex-row gap-2 justify-end">
                <Action variant="secondary" title="取消" onPress={() => replyingId.set(null)}/>
                <Action title="发送回复" disabled={!replyDraft().trim()} onPress={() => submitReply(item.id)}/>
              </View>
            </View>
          ) : (
            <View class="flex-row justify-end">
              <Button
                onPress={() => { hapticSelection(); replyingId.set(item.id); replyDraft.set(""); }}
                class="rounded-full bg-secondary px-3 py-1 active:opacity-70">
                <Copy size={11} bold class="text-obf-link">回复</Copy>
              </Button>
            </View>
          )}
        </View>
      ))}
    </View>

    <View class="gap-2.5 rounded-2xl border border-border/70 bg-secondary/35 p-3">
      <Copy size={12} bold muted>签一笔新便签</Copy>
      <View class="flex-row flex-wrap gap-1.5">
        {STAMPS.map(opt => {
          const active = () => stamp() === opt.key;
          return <Button
            onPress={() => { hapticSelection(); stamp.set(opt.key); }}
            class={`rounded-full px-3 py-1.5 border active:opacity-75 ${
              active() ? "border-primary bg-card" : "border-border/60 bg-card/60"
            }`}>
            <Copy size={11} bold={active()}>{`${opt.emoji} ${opt.label}`}</Copy>
          </Button>;
        })}
      </View>
      <FormField
        label="留言内容"
        value={draft()}
        onChange={v => draft.set(v)}
        placeholder="今天路过小屋，顺便留个脚印～"
      />
      <Action title="贴上留言本" disabled={!draft().trim()} onPress={submitEntry}/>
    </View>
  </View>;
}
