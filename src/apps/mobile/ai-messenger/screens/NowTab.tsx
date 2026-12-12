import { DeviceSessions } from "../components/DeviceSessions";
import { LocalReminders } from "../components/LocalReminders";
import { Scroll, signal, View } from "nsh";
import { isAvailable } from "nsh/mobile";
import { authState, deviceListStatus, dispatch, hapticSelection, refreshAccountDevices } from "../store";
import { ApprovalCard } from "../components/ApprovalCard";
import type { pendingApprovals } from "../domain/attention";
import { navigation, openChat } from "../navigation";
import { conversationById } from "../domain/model";
import { Copy, SegmentedControl } from "../ui";
import { TaskCard } from "../components/TaskCard";
import type { State, TaskStatus } from "../domain/types";

const TASK_PRIORITY: Record<TaskStatus, number> = {
  needs_input: 0, waiting_resource: 1, failed: 2, running: 3, queued: 4, paused: 5,
  draft: 6, completed: 7, cancelled: 8
};

type NowSegment = "待处理" | "设备" | "交付";
const NOW_SEGMENTS: readonly NowSegment[] = ["待处理", "设备", "交付"];

export function NowTab(p: { state: State; approvals: ReturnType<typeof pendingApprovals> }) {
  const segment = signal<NowSegment>("待处理");
  const refreshing = signal(false);

  const activeTasks = () => p.state.tasks
    .filter(task => task.archivedAt === undefined && !["completed", "cancelled"].includes(task.status))
    .slice()
    .sort((a, b) => TASK_PRIORITY[a.status] - TASK_PRIORITY[b.status] || b.updatedAt - a.updatedAt);
  const memos = () => p.state.memories.filter(item => item.scope === "备忘");
  const artifacts = () => p.state.artifacts.slice().sort((a, b) => b.createdAt - a.createdAt);

  async function refreshDevices() {
    if (refreshing()) return;
    refreshing.set(true);
    try {
      await refreshAccountDevices();
    } catch {
      // The shared status presents the retry action in this tab.
    } finally {
      refreshing.set(false);
    }
  }

  return <View class="flex-1 bg-background">
    <View class="mx-4 mt-3 mb-2">
      <SegmentedControl options={NOW_SEGMENTS} value={segment()} onChange={next => { hapticSelection(); segment.set(next); }}/>
    </View>

    <Scroll class="flex-1" contentClass={isAvailable ? "pb-24" : "pb-10"}>
      {segment() === "待处理" ? <View>
        {p.approvals.length ? <View class="px-4 py-3 gap-3">
          {p.approvals.map(message =>
            <ApprovalCard request={message.liveApproval} clock={Date.now()}
              source={conversationById(p.state, message.conversationId)?.title ?? "毕方"}
              onSource={() => openChat(message.conversationId)}/>
          )}
        </View> : null}
        {activeTasks().length ? <View class="p-4 gap-3 border-b border-border">
          <Copy size={13} bold muted>任务草稿与记录</Copy>
          {activeTasks().map(task =>
            <TaskCard state={p.state} task={task} onPress={() => navigation.push({ name: "task", id: task.id })}/>
          )}
        </View> : null}

        {!memos().length && !activeTasks().length && !p.approvals.length ? <View class="px-6 py-20 items-center gap-1.5">
          <Copy bold size={16}>暂时没有待处理的事</Copy>
          <Copy size={13} muted class="text-center">有操作需要你确认时，我会在这里等你。</Copy>
        </View> : memos().length ? <View class="pt-4">
          <View class="px-4 pb-2 flex-row items-center justify-between">
            <Copy size={13} bold muted>我的备忘</Copy>
            <Copy size={12} muted>{memos().length} 条</Copy>
          </View>
          {memos().map(note =>
            <View class="px-4 py-3.5 border-t border-border flex-row items-start justify-between gap-3">
              <View class="min-w-0 flex-1 gap-0.5">
                <Copy size={14}>{note.text}</Copy>
                <Copy size={12} muted>{note.source}</Copy>
              </View>
              <View role="button" focusable onPress={() => dispatch({ type: "forget_memory", memoryId: note.id })}
                class="min-h-9 justify-center px-2">
                <Copy size={12} class="text-obf-link">删除</Copy>
              </View>
            </View>)}
        </View> : null}
      </View> : null}

      {segment() === "设备" ? <View>
        {authState().signedIn ? <View class="px-4 flex-row items-center justify-between">
          <Copy size={14} bold>关联电脑</Copy>
          <View role="button" focusable disabled={refreshing()} onPress={() => void refreshDevices()}
            class="min-w-11 min-h-11 items-center justify-center active:opacity-60">
            <Copy size={14} bold class="text-obf-link">{refreshing() ? "刷新中…" : "刷新"}</Copy>
          </View>
        </View> : null}
        {authState().signedIn && p.state.devices.length > 0 && deviceListStatus() === "failed"
          ? <View class="px-4 py-2"><Copy size={13} muted>刷新失败，以下是上次同步的电脑。</Copy></View> : null}
        {(!authState().signedIn || authState().requiresDeviceAuthorization) ? <View class="px-6 py-20 items-center gap-3">
          <Copy bold size={16}>{authState().requiresDeviceAuthorization ? "重新授权以查看电脑" : "连接你的电脑"}</Copy>
          <Copy size={13} muted class="text-center">在电脑上登录同一账号，就能在这里查看工作进展。</Copy>
          <View role="button" focusable onPress={() => navigation.push({ name: "settings_account" })}
            class="h-11 items-center justify-center rounded-[14px] bg-primary px-6 mt-1 active:opacity-85">
            <Copy size={14} bold class="text-primary-foreground">{authState().requiresDeviceAuthorization ? "前往账号与电脑" : "登录账号"}</Copy>
          </View>
        </View> : !p.state.devices.length ? <View class="px-6 py-20 items-center gap-1.5">
          <Copy bold size={16}>{deviceListStatus() === "failed" ? "暂时无法读取电脑列表" : deviceListStatus() === "loading" ? "正在查找电脑…" : "还没有关联的电脑"}</Copy>
          {deviceListStatus() !== "loading" ? <Copy size={13} muted class="text-center">{deviceListStatus() === "failed" ? "请点右上角刷新，再试一次。" : "在桌面端或 CLI 登录同一账号后，点刷新查看。"}</Copy> : null}
        </View> : <View>
          {p.state.devices.map(dev => {
            return <View class="border-b border-border">
              <View class="px-4 py-3.5 flex-row items-center justify-between gap-2">
                <View class="min-w-0 flex-1 gap-0.5">
                  <Copy bold size={15}>{dev.name}</Copy>
                  <Copy size={12} muted>{dev.platform} · {dev.summary}</Copy>
                </View>
                <View class={`rounded-full px-2.5 py-1 ${dev.online ? "bg-accent" : "bg-secondary"}`}>
                  <Copy size={11} bold class={dev.online ? "text-accent-foreground" : "text-muted-foreground"}>
                    {dev.presenceUnknown ? "状态待确认" : dev.online ? "● 在线" : "○ 离线"}
                  </Copy>
                </View>
              </View>
              {dev.online && dev.awarenessEnabled !== false ? <DeviceSessions deviceId={dev.id}/> : null}
            </View>;
          })}
        </View>}
      </View> : null}

      {segment() === "交付" ? <View>
        {!artifacts().length && !p.state.spaces.length ? <View class="px-6 py-16 items-center gap-1.5 border-b border-border">
          <Copy bold size={16}>还没有交付结果</Copy>
          <Copy size={13} muted class="text-center">任务完成后整理的简报与清单会保存在这里。</Copy>
        </View> : <View>
          {artifacts().map(artifact =>
            <View role="button" focusable onPress={() => navigation.push({ name: "artifact", id: artifact.id })}
              class="px-4 py-3.5 border-b border-border flex-row items-center justify-between gap-3 active:bg-secondary">
              <View class="min-w-0 flex-1 gap-0.5">
                <Copy size={11} bold class="text-obf-link">交付物 · 修订版 {artifact.revision}</Copy>
                <Copy bold size={15}>{artifact.title}</Copy>
                <Copy size={12} muted>来自「{conversationById(p.state, artifact.conversationId)?.title ?? "毕方"}」</Copy>
              </View>
              <Copy size={15} muted>›</Copy>
            </View>)}
        </View>}

        <LocalReminders/>
      </View> : null}
    </Scroll>
  </View>;
}
