import { Scroll, signal, View } from "nsh";
import { Input } from "nsh/base";
import { appState, dispatch } from "../store";
import { navigation } from "../navigation";
import { agentById, latestMessages, taskById } from "../domain/model";
import { Avatar, Copy, PageHeader } from "../components/Primitives";
import { TaskCard } from "../components/TaskCard";

export function Conversation(p: { id: string }) {
  const draft = signal("");
  const showMentions = signal(false);
  const state = () => appState();
  const conversation = () => state().conversations.find(item => item.id === p.id);
  const messages = () => latestMessages(state(), p.id);
  const members = () => conversation()?.participantIds ?? [];
  const group = () => conversation()?.kind === "group";
  function send() {
    const text = draft().trim();
    if (!text) return;
    const snapshot = state();
    const mentioned = group()
      ? snapshot.agents.find(agent => members().includes(agent.id) && text.includes("@" + agent.name))
      : undefined;
    const responderId = group() ? mentioned?.id ?? "assistant" : p.id === "primary" ? "assistant" : p.id;
    dispatch({ type: "send_message", conversationId: p.id, authorId: "user", text, now: Date.now() });
    dispatch({
      type: "send_message", conversationId: p.id, authorId: responderId,
      text: group()
        ? mentioned ? `我收到你的指派。我会先确认目标；需要正式执行时，请创建任务并确认负责人。` : "我收到这条讨论。需要分工执行时，可以创建任务并指定负责人。"
        : "收到。我会沿着这段对话继续跟进。需要执行和交付时，可以通过「＋」创建任务。",
      now: Date.now() + 1
    });
    draft.set("");
    showMentions.set(false);
  }
  return <View class="flex-1 bg-background">
    <PageHeader title={conversation()?.title ?? "会话"} subtitle={group() ? "项目协作 · Agent 群聊" : "持续对话"} back={() => navigation.pop()}
      action={group() ? <View role="button" focusable onPress={() => navigation.push({ name: "agents" })} class="min-h-11 justify-center px-2"><Copy size={13} muted>查看助理</Copy></View> : <View role="button" focusable onPress={() => navigation.push({ name: "agent", id: p.id })} class="min-h-11 justify-center px-2"><Copy size={13} muted>助理资料</Copy></View>}/>}
    <Scroll class="flex-1" contentClass="gap-4 px-4 py-4">
      <View class="self-center rounded-full bg-muted px-3 py-1"><Copy size={11} muted>以下为本地演示会话</Copy></View>
      {messages().map(message => {
        const mine = message.authorId === "user";
        const author = agentById(state(), message.authorId);
        const linkedTask = message.taskId ? taskById(state(), message.taskId) : undefined;
        return <View class={mine ? "items-end gap-1" : "items-start gap-1"}>
          {!mine ? <View class="flex-row items-center gap-2"><Avatar id={message.authorId} size={24} state={state()}/><Copy muted size={12}>{author?.name ?? "系统"}</Copy></View> : <Copy muted size={11}>我</Copy>}
          <View class={`max-w-[88%] rounded-2xl px-3.5 py-3 ${mine ? "bg-accent" : "bg-secondary"}`}>
            <Copy>{message.text}</Copy>
          </View>
          {linkedTask ? <View class="w-full max-w-[360px]"><TaskCard state={state()} task={linkedTask} onPress={() => navigation.push({ name: "task", id: linkedTask.id })}/></View> : null}
          {message.artifactId ? <View role="button" focusable onPress={() => navigation.push({ name: "artifact", id: message.artifactId! })}
            class="w-full max-w-[360px] rounded-2xl border border-border p-3 gap-2">
            <Copy muted size={12}>交付物</Copy><Copy bold>{state().artifacts.find(item => item.id === message.artifactId)?.title ?? "查看交付物"}</Copy>
            <Copy size={13} class="text-obf-link">打开文稿 ›</Copy>
          </View> : null}
        </View>;
      })}
      {!messages().length ? <View class="rounded-2xl bg-secondary p-4"><Copy muted>从这里开始一段持续对话。普通消息不会自动创建任务。</Copy></View> : null}
    </Scroll>
    {group() && showMentions() ? <Scroll horizontal class="max-h-14 border-t border-border" contentClass="flex-row items-center gap-2 px-3">
      {members().map(id => <View role="button" focusable onPress={() => { draft.set(draft() + "@" + (agentById(state(), id)?.name ?? id) + " "); showMentions.set(false); }}
        class="rounded-full bg-secondary px-3 py-2"><Copy size={12}>@{agentById(state(), id)?.name ?? id}</Copy></View>)}
    </Scroll> : null}
    <View class="border-t border-border px-3 py-2 gap-2">
      <View class="flex-row items-center gap-2">
        <View role="button" focusable onPress={() => navigation.push({ name: "new_task", conversationId: p.id })}
          class="h-11 w-11 items-center justify-center rounded-xl bg-secondary"><Copy size={20}>＋</Copy></View>
        {group() ? <View role="button" focusable onPress={() => showMentions.set(!showMentions())}
          class="h-11 w-10 items-center justify-center rounded-xl bg-secondary"><Copy bold>@</Copy></View> : null}
        <View class="min-w-0 flex-1">
          <Input value={draft()} onChange={({ value }) => draft.set(value)} onSubmit={send}
            placeholder="发消息…" class="min-h-11 rounded-xl bg-secondary px-3 text-foreground"/>
        </View>
        <View role="button" focusable disabled={!draft().trim()} onPress={send}
          class="h-11 w-11 items-center justify-center rounded-xl bg-primary disabled:opacity-40">
          <Copy bold class="text-primary-foreground">↑</Copy>
        </View>
      </View>
      <Copy muted size={11}>＋ 创建任务 · @ 指定群成员 · 消息和任务分别管理</Copy>
    </View>
  </View>;
}
