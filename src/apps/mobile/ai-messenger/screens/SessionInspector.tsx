import { Scroll, View } from "nsh";
import { appState, chatDrafts, hapticSelection } from "../store";
import { navigation, openChat } from "../navigation";
import { conversationById, deviceById, sessionById } from "../domain/model";
import { Action, ControlIcon, Copy, Screen } from "../ui";

function statusMeta(status: string, online: boolean): { label: string; tone: "running" | "warning" | "muted" } {
  if (!online || status === "offline") return { label: "设备离线 · 仅保留上次记录", tone: "muted" };
  if (status === "awaiting_approval") return { label: "等待电脑确认", tone: "warning" };
  if (status === "failed") return { label: "执行异常", tone: "warning" };
  if (status === "running") return { label: "运行中", tone: "running" };
  if (status === "completed") return { label: "已完成", tone: "muted" };
  return { label: "空闲", tone: "muted" };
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
  const badge = () => statusMeta(session()?.status ?? "idle", online());

  function followUpInChat() {
    const current = session();
    if (!current) return;
    hapticSelection();
    const source = [device()?.name ?? "关联电脑", current.workspaceName].filter(Boolean).join(" · ");
    const prompt = `关于「${source}」的会话「${current.title}」，帮我看看最新进展并给出下一步建议。`;
    const original = chatDrafts().primary ?? "";
    if (!original.split("\n\n").includes(prompt)) {
      chatDrafts.set({ ...chatDrafts(), primary: original ? original + "\n\n" + prompt : prompt });
    }
    navigation.pop();
    openChat("primary");
  }

  return <Screen title={session() ? "工作来源" : "来源记录不存在"}
      back={() => navigation.pop()}>
    {session() ? <Scroll class="flex-1" contentClass="gap-4 px-4 py-3 pb-10">
      <Copy size={13} muted>只读参考 · 操作前会先向你确认</Copy>
      <View class="rounded-[14px] bg-card ios:bg-grouped-row p-5 gap-3">
        <View class="flex-row items-center gap-2.5">
          <View class="w-6 items-center justify-center">
            <ControlIcon name="laptop" size={17} tone={online() ? "accent" : "muted"}/>
          </View>
          <View class="min-w-0 flex-1">
            <Copy size={13} bold lines={1}>{device()?.name ?? "关联电脑"}{session()!.workspaceName ? " · " + session()!.workspaceName : ""}</Copy>
            <View class="flex-row items-center gap-1.5 flex-wrap">
              <Copy size={12} muted>{session()!.updatedLabel || "只读参考"}</Copy>
              {session()!.agentType || session()!.modelName ? (
                <View class="rounded-full bg-secondary px-2 py-0.5">
                  <Copy size={10} muted lines={1}>{[session()!.agentType, session()!.modelName].filter(Boolean).join(" · ")}</Copy>
                </View>
              ) : null}
            </View>
          </View>
          <View><Copy size={13} bold={badge().tone !== "muted"} muted={badge().tone === "muted"}
              class={badge().tone === "warning" ? "text-obf-warning-ink" : badge().tone === "running" ? "text-accent-foreground" : ""}>
              {badge().label}
            </Copy>
          </View>
        </View>
        <Copy bold size={20}>{session()!.title}</Copy>
        {session()!.headline ? <Copy size={14} muted>{session()!.headline}</Copy> : null}
      </View>

      {session()!.recentSteps.length ? <View class="rounded-[14px] bg-card ios:bg-grouped-row p-4 gap-2.5">
        <View class="flex-row items-center justify-between">
          <Copy size={13} bold muted>最近进展</Copy>
          <Copy size={12} muted>{session()!.recentSteps.length} 条记录</Copy>
        </View>
        {session()!.recentSteps.map(step =>
          <View class="flex-row items-start gap-2.5">
            <View class="w-1.5 h-1.5 rounded-full bg-obf-link mt-[9px] shrink-0"/>
            <Copy size={14} class="flex-1">{step}</Copy>
          </View>)}
      </View> : null}

      <View class="px-4 py-2">
        <Copy size={12} muted>这里仅供核对毕方引用的来源，不会自动在电脑上执行任何操作。若需要继续处理，回到对话告诉毕方即可。</Copy>
      </View>

      <Action title="去和毕方跟进这件事 ›" variant="primary" onPress={() => followUpInChat()}/>

      {session()!.linkedTaskId ? <Action
        title="查看关联草稿 ›"
        onPress={() => navigation.push({ name: "task", id: session()!.linkedTaskId! })}
      /> : pendingProposal() ? <Action
        title={`去「${proposalThread()?.title ?? "专题"}」确认提案 ›`}
        onPress={() => openChat(pendingProposal()!.conversationId)}
      /> : null}

      <Action title="回到和毕方的对话" onPress={() => { navigation.pop(); openChat("primary"); }}/>
    </Scroll> : null}
  </Screen>;
}
