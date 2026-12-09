import { signal, View } from "nsh";
import { Input } from "nsh/base";
import { outingConversationId, outingInvitation, outingMemoryId } from "../domain/outings";
import type { State } from "../domain/types";
import { openChat } from "../navigation";
import { appState, dispatch } from "../store";
import { Action, Card, Copy } from "./Primitives";

// Which draft the private composer is editing is transient. Reopening returns to general chat.
export const focusedOutingDraft = signal<string | null>(null);

export function startOuting(text?: string) {
  dispatch({ type: "start_outing", text, now: Date.now() });
  const current = appState().outing;
  if (current?.phase === "draft") focusedOutingDraft.set(current.id);
}

const choices = ["morning", "afternoon", "evening"] as const;
const periodLabel = { morning: "上午", afternoon: "下午", evening: "晚上", any: "" };

export function OutingActions(p: { state: State; direct: boolean }) {
  const preview = signal<{ id: string; initialText: string } | null>(null);
  const editedText = signal("");
  const outing = () => p.state.outing;
  const period = () => periodLabel[outing()?.period ?? "any"];
  const preference = () => "周末看展优先" + period();
  const remembered = () => p.state.memories.some(m => m.id === outingMemoryId && m.text === preference());
  const focused = () => !!outing() && focusedOutingDraft() === outing()?.id;

  function leaveDraft() {
    preview.set(null);
    focusedOutingDraft.set(null);
  }

  function confirmInvite() {
    const current = appState().outing;
    const draft = preview();
    const body = editedText().trim();
    if (!draft || !body || current?.id !== draft.id || current.phase !== "draft" || focusedOutingDraft() !== current.id) return;
    dispatch({ type: "share_outing", outingId: draft.id, body, now: Date.now() });
    leaveDraft();
    if (appState().outing?.phase === "shared") openChat(outingConversationId);
  }

  if (p.direct) return <View class="gap-2">
    {outing()?.phase === "shared" ? <Action title="模拟小林回复" onPress={() =>
      dispatch({ type: "outing_reply", outingId: outing()?.id, now: Date.now() })}/> : null}
    {outing()?.phase === "replied" ? <Action title="和毕方商量接下来的安排" onPress={() => openChat()}/> : null}
  </View>;

  return <View class="gap-2">
    {!outing() && !p.state.messages.some(message => message.conversationId === "primary" && message.authorId === "user")
      ? <View role="button" focusable onPress={() => startOuting()}
          class="self-start min-h-10 justify-center rounded-full border border-border bg-background px-3">
          <Copy size={13} class="text-obf-link">帮我约小林看展</Copy>
        </View> : null}

    {outing()?.phase === "draft" && !focused() ? <Action title="继续商量看展" onPress={() =>
      focusedOutingDraft.set(outing()?.id ?? null)}/> : null}
    {outing()?.phase === "draft" && focused() ? <Card class="gap-3">
      {preview() && preview()?.id === outing()?.id ? <View class="gap-3">
        <Copy size={12} muted>发给小林 · 本机演示</Copy>
        <Copy bold size={17}>邀请预览</Copy>
        <Copy size={14}>小林只会看到下面这段。对这份邀请的回复，毕方会带回来给你。</Copy>
        <Input multiline accessibilityLabel="写给小林的邀请" defaultValue={preview()?.initialText ?? ""}
          onChange={({ value }) => editedText.set(value)}
          placeholder="写给小林的邀请" class="min-h-24 rounded-2xl bg-secondary px-3 py-2 text-foreground"/>
        <Action primary title="确认分享给小林" disabled={!editedText().trim()} onPress={confirmInvite}/>
        <Action title="取消，回去再想想" onPress={() => preview.set(null)}/>
      </View> : <View class="gap-3">
        <Copy size={12} muted>只有你和毕方可见</Copy>
        <Copy bold size={17}>周末和小林看展</Copy>
        <Copy size={14}>{period() ? "想约的时间 · " + period() : "你想约什么时间？可以直接告诉我。"}</Copy>
        <View class="flex-row gap-2">
          {choices.map(choice => <View role="radio" focusable accessibilityState={{ checked: outing()?.period === choice }}
            onPress={() => dispatch({ type: "outing_note", outingId: outing()?.id, text: "我想约" + periodLabel[choice], period: choice, now: Date.now() })}
            class={`flex-1 min-h-11 items-center justify-center rounded-xl ${outing()?.period === choice ? "bg-accent" : "bg-secondary"}`}>
            <Copy bold={outing()?.period === choice} size={14}>{periodLabel[choice]}</Copy>
          </View>)}
        </View>
        {period() && !remembered() ? <Action title={"记住我的偏好 · " + period()} onPress={() =>
          dispatch({ type: "remember_outing_period", outingId: outing()?.id, now: Date.now() })}/> : null}
        {remembered() ? <Copy size={12} muted>已记住这个偏好 · 可在「我的毕方」删除</Copy> : null}
        <Action primary title="预览给小林的邀请" onPress={() => {
          const current = outing();
          if (!current) return;
          const initialText = outingInvitation(current);
          editedText.set(initialText);
          preview.set({ id: current.id, initialText });
        }}/>
      </View>}
      <View role="button" focusable onPress={leaveDraft} class="min-h-11 justify-center self-start px-1">
        <Copy size={13} class="text-obf-link">先聊别的</Copy>
      </View>
    </Card> : null}

    {outing()?.phase === "shared" ? <Action title="查看和小林的消息" onPress={() => openChat(outingConversationId)}/> : null}
    {outing()?.phase === "replied" ? <Card class="gap-2">
      <Copy size={12} muted>小林的回复 · 本机演示</Copy>
      <Copy size={15}>{outing()?.reply}</Copy>
      <Action primary title="结束本次跟进" onPress={() =>
        dispatch({ type: "close_outing", outingId: outing()?.id, now: Date.now() })}/>
      <Action title="查看原消息" onPress={() => openChat(outingConversationId)}/>
    </Card> : null}
  </View>;
}

export function OutingNow(p: { state: State }) {
  const outing = () => p.state.outing;
  const title = () => {
    switch (outing()?.phase) {
      case "draft": return "看展邀请还在草稿里";
      case "shared": return "等小林回复看展邀请";
      case "replied": return "小林回复了你的邀请";
      case "closed": return "本次看展跟进已结束";
      default: return "还没有要跟进的约定";
    }
  };
  const action = () => {
    switch (outing()?.phase) {
      case "draft": return "继续和毕方商量";
      case "shared": return "打开与小林的消息";
      case "replied": return "回到毕方确认回复";
      case "closed": return "再约一次看展";
      default: return "和毕方约一次看展";
    }
  };
  return <Card class="gap-2">
    <Copy size={12} muted>我的约定</Copy>
    <Copy bold size={18}>{title()}</Copy>
    {outing()?.reply ? <Copy size={14} muted>{outing()?.reply}</Copy> : null}
    <Action title={action()} onPress={() => {
      const current = outing();
      if (!current || current.phase === "closed") startOuting();
      if (current?.phase === "draft") focusedOutingDraft.set(current.id);
      openChat(current?.phase === "shared" ? outingConversationId : "primary");
    }}/>
  </Card>;
}
