import { effect, keyboardFrame, Scroll, signal, View } from "nsh";
import { Input } from "nsh/base";
import { appState, dispatch, hapticSelection } from "../store";
import { navigation } from "../navigation";
import { agentById, latestMessages, proposalById, taskById } from "../domain/model";
import { Avatar, Copy, PageHeader } from "../components/Primitives";
import { ProposalCard } from "../components/ProposalCard";
import { TaskCard } from "../components/TaskCard";

export function Conversation(p: { id: string }) {
  const draft = signal("");
  const showMentions = signal(false);
  const lastUserTurn = signal<{ text: string; ownerId: string } | null>(null);
  const state = () => appState();
  const conversation = () => state().conversations.find(item => item.id === p.id);
  const messages = () => latestMessages(state(), p.id);
  const members = () => conversation()?.participantIds ?? [];
  const group = () => conversation()?.kind === "group";
  const dmAgentId = () => members()[0] ?? "assistant";

  effect(() => {
    if ((conversation()?.unreadCount ?? 0) > 0) {
      dispatch({ type: "mark_read", conversationId: p.id });
    }
  });

  function send() {
    const text = draft().trim();
    if (!text) return;
    const snapshot = state();
    const mentioned = group()
      ? snapshot.agents.find(agent => members().includes(agent.id) && text.includes("@" + agent.name))
      : undefined;
    const responderId = group() ? mentioned?.id ?? "assistant" : dmAgentId();
    const now = Date.now();
    dispatch({ type: "send_message", conversationId: p.id, authorId: "user", text, now });
    dispatch({
      type: "send_message", conversationId: p.id, authorId: responderId,
      text: group()
        ? mentioned
          ? `收到你的想法。如果希望我正式推进这件事，可以点下方「整理成任务提案」确认目标和执行位置。`
          : "我记下了这条讨论。需要分工交付时，可以整理成任务提案或点「＋」直接建任务。"
        : "收到，我会沿着这段对话继续跟进。如果想让我正式落地交付，可以点下方「整理成任务提案」一键确认。",
      now: now + 1
    });
    lastUserTurn.set({ text, ownerId: responderId });
    draft.set("");
    showMentions.set(false);
  }

  function proposeFromLastTurn() {
    const turn = lastUserTurn();
    if (!turn) return;
    hapticSelection();
    const cleanText = turn.text.replace(/@\S+\s*/g, "").trim() || turn.text;
    const title = cleanText.length > 18 ? cleanText.slice(0, 18) + "…" : cleanText;
    const now = Date.now();
    const proposerId = group() ? "assistant" : dmAgentId();
    dispatch({
      type: "propose_task",
      id: "proposal-" + now,
      conversationId: p.id,
      proposerAgentId: proposerId,
      ownerAgentId: turn.ownerId,
      title,
      objective: cleanText,
      suggestedTarget: "mobile",
      approval: {
        resource: "项目资料/工作区文档",
        operation: "read",
        purpose: cleanText,
        ttlMs: 30 * 60 * 1000
      },
      now
    });
    lastUserTurn.set(null);
  }

  return <View class="flex-1 bg-background" style={{ paddingBottom: keyboardFrame().height }}>
    <PageHeader
      title={conversation()?.title ?? "会话"}
      subtitle={group() ? `项目协作 · ${members().length} 位助理` : "持续对话"}
      back={() => navigation.pop()}
      action={group()
        ? <View role="button" focusable onPress={() => navigation.push({ name: "agents" })} class="min-h-11 justify-center px-2"><Copy size={13} class="text-obf-link">查看助理</Copy></View>
        : <View role="button" focusable onPress={() => navigation.push({ name: "agent", id: dmAgentId() })} class="min-h-11 justify-center px-2"><Copy size={13} class="text-obf-link">助理资料</Copy></View>}
    />
    <Scroll class="flex-1" keyboardDismissMode="interactive" contentClass="gap-4 px-4 py-4">
      <View class="self-center rounded-full bg-muted px-3 py-1"><Copy size={11} muted>以下为本地演示会话</Copy></View>
      {messages().map(message => {
        const mine = message.authorId === "user";
        const author = agentById(state(), message.authorId);
        const linkedTask = message.taskId ? taskById(state(), message.taskId) : undefined;
        const linkedProposal = message.proposalId ? proposalById(state(), message.proposalId) : undefined;

        if (message.kind === "system") {
          return <View class="items-center gap-1.5 py-0.5">
            <View class="max-w-[92%] rounded-xl bg-muted px-3.5 py-2 gap-1">
              <Copy size={12} muted>{message.text}</Copy>
              {linkedTask ? <View role="button" focusable onPress={() => navigation.push({ name: "task", id: linkedTask.id })} class="self-start pt-0.5">
                <Copy size={12} class="text-obf-link">查看任务「{linkedTask.title}」 ›</Copy>
              </View> : null}
            </View>
          </View>;
        }

        return <View class={mine ? "items-end gap-1.5" : "items-start gap-1.5"}>
          {!mine
            ? <View class="flex-row items-center gap-2"><Avatar id={message.authorId} size={24} state={state()}/><Copy muted size={12}>{author?.name ?? "系统"}</Copy></View>
            : <Copy muted size={11}>我</Copy>}
          <View class={`max-w-[88%] rounded-2xl px-3.5 py-3 ${mine ? "bg-accent" : "bg-secondary"}`}>
            <Copy class={mine ? "text-accent-foreground" : ""}>{message.text}</Copy>
          </View>
          {message.kind === "proposal" && linkedProposal ? <ProposalCard state={state()} proposal={linkedProposal}/> : null}
          {message.kind === "task" && linkedTask ? <View class="w-full max-w-[360px]"><TaskCard state={state()} task={linkedTask} onPress={() => navigation.push({ name: "task", id: linkedTask.id })}/></View> : null}
          {message.kind === "artifact" && message.artifactId ? <View role="button" focusable onPress={() => navigation.push({ name: "artifact", id: message.artifactId! })}
            class="w-full max-w-[360px] rounded-2xl border border-border bg-card p-3.5 gap-1.5 active:bg-muted">
            <Copy muted size={12}>任务交付物</Copy>
            <Copy bold size={15}>{state().artifacts.find(item => item.id === message.artifactId)?.title ?? "查看交付物"}</Copy>
            <Copy size={13} class="text-obf-link">打开文稿 ›</Copy>
          </View> : null}
        </View>;
      })}
      {!messages().length ? <View class="rounded-2xl bg-secondary p-4"><Copy muted>从这里开始一段持续对话。普通消息不会自动创建任务。</Copy></View> : null}
    </Scroll>
    {lastUserTurn() ? <View class="border-t border-border bg-background px-3 py-2">
      <View role="button" focusable onPress={proposeFromLastTurn}
        class="flex-row items-center justify-between rounded-xl bg-accent px-3.5 py-2.5 active:opacity-80">
        <Copy size={13} bold class="text-accent-foreground">把刚聊的内容整理成任务提案</Copy>
        <Copy size={13} class="text-accent-foreground">生成卡片 ›</Copy>
      </View>
    </View> : null}
    {group() && showMentions() ? <Scroll horizontal class="max-h-14 border-t border-border" contentClass="flex-row items-center gap-2 px-3">
      {members().map(id => <View role="button" focusable onPress={() => { draft.set(draft() + "@" + (agentById(state(), id)?.name ?? id) + " "); showMentions.set(false); }}
        class="rounded-full bg-secondary px-3 py-2"><Copy size={12}>@{agentById(state(), id)?.name ?? id}</Copy></View>)}
    </Scroll> : null}
    <View class="border-t border-border px-3 py-2 gap-1.5">
      <View class="flex-row items-center gap-2">
        <View role="button" focusable onPress={() => navigation.push({ name: "new_task", conversationId: p.id })}
          class="h-11 w-11 items-center justify-center rounded-xl bg-secondary active:opacity-70"><Copy size={20}>＋</Copy></View>
        {group() ? <View role="button" focusable onPress={() => showMentions.set(!showMentions())}
          class="h-11 w-10 items-center justify-center rounded-xl bg-secondary active:opacity-70"><Copy bold>@</Copy></View> : null}
        <View class="min-w-0 flex-1">
          <Input value={draft()} onChange={({ value }) => draft.set(value)} onSubmit={send}
            placeholder="发消息…" class="min-h-11 rounded-xl bg-secondary px-3 text-foreground"/>
        </View>
        <View role="button" focusable disabled={!draft().trim()} onPress={send}
          class="h-11 w-11 items-center justify-center rounded-xl bg-primary disabled:opacity-40 active:opacity-80">
          <Copy bold class="text-primary-foreground">↑</Copy>
        </View>
      </View>
      <Copy muted size={11}>＋ 手动建任务 · {group() ? "@ 指定群成员 · " : ""}消息与任务分别管理</Copy>
    </View>
  </View>;
}
