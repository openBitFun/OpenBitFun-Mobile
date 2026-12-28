import { Keyboard, platform, Scroll, signal, View, windowSize } from "nsh";
import { Button, Input, Sheet } from "nsh/base";
import { pendingApprovals } from "../domain/attention";
import type { WorldInteractTarget } from "../domain/world.ts";
import { navigation, openChat } from "../navigation";
import {
  activeConversationId,
  activeTurnFor,
  appState,
  authState,
  chatDrafts,
  chatReady,
  communitySnapshot,
  communityStatus,
  dispatch,
  hapticSelection,
  miniAppCatalog,
  modelConfig,
  usesHost,
} from "../store";
import { ControlIcon, Copy } from "../ui";

export function WorldHubSheet(p: {
  open: boolean;
  clock: number;
  onClose: () => void;
  onOpenInteract: (target: Exclude<WorldInteractTarget, "bifang">) => void;
  onOpenCommunity: () => void;
}) {
  const newTopicOpen = signal(false);
  const newTopicTitle = signal("");

  const maxHeight = () => Math.round(windowSize().height * 0.78);
  const isIOS = platform.os === "ios";
  const tileClass = "flex-1 min-w-[46%] rounded-2xl border border-border/70 bg-card/80 px-3.5 py-3 gap-1 active:opacity-75";

  function selectThread(id: string) {
    hapticSelection();
    p.onClose();
    openChat(id);
  }

  function submitNewTopic() {
    const title = newTopicTitle().trim();
    if (!title) return;
    const id = "topic-" + Date.now();
    dispatch({ type: "create_topic", id, title, now: Date.now() });
    hapticSelection();
    newTopicTitle.set("");
    newTopicOpen.set(false);
    selectThread(id);
  }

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
  const recentArtifacts = () =>
    [...state().artifacts].sort((a, b) => b.createdAt - a.createdAt).slice(0, 3);

  return <Sheet
    open={p.open}
    side="bottom"
    closeOnSwipe
    closeOnBackdropPress
    accessibilityLabel="世界导航与功能总览"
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
          <Copy bold size={18}>毕方世界 · 总览</Copy>
          <Copy size={12} muted>
            {usesHost("primary")
              ? "已连接远端主机 · 毕方远端对话"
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
        {/* Section 0: OpenBitFun Community live bridge */}
        <Button
          testID="hub-community-entry"
          onPress={() => {
            hapticSelection();
            p.onClose();
            p.onOpenCommunity();
          }}
          class="rounded-2xl border border-border/70 bg-accent/60 px-4 py-3 flex-row items-center justify-between gap-2.5 active:opacity-75">
          <View class="flex-row items-center gap-2.5 min-w-0 flex-1">
            <View class={`h-2.5 w-2.5 rounded-full ${communityStatus().connected ? "bg-obf-success" : "bg-obf-brand-dot"}`}/>
            <View class="gap-0.5 min-w-0 flex-1">
              <Copy size={14} bold lines={1}>OpenBitFun 社区</Copy>
              <Copy size={11} muted lines={1}>
                {communitySnapshot()
                  ? `已连 · ${communitySnapshot()!.users.filter(u => u.online && !u.removed).length} 人在线 · ${communitySnapshot()!.repo}`
                  : "连接 community.openbitfun.com 同步伙伴、议题与路线图"}
              </Copy>
            </View>
          </View>
          <ControlIcon name="chevron" size={16} tone="link"/>
        </Button>

        {/* Section 1: Conversations & Topics */}
        <View class="gap-2.5">
          <View class="flex-row items-center justify-between">
            <Copy size={13} bold muted>对话与话题</Copy>
            <Button
              testID="hub-toggle-new-topic"
              onPress={() => {
                hapticSelection();
                newTopicOpen.set(!newTopicOpen());
              }}
              class="min-h-8 rounded-full bg-secondary/80 px-3 flex-row items-center gap-1 active:opacity-75">
              <ControlIcon name={newTopicOpen() ? "close" : "plus"} size={13} tone="link"/>
              <Copy size={12} bold class="text-obf-link">{newTopicOpen() ? "取消" : "新建话题"}</Copy>
            </Button>
          </View>

          {newTopicOpen() ? <View class="rounded-2xl border border-border bg-card/85 p-3 gap-2">
            <Input
              value={newTopicTitle()}
              placeholder="输入新话题名称，如：旅行规划、代码重构"
              onChange={({ value }) => newTopicTitle.set(value)}
              onSubmit={submitNewTopic}
              class="min-h-10 text-foreground px-2"
            />
            <View class="flex-row justify-end">
              <Button
                disabled={!newTopicTitle().trim()}
                onPress={submitNewTopic}
                class="min-h-9 rounded-full bg-primary px-4 items-center justify-center disabled:opacity-40">
                <Copy size={12} bold class="text-primary-foreground">创建并打开</Copy>
              </Button>
            </View>
          </View> : null}

          <View class="gap-1.5">
            {state().conversations.map(conv => {
              const selected = activeConversationId() === conv.id;
              const running = conv.kind !== "direct" && !!activeTurnFor(conv.id);
              const hasDraft = !!chatDrafts()[conv.id]?.trim();
              const label = conv.kind === "primary" ? "主对话 · 与毕方日常交流" : conv.title;
              return <Button
                testID={"hub-thread-" + conv.id}
                onPress={() => selectThread(conv.id)}
                class={`min-h-12 rounded-2xl border px-3.5 py-2.5 flex-row items-center justify-between gap-2.5 active:opacity-75 ${
                  selected ? "border-primary bg-accent/60" : "border-border/70 bg-card/80"
                }`}>
                <View class="flex-row items-center gap-2.5 min-w-0 flex-1">
                  <ControlIcon
                    name={conv.kind === "primary" ? "chat" : conv.kind === "topic" ? "topic" : "person"}
                    size={16}
                    tone={selected ? "link" : "muted"}
                  />
                  <Copy size={14} bold={selected || !!conv.unreadCount} lines={1} class="flex-1">
                    {label}
                  </Copy>
                </View>
                <View class="flex-row items-center gap-1.5">
                  {running ? <View class="h-2 w-2 rounded-full bg-obf-brand-dot"/> : null}
                  {hasDraft ? <Copy size={11} bold class="text-obf-link">草稿</Copy> : null}
                  {conv.unreadCount ? <View class="min-w-5 h-5 px-1.5 rounded-full bg-primary items-center justify-center">
                    <Copy size={11} bold class="text-primary-foreground">
                      {conv.unreadCount > 99 ? "99+" : conv.unreadCount}
                    </Copy>
                  </View> : <ControlIcon name="chevron" size={14} tone="muted"/>}
                </View>
              </Button>;
            })}
          </View>
        </View>

        {/* Section 2: Live Status & Deliverables */}
        <View class="gap-2.5">
          <View class="flex-row items-center justify-between">
            <Copy size={13} bold muted>此刻 · 任务与交付</Copy>
            <Button
              testID="hub-new-task"
              onPress={() => pushRoute({ name: "new_task", conversationId: activeConversationId() })}
              class="min-h-8 rounded-full bg-secondary/80 px-3 flex-row items-center gap-1 active:opacity-75">
              <ControlIcon name="plus" size={13} tone="link"/>
              <Copy size={12} bold class="text-obf-link">新建委托</Copy>
            </Button>
          </View>

          {approvals().length > 0 ? <Button
            onPress={() => selectThread(approvals()[0].conversationId)}
            class="rounded-2xl border border-obf-warning-ink/30 bg-obf-warning px-3.5 py-2.5 flex-row items-center justify-between">
            <View class="flex-row items-center gap-2">
              <ControlIcon name="shield" size={16} tone="warning"/>
              <Copy size={13} bold class="text-obf-warning-ink">
                有 {approvals().length} 项操作正在等待你的确认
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

          {recentArtifacts().map(art => <Button
            onPress={() => pushRoute({ name: "artifact", id: art.id })}
            class="rounded-2xl border border-border/70 bg-card/80 px-3.5 py-2.5 flex-row items-center justify-between gap-2 active:opacity-75">
            <View class="flex-row items-center gap-2 min-w-0 flex-1">
              <ControlIcon name="doc" size={15} tone="muted"/>
              <Copy size={13} bold lines={1} class="flex-1">{art.title}</Copy>
            </View>
            <ControlIcon name="chevron" size={15} tone="muted"/>
          </Button>)}

          {approvals().length === 0 && runningSessions().length === 0 && activeTasks().length === 0 && recentArtifacts().length === 0 ? (
            <View class="rounded-2xl border border-border/50 bg-card/60 px-4 py-3">
              <Copy size={12} muted>此刻没有等待处理的审批或进行中任务。</Copy>
            </View>
          ) : null}
        </View>

        {/* Section 3: Space & System Grid */}
        <View class="gap-2.5">
          <Copy size={13} bold muted>空间与能力</Copy>
          <View class="flex-row flex-wrap gap-2">
            <Button
              testID="hub-meeting"
              onPress={() => {
                hapticSelection();
                p.onClose();
                p.onOpenInteract("meeting");
              }}
              class={tileClass}>
              <View class="flex-row items-center justify-between">
                <ControlIcon name="chat" size={16} tone="link"/>
                <ControlIcon name="chevron" size={13} tone="muted"/>
              </View>
              <Copy size={14} bold>圆桌会议室</Copy>
              <Copy size={11} muted lines={1}>社区大厅 · 话题串</Copy>
            </Button>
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

            <Button onPress={() => {
              hapticSelection();
              p.onClose();
              p.onOpenInteract("mirror");
            }} class={tileClass}>
              <View class="flex-row items-center justify-between">
                <ControlIcon name="palette" size={16} tone="default"/>
                <ControlIcon name="chevron" size={13} tone="muted"/>
              </View>
              <Copy size={14} bold>装扮与风格</Copy>
              <Copy size={11} muted lines={1}>毕方配色与小岛风格</Copy>
            </Button>

            <Button onPress={() => {
              hapticSelection();
              p.onClose();
              p.onOpenInteract("window");
            }} class={tileClass}>
              <View class="flex-row items-center justify-between">
                <ControlIcon name="sun" size={16} tone="default"/>
                <ControlIcon name="chevron" size={13} tone="muted"/>
              </View>
              <Copy size={14} bold>窗外天色</Copy>
              <Copy size={11} muted lines={1}>切换昼夜晨昏光影</Copy>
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
