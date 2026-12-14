import { recoveryTitle } from "../domain/recovery";
import { MemoryRow } from "../components/MemoryRow";
import { DeliveryPreview } from "../components/DeliveryPreview";
import { DeviceSessions } from "../components/DeviceSessions";
import { LocalReminders } from "../components/LocalReminders";
import { computed, Scroll, signal, View } from "nsh";
import { isAvailable } from "nsh/mobile";
import { authState, recoveryItems, removeChatReadingPosition, computerPresence, deviceListStatus, hapticSelection, refreshAccountDevices } from "../store";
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

type NowSegment = "动态" | "设备" | "交付";
const NOW_SEGMENTS: readonly NowSegment[] = ["动态", "设备", "交付"];

export function NowTab(p: { state: State; approvals: ReturnType<typeof pendingApprovals> }) {
  const segment = signal<NowSegment>("动态");
  const refreshing = signal(false);

  const activeTasks = () => p.state.tasks
    .filter(task => task.archivedAt === undefined && !["completed", "cancelled"].includes(task.status))
    .slice()
    .sort((a, b) => TASK_PRIORITY[a.status] - TASK_PRIORITY[b.status] || b.updatedAt - a.updatedAt);
  const interrupted = computed(() => recoveryItems().filter(item =>
    p.state.conversations.some(c => c.id === item.conversationId && c.kind !== "direct")));
  const memos = () => p.state.memories.filter(item => item.scope === "备忘");
  const artifacts = computed(() => p.state.artifacts.slice().sort((a, b) => b.createdAt - a.createdAt));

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
    <View class="mt-1">
      <SegmentedControl appearance="underline" options={NOW_SEGMENTS} value={segment()} onChange={next => { hapticSelection(); segment.set(next); }}/>
    </View>

    <Scroll testID="now-body" class="flex-1" contentClass={isAvailable ? "pb-24" : "pb-10"}>
      {segment() === "动态" ? <View>
        {p.approvals.length ? <View class="px-4 py-3 gap-3">
          {p.approvals.map(message =>
            <ApprovalCard request={message.liveApproval} clock={Date.now()}
              source={conversationById(p.state, message.conversationId)?.title ?? "毕方"}
              onSource={() => openChat(message.conversationId)}/>
          )}
        </View> : null}
        {interrupted().map(item =>
          <View role="button" focusable testID={"now-recover-" + item.turnId}
            class="px-5 py-4 border-b border-border flex-row items-center gap-2 active:bg-secondary"
            onPress={() => {
              removeChatReadingPosition(item.conversationId);
              openChat(item.conversationId);
            }}>
            <View class="min-w-0 flex-1 gap-1">
              <Copy bold size={16}>{recoveryTitle(item)}</Copy>
              <Copy size={14} muted lines={2}>回到「{conversationById(p.state, item.conversationId)?.title}」查看</Copy>
            </View>
            <Copy size={18} muted>›</Copy>
          </View>)}
        {artifacts().length ? <View class="pt-5">
          <View class="px-5"><Copy size={18} bold>最近交付</Copy></View>
          {artifacts().slice(0, 2).map(item => <DeliveryPreview state={p.state} item={item}/>)}
        </View> : null}
        {activeTasks().length ? <View class="pt-5 gap-1">
          <View class="px-5"><Copy size={15} bold muted>草稿与记录</Copy></View>
          {activeTasks().map(task =>
            <TaskCard compact state={p.state} task={task} onPress={() => navigation.push({ name: "task", id: task.id })}/>
          )}
        </View> : null}

        {!interrupted().length && !artifacts().length && !memos().length && !activeTasks().length && !p.approvals.length ? <View class="px-6 py-20 items-center gap-1.5">
          <Copy bold size={16}>暂时没有待处理的事</Copy>
          <Copy size={13} muted class="text-center">有操作需要你确认时，我会在这里等你。</Copy>
        </View> : memos().length ? <View class="pt-4">
          <View class="px-5 pb-2 flex-row items-center justify-between">
            <Copy size={13} bold muted>我的备忘</Copy>
            <Copy size={12} muted>{memos().length} 条</Copy>
          </View>
          {memos().map(note => <MemoryRow item={note} inNow/>)}
        </View> : null}
      </View> : null}

      {segment() === "设备" ? <View>
        {authState().signedIn ? <View class="px-5 flex-row items-center justify-between">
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
              <View class="px-5 py-3.5 flex-row items-center justify-between gap-2">
                <View class="min-w-0 flex-1 gap-0.5">
                  <Copy bold size={17}>{dev.name}</Copy>
                  <Copy size={13} muted>{dev.platform}{deviceListStatus() === "ready" && dev.summary ? " · " + dev.summary : ""}</Copy>
                </View>
                <View class={`rounded-full px-2.5 py-1 ${computerPresence(dev) === "在线" ? "bg-accent" : "bg-secondary"}`}>
                  <Copy size={13} bold class={computerPresence(dev) === "在线" ? "text-accent-foreground" : "text-muted-foreground"}>
                    {computerPresence(dev)}
                  </Copy>
                </View>
              </View>
              {computerPresence(dev) === "在线" && dev.awarenessEnabled !== false ? <DeviceSessions deviceId={dev.id} allowQuote/> : null}
            </View>;
          })}
        </View>}
      </View> : null}

      {segment() === "交付" ? <View>
        {!artifacts().length ? <View class="px-6 py-16 items-center gap-1.5 border-b border-border">
          <Copy bold size={16}>还没有交付结果</Copy>
          <Copy size={13} muted class="text-center">我整理好的简报和清单会保存在这里。</Copy>
        </View> : <View>
          {artifacts().map(item => <DeliveryPreview state={p.state} item={item}/>)}
        </View>}

        <LocalReminders/>
      </View> : null}
    </Scroll>
  </View>;
}
