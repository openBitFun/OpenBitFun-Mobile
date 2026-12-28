import { Keyboard, platform, Scroll, View, windowSize } from "nsh";
import { Button, Sheet } from "nsh/base";
import { pendingApprovals } from "../domain/attention";
import type { WorldInteractTarget } from "../domain/world.ts";
import { navigation, openChat } from "../navigation";
import {
  activeConversationId,
  appState,
  authState,
  chatReady,
  currentHousePlate,
  hapticSelection,
  miniAppCatalog,
  modelConfig,
  unreadGuestbookCount,
  unreadMailboxCount,
  usesHost,
  worldSpace,
} from "../store";
import { ControlIcon, Copy } from "../ui";

export function WorldHubSheet(p: {
  open: boolean;
  clock: number;
  onClose: () => void;
  onOpenInteract: (target: Exclude<WorldInteractTarget, "bifang">) => void;
  onOpenCreator?: () => void;
  onSwitchSpace?: (space: "cabin" | "island") => void;
}) {
  const maxHeight = () => Math.round(windowSize().height * 0.72);
  const isIOS = platform.os === "ios";
  const tileClass = "flex-1 min-w-[46%] rounded-2xl border border-border/70 bg-card/80 px-3.5 py-3 gap-1 active:opacity-75";

  function pushRoute(route: Parameters<typeof navigation.push>[0]) {
    hapticSelection();
    Keyboard.dismiss();
    p.onClose();
    navigation.push(route);
  }

  const state = () => appState();
  const cfg = () => modelConfig();
  const auth = () => authState();
  const approvals = () => pendingApprovals(state(), Math.max(Date.now(), p.clock));
  const runningSessions = () =>
    state().remoteSessions.filter(s => s.status === "running" || s.status === "awaiting_approval");
  const activeTasks = () =>
    state().tasks.filter(t => t.archivedAt === undefined && (t.status === "running" || t.status === "queued" || t.status === "needs_input"));
  const hasLiveWork = () => approvals().length > 0 || runningSessions().length > 0 || activeTasks().length > 0;

  return <Sheet
    open={p.open}
    side="bottom"
    closeOnSwipe
    closeOnBackdropPress
    accessibilityLabel="小屋与系统菜单"
    onOpenChange={e => { if (!e.open) p.onClose(); }}
    popupClass={`rounded-t-[30px] border-t border-border/60 ${isIOS ? "bg-background/85" : "bg-background"}`}
    popupStyle={{ maxHeight: maxHeight(), backdropFilter: "blur(24px)" }}
    backdropClass="bg-foreground/20">
    {p.open ? <View class="pt-3 pb-[env(safe-area-inset-bottom)]">
      <View class="items-center pb-2">
        <View class="h-1 w-10 rounded-full bg-border"/>
      </View>
      <View class="flex-row items-center justify-between px-5 pb-3 border-b border-border/50">
        <View class="gap-0.5">
          <Copy bold size={18}>毕方世界 · 菜单</Copy>
          <Copy size={12} muted>
            {usesHost("primary")
              ? "已连接远端主机"
              : cfg().ready
                ? `当前智能：${cfg().activeLabel}`
                : "基础陪伴模式（可随时连接模型）"}
          </Copy>
        </View>
        <Button accessibilityLabel="关闭" onPress={p.onClose}
          class={`h-9 w-9 rounded-full items-center justify-center active:opacity-60 ${isIOS ? "" : "bg-secondary/80"}`}
          style={isIOS ? { glassEffect: "regular", overflow: "hidden" } : undefined}>
          <ControlIcon name="close" size={16} tone="muted"/>
        </Button>
      </View>

      <Scroll style={{ maxHeight: maxHeight() - 86 }} contentClass="px-5 py-4 pb-8 gap-5">
        {/* Section 1: Only shown when there are pending approvals or live tasks */}
        {hasLiveWork() ? (
          <View class="gap-2">
            <View class="flex-row items-center justify-between">
              <Copy size={13} bold muted>待处理与进行中</Copy>
              <Button
                testID="hub-new-task"
                onPress={() => pushRoute({ name: "new_task", conversationId: activeConversationId() })}
                class="min-h-8 rounded-full bg-secondary/80 px-3 flex-row items-center gap-1 active:opacity-75">
                <ControlIcon name="plus" size={13} tone="link"/>
                <Copy size={12} bold class="text-obf-link">新建委托</Copy>
              </Button>
            </View>

            {approvals().length > 0 ? <Button
              onPress={() => {
                hapticSelection();
                p.onClose();
                openChat(approvals()[0].conversationId);
              }}
              class="rounded-2xl border border-obf-warning-ink/30 bg-obf-warning px-3.5 py-2.5 flex-row items-center justify-between">
              <View class="flex-row items-center gap-2">
                <ControlIcon name="shield" size={16} tone="warning"/>
                <Copy size={13} bold class="text-obf-warning-ink">
                  {`有 ${approvals().length} 项操作正在等待确认`}
                </Copy>
              </View>
              <Copy size={12} bold class="text-obf-warning-ink">去处理 ›</Copy>
            </Button> : null}

            {runningSessions().map(sess => <Button
              onPress={() => pushRoute({ name: "session", id: sess.id })}
              class="rounded-2xl border border-border/70 bg-card/80 px-3.5 py-2.5 flex-row items-center justify-between gap-2 active:opacity-75">
              <View class="flex-row items-center gap-2 min-w-0 flex-1">
                <ControlIcon name="laptop" size={16} tone="link"/>
                <View class="min-w-0 flex-1">
                  <Copy size={13} bold lines={1}>{sess.title}</Copy>
                  <Copy size={11} muted lines={1}>{sess.headline || sess.workspaceName}</Copy>
                </View>
              </View>
              <ControlIcon name="chevron" size={15} tone="muted"/>
            </Button>)}

            {activeTasks().map(task => <Button
              onPress={() => pushRoute({ name: "task", id: task.id })}
              class="rounded-2xl border border-border/70 bg-card/80 px-3.5 py-2.5 flex-row items-center justify-between gap-2 active:opacity-75">
              <View class="flex-row items-center gap-2 min-w-0 flex-1">
                <ControlIcon name="now" size={15} tone="link"/>
                <Copy size={13} bold lines={1} class="flex-1">{task.title}</Copy>
              </View>
              <ControlIcon name="chevron" size={15} tone="muted"/>
            </Button>)}
          </View>
        ) : null}

        {/* Section 2: Cabin & Space */}
        <View class="gap-2.5">
          <Copy size={13} bold muted>小屋与空间</Copy>
          <View class="flex-row flex-wrap gap-2">
            <Button
              testID="hub-space-switch"
              onPress={() => {
                hapticSelection();
                p.onClose();
                p.onSwitchSpace?.(worldSpace() === "cabin" ? "island" : "cabin");
              }}
              class={tileClass}>
              <View class="flex-row items-center justify-between">
                <ControlIcon name="home" size={16} tone="link"/>
                <Copy size={11} muted>{currentHousePlate().number}</Copy>
              </View>
              <Copy size={14} bold>{worldSpace() === "cabin" ? "出门去公共小岛" : "回到我的小屋"}</Copy>
              <Copy size={11} muted lines={1}>{worldSpace() === "cabin" ? "和伙伴溜达 · 串门" : "切面海景小屋"}</Copy>
            </Button>
            <Button
              testID="hub-open-creator"
              onPress={() => {
                hapticSelection();
                p.onClose();
                p.onOpenCreator?.();
              }}
              class={tileClass}>
              <View class="flex-row items-center justify-between">
                <ControlIcon name="palette" size={16} tone="link"/>
                <ControlIcon name="chevron" size={13} tone="muted"/>
              </View>
              <Copy size={14} bold>3D 换装间</Copy>
              <Copy size={11} muted lines={1}>发型、五官与穿搭</Copy>
            </Button>
            <Button
              testID="hub-mailbox"
              onPress={() => {
                hapticSelection();
                p.onClose();
                p.onOpenInteract("mailbox");
              }}
              class={tileClass}>
              <View class="flex-row items-center justify-between">
                <ControlIcon name="mail" size={16} tone={unreadMailboxCount() > 0 ? "warning" : "link"}/>
                <Copy size={11} muted>{unreadMailboxCount() > 0 ? `${unreadMailboxCount()} 未读` : "空"}</Copy>
              </View>
              <Copy size={14} bold>门廊信箱</Copy>
              <Copy size={11} muted lines={1}>纸条与助理转告</Copy>
            </Button>
            <Button
              testID="hub-guestbook"
              onPress={() => {
                hapticSelection();
                p.onClose();
                p.onOpenInteract("guestbook");
              }}
              class={tileClass}>
              <View class="flex-row items-center justify-between">
                <ControlIcon name="doc" size={16} tone={unreadGuestbookCount() > 0 ? "warning" : "link"}/>
                <Copy size={11} muted>{unreadGuestbookCount() > 0 ? `${unreadGuestbookCount()} 新留言` : "已阅"}</Copy>
              </View>
              <Copy size={14} bold>串门留言本</Copy>
              <Copy size={11} muted lines={1}>印章便签与回复</Copy>
            </Button>
            <Button
              onPress={() => {
                hapticSelection();
                p.onClose();
                p.onOpenInteract("window");
              }}
              class={tileClass}>
              <View class="flex-row items-center justify-between">
                <ControlIcon name="sun" size={16} tone="default"/>
                <ControlIcon name="chevron" size={13} tone="muted"/>
              </View>
              <Copy size={14} bold>窗外天色</Copy>
              <Copy size={11} muted lines={1}>切换昼夜晨昏光影</Copy>
            </Button>
          </View>
        </View>

        {/* Section 3: Capabilities & System Settings */}
        <View class="gap-2.5">
          <Copy size={13} bold muted>能力与系统设置</Copy>
          <View class="flex-row flex-wrap gap-2">
            <Button testID="hub-miniapps" onPress={() => pushRoute({ name: "miniapp_list" })} class={tileClass}>
              <View class="flex-row items-center justify-between">
                <ControlIcon name="apps" size={16} tone="link"/>
                <Copy size={11} muted>{miniAppCatalog().length} 个</Copy>
              </View>
              <Copy size={14} bold>小应用中心</Copy>
              <Copy size={11} muted lines={1}>内置与生成式小应用</Copy>
            </Button>
            <Button testID="hub-plugins" onPress={() => pushRoute({ name: "settings_plugins" })} class={tileClass}>
              <View class="flex-row items-center justify-between">
                <ControlIcon name="server" size={16} tone="link"/>
                <ControlIcon name="chevron" size={13} tone="muted"/>
              </View>
              <Copy size={14} bold>连接器与自动化</Copy>
              <Copy size={11} muted lines={1}>GitHub · Gmail · 活动</Copy>
            </Button>
            <Button onPress={() => pushRoute({ name: "settings_memory" })} class={tileClass}>
              <View class="flex-row items-center justify-between">
                <ControlIcon name="memory" size={16} tone="link"/>
                <Copy size={11} muted>{state().memories.length} 条</Copy>
              </View>
              <Copy size={14} bold>长期记忆</Copy>
              <Copy size={11} muted lines={1}>偏好、备忘与上下文</Copy>
            </Button>
            <Button onPress={() => pushRoute({ name: "settings_model" })} class={tileClass}>
              <View class="flex-row items-center justify-between">
                <ControlIcon name="cpu" size={16} tone={chatReady("primary") ? "link" : "warning"}/>
                <Copy size={11} class={chatReady("primary") ? "text-obf-link" : "text-obf-warning-ink"}>
                  {usesHost("primary") ? "远端" : cfg().ready ? "已连接" : "待配置"}
                </Copy>
              </View>
              <Copy size={14} bold>模型与智能</Copy>
              <Copy size={11} muted lines={1}>{cfg().ready ? cfg().activeLabel : usesHost("primary") ? "使用远端主机模型" : "连接 AI 模型"}</Copy>
            </Button>
            <Button onPress={() => pushRoute({ name: "settings_account" })} class={tileClass}>
              <View class="flex-row items-center justify-between">
                <ControlIcon name="laptop" size={16} tone={auth().signedIn ? "link" : "muted"}/>
                <Copy size={11} muted>{auth().signedIn ? "已登录" : "未登录"}</Copy>
              </View>
              <Copy size={14} bold>账号与电脑</Copy>
              <Copy size={11} muted lines={1}>远程桌面与设备联动</Copy>
            </Button>
            <Button onPress={() => pushRoute({ name: "settings_notifications" })} class={tileClass}>
              <View class="flex-row items-center justify-between">
                <ControlIcon name="bell" size={16} tone="default"/>
                <ControlIcon name="chevron" size={13} tone="muted"/>
              </View>
              <Copy size={14} bold>通知与数据</Copy>
              <Copy size={11} muted lines={1}>提醒权限与本机记录</Copy>
            </Button>
          </View>
        </View>
      </Scroll>
    </View> : null}
  </Sheet>;
}
