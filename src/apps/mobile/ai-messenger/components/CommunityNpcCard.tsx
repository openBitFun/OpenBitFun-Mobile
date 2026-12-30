import { Image, Keyboard, keyboardFrame, platform, safeArea, signal, View } from "nsh";
import { Button, Input } from "nsh/base";
import { avatarIdForCharacter, COMPANION_AVATARS, type CompanionAvatarId } from "../domain/appearance.ts";
import { dmSpaceForUser, roleLabel, skinForUser, type CommunitySnapshot } from "../domain/communityWorld.ts";
import type { IslandPeerBadge, IslandSpeech } from "../domain/islandChat.ts";
import { deriveHouseNumber, type RoomId, type VisitingCabinHost } from "../domain/world.ts";
import { communityAvatarMap, companionSkinFor, hapticSelection, sendWorldRelay, setCompanionSkin } from "../store";
import { ControlIcon, Copy } from "../ui";
import type { CommunityTabKey } from "./CommunitySheet";

export function CommunityNpcCard(p: {
  agentId: string | null;
  snapshot: CommunitySnapshot | null;
  activeRoom: RoomId;
  latestQuote?: IslandSpeech;
  badge?: IslandPeerBadge;
  onMention: (userId: string) => void;
  onReply: (messageId: string) => void;
  onClose: () => void;
  onGreet: (agentId: string, speech: string) => void;
  onGoToRoom: (room: RoomId, agentId: string) => void;
  onVisitCabin?: (host: VisitingCabinHost) => void;
  onOpenChat?: (space: string) => void;
  onOpenCommunity: (tab: CommunityTabKey) => void;
}) {
  const s = p.snapshot;
  const id = p.agentId;
  if (!id || !s) return null;

  const isIOS = platform.os === "ios";
  const cardClass = isIOS
    ? "rounded-3xl border border-border/70 bg-card/85 p-4 gap-3"
    : "rounded-3xl border border-border/70 bg-card/95 p-4 gap-3";
  const cardStyle = () => ({
    position: "absolute" as const,
    left: 16,
    right: 16,
    bottom: keyboardFrame().height ? keyboardFrame().height + 6 : Math.max(16, safeArea().bottom + 78),
    ...(isIOS ? { glassEffect: "regular" as const } : { boxShadow: "0 12px 28px rgba(0,0,0,0.16)" }),
  });

  if (id === "community:staff") {
    const d = s.lobbyDigest;
    const highlight = s.digestItems[0];
    return <View testID="community-npc-card" class={cardClass} style={cardStyle()}>
      <View class="flex-row items-center justify-between gap-2">
        <View class="flex-row items-center gap-2 flex-1 min-w-0">
          <View class="h-2.5 w-2.5 rounded-full bg-obf-link"/>
          <Copy size={15} bold lines={1}>社区场务</Copy>
          <View class="rounded-full bg-secondary px-2 py-0.5">
            <Copy size={10} class="text-obf-link">
              {d.enabled ? "自动整理中" : "值守中"}
            </Copy>
          </View>
        </View>
        <Button
          testID="community-npc-card-close"
          accessibilityLabel="关闭卡片"
          onPress={() => { hapticSelection(); p.onClose(); }}
          class="h-7 w-7 rounded-full bg-secondary/80 items-center justify-center active:opacity-60">
          <ControlIcon name="close" size={14} tone="muted"/>
        </Button>
      </View>

      <View class="gap-1">
        <Copy size={12} muted>
          {`近 24 小时：问题 ${d.bugCount} · 建议 ${d.featureCount} · 好评 ${d.praiseCount}`}
        </Copy>
        {highlight ? (
          <Copy size={12} lines={1}>{`热点：${highlight.title}`}</Copy>
        ) : null}
      </View>

      <View class="flex-row gap-2">
        <Button
          onPress={() => {
            hapticSelection();
            p.onGreet(id, "谢谢社区场务帮大家整理反馈～");
          }}
          class="flex-1 min-h-9 rounded-full bg-secondary items-center justify-center active:opacity-75">
          <Copy size={12} bold>打个招呼</Copy>
        </Button>
        <Button
          onPress={() => {
            hapticSelection();
            p.onClose();
            if (p.onOpenChat) p.onOpenChat("lobby");
            else p.onOpenCommunity("lobby");
          }}
          class="flex-1 min-h-9 rounded-full bg-primary items-center justify-center active:opacity-80">
          <Copy size={12} bold class="text-primary-foreground">去大厅</Copy>
        </Button>
        <Button
          onPress={() => {
            hapticSelection();
            p.onClose();
            p.onOpenCommunity("issues");
          }}
          class="min-h-9 px-3.5 rounded-full border border-border/70 bg-card items-center justify-center active:opacity-75">
          <Copy size={12} muted>查看议题</Copy>
        </Button>
      </View>
    </View>;
  }

  if (id.startsWith("community:job:")) {
    const jobId = id.slice("community:job:".length);
    const job = s.jobs.find(j => j.id === jobId);
    return <View testID="community-npc-card" class={cardClass} style={cardStyle()}>
      <View class="flex-row items-center justify-between gap-2">
        <View class="flex-row items-center gap-2 flex-1 min-w-0">
          <View class="h-2.5 w-2.5 rounded-full bg-obf-warning-ink"/>
          <Copy size={15} bold lines={1}>社区助理</Copy>
          <View class="rounded-full bg-obf-warning px-2 py-0.5">
            <Copy size={10} bold class="text-obf-warning-ink">等待授权</Copy>
          </View>
        </View>
        <Button
          testID="community-npc-card-close"
          accessibilityLabel="关闭卡片"
          onPress={() => { hapticSelection(); p.onClose(); }}
          class="h-7 w-7 rounded-full bg-secondary/80 items-center justify-center active:opacity-60">
          <ControlIcon name="close" size={14} tone="muted"/>
        </Button>
      </View>

      <Copy size={12} muted lines={2}>
        {job?.reason || job?.space || "本机社区助理正在等待你的确认"}
      </Copy>

      <Button
        onPress={() => {
          hapticSelection();
          p.onClose();
          p.onOpenCommunity("members");
        }}
        class="min-h-9 rounded-full bg-primary items-center justify-center active:opacity-80">
        <Copy size={12} bold class="text-primary-foreground">查看详情</Copy>
      </Button>
    </View>;
  }

  if (!id.startsWith("community:")) return null;
  const userId = id.slice("community:".length);
  const user = s.users.find(u => u.id === userId && !u.removed);
  if (!user) return null;

  const peerRoom: RoomId = user.connected ? "studio" : "garden";
  const avatarUri = user.avatarVersion ? communityAvatarMap()[user.avatarVersion] : undefined;
  const assignedIssue = s.issues.find(
    iss => iss.assigneeId === user.id && !["closed", "done", "released"].includes(iss.status.toLowerCase()),
  );
  const override = companionSkinFor(id);
  const curAvatar: CompanionAvatarId = override?.avatar ?? avatarIdForCharacter(skinForUser(user));
  const relayOpen = signal(false);
  const relayDraft = signal("");
  const relayNeedsApproval = signal(false);
  const relaySending = signal(false);
  const relayError = signal(false);

  async function submitRelay() {
    const text = relayDraft().trim();
    if (!text || relaySending()) return;
    relaySending.set(true);
    relayError.set(false);
    const ok = await sendWorldRelay(user!.id, text, relayNeedsApproval());
    relaySending.set(false);
    relayError.set(!ok);
    if (ok) {
      Keyboard.dismiss();
      relayDraft.set("");
      relayOpen.set(false);
      p.onGreet(id!, `已托 ${user!.name} 的助理${relayNeedsApproval() ? "请示" : "转告"}啦～`);
    }
  }

  return <View testID="community-npc-card" class={cardClass} style={cardStyle()}>
    <View class="flex-row items-center justify-between gap-2">
      <View class="flex-row items-center gap-2.5 flex-1 min-w-0">
        {avatarUri ? (
          <View style={{ position: "relative" }}>
            <View class="h-9 w-9 rounded-full overflow-hidden border border-border/60">
              <Image src={avatarUri} style={{ width: 36, height: 36, objectFit: "cover" }}/>
            </View>
            <View
              class={`h-2.5 w-2.5 rounded-full border-2 border-card ${user.online ? "bg-obf-success" : "bg-border"}`}
              style={{ position: "absolute", right: -1, bottom: -1 }}
            />
          </View>
        ) : (
          <View class={`h-2.5 w-2.5 rounded-full ${user.online ? "bg-obf-success" : "bg-border"}`}/>
        )}
        <Copy size={15} bold lines={1} class="flex-1 min-w-0">{user.name}</Copy>
        <View class="rounded-full bg-secondary px-2 py-0.5">
          <Copy size={10} muted>{roleLabel(user.role)}</Copy>
        </View>
      </View>
      <Button
        testID="community-npc-card-close"
        accessibilityLabel="关闭卡片"
        onPress={() => { hapticSelection(); p.onClose(); }}
        class="h-7 w-7 rounded-full bg-secondary/80 items-center justify-center active:opacity-60">
        <ControlIcon name="close" size={14} tone="muted"/>
      </Button>
    </View>

    {!relayOpen() ? <View class="gap-1">
      <View class="flex-row items-center gap-2">
        <Copy size={12} muted class="flex-1">{(user.online ? "在线" : "离线") + (user.connected ? " · 助理在线" : " · 助理未连接")}</Copy>
        <Button testID="island-mention" class="rounded-full px-3 min-h-10 bg-accent justify-center active:opacity-70"
          onPress={() => p.onMention(user.id)}>
          <Copy size={12} bold class="text-obf-link">大厅 @TA</Copy>
        </Button>
      </View>
      {p.latestQuote || p.badge?.mentioned ? (
        <Button testID="island-actor-reply" class="rounded-xl bg-secondary/70 px-2.5 min-h-11 flex-row items-center gap-2 active:opacity-70"
          onPress={() => p.latestQuote ? p.onReply(p.latestQuote.id) : p.onOpenChat?.("lobby")}>
          <Copy size={12} lines={2} class="flex-1">{p.latestQuote?.text ?? "在大厅提到了你"}</Copy>
          <Copy size={12} bold class="text-obf-link">{p.latestQuote ? "回复" : "去大厅"}</Copy>
        </Button>
      ) : null}
      {assignedIssue ? (
        <Copy size={12} lines={1}>
          {assignedIssue.number ? `负责中：#${assignedIssue.number} ${assignedIssue.title}` : `负责中：${assignedIssue.title}`}
        </Copy>
      ) : null}
    </View> : null}

    {!relayOpen() ? <View class="gap-1.5 rounded-2xl bg-secondary/50 p-2">
      <Copy size={10} bold muted>TA 的团子皮肤</Copy>
      <View class="flex-row gap-1.5">
        {COMPANION_AVATARS.filter(a => a.id !== "bifang").map(opt => {
          const active = curAvatar === opt.id;
          return <Button
            onPress={() => setCompanionSkin(id, opt.id, "plush")}
            class={`flex-1 min-h-7 rounded-xl border items-center justify-center active:opacity-70 ${active ? "border-primary bg-card" : "border-border/50 bg-card/50"}`}>
            <Copy size={10} bold={active} muted={!active} lines={1}>{opt.name.slice(0, 2)}</Copy>
          </Button>;
        })}
      </View>
    </View> : null}

    <View class="flex-row gap-2">
      <Button testID="island-actor-relay"
        onPress={() => {
          hapticSelection();
          if (relayOpen()) Keyboard.dismiss();
          relayOpen.set(!relayOpen());
        }}
        class={`flex-1 min-h-9 rounded-full items-center justify-center active:opacity-75 ${
          relayOpen() ? "bg-accent border border-primary/50" : "bg-secondary"
        }`}>
        <Copy size={12} bold>{relayOpen() ? "收起传话" : "托助理传话"}</Copy>
      </Button>
      {p.onOpenChat ? (
        <Button testID="island-actor-dm"
          onPress={() => {
            if (relayOpen()) Keyboard.dismiss();
            p.onOpenChat?.(dmSpaceForUser(user.id));
          }}
          class="flex-1 min-h-9 rounded-full bg-primary items-center justify-center active:opacity-80">
          <Copy size={12} bold class="text-primary-foreground">{p.badge?.unread ? "私信 " + Math.min(99, p.badge.unread) : "发私信"}</Copy>
        </Button>
      ) : null}
      {p.onVisitCabin ? (
        <Button
          testID="community-visit-cabin"
          onPress={() => {
            hapticSelection();
            p.onClose();
            p.onVisitCabin?.({
              userId: user.id,
              name: user.name,
              houseNumber: deriveHouseNumber(user.id),
              online: user.online,
              avatar: curAvatar,
            });
          }}
          class="min-h-9 px-3 rounded-full border border-border/70 bg-card items-center justify-center active:opacity-75">
          <Copy size={12} bold>去 TA 小屋</Copy>
        </Button>
      ) : peerRoom !== p.activeRoom ? (
        <Button
          onPress={() => {
            hapticSelection();
            p.onGoToRoom(peerRoom, id);
          }}
          class="min-h-9 px-3 rounded-full border border-border/70 bg-card items-center justify-center active:opacity-75">
          <Copy size={12} bold>{peerRoom === "studio" ? "去工作室" : "去会议室"}</Copy>
        </Button>
      ) : (
        <Button
          onPress={() => {
            hapticSelection();
            p.onClose();
            p.onOpenCommunity("members");
          }}
          class="min-h-9 px-3 rounded-full border border-border/70 bg-card items-center justify-center active:opacity-75">
          <Copy size={12} muted>详情</Copy>
        </Button>
      )}
    </View>

    {relayOpen() ? (
      <View class="rounded-2xl border border-border/70 bg-secondary/50 p-2.5 gap-2">
        <Input testID="island-actor-relay-input" autoFocus
          value={relayDraft()}
          placeholder={`托 ${user.name} 的助理带一句话…`}
          onChange={({ value }) => { relayDraft.set(value); relayError.set(false); }}
          class="min-h-9 px-2.5 rounded-xl bg-card border border-border/60 text-foreground text-sm"
        />
        {relayError() ? <Copy size={12} class="text-obf-warning-ink">传话未确认，请先查看私信</Copy> : null}
        <View class="flex-row items-center justify-between gap-2">
          <Button testID="island-actor-relay-confirm"
            onPress={() => { hapticSelection(); relayNeedsApproval.set(!relayNeedsApproval()); }}
            class={`rounded-full px-2.5 py-1 border active:opacity-75 ${
              relayNeedsApproval() ? "border-obf-warning-ink/50 bg-obf-warning" : "border-border/60 bg-card"
            }`}>
            <Copy size={10} bold={relayNeedsApproval()} muted={!relayNeedsApproval()}>
              {relayNeedsApproval() ? "需要对方确认 ✓" : "需要对方确认"}
            </Copy>
          </Button>
          <Button testID="island-actor-relay-send"
            disabled={!relayDraft().trim() || relaySending()}
            onPress={() => void submitRelay()}
            class="min-h-8 rounded-full bg-primary px-3.5 items-center justify-center disabled:opacity-40">
            <Copy size={11} bold class="text-primary-foreground">{relaySending() ? "发送中…" : "发送"}</Copy>
          </Button>
        </View>
      </View>
    ) : null}
  </View>;
}
