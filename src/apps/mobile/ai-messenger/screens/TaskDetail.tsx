import { Image, keyboardFrame, Scroll, signal, View } from "nsh";
import { Input } from "nsh/base";
import { appState, dispatch, hapticSelection, hapticSuccess } from "../store";
import { navigation, openChat } from "../navigation";
import { deviceById, taskById, taskRunHistory } from "../domain/model";
import { ART, moodFromTaskStatus, quipForTaskStatus } from "../assets";
import { BifangSprite } from "../components/BifangCompanion";
import { TaskStatusBadge } from "../components/TaskStatusBadge";
import { Action, Copy, PageHeader } from "../ui";

export function TaskDetail(p: { id: string }) {
  const state = () => appState();
  const instructionDraft = signal("");
  const localBounce = signal(0);
  const task = () => taskById(state(), p.id);
  const approval = () => state().approvals.find(item => item.id === task()?.approvalId);
  const runs = () => task() ? taskRunHistory(state(), task()!) : [];
  const device = () => deviceById(state(), task()?.deviceId);
  const nextId = (prefix: string) => prefix + "-" + Date.now();
  const act = (type: "pause" | "resume" | "cancel") => {
    if (!task()) return;
    hapticSelection();
    dispatch({ type, taskId: p.id, now: Date.now() });
    localBounce.set(localBounce() + 1);
  };
  function approve() {
    if (!approval()) return;
    dispatch({ type: "approve", approvalId: approval()!.id, runId: nextId("run"), now: Date.now() });
    localBounce.set(localBounce() + 1);
    hapticSuccess();
  }
  function retry() {
    hapticSelection();
    dispatch({ type: "retry", taskId: p.id, runId: nextId("run"), approvalId: nextId("approval"), now: Date.now() });
    localBounce.set(localBounce() + 1);
  }
  function complete() {
    if (!task()) return;
    dispatch({
      type: "complete", taskId: p.id, artifactId: "artifact-" + p.id, title: task()!.title + " · 交付稿",
      body: "## 任务目标\n" + task()!.objective + "\n\n## 执行结果\n毕方已完成本次任务，并将完整结论回传到来源对话与「此刻 → 我的空间与交付」中。\n\n## 下一步\n可以回到对话流继续追问或让毕方推进下一项。",
      messageId: "artifact-message-" + p.id, now: Date.now()
    });
    localBounce.set(localBounce() + 1);
    hapticSuccess();
  }
  if (!task()) return <View class="flex-1 bg-background"><PageHeader title="任务不存在" back={() => navigation.pop()}/></View>;
  const current = task()!;
  const mood = moodFromTaskStatus(current.status);
  const quip = quipForTaskStatus(current.status, "毕方");
  const targetName = current.effectiveTarget === "mobile" ? "此手机" : (device()?.name ?? "已连接电脑");

  return <View class="flex-1 bg-background" style={{ paddingBottom: keyboardFrame().height }}>
    <PageHeader title="任务详情" back={() => navigation.pop()}/>
    <Scroll class="flex-1" keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentClass="gap-4 px-4 py-3 pb-10">
      <View class="rounded-3xl border border-border bg-card overflow-hidden" style={{ position: "relative" }}>
        <Image src={ART.heroCanvas} style={{
          position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
          width: "100%", height: "100%", objectFit: "cover", opacity: 0.28,
          maskImage: "linear-gradient(to bottom, black 0%, black 60%, transparent 100%)"
        }}/>
        <View class="p-4 flex-row items-center gap-3.5" style={{ position: "relative" }}>
          <BifangSprite mood={mood} size={86} hopTrigger={localBounce()} interactive/>
          <View class="min-w-0 flex-1 gap-1.5">
            <TaskStatusBadge value={current.status}/>
            <Copy bold size={20}>{current.title}</Copy>
            <Copy size={12} muted>毕方负责 · {targetName}</Copy>
            <View class="self-start rounded-xl bg-secondary px-2.5 py-1">
              <Copy size={11} muted>{quip}</Copy>
            </View>
          </View>
        </View>
      </View>

      <View class="rounded-3xl bg-secondary p-4 gap-1.5">
        <Copy size={12} bold muted>目标</Copy>
        <Copy>{current.objective}</Copy>
      </View>

      {approval() && approval()!.status === "pending" ? <View class="rounded-3xl border border-border bg-obf-warning overflow-hidden">
        <Image src={ART.coverWorkstation} style={{ width: "100%", height: 108, objectFit: "cover" }}/>
        <View class="p-4 gap-3">
          <Copy bold size={16} class="text-obf-warning-ink">需要你确认一次设备代控权限</Copy>
          <Copy size={14} class="text-obf-warning-ink">毕方申请在「{approval()!.resource}」上执行 {approval()!.operation}。</Copy>
          <Copy size={13} class="text-obf-warning-ink">用途：{approval()!.purpose}</Copy>
          <Copy size={12} class="text-obf-warning-ink">仅本次任务有效 · 拒绝后不会触碰远程会话</Copy>
          <Action title="允许毕方代为执行" variant="primary" onPress={approve}/>
          <Action title="拒绝" variant="destructive" onPress={() => { hapticSelection(); dispatch({ type: "deny", approvalId: approval()!.id, now: Date.now() }); localBounce.set(localBounce() + 1); }}/>
        </View>
      </View> : null}

      {current.status === "running" ? <View class="gap-3 rounded-3xl border border-border bg-card p-4">
        <Copy bold>执行中</Copy>
        <Copy muted size={13}>演示状态：真实进度由目标设备的 OpenBitFun 事件流回传，本原型不伪造百分比。</Copy>
        <Action title="演示完成并交付" variant="primary" onPress={complete}/>
        <View class="flex-row gap-2"><View class="flex-1"><Action title="暂停" onPress={() => act("pause")}/></View><View class="flex-1"><Action title="取消" variant="destructive" onPress={() => act("cancel")}/></View></View>
      </View> : null}

      {current.status === "paused" ? <View class="gap-2"><Action title="继续执行" variant="primary" onPress={() => act("resume")}/><Action title="取消任务" variant="destructive" onPress={() => act("cancel")}/></View> : null}

      {current.status === "waiting_resource" ? <View class="gap-2 rounded-3xl bg-secondary p-4">
        <Copy bold>等待设备重新在线</Copy>
        <Copy muted size={13}>{targetName} 离线导致本次 Run 中断。重新在线后需要再次发起并确认权限。</Copy>
        <Action title="重新尝试" variant="primary" disabled={!(device()?.online ?? state().runtime.connected)} onPress={retry}/>
      </View> : null}

      {current.status === "completed" && current.artifactId ? <View role="button" focusable onPress={() => navigation.push({ name: "artifact", id: current.artifactId! })}
        class="rounded-3xl border border-border bg-card overflow-hidden active:opacity-85">
        <Image src={ART.coverBrief} style={{ width: "100%", height: 120, objectFit: "cover" }}/>
        <View class="p-4 flex-row items-center justify-between">
          <View class="gap-0.5">
            <Copy size={11} bold class="text-obf-assistant-ink">交付物已生成</Copy>
            <Copy bold size={16}>阅读完整交付稿</Copy>
          </View>
          <Copy size={18} class="text-obf-link">›</Copy>
        </View>
      </View> : null}

      {!["completed", "cancelled", "failed"].includes(current.status) ? <View class="gap-2 rounded-3xl border border-border bg-card p-4">
        <Copy bold>补充要求</Copy>
        <Input value={instructionDraft()} onChange={({ value }) => instructionDraft.set(value)} placeholder="给毕方补充要求或调整交付重点" class="min-h-11 rounded-2xl bg-secondary px-3 text-foreground"/>
        <Action title="发送补充要求" disabled={!instructionDraft().trim()} onPress={() => { hapticSelection(); dispatch({ type: "add_instruction", id: "instruction-" + Date.now(), taskId: p.id, authorId: "user", text: instructionDraft(), now: Date.now() }); instructionDraft.set(""); }}/>
      </View> : null}

      {current.instructionIds.length ? <View class="gap-2"><Copy bold>已记录的补充要求</Copy>
        {current.instructionIds.map(id => <View class="rounded-2xl bg-secondary px-3.5 py-2.5"><Copy size={13}>{state().instructions.find(item => item.id === id)?.text}</Copy></View>)}
      </View> : null}

      <View class="gap-2"><Copy bold>执行记录</Copy>
        {runs().map(run => <View class="rounded-2xl bg-secondary p-3.5 gap-1">
          <Copy size={13} bold>第 {run.attempt} 次 · {run.target === "connected" ? (deviceById(state(), run.deviceId)?.name ?? "已连接电脑") : "此手机"}</Copy>
          <Copy size={12} muted>{run.status} · {new Date(run.startedAt).toLocaleString()}</Copy>
          {run.interruptionReason ? <Copy size={12} muted>中断原因：{run.interruptionReason}</Copy> : null}
        </View>)}
        {!runs().length ? <Copy size={12} muted>尚未启动执行 Run。</Copy> : null}
      </View>
      <Action title="回到对话" onPress={() => openChat(current.conversationId)}/>
    </Scroll>
  </View>;
}
