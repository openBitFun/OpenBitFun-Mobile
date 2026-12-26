import { Image, Scroll, signal, View } from "nsh";
import { Button } from "nsh/base";
import {
  COMMUNITY_REACTION_EMOJIS,
  parseCommunityMessageSegments,
  parseCommunityQuote,
  roleLabel,
  type CommunityChatDisplayRow,
} from "../domain/communityWorld.ts";
import { ControlIcon, Copy } from "../ui";

const AVATAR_TONES = [
  { bg: "bg-accent", fg: "text-accent-foreground" },
  { bg: "bg-obf-warning", fg: "text-obf-warning-ink" },
  { bg: "bg-secondary", fg: "text-foreground" },
  { bg: "bg-card border border-border", fg: "text-obf-link" },
] as const;

const QUICK_EMOJIS = ["👍", "❤️", "🔥", "🎉", "👀", "✅"] as const;

function avatarToneClasses(seed: string): { bg: string; fg: string } {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_TONES[h % AVATAR_TONES.length]!;
}

function avatarInitial(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "?";
  const first = Array.from(trimmed)[0] ?? "?";
  return first.toUpperCase();
}

function shortClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function CommunityChatRow(p: {
  row: CommunityChatDisplayRow;
  mine: boolean;
  isDm: boolean;
  senderName: string;
  senderRole: string | null;
  senderOnline: boolean;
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
  onToggleSelect: () => void;
  onReply: () => void;
  onCopy: () => void;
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
  const tone = avatarToneClasses(m.senderId || p.senderName);
  const showRole = isAgent || p.senderRole === "admin" || p.senderRole === "developer";
  const canReactOnThis = !isOptimistic && (m.id.startsWith("im-") || /^[a-f0-9]{32}$/.test(m.id));

  for (const img of segments.images) {
    if (!p.filePreviews[img.fileId]) {
      p.onEnsureFilePreview(img.fileId, img.name);
    }
  }

  const bubbleRadius = p.mine
    ? `rounded-[18px] ${p.row.groupStart ? "" : "rounded-tr-[6px]"} ${p.row.groupEnd ? "rounded-br-[5px]" : "rounded-br-[6px]"}`
    : `rounded-[18px] ${p.row.groupStart ? "" : "rounded-tl-[6px]"} ${p.row.groupEnd ? "rounded-bl-[5px]" : "rounded-bl-[6px]"}`;

  const reactionList = p.row.reactions ?? [];
  const replyCount = p.row.replyCount ?? 0;

  const emojiChoices = () => showAllEmojis() ? COMMUNITY_REACTION_EMOJIS : QUICK_EMOJIS;

  const actionBar = p.selected ? (
    <View class={`mt-1.5 gap-1.5 ${p.mine ? "items-end" : "items-start"}`}>
      {canReactOnThis ? (
        <Scroll horizontal class="max-w-full">
          <View class="flex-row items-center gap-1 rounded-full bg-card border border-border/70 px-1.5 py-1">
            {emojiChoices().map(sym => {
              const existing = reactionList.find(r => r.symbol === sym);
              const active = !!existing?.myMessageId;
              return <Button
                onPress={() => p.onReact(sym, existing?.myMessageId ?? null)}
                class={`h-7 min-w-7 px-1.5 rounded-full items-center justify-center active:opacity-70 ${
                  active ? "bg-accent border border-primary/40" : ""
                }`}>
                <Copy size={14}>{sym}</Copy>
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
        <Button
          onPress={p.onReply}
          class="rounded-full bg-card border border-border/70 px-2.5 py-1 active:opacity-70">
          <Copy size={11} bold>回复</Copy>
        </Button>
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
          onPress={() => p.onReact(r.symbol, r.myMessageId)}
          class={`rounded-full px-2 py-0.5 flex-row items-center gap-1 border active:opacity-70 ${
            r.myMessageId ? "bg-accent border-primary/40" : "bg-card/90 border-border/60"
          }`}>
          <Copy size={12}>{r.symbol}</Copy>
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
        <Copy size={10} muted>{shortClock(p.row.lastReplyTime)}</Copy>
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

  const bubbleBody = (
    <View
      role="button"
      focusable
      onPress={p.onToggleSelect}
      class={`max-w-[84%] ${bubbleRadius} px-3.5 py-2.5 gap-2 active:opacity-85 ${
        p.mine
          ? "bg-accent border border-primary/15"
          : isAgent
            ? "bg-secondary border border-primary/25"
            : "bg-card border border-border/50"
      }`}
      style={p.mine ? undefined : { boxShadow: "0 1px 2px rgba(0,0,0,0.05)" }}>
      {parsed.quote ? (
        <View class="flex-row items-stretch rounded-xl bg-secondary/70 px-2 py-1.5 gap-2">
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

      {segments.caption ? (
        <Copy
          size={15}
          class={p.mine ? "text-accent-foreground" : ""}>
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

  const isAdminRole = !isAgent && p.senderRole === "admin";
  const peerHeaderClock = !p.mine && p.row.groupStart && !p.isDm ? shortClock(m.time) : "";
  const showPeerOutsideFooter =
    !p.mine &&
    (!!p.linkedIssueId ||
      (p.isDm && p.row.groupEnd) ||
      (!p.row.groupStart && p.row.groupEnd));

  const avatarNode = p.avatarUri ? (
    <View class="h-8 w-8 rounded-full overflow-hidden border border-border/50 bg-card">
      <Image src={p.avatarUri} style={{ width: 32, height: 32, objectFit: "cover" }}/>
    </View>
  ) : (
    <View class={`h-8 w-8 rounded-full items-center justify-center ${isAgent ? "bg-accent border border-primary/25" : tone.bg}`}>
      {isAgent
        ? <ControlIcon name="now" size={14} tone="link"/>
        : <Copy size={13} bold class={tone.fg}>{avatarInitial(p.senderName)}</Copy>}
    </View>
  );

  return <View>
    {p.row.showTimeDivider && p.row.timeDividerLabel ? (
      <View class="pt-3 pb-1.5 items-center">
        <View class="rounded-full bg-background/75 px-2.5 py-0.5">
          <Copy size={10} muted>{p.row.timeDividerLabel}</Copy>
        </View>
      </View>
    ) : null}

    <View class={p.row.groupStart ? "mt-2.5" : "mt-1"}>
      {p.mine ? (
        <View class="items-end">
          {backlinkChip}
          {bubbleBody}
          {isOptimistic || p.row.groupEnd || p.linkedIssueId ? (
            <View class="mt-0.5 pr-1 flex-row items-center gap-1.5">
              {p.linkedIssueId ? (
                <View class="rounded-md bg-background/80 px-1.5 py-0.5">
                  <Copy size={9} class="text-obf-link">已转议题</Copy>
                </View>
              ) : null}
              <Copy size={10} muted>{isOptimistic ? "发送中…" : shortClock(m.time)}</Copy>
            </View>
          ) : null}
          {reactionPills}
          {threadSummary}
          {actionBar}
        </View>
      ) : (
        <View>
          <View class="flex-row items-end gap-2">
            <View class="w-8 items-center">
              {p.row.groupEnd ? (
                <View style={{ position: "relative" }}>
                  {avatarNode}
                  {p.senderOnline && !isAgent ? (
                    <View
                      class="h-2.5 w-2.5 rounded-full bg-obf-success border-2 border-background"
                      style={{ position: "absolute", right: -1, bottom: -1 }}
                    />
                  ) : null}
                </View>
              ) : null}
            </View>
            <View class="flex-1 min-w-0 items-start">
              {p.row.groupStart && !p.isDm ? (
                <View class="flex-row items-center gap-1.5 mb-1 pl-0.5">
                  <Copy size={11} bold muted lines={1}>{p.senderName}</Copy>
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
                    <Copy size={10} muted>{peerHeaderClock}</Copy>
                  ) : null}
                </View>
              ) : null}
              {backlinkChip}
              {bubbleBody}
            </View>
          </View>
          <View class="pl-10 items-start">
            {showPeerOutsideFooter ? (
              <View class="mt-0.5 pl-0.5 flex-row items-center gap-1.5">
                {p.linkedIssueId ? (
                  <View class="rounded-md bg-background/80 px-1.5 py-0.5">
                    <Copy size={9} class="text-obf-link">已转议题</Copy>
                  </View>
                ) : null}
                {p.isDm && p.row.groupEnd ? (
                  <Copy size={10} muted>{shortClock(m.time)}</Copy>
                ) : !p.row.groupStart && p.row.groupEnd ? (
                  <Copy size={10} muted>{shortClock(m.time)}</Copy>
                ) : null}
              </View>
            ) : null}
            {reactionPills}
            {threadSummary}
            {p.selected ? actionBar : null}
          </View>
        </View>
      )}
    </View>
  </View>;
}
