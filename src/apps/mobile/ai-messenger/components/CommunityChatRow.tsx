import { Image, platform, Scroll, signal, View } from "nsh";
import { Button, ContextMenu, type MenuButtonItem } from "nsh/base";
import { richTextPreview } from "../domain/markdown.ts";
import { RichText } from "./RichText";
import {
  COMMUNITY_REACTION_EMOJIS,
  parseCommunityMessageSegments,
  parseCommunityQuote,
  roleLabel,
  type CommunityChatDisplayRow,
} from "../domain/communityWorld.ts";
import { ControlIcon, Copy } from "../ui";
import { IslandAvatar, ReactionMark } from "./IslandMessages";

const QUICK_EMOJIS = ["👍", "❤️", "🔥", "🎉", "👀", "✅"] as const;

function shortClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function CommunityChatRow(p: {
  row: CommunityChatDisplayRow;
  mine: boolean;
  cached: boolean;
  isDm: boolean;
  senderName: string;
  senderRole: string | null;
  avatarUri?: string | null;
  baseUrl: string;
  filePreviews: Record<string, string>;
  inThread?: boolean;
  senderNameForId: (id: string) => string;
  linkedIssueId?: string | null;
  selected: boolean;
  copied: boolean;
  canConvertToIssue: boolean;
  canDmSender: boolean;
  canRevoke: boolean;
  onEditUnconfirmed: () => void;
  onToggleSelect: () => void;
  onReply: () => void;
  onCopy: () => void;
  onRead: (text: string) => void;
  onDm: () => void;
  onConvertToIssue: () => void;
  onRevoke: () => void;
  onReact: (symbol: string, existingMyReactionId: string | null) => void;
  onOpenThread: () => void;
  onPreviewImage: (uri: string, name: string) => void;
  onEnsureFilePreview: (fileId: string, name: string) => void;
  onOpenUrl: (url: string) => void;
}) {
  const showAllEmojis = signal(false);
  const m = p.row.message;
  const isOptimistic = m.id.startsWith("optimistic:");
  const isAgent = m.kind === "agent";
  const parsed = parseCommunityQuote(m.text);
  const segments = parseCommunityMessageSegments(parsed.body, p.baseUrl);
  const showRole = (isAgent && p.senderName !== "社区助理") || p.senderRole === "admin" || p.senderRole === "developer";
  const canReactOnThis = !p.cached && !isOptimistic && (m.id.startsWith("im-") || /^[a-f0-9]{32}$/.test(m.id));

  for (const img of segments.images) {
    if (!p.filePreviews[img.fileId]) {
      p.onEnsureFilePreview(img.fileId, img.name);
    }
  }

  const bubbleRadius = p.mine
    ? p.row.groupStart ? "rounded-[19px] rounded-br-[6px]" : "rounded-[19px] rounded-tr-[6px] rounded-br-[6px]"
    : p.row.groupStart ? "rounded-[19px] rounded-bl-[6px]" : "rounded-[19px] rounded-tl-[6px] rounded-bl-[6px]";

  const reactionList = p.row.reactions ?? [];
  const replyCount = p.row.replyCount ?? 0;

  const emojiChoices = () => showAllEmojis() ? COMMUNITY_REACTION_EMOJIS : QUICK_EMOJIS;

  const actionBar = () => p.selected ? (
    <View class={`mt-1.5 gap-1.5 ${p.mine ? "items-end" : "items-start"}`}>
      {canReactOnThis ? (
        <Scroll horizontal class="max-w-full">
          <View class="flex-row items-center gap-1 rounded-full bg-card border border-border/70 px-1.5 py-1">
            {emojiChoices().map(sym => {
              const existing = reactionList.find(r => r.symbol === sym);
              const active = !!existing?.myMessageId;
              return <Button
                accessibilityLabel={`回应 ${sym}`}
                onPress={() => p.onReact(sym, existing?.myMessageId ?? null)}
                class={`h-8 min-w-8 px-1 rounded-full items-center justify-center active:opacity-70 ${
                  active ? "bg-accent border border-primary/40" : ""
                }`}>
                <ReactionMark symbol={sym} size={20}/>
              </Button>;
            })}
            {!showAllEmojis() ? (
              <Button
                accessibilityLabel="展开更多表情"
                onPress={() => showAllEmojis.set(true)}
                class="h-7 w-7 rounded-full bg-secondary/70 items-center justify-center active:opacity-70">
                <ControlIcon name="plus" size={12} tone="muted"/>
              </Button>
            ) : null}
          </View>
        </Scroll>
      ) : null}

      <View class={`flex-row flex-wrap gap-1.5 ${p.mine ? "justify-end" : "justify-start"}`}>
        {!p.cached ? <Button
          onPress={p.onReply}
          class="rounded-full bg-card border border-border/70 px-2.5 py-1 active:opacity-70">
          <Copy size={11} bold>回复</Copy>
        </Button> : null}
        <Button
          onPress={p.onCopy}
          class="rounded-full bg-card border border-border/70 px-2.5 py-1 active:opacity-70">
          <Copy size={11} muted={p.copied}>{p.copied ? "已复制" : "复制"}</Copy>
        </Button>
        {p.canDmSender ? (
          <Button
            onPress={p.onDm}
            class="rounded-full bg-card border border-border/70 px-2.5 py-1 active:opacity-70">
            <Copy size={11} bold>私信</Copy>
          </Button>
        ) : null}
        {p.canConvertToIssue ? (
          <Button
            onPress={p.onConvertToIssue}
            class="rounded-full bg-card border border-border/70 px-2.5 py-1 active:opacity-70">
            <Copy size={11} bold class="text-obf-link">转议题</Copy>
          </Button>
        ) : null}
        {p.canRevoke ? (
          <Button
            onPress={p.onRevoke}
            class="rounded-full bg-card border border-border/70 px-2.5 py-1 active:opacity-70">
            <Copy size={11} bold class="text-destructive">撤回</Copy>
          </Button>
        ) : null}
      </View>
    </View>
  ) : null;

  const reactionPills = reactionList.length > 0 ? (
    <View class={`mt-1 flex-row flex-wrap items-center gap-1 ${p.mine ? "justify-end" : "justify-start"}`}>
      {reactionList.map(r => (
        <Button
          disabled={p.cached} onPress={() => p.onReact(r.symbol, r.myMessageId)}
          class={`rounded-full px-2 py-0.5 flex-row items-center gap-1 border active:opacity-70 ${
            r.myMessageId ? "bg-accent border-primary/40" : "bg-card/90 border-border/60"
          }`}>
          <ReactionMark symbol={r.symbol} size={15}/>
          <Copy size={10} bold={!!r.myMessageId} muted={!r.myMessageId}>{String(r.count)}</Copy>
        </Button>
      ))}
      {canReactOnThis ? (
        <Button
          accessibilityLabel="添加表情回应"
          onPress={p.onToggleSelect}
          class="rounded-full bg-card/80 border border-border/60 h-5 w-5 items-center justify-center active:opacity-70">
          <ControlIcon name="plus" size={10} tone="muted"/>
        </Button>
      ) : null}
    </View>
  ) : null;

  const threadSummary = !p.inThread && replyCount > 0 ? (
    <Button
      onPress={p.onOpenThread}
      class="mt-1 rounded-full bg-card/90 border border-border/60 px-2.5 py-1 flex-row items-center gap-1.5 active:opacity-75">
      <ControlIcon name="chat" size={11} tone="link"/>
      <Copy size={11} bold class="text-obf-link">{`${replyCount} 条回复`}</Copy>
      {p.row.lastReplyTime ? (
        <Copy size={11} muted>{shortClock(p.row.lastReplyTime)}</Copy>
      ) : null}
      <ControlIcon name="chevron" size={11} tone="muted"/>
    </Button>
  ) : null;

  const backlinkChip = !p.inThread && p.row.threadBacklink ? (
    <Button
      onPress={p.onOpenThread}
      class="mb-1 rounded-full bg-background/80 border border-border/50 px-2 py-0.5 flex-row items-center gap-1 active:opacity-75">
      <Copy size={10} class="text-obf-link" lines={1}>
        {`回复 ${p.row.threadBacklink.senderId ? p.senderNameForId(p.row.threadBacklink.senderId) : "讨论串"}`}
      </Copy>
    </Button>
  ) : null;

  const systemMenu = platform.os === "ios" || platform.os === "android";
  const longReply = isAgent && (segments.caption.length > 260 || segments.caption.split("\n").length > 8);
  const preview = longReply ? richTextPreview(segments.caption) : null;
  const bubble = (
    <View
      testID={`im-message-${m.id}`}
      role="button"
      focusable
      onPress={p.onToggleSelect}
      class={`${systemMenu ? "" : "max-w-[90%]"} ${bubbleRadius} px-4 py-2.5 gap-2 active:opacity-85 ${
        p.mine ? "bg-im-tint" : "bg-im-bubble"
      }`}
      style={{ boxShadow: "0 1px 3px rgba(17,68,67,0.06)" }}>
      {parsed.quote ? (
        <View class="flex-row items-stretch rounded-xl bg-card px-2 py-1.5 gap-2">
          <View class="w-[3px] rounded-full bg-obf-link/80"/>
          <View class="flex-1 min-w-0">
            <Copy size={12} muted lines={2}>{parsed.quote}</Copy>
          </View>
        </View>
      ) : null}

      {segments.images.length > 0 ? (
        <View class="flex-row flex-wrap gap-1.5">
          {segments.images.map(img => {
            const uri = p.filePreviews[img.fileId];
            if (uri) {
              return <Button
                accessibilityLabel={`放大查看图片 ${img.name}`}
                onPress={() => p.onPreviewImage(uri, img.name)}
                class="w-44 h-36 rounded-xl overflow-hidden border border-border/50 active:opacity-85">
                <Image src={uri} style={{ width: 176, height: 144, objectFit: "cover" }}/>
              </Button>;
            }
            return <View class="w-44 h-24 rounded-xl bg-secondary/70 border border-border/50 items-center justify-center gap-1 px-2">
              <ControlIcon name="image" size={16} tone="muted"/>
              <Copy size={10} muted lines={1}>{img.name}</Copy>
            </View>;
          })}
        </View>
      ) : null}

      {preview ? <>
        {preview.title ? <Copy size={16} bold lines={2} class="text-im-ink">{preview.title}</Copy> : null}
        {preview.body ? <Copy size={16} lines={preview.title ? 4 : 5} class="text-im-ink">{preview.body}</Copy> : null}
        <Button testID={"im-read-" + m.id} onPress={() => p.onRead(segments.caption)}
          class="flex-row items-center gap-1 min-h-10 border-t border-im-line active:opacity-60">
          <Copy size={15} bold class="text-im-tint">查看全文</Copy>
          <ControlIcon name="chevron" size={15} tone="tint"/>
        </Button>
      </> : segments.caption && isAgent ? <RichText text={segments.caption} compact/> : segments.caption ? (
        <Copy
          size={16}
          class={p.mine ? "text-im-surface" : "text-im-ink"}>
          {segments.caption}
        </Copy>
      ) : null}

      {segments.files.length > 0 ? (
        <View class="gap-1">
          {segments.files.map(f => (
            <Button
              onPress={() => p.onOpenUrl(f.href)}
              class="rounded-xl bg-background/70 border border-border/60 px-2.5 py-1.5 flex-row items-center gap-2 active:opacity-75">
              <ControlIcon name="paperclip" size={13} tone="link"/>
              <Copy size={12} bold lines={1} class="flex-1 min-w-0">{f.name}</Copy>
            </Button>
          ))}
        </View>
      ) : null}

      {segments.links.length > 0 && !segments.caption ? (
        <View class="gap-1">
          {segments.links.map(l => (
            <Button
              onPress={() => p.onOpenUrl(l.href)}
              class="rounded-lg bg-background/70 px-2 py-1 flex-row items-center gap-1.5 active:opacity-75">
              <ControlIcon name="link" size={12} tone="link"/>
              <Copy size={12} class="text-obf-link flex-1 min-w-0" lines={1}>{l.raw}</Copy>
            </Button>
          ))}
        </View>
      ) : null}
    </View>
  );

  function menuItems(): MenuButtonItem[] {
    const items: MenuButtonItem[] = [
      ...(!p.cached ? [{ id: "reply", label: "回复", icon: "arrowshape.turn.up.left" }] : []),
      { id: "copy", label: "复制", icon: "doc.on.doc" },
    ];
    if (canReactOnThis) items.push({ id: "react", label: "表情回应", icon: "face.smiling",
      items: QUICK_EMOJIS.map(symbol => ({ id: symbol, label: symbol,
        checked: reactionList.some(r => r.symbol === symbol && !!r.myMessageId) })) });
    if (p.canDmSender) items.push({ id: "dm", label: "私信", icon: "bubble.left" });
    if (p.canConvertToIssue) items.push({ id: "issue", label: "转议题", icon: "text.badge.plus" });
    if (p.canRevoke) items.push({ id: "revoke", label: "撤回", icon: "arrow.uturn.backward", destructive: true });
    return items;
  }
  function choose({ id }: { id: string }) {
    if (id === "copy") p.onCopy();
    else if (id === "reply") p.onReply();
    else if (id === "dm" && p.canDmSender) p.onDm();
    else if (id === "issue" && p.canConvertToIssue) p.onConvertToIssue();
    else if (id === "revoke" && p.canRevoke) p.onRevoke();
    else if (canReactOnThis && QUICK_EMOJIS.some(sym => sym === id)) {
      p.onReact(id, reactionList.find(r => r.symbol === id)?.myMessageId ?? null);
    }
  }
  const bubbleBody = systemMenu
    ? <ContextMenu class="max-w-[90%]" trigger={bubble} items={menuItems()} onSelect={choose}/> : bubble;

  const isAdminRole = !isAgent && p.senderRole === "admin";
  const showTime = !p.row.showTimeDivider;
  const peerHeaderClock = !p.mine && p.row.groupStart && !p.isDm && showTime ? shortClock(m.time) : "";
  const outsideClock = showTime && p.row.groupEnd && p.isDm;

  const avatarNode = <IslandAvatar size={36} name={p.senderName} id={`dm:${m.senderId}`}
    avatar={p.avatarUri} agent={isAgent}/>;

  return <View>
    {p.row.showTimeDivider && p.row.timeDividerLabel ? (
      <View class="pt-2 pb-0.5 items-center">
        <View class="rounded-full bg-im-bubble/70 px-3 py-1">
          <Copy size={12} class="text-im-muted">{p.row.timeDividerLabel}</Copy>
        </View>
      </View>
    ) : null}

    <View class={p.row.groupStart ? "mt-3" : "mt-1"}>
      {p.mine ? (
        <View class="items-end">
          {backlinkChip}
          {bubbleBody}
          {isOptimistic || (showTime && p.row.groupEnd) || p.linkedIssueId ? (
            <View class="mt-1 pr-1 flex-row items-center gap-1.5">
              {p.linkedIssueId ? (
                <View class="rounded-md bg-background/80 px-1.5 py-0.5">
                  <Copy size={9} class="text-obf-link">已转议题</Copy>
                </View>
              ) : null}
              {m.delivery === "unconfirmed" ? (
                <Button testID="im-edit-unconfirmed" onPress={p.onEditUnconfirmed}
                  class="py-2 px-2 rounded-xl bg-obf-warning active:opacity-70">
                  <Copy size={12} bold class="text-obf-warning-ink">未确认 · 重新编辑</Copy>
                </Button>
              ) : <Copy size={11} class="text-im-time">
                {m.delivery === "queued" ? "等待发送…" : m.delivery === "sending" ? "发送中…" : shortClock(m.time)}
              </Copy>}
            </View>
          ) : null}
          {reactionPills}
          {threadSummary}
          {actionBar()}
        </View>
      ) : (
        <View>
          <View class="flex-row items-start gap-2.5">
            <View class="w-9 items-center">
              {p.row.groupStart ? avatarNode : null}
            </View>
            <View class="flex-1 min-w-0 items-start">
              {p.row.groupStart && !p.isDm ? (
                <View class="w-full flex-row items-center gap-2 mb-1 pl-1">
                  <Copy size={13} bold lines={1} class="max-w-[60%] text-im-tint">{p.senderName}</Copy>
                  {showRole ? (
                    <View class={`rounded-md px-1.5 py-0.5 ${
                      isAgent ? "bg-accent/70" : isAdminRole ? "bg-accent/75" : "bg-background/85"
                    }`}>
                      <Copy
                        size={9}
                        class={isAgent ? "text-obf-link" : isAdminRole ? "text-accent-foreground" : ""}
                        muted={!isAgent && !isAdminRole}>
                        {isAgent ? "助理" : roleLabel(p.senderRole ?? "")}
                      </Copy>
                    </View>
                  ) : null}
                  {peerHeaderClock ? (
                    <Copy size={11} class="text-im-time">{peerHeaderClock}</Copy>
                  ) : null}
                </View>
              ) : null}
              {backlinkChip}
              {bubbleBody}
            </View>
          </View>
          <View class="pl-[46px] items-start">
            {p.linkedIssueId || outsideClock ? (
              <View class="mt-0.5 pl-0.5 flex-row items-center gap-1.5">
                {p.linkedIssueId ? (
                  <View class="rounded-md bg-background/80 px-1.5 py-0.5">
                    <Copy size={9} class="text-obf-link">已转议题</Copy>
                  </View>
                ) : null}
                {outsideClock ? (
                  <Copy size={11} class="text-im-time">{shortClock(m.time)}</Copy>
                ) : null}
              </View>
            ) : null}
            {reactionPills}
            {threadSummary}
            {actionBar()}
          </View>
        </View>
      )}
    </View>
  </View>;
}
