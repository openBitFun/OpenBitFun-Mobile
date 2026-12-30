import { computed, keyboardFrame, List, platform, safeArea, signal, token, View, windowSize, type InputRef, type ListRef } from "nsh";
import { Button, Input } from "nsh/base";
import { formatCommunityQuoteReply } from "../domain/communityWorld.ts";
import { islandChatRows, islandChatTitle } from "../domain/islandChat.ts";
import type { IslandChatController, IslandChatSession } from "../screens/islandChat";
import {
  communityDrafts, communityImIndex, communityMessagesBySpace, communitySending, communitySnapshot,
  communityUploadingFile, enqueueCommunityText, hapticSelection, setCommunityDraft, toggleCommunityReaction,
} from "../store";
import { ControlIcon, Copy } from "../ui";
import { ReactionMark } from "./IslandMessages";

export function IslandQuickChat(p: { chat: IslandChatController }) {
  const chat = p.chat;
  return <>{chat.current() ? conversation(chat.current()!) : null}</>;

  // A fresh input per session keeps marked text and late callbacks in the original space.
  function conversation(session: IslandChatSession) {
    const { space } = session;
    const active = () => chat.current() === session;
    const lobby = space === "lobby";
    const replyId = signal(session.replyId);
    const composing = signal(false);
    const error = signal("");
    const reacting = signal(false);
    let pending: string | undefined;
    let list: ListRef | undefined;
    let input: InputRef | undefined;
    const draft = () => communityDrafts()[space] ?? "";
    const rows = computed(() => {
      const snap = communitySnapshot();
      return snap && active() ? islandChatRows(communityMessagesBySpace()[space] ?? [], snap, space) : [];
    });
    const reply = computed(() => rows().find(row => row.id === replyId() && row.stable));
    const nextDm = computed(() => communityImIndex()
      .filter(i => i.space.startsWith("dm:") && i.newest > i.read && islandChatTitle(communitySnapshot(), i.space))
      .sort((a, b) => b.time - a.time)[0]?.space);
    const disabled = () => !draft().trim() || composing() || communityUploadingFile() || (!!replyId() && !reply());
    const bottom = () => keyboardFrame().height > 0 ? keyboardFrame().height + 6 : Math.max(14, safeArea().bottom);
    const inset = () => Math.max(12, (windowSize().width - 480) / 2);
    const height = () => Math.min(354, Math.max(156, windowSize().height - safeArea().top - bottom() - 12));

    function latest() {
      chat.atEnd.set(true);
      requestAnimationFrame(() => { if (active()) list?.scrollToEnd({ animated: false }); });
    }
    function send() {
      if (!active() || disabled()) return;
      const quote = reply();
      const text = quote ? formatCommunityQuoteReply(quote.name, quote.body, draft()) : draft().trim();
      if (new TextEncoder().encode(text).byteLength > 2400) {
        error.set("消息及引用不能超过 2400 字节，请缩短后发送");
        return;
      }
      const queued = enqueueCommunityText(space, text);
      if (!queued) { error.set("暂时无法发送，草稿已保留"); return; }
      hapticSelection();
      setCommunityDraft(space, "");
      replyId.set(undefined);
      error.set("");
      latest();
    }

    async function like(row: ReturnType<typeof rows>[number]) {
      if (!active() || reacting() || communitySending() || !row.canLike || row.myLike?.startsWith("optimistic:")) return;
      hapticSelection();
      reacting.set(true);
      const ok = await toggleCommunityReaction(space, row.id, "👍", row.myLike);
      reacting.set(false);
      error.set(ok ? "" : "暂时无法回应，请稍后重试");
    }

    return <View class="absolute inset-0" testID="island-chat">
      <Button class="absolute inset-0" accessibilityLabel="回到小岛" onPress={chat.close}/>
      <View class="absolute rounded-3xl overflow-hidden border border-border/60 bg-card/95"
        style={{ bottom: bottom(), left: inset(), right: inset(), height: height(),
          ...(platform.os === "ios" ? { glassEffect: "regular" as const } : { boxShadow: "0 10px 30px rgba(0,0,0,0.18)" }) }}>
        <View class="flex-row items-center gap-2 pl-4 pr-1 border-b border-border/50">
          <ControlIcon name={lobby ? "people" : "mail"} size={17} tone="link"/>
          <Copy size={15} bold lines={1} class="flex-1 min-w-0">{islandChatTitle(communitySnapshot(), space)}</Copy>
          {!lobby || nextDm() ? <Button testID="island-chat-switch" class="h-11 px-1 justify-center active:opacity-60"
            onPress={() => chat.open(lobby ? nextDm()! : "lobby")}>
            <Copy size={12} bold class="text-obf-link">{lobby ? "新私信" : "去大厅"}</Copy>
          </Button> : null}
          <Button testID="island-chat-expand" accessibilityLabel="展开完整会话" onPress={() => chat.expand(space)}
            class="h-11 justify-center px-1 active:opacity-60"><Copy size={13} bold>展开</Copy></Button>
          <Button testID="island-chat-close" accessibilityLabel="收起聊天" onPress={chat.close}
            class="h-11 w-10 items-center justify-center active:opacity-60"><ControlIcon name="down" size={18}/></Button>
        </View>

        <List testID="island-chat-list" class="flex-1 min-h-0" contentClass="px-3 py-1"
          ref={node => { list = node; }} each={rows()} keyExtractor={row => row.id} estimatedItemSize={58}
          initialScrollAtEnd maintainVisibleContentPosition={{ autoscrollToBottomThreshold: 24 }}
          keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
          onScroll={e => { if (active()) chat.atEnd.set(e.contentSize.height - e.size.height - e.offset.y <= 24); }}
          header={() => !rows().length ? <View class="items-center py-8">
            <Copy muted size={13}>{lobby ? "还没有发言，和大家打个招呼吧" : "向对方发一条私信吧"}</Copy>
          </View> : null}>
          {row => <View class="flex-row items-center gap-2">
            <Button testID={"island-reply-" + row().id} accessibilityLabel={"回复" + row().name + "，" + row().body}
              class="flex-1 min-w-0 min-h-11 py-1.5 px-1 justify-center gap-0.5 active:opacity-60"
              onPress={() => {
                if (row().stable) { hapticSelection(); replyId.set(row().id); input?.focus(); }
                else if (row().delivery === "unconfirmed") chat.expand(space);
              }}>
              <View class="flex-row items-center gap-1.5">
                {row().agent ? <ControlIcon name="now" size={12} tone="link"/> : null}
                <Copy size={12} bold lines={1} class={row().mine ? "text-obf-link" : "text-muted-foreground"}>
                  {row().mine ? "我" : row().name}
                </Copy>
                {row().delivery === "unconfirmed" ? <Copy size={11} class="text-obf-warning-ink">未确认 · 查看</Copy>
                  : row().delivery && row().delivery !== "sent" ? <Copy size={11} muted>发送中…</Copy> : null}
              </View>
              <Copy lines={2} size={14}>{row().body}</Copy>
            </Button>
            {row().replyCount ? <Button class="min-h-11 justify-center" onPress={() => chat.expand(space)}>
              <Copy size={11} class="text-obf-link">{row().replyCount + " 回复"}</Copy>
            </Button> : null}
            {row().canLike ? <Button testID={"island-like-" + row().id}
              accessibilityLabel={row().myLike ? "取消点赞" : "点赞"} onPress={() => void like(row())}
              class="h-11 min-w-11 items-center justify-center active:opacity-60">
              <View class={`rounded-full flex-row gap-1 items-center justify-center px-2 h-7 ${row().myLike ? "bg-accent" : "bg-secondary/60"}`}>
                <ReactionMark symbol="👍" size={15}/>
                {row().likes ? <Copy size={11} bold>{row().likes}</Copy> : null}
              </View>
            </Button> : null}
          </View>}
        </List>
        {!chat.atEnd() ? <Button class="items-center py-1.5 bg-accent" onPress={latest}>
          <Copy size={12} bold class="text-obf-link">回到最新消息 ↓</Copy>
        </Button> : null}
        {replyId() ? <Button testID="island-reply-cancel" accessibilityLabel="取消引用"
          onPress={() => replyId.set(undefined)} class="mx-3 rounded-xl px-3 min-h-9 bg-secondary flex-row items-center gap-2">
          <Copy size={12} muted class="flex-1 min-w-0" lines={1}>
            {reply() ? "回复 " + reply()!.name + " · " + reply()!.body : "原消息已不可用，请取消引用"}
          </Copy>
          <ControlIcon name="close" size={14} tone="muted"/>
        </Button> : null}
        {error() ? <Copy size={12} class="text-obf-warning-ink px-4">{error()}</Copy> : null}
        <View class="flex-row items-center gap-2 px-3 pt-2 pb-3">
          <Input testID="island-chat-input" value={draft()} multiline submitBehavior="newline"
            ref={node => { input = node; }} autoFocus={session.focus}
            placeholder={reply() ? "写下回复…" : lobby ? "发到社区大厅…" : "发送私信…"}
            onChange={({ value }) => {
              if (!active()) return;
              error.set("");
              if (composing()) pending = value;
              else setCommunityDraft(space, value);
            }}
            onCompositionChange={({ composing: marked }) => {
              if (!active()) return;
              if (!marked && pending !== undefined) {
                setCommunityDraft(space, pending);
                pending = undefined;
              }
              composing.set(marked);
            }}
            class="flex-1 min-w-0 rounded-2xl bg-secondary px-3 text-foreground"
            style={{ height: 44, fontSize: 16, lineHeight: 21, paddingTop: 10, placeholderColor: token("im-muted") }}/>
          <Button testID="island-chat-send" accessibilityLabel={lobby ? "发送到大厅" : "发送私信"}
            disabled={disabled()} onPress={send}
            class="h-11 w-11 bg-primary rounded-full items-center justify-center disabled:opacity-40 active:opacity-75">
            <ControlIcon name="send" size={20} inverted/>
          </Button>
        </View>
      </View>
    </View>;
  }
}
