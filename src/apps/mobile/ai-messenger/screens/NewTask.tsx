import { keyboardFrame, Scroll, signal, View } from "nsh";
import { appState, dispatch, hapticSelection, hapticSuccess } from "../store";
import { navigation } from "../navigation";
import { Action, Copy, FormField, PageHeader } from "../ui";
import type { ExecutionTarget } from "../domain/types";

export function NewTask(p: { conversationId: string }) {
  const title = signal("");
  const objective = signal("");
  const target = signal<ExecutionTarget>("mobile");
  const selectedDeviceId = signal("");
  const state = () => appState();
  const primaryDevice = () => state().devices.find(d => d.id === selectedDeviceId()) ?? state().devices[0];
  const canCreate = () => !!title().trim() && !!objective().trim() &&
    (target() !== "connected" || !!primaryDevice()?.online);

  function create() {
    if (!canCreate()) return;
    const now = Date.now();
    const id = "task-" + now;
    const device = primaryDevice();
    dispatch({
      type: "delegate_task", id, runId: "run-" + id, approvalId: "approval-" + id,
      conversationId: p.conversationId, title: title(), objective: objective(),
      target: target(), deviceId: target() === "connected" ? device?.id : undefined, now,
      approval: target() === "connected" ? {
        resource: `${device?.name ?? "已连接电脑"} / OpenBitFun 会话`,
        operation: "execute",
        purpose: objective(),
        expiresAt: now + 30 * 60 * 1000
      } : undefined
    });
    hapticSuccess();
    navigation.replace({ name: "task", id });
  }

  return <View class="flex-1 bg-background" style={{ paddingBottom: keyboardFrame().height }}>
    <PageHeader title="新建任务" subtitle="明确目标交给毕方推进" back={() => navigation.pop()}/>
    <Scroll class="flex-1" keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentClass="gap-4 px-4 py-4 pb-8">
      <FormField testID="task-title" label="任务名称" value={title()} onChange={value => title.set(value)} placeholder="例如：整理本周产品讨论"/>
      <FormField testID="task-objective" label="希望毕方完成什么？" value={objective()} onChange={value => objective.set(value)} placeholder="描述预期结果和交付形式"/>
      <View class="gap-2"><Copy bold>执行位置</Copy>
        <View role="radio" focusable accessibilityState={{ checked: target() === "mobile" }} onPress={() => { hapticSelection(); target.set("mobile"); }}
          class={`rounded-2xl p-3.5 gap-1 ${target() === "mobile" ? "bg-accent border border-primary" : "bg-secondary"}`}>
          <Copy bold size={14} class={target() === "mobile" ? "text-accent-foreground" : ""}>此手机 · 前台独立处理</Copy>
          <Copy muted size={12}>适合整理讨论、提炼简报和轻量任务</Copy>
        </View>
        {state().devices.map(dev => {
          const picked = target() === "connected" && primaryDevice()?.id === dev.id;
          return <View role="radio" focusable disabled={!dev.online} accessibilityState={{ checked: picked }}
            onPress={() => { hapticSelection(); selectedDeviceId.set(dev.id); target.set("connected"); }}
            class={`rounded-2xl p-3.5 gap-1 disabled:opacity-40 ${picked ? "bg-accent border border-primary" : "bg-secondary"}`}>
            <Copy bold size={14} class={picked ? "text-accent-foreground" : ""}>{dev.name} · 毕方代控</Copy>
            <Copy muted size={12}>{dev.online ? "由毕方代为操控该设备上的 OpenBitFun；执行前请求确认" : "设备当前离线"}</Copy>
          </View>;
        })}
      </View>
      {target() === "connected" ? <View class="rounded-2xl bg-obf-warning p-3.5 gap-1">
        <Copy bold class="text-obf-warning-ink">启动前需要你的确认</Copy>
        <Copy size={12} class="text-obf-warning-ink">毕方将在 {primaryDevice()?.name} 上执行操作前向你请求一次精确授权。</Copy>
      </View> : null}
      <Action testID="task-create" variant="primary" title="交给毕方" disabled={!canCreate()} onPress={create}/>
    </Scroll>
  </View>;
}
