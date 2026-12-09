import { Image, keyboardFrame, Scroll, signal, View } from "nsh";
import { Input } from "nsh/base";
import { appState, dispatch, hapticSelection, hapticSuccess } from "../store";
import { navigation, openChat } from "../navigation";
import { deviceById, sessionById } from "../domain/model";
import { ART, orbColorForMood, type BifangMood } from "../assets";
import { BifangSprite } from "../components/BifangCompanion";
import { Action, Copy, PageHeader } from "../components/Primitives";

function moodOf(status: string): BifangMood {
  if (status === "awaiting_approval") return "awaiting";
  if (status === "running") return "running";
  if (status === "completed") return "done";
  if (status === "offline") return "sleeping";
  return "idle";
}

export function SessionInspector(p: { id: string }) {
  const instruction = signal("");
  const state = () => appState();
  const session = () => sessionById(state(), p.id);
  const device = () => deviceById(state(), session()?.deviceId);

  if (!session()) {
    return <View class="flex-1 bg-background"><PageHeader title="会话不存在" back={() => navigation.pop()}/></View>;
  }

  const current = session()!;
  const mood = moodOf(current.status);
  const orb = orbColorForMood(mood);
  const online = () => device()?.online ?? false;

  function delegate(text: string, requiresApproval: boolean) {
    if (!online() || !text.trim()) return;
    const now = Date.now();
    const taskId = "task-" + now;
    dispatch({
      type: "delegate_session_to_bifang",
      sessionId: current.id,
      instruction: text.trim(),
      taskId,
      runId: "run-" + now,
      approvalId: "approval-" + now,
      requiresApproval,
      now
    });
    hapticSuccess();
    instruction.set("");
    if (requiresApproval) {
      navigation.replace({ name: "task", id: taskId });
    } else {
      openChat("primary");
    }
  }

  const quickActions = current.status === "awaiting_approval"
    ? [
        { label: "让毕方打补丁并重跑校验", text: "应用深色对比度修复补丁并重跑截图回归测试", requiresApproval: true },
        { label: "先让毕方只读查看日志", text: "只读检查当前失败日志并把原因总结给我", requiresApproval: false }
      ]
    : current.status === "running"
      ? [
          { label: "让毕方盯着，跑完叫我", text: "帮我盯着这个构建会话，跑完后把结果整理发我", requiresApproval: false },
          { label: "让毕方提炼当前进度", text: "查看当前会话进展并总结成三行要点", requiresApproval: false }
        ]
      : [
          { label: "让毕方整理成一页手机简报", text: "把这个已完成会话的产出整理成一页手机可读简报", requiresApproval: false }
        ];

  return <View class="flex-1 bg-background" style={{ paddingBottom: keyboardFrame().height }}>
    <PageHeader title="会话态势" subtitle="只读感知 · 由毕方代为操作" back={() => navigation.pop()}/>
    <Scroll class="flex-1" keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentClass="gap-4 px-4 py-3 pb-8">
      {/* Studio desk card with Bifang */}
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
            <Copy size={12} muted>{current.updatedLabel} · 只读状态镜像</Copy>
          </View>
          <Copy bold size={20}>{current.title}</Copy>
          <Copy size={14} muted>{current.headline}</Copy>
        </View>
      </View>

      {/* Summarized recent steps (no raw terminal / file browser) */}
      <View class="rounded-3xl bg-secondary p-4 gap-2.5">
        <Copy size={12} bold muted>最近进展摘要</Copy>
        {current.recentSteps.map(step =>
          <View class="flex-row items-start gap-2.5">
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: "#2E8C86", marginTop: 8 }}/>
            <Copy size={13} class="flex-1">{step}</Copy>
          </View>)}
      </View>

      {/* If already linked to an active Task, let user jump right in */}
      {current.linkedTaskId ? <Action
        title="查看毕方正在跟进的代控任务 ›"
        primary
        onPress={() => navigation.push({ name: "task", id: current.linkedTaskId! })}
      /> : null}

      {/* AI-Delegated Quick Instructions */}
      <View class="gap-2.5">
        <Copy bold size={15}>吩咐毕方接手这个会话</Copy>
        <Copy size={12} muted>手机端不需要手动点终端或文件，告诉毕方你的意图，敏感操作会先向你请求一次性确认。</Copy>
        {quickActions.map(qa =>
          <Action
            title={qa.label}
            primary={qa.requiresApproval && !current.linkedTaskId}
            disabled={!online()}
            onPress={() => { hapticSelection(); delegate(qa.text, qa.requiresApproval); }}
          />)}
      </View>

      {/* Custom instruction to Bifang */}
      <View class="rounded-3xl border border-border bg-card p-3.5 gap-2.5">
        <Copy size={13} bold>或直接给毕方下达指令</Copy>
        <Input
          value={instruction()}
          onChange={({ value }) => instruction.set(value)}
          placeholder="例如：帮我看完报错顺便提个草稿 PR"
          class="min-h-11 rounded-2xl bg-secondary px-3.5 text-foreground"
        />
        <Action
          title="交给毕方去处理"
          primary
          disabled={!online() || !instruction().trim()}
          onPress={() => delegate(instruction(), true)}
        />
      </View>
    </Scroll>
  </View>;
}
