import { Image, Scroll, View } from "nsh";
import { appState } from "../store";
import { navigation, openChat } from "../navigation";
import { conversationById, deviceById, sessionById } from "../domain/model";
import { ART, orbColorForMood, type BifangMood } from "../assets";
import { BifangSprite } from "../components/BifangCompanion";
import { Action, Copy, PageHeader } from "../ui";

function moodOf(status: string): BifangMood {
  if (status === "awaiting_approval") return "awaiting";
  if (status === "running") return "running";
  if (status === "completed") return "done";
  if (status === "offline") return "sleeping";
  return "idle";
}

function statusText(status: string, online: boolean): string {
  if (!online || status === "offline") return "设备离线 · 仅保留上次记录";
  if (status === "awaiting_approval") return "待确认 · 只读感知";
  if (status === "running") return "运行中 · 只读感知";
  if (status === "completed") return "已完成 · 只读感知";
  return "空闲 · 只读感知";
}

export function SessionInspector(p: { id: string }) {
  const state = () => appState();
  const session = () => sessionById(state(), p.id);
  const device = () => deviceById(state(), session()?.deviceId);

  if (!session()) {
    return <View class="flex-1 bg-background"><PageHeader title="来源记录不存在" back={() => navigation.pop()}/></View>;
  }

  const current = session()!;
  const online = device()?.online ?? false;
  const mood = moodOf(online ? current.status : "offline");
  const orb = orbColorForMood(mood);
  const pendingProposal = state().proposals.find(
    item => item.sessionId === current.id && item.status === "pending"
  );
  const proposalThread = pendingProposal ? conversationById(state(), pendingProposal.conversationId) : undefined;

  return <View class="flex-1 bg-background">
    <PageHeader title="感知来源" subtitle="只读参考 · 由毕方感知，无需手动操作" back={() => navigation.pop()}/>
    <Scroll class="flex-1" contentClass="gap-4 px-4 py-3 pb-8">
      <View class="rounded-3xl border border-border bg-card overflow-hidden"
        style={{ boxShadow: [{ x: 0, y: 8, blur: 22, color: "rgba(23, 23, 23, 0.07)" }] }}>
        <View style={{ position: "relative", height: 132 }}>
          <Image src={ART.coverWorkstation} style={{ width: "100%", height: 132, objectFit: "cover" }}/>
          <View style={{
            position: "absolute", top: 12, left: 12,
            borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5,
            backgroundColor: "rgba(22, 41, 39, 0.84)"
          }}>
            <Copy size={11} bold class="text-white">{device()?.name} · {current.workspaceName}</Copy>
          </View>
          <View style={{ position: "absolute", right: 12, bottom: -10 }}>
            <BifangSprite mood={mood} size={76} interactive/>
          </View>
        </View>
        <View class="p-4 gap-2">
          <View class="flex-row items-center gap-1.5">
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: orb }}/>
            <Copy size={12} muted>{current.updatedLabel} · {statusText(current.status, online)}</Copy>
          </View>
          <Copy bold size={20}>{current.title}</Copy>
          <Copy size={14} muted>{current.headline}</Copy>
        </View>
      </View>

      <View class="rounded-3xl bg-secondary p-4 gap-2.5">
        <Copy size={12} bold muted>毕方看到的最近进展</Copy>
        {current.recentSteps.map(step =>
          <View class="flex-row items-start gap-2.5">
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: orb, marginTop: 8 }}/>
            <Copy size={13} class="flex-1">{step}</Copy>
          </View>)}
      </View>

      <View class="rounded-2xl bg-secondary px-4 py-3">
        <Copy size={12} muted>这里仅供核对毕方引用的来源，不需要在手机上手动操作电脑。若需要继续处理，回到对话告诉毕方或确认提案即可。</Copy>
      </View>

      {current.linkedTaskId ? <Action
        title="查看关联委托 ›"
        variant="primary"
        onPress={() => navigation.push({ name: "task", id: current.linkedTaskId! })}
      /> : pendingProposal ? <Action
        title={`去「${proposalThread?.title ?? "专题"}」确认毕方提案 ›`}
        variant="primary"
        onPress={() => openChat(pendingProposal.conversationId)}
      /> : null}

      <Action title="回到和毕方的对话" onPress={() => openChat("primary")}/>
    </Scroll>
  </View>;
}
