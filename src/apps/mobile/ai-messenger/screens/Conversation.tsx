import { effect, Image, keyboardFrame, Scroll, signal, View } from "nsh";
import { Input } from "nsh/base";
import { appState, dispatch, hapticSelection, hopBifangToTask } from "../store";
import { navigation } from "../navigation";
import { agentById, latestMessages, proposalById, taskById } from "../domain/model";
import { ART, moodFromTaskStatus } from "../assets";
import { BifangAvatar } from "../components/BifangCompanion";
import { Copy, PageHeader } from "../components/Primitives";
import { ProposalCard } from "../components/ProposalCard";
import { TaskCard } from "../components/TaskCard";

export function Conversation(p: { id: string }) {
  const draft = signal("");
  const showMentions = signal(false);
  const thinking = signal(false);
  const lastUserTurn = signal<{ text: string; ownerId: string } | null>(null);
  const state = () => appState();
  const conversation = () => state().conversations.find(item => item.id === p.id);
  const messages = () => latestMessages(state(), p.id);
  const members = () => conversation()?.participantIds ?? [];
  const group = () => conversation()?.kind === "group";
  const topic = () => conversation()?.kind === "topic";
  const dmAgentId = () => members()[0] ?? "bifang";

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
    const responderId = group()
      ? (mentioned && mentioned.kind !== "human" ? mentioned.id : "bifang")
      : dmAgentId();
    const now = Date.now();
    dispatch({ type: "send_message", conversationId: p.id, authorId: "user", text, now });
    thinking.set(true);
    setTimeout(() => thinking.set(false), 700);
    dispatch({
      type: "send_message", conversationId: p.id, authorId: responderId,
      text: group()
        ? mentioned?.id === "linlan-bifang"
          ? "收到！我会在群聊上下文里配合跟进，不会读取你的私人记忆。"
          : "我记下了！如果希望我正式推进并把结果发回群里，可以点下方「整理成任务提案」。"
        : responderId === "repo-guard"
          ? "已收到仓库巡检指令。如需启动任务并读取工作站文件，可以点下方「整理成任务提案」。"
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
    const proposerId = group() ? "bifang" : dmAgentId();
    const ownerAgent = agentById(state(), turn.ownerId);
    const ownerId = ownerAgent && ownerAgent.kind !== "human" ? ownerAgent.id : "bifang";
    dispatch({
      type: "propose_task",
      id: "proposal-" + now,
      conversationId: p.id,
      proposerAgentId: proposerId,
      ownerAgentId: ownerId,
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

  const headerSubtitle = () => {
    if (thinking()) return "毕方正在思考…";
    if (group()) return `真实协作群 · 你与 ${members().length} 位成员`;
    if (topic()) return "专题会话 · 你的毕方";
    return conversation()?.subtitle ?? "持续对话 · 随时接着聊";
  };

  return <View class="flex-1 bg-background" style={{ paddingBottom: keyboardFrame().height }}>
    <PageHeader
      title={conversation()?.title ?? "会话"}
      subtitle={headerSubtitle()}
      back={() => navigation.pop()}
      action={group()
        ? <View role="button" focusable onPress={() => navigation.push({ name: "agents" })} class="min-h-10 justify-center rounded-full bg-secondary px-3"><Copy size={12} bold class="text-obf-link">群成员</Copy></View>
        : <View role="button" focusable onPress={() => navigation.push({ name: "agent", id: dmAgentId() })} class="items-center justify-center">
            <BifangAvatar id={dmAgentId()} size={38} state={state()} mood={thinking() ? "running" : "idle"} showOrb/>
          </View>}
    />
    <Scroll class="flex-1" keyboardDismissMode="interactive" contentClass="gap-4 px-4 py-4">
      <View class="self-center rounded-full bg-muted px-3 py-1"><Copy size={11} muted>以下为本地演示会话</Copy></View>
      {messages().map(message => {
        const mine = message.authorId === "user";
        const author = agentById(state(), message.authorId);
        const isHumanPeer = author?.kind === "human";
        const linkedTask = message.taskId ? taskById(state(), message.taskId) : undefined;
        const linkedProposal = message.proposalId ? proposalById(state(), message.proposalId) : undefined;

        if (message.kind === "system") {
          return <View class="items-center gap-1.5 py-0.5">
            <View class="max-w-[92%] rounded-2xl bg-muted px-3.5 py-2 gap-1">
              <Copy size={12} muted>{message.text}</Copy>
              {linkedTask ? <View role="button" focusable onPress={() => { hopBifangToTask(linkedTask.id); navigation.push({ name: "task", id: linkedTask.id }); }} class="self-start pt-0.5">
                <Copy size={12} bold class="text-obf-link">查看任务「{linkedTask.title}」 ›</Copy>
              </View> : null}
            </View>
          </View>;
        }

        return <View class={mine ? "items-end gap-1.5" : "items-start gap-1.5"}>
          {!mine
            ? <View class="flex-row items-center gap-2">
                <BifangAvatar id={message.authorId} size={28} state={state()} mood={linkedTask ? moodFromTaskStatus(linkedTask.status) : "idle"}/>
                <Copy muted size={12}>{author?.name ?? "系统"}</Copy>
                {isHumanPeer ? <View class="rounded-full bg-secondary px-2 py-0.5"><Copy size={10} muted>真人</Copy></View> : null}
                {author?.kind === "external_agent" ? <View class="rounded-full bg-secondary px-2 py-0.5"><Copy size={10} muted>Agent</Copy></View> : null}
              </View>
            : <Copy muted size={11}>我</Copy>}
          <View class={`max-w-[88%] rounded-2xl px-4 py-3 ${mine ? "bg-accent" : "bg-card border border-border"}`}
            style={{ boxShadow: [{ x: 0, y: 3, blur: 10, color: "rgba(23, 23, 23, 0.04)" }] }}>
            <Copy class={mine ? "text-accent-foreground" : ""}>{message.text}</Copy>
          </View>
          {message.kind === "proposal" && linkedProposal ? <ProposalCard state={state()} proposal={linkedProposal}/> : null}
          {message.kind === "task" && linkedTask ? <View class="w-full max-w-[360px]">
            <TaskCard state={state()} task={linkedTask} onPress={() => { hopBifangToTask(linkedTask.id); navigation.push({ name: "task", id: linkedTask.id }); }}/>
          </View> : null}
          {message.kind === "artifact" && message.artifactId ? <View role="button" focusable onPress={() => navigation.push({ name: "artifact", id: message.artifactId! })}
            class="w-full max-w-[360px] rounded-3xl border border-border bg-card overflow-hidden active:opacity-85"
            style={{ boxShadow: [{ x: 0, y: 8, blur: 20, color: "rgba(23, 23, 23, 0.08)" }] }}>
            <Image src={ART.coverBrief} style={{ width: "100%", height: 108, objectFit: "cover" }}/>
            <View class="p-3.5 gap-1">
              <Copy size={11} bold class="text-[#2E8C86]">任务交付物已送达</Copy>
              <Copy bold size={15}>{state().artifacts.find(item => item.id === message.artifactId)?.title ?? "查看交付物"}</Copy>
              <Copy size={13} bold class="text-obf-link">打开阅读 ›</Copy>
            </View>
          </View> : null}
        </View>;
      })}
      {!messages().length ? <View class="rounded-3xl bg-secondary p-5 items-center gap-2">
        <BifangAvatar id={group() ? "group" : dmAgentId()} size={64} state={state()} mood="idle"/>
        <Copy muted size={13}>从这里开始一段持续对话。普通消息不会自动创建任务。</Copy>
      </View> : null}
    </Scroll>
    {lastUserTurn() ? <View class="border-t border-border bg-background px-3 py-2">
      <View role="button" focusable onPress={proposeFromLastTurn}
        class="flex-row items-center justify-between rounded-2xl bg-accent px-4 py-2.5 active:opacity-80">
        <Copy size={13} bold class="text-accent-foreground">把刚聊的内容整理成任务提案</Copy>
        <Copy size={13} bold class="text-accent-foreground">生成卡片 ›</Copy>
      </View>
    </View> : null}
    {group() && showMentions() ? <Scroll horizontal class="max-h-14 border-t border-border" contentClass="flex-row items-center gap-2 px-3">
      {members().map(id => <View role="button" focusable onPress={() => { draft.set(draft() + "@" + (agentById(state(), id)?.name ?? id) + " "); showMentions.set(false); }}
        class="flex-row items-center gap-1.5 rounded-full bg-secondary px-3 py-1.5">
        <BifangAvatar id={id} size={22} state={state()}/>
        <Copy size={12}>@{agentById(state(), id)?.name ?? id}</Copy>
      </View>)}
    </Scroll> : null}
    <View class="border-t border-border px-3 py-2 gap-1.5 bg-background">
      <View class="flex-row items-center gap-2">
        <View role="button" focusable onPress={() => navigation.push({ name: "new_task", conversationId: p.id })}
          class="h-11 w-11 items-center justify-center rounded-2xl bg-secondary active:opacity-70"><Copy size={20}>＋</Copy></View>
        {group() ? <View role="button" focusable onPress={() => showMentions.set(!showMentions())}
          class="h-11 w-10 items-center justify-center rounded-2xl bg-secondary active:opacity-70"><Copy bold>@</Copy></View> : null}
        <View class="min-w-0 flex-1">
          <Input value={draft()} onChange={({ value }) => draft.set(value)} onSubmit={send}
            placeholder={group() ? "发消息，或 @毕方…" : "发消息给毕方…"} class="min-h-11 rounded-2xl bg-secondary px-3.5 text-foreground"/>
        </View>
        <View role="button" focusable disabled={!draft().trim()} onPress={send}
          class="h-11 w-11 items-center justify-center rounded-2xl bg-primary disabled:opacity-40 active:opacity-80">
          <Copy bold class="text-primary-foreground">↑</Copy>
        </View>
      </View>
      <Copy muted size={11}>＋ 手动建任务 · {group() ? "@ 提及群成员 · " : ""}消息与任务分别管理</Copy>
    </View>
  </View>;
}
