import { Scroll, View } from "nsh";
import { appState } from "../store";
import { navigation, openChat } from "../navigation";
import { conversationById, deviceById, sessionById } from "../domain/model";
import { Action, ControlIcon, Copy, PageHeader } from "../ui";

function statusText(status: string, online: boolean): string {
  if (!online || status === "offline") return "设备离线 · 仅保留上次记录";
  if (status === "awaiting_approval") return "待确认 · 只读参考";
  if (status === "running") return "运行中 · 只读参考";
  if (status === "completed") return "已完成 · 只读参考";
  return "空闲 · 只读参考";
}

export function SessionInspector(p: { id: string }) {
  const state = () => appState();
  const session = () => sessionById(state(), p.id);
  const device = () => deviceById(state(), session()?.deviceId);
  const online = () => device()?.online ?? false;
  const pendingProposal = () => {
    const current = session();
    if (!current) return undefined;
    return state().proposals.find(item => item.sessionId === current.id && item.status === "pending");
  };
  const proposalThread = () => {
    const prop = pendingProposal();
    return prop ? conversationById(state(), prop.conversationId) : undefined;
  };

  return <View class="flex-1 bg-background">
    <PageHeader title={session() ? "工作来源" : "来源记录不存在"}
      subtitle={session() ? "只读参考 · 操作前会先向你确认" : undefined}
      back={() => navigation.pop()}/>
    {session() ? <Scroll class="flex-1" contentClass="gap-4 px-4 py-3 pb-10">
      <View class="rounded-3xl border border-border bg-card p-5 gap-3">
        <View class="flex-row items-center gap-2">
          <View class={`h-8 w-8 rounded-xl items-center justify-center ${online() ? "bg-accent" : "bg-secondary"}`}>
            <ControlIcon name="laptop" size={17} tone={online() ? "accent" : "muted"}/>
          </View>
          <View class="min-w-0 flex-1">
            <Copy size={13} bold lines={1}>{device()?.name ?? "关联电脑"} · {session()!.workspaceName}</Copy>
            <Copy size={12} muted>{session()!.updatedLabel} · {statusText(session()!.status, online())}</Copy>
          </View>
        </View>
        <Copy bold size={20}>{session()!.title}</Copy>
        {session()!.headline ? <Copy size={14} muted>{session()!.headline}</Copy> : null}
      </View>

      {session()!.recentSteps.length ? <View class="rounded-2xl border border-border bg-card p-4 gap-2.5">
        <Copy size={13} bold muted>最近记录</Copy>
        {session()!.recentSteps.map(step =>
          <View class="flex-row items-start gap-2.5">
            <View class="w-1.5 h-1.5 rounded-full bg-obf-link mt-[9px] shrink-0"/>
            <Copy size={14} class="flex-1">{step}</Copy>
          </View>)}
      </View> : null}

      <View class="rounded-2xl bg-secondary px-4 py-3">
        <Copy size={12} muted>这里仅供核对毕方引用的来源，不会自动在电脑上执行任何操作。若需要继续处理，回到对话告诉毕方即可。</Copy>
      </View>

      {session()!.linkedTaskId ? <Action
        title="查看关联草稿 ›"
        variant="primary"
        onPress={() => navigation.push({ name: "task", id: session()!.linkedTaskId! })}
      /> : pendingProposal() ? <Action
        title={`去「${proposalThread()?.title ?? "专题"}」确认提案 ›`}
        variant="primary"
        onPress={() => openChat(pendingProposal()!.conversationId)}
      /> : null}

      <Action title="回到和毕方的对话" onPress={() => openChat("primary")}/>
    </Scroll> : null}
  </View>;
}
