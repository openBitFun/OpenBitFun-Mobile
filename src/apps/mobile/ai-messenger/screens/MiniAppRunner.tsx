import { Clipboard, effect, Keyboard, keyboardFrame, platform, safeArea, signal, View } from "nsh";
import { Button, Input, NavPage } from "nsh/base";
import { NativeWaterTracker } from "../components/NativeWaterTracker";
import { NativeUiApp } from "../components/NativeUiApp";
import { MiniAppWebHost, type MiniAppCalendarRequest } from "../components/MiniAppWebHost";
import {
  formatCalendarActionSummary,
  getBuiltinMiniApp,
  miniAppDeepLinkUrl,
  parseCalendarTimestamp,
} from "../domain/miniapp";
import { conversationById } from "../domain/model";
import { navigation, openChat, openMessage } from "../navigation";
import {
  createCalendarEventNative,
  deleteCalendarEventNative,
  getMiniAppCapabilities,
  saveMiniAppCalendarReceiptNative,
  updateCalendarEventNative,
} from "../runtime/bridge";
import {
  appState,
  deleteMiniApp,
  hapticSelection,
  hapticSuccess,
  markMiniAppOpened,
  miniAppCatalog,
  miniAppEditingIds,
  miniAppEditNotice,
  miniAppRecords,
  miniAppReloadSerials,
  requestMiniAppEdit,
  resetMiniAppData,
  saveMiniAppState,
  revertMiniAppRevision,
  setMiniAppOrientation,
  miniAppOrientation,
  toggleMiniAppHideCoverPreview,
  toggleMiniAppPinned,
  toggleMiniAppSaved,
  toggleMiniAppShareNowDigest,
} from "../store";
import { TaskSheet, ControlIcon, Copy } from "../ui";

const QUICK_EDIT_SUGGESTIONS = ["改配色", "改布局", "加一个统计", "加一项输入"] as const;

export function MiniAppRunnerScreen(p: {
  id: string;
  source?: "drawer" | "now" | "list" | "chat";
}) {
  const menuOpen = signal(false);
  const editOpen = signal(false);
  const editDraft = signal("");
  const confirmingReset = signal(false);
  const confirmingDelete = signal(false);
  const resetting = signal(false);
  const deleting = signal(false);
  const showCapabilities = signal(false);
  const calendarRequest = signal<MiniAppCalendarRequest | null>(null);
  const executingCalendar = signal(false);
  const localBanner = signal<string | null>(null);

  effect(() => () => {
    setMiniAppOrientation("auto");
  });

  const record = () => miniAppRecords().find(item => item.id === p.id);
  const summary = () => miniAppCatalog().find(item => item.id === p.id);
  const builtin = () => getBuiltinMiniApp(p.id);
  const isWater = () => record()?.kind === "native_water";
  const isNativeUi = () => record()?.kind === "native_ui";
  const isCustom = () => isWater() || isNativeUi() || record()?.kind === "openui";
  const available = () => {
    if (builtin()) return true;
    const rec = record();
    return !!rec && isCustom() && rec.source.trim().length > 0;
  };
  const title = () => record()?.title ?? summary()?.title ?? builtin()?.name ?? p.id;
  const pinned = () => record()?.pinnedToNow ?? summary()?.pinnedToNow ?? false;
  const saved = () => record()?.saved ?? summary()?.saved ?? false;
  const hideCover = () => record()?.hideCoverPreview ?? summary()?.hideCoverPreview ?? false;
  const shareNowDigest = () => record()?.shareNowDigest ?? summary()?.shareNowDigest ?? false;
  const caps = () => getMiniAppCapabilities(platform.name);

  async function copyQuickLink() {
    hapticSelection();
    menuOpen.set(false);
    try {
      await Clipboard.writeText(miniAppDeepLinkUrl(p.id));
      hapticSuccess();
      flashBanner("已复制小应用直达链接");
    } catch {
      flashBanner("当前平台无法写入剪贴板");
    }
  }

  function dismissCalendarRequest(accepted: boolean) {
    const req = calendarRequest();
    calendarRequest.set(null);
    if (req && !accepted) req.reply(false);
  }

  async function copyCalendarFallback(req: MiniAppCalendarRequest) {
    const info = formatCalendarActionSummary(req.action, req.params);
    const lines = [info.title, info.timeLabel, info.locationLabel].filter(Boolean).join("\n");
    try {
      await Clipboard.writeText(lines);
      flashBanner("已复制日程信息到剪贴板");
    } catch {
      flashBanner("当前环境不支持系统日历");
    }
    req.reply(false);
    calendarRequest.set(null);
  }

  async function confirmCalendarAction() {
    const req = calendarRequest();
    if (!req || executingCalendar()) return;
    executingCalendar.set(true);
    try {
      const params = req.params;
      if (req.action === "CreateCalendarEvent") {
        const info = formatCalendarActionSummary(req.action, params);
        const startMs = parseCalendarTimestamp(params.startTime ?? params.start ?? params.start_ms ?? params.date) ?? (Date.now() + 3_600_000);
        const endMs = parseCalendarTimestamp(params.endTime ?? params.end ?? params.end_ms) ?? (startMs + 3_600_000);
        await createCalendarEventNative(
          info.title,
          startMs,
          Math.max(startMs + 60_000, endMs),
          info.locationLabel,
          typeof params.notes === "string" ? params.notes : undefined,
        );
        await saveMiniAppCalendarReceiptNative(req.appId, JSON.stringify(params));
        flashBanner("已写入系统日历");
        req.reply(true);
      } else if (req.action === "UpdateCalendarEvent") {
        const eventId = typeof params.eventId === "string"
          ? params.eventId
          : (typeof params.id === "string" ? params.id : "");
        const startMs = parseCalendarTimestamp(params.startTime ?? params.start ?? params.start_ms);
        const endMs = parseCalendarTimestamp(params.endTime ?? params.end ?? params.end_ms);
        await updateCalendarEventNative(
          eventId,
          typeof params.title === "string" ? params.title : undefined,
          startMs,
          endMs,
          typeof params.location === "string" ? params.location : undefined,
          typeof params.notes === "string" ? params.notes : undefined,
        );
        flashBanner("已更新系统日历");
        req.reply(true);
      } else if (req.action === "DeleteCalendarEvent") {
        const eventId = typeof params.eventId === "string"
          ? params.eventId
          : (typeof params.id === "string" ? params.id : "");
        await deleteCalendarEventNative(eventId);
        flashBanner("已删除系统日历日程");
        req.reply(true);
      } else {
        req.reply(false);
      }
      calendarRequest.set(null);
    } catch (err) {
      flashBanner(err instanceof Error && err.message ? err.message : "系统日历操作失败");
      req.reply(false);
      calendarRequest.set(null);
    } finally {
      executingCalendar.set(false);
    }
  }

  function jumpToSourceMessage() {
    const rec = record();
    if (!rec?.conversationId) return;
    hapticSelection();
    menuOpen.set(false);
    const convId = rec.conversationId;
    const msgId = rec.messageId || ("msg-miniapp-" + p.id);
    const messageIds = conversationById(appState(), convId)?.messageIds;
    if (messageIds?.includes(msgId)) {
      openMessage(convId, msgId, messageIds);
    } else {
      openChat(convId);
    }
  }

  if (available()) {
    void markMiniAppOpened(p.id);
  }

  const native = platform.os === "ios";

  function flashBanner(msg: string) {
    localBanner.set(msg);
    setTimeout(() => {
      if (localBanner() === msg) localBanner.set(null);
    }, 2400);
  }

  async function confirmReset() {
    if (resetting()) return;
    resetting.set(true);
    try {
      await resetMiniAppData(p.id);
      confirmingReset.set(false);
      menuOpen.set(false);
      flashBanner("已重置应用数据");
    } finally {
      resetting.set(false);
    }
  }

  async function confirmDelete() {
    if (deleting()) return;
    deleting.set(true);
    try {
      const ok = await deleteMiniApp(p.id);
      if (ok) {
        confirmingDelete.set(false);
        menuOpen.set(false);
        navigation.pop();
      }
    } finally {
      deleting.set(false);
    }
  }

  async function submitEdit() {
    const text = editDraft().trim();
    if (!text || miniAppEditingIds()[p.id]) return;
    hapticSelection();
    Keyboard.dismiss();
    editOpen.set(false);
    editDraft.set("");
    try {
      await requestMiniAppEdit(p.id, text);
    } catch {
      // Notice is already surfaced through miniAppEditNotice.
    }
  }

  const centerStatus = () => {
    const rec = record();
    if (miniAppEditingIds()[p.id] || rec?.status === "checking") {
      return { text: "正在应用修改…", canRevert: false };
    }
    if (rec?.status === "repairing") {
      return { text: `自动修正中 (${rec.repairAttempts ?? 1}/3)…`, canRevert: false };
    }
    const notice = miniAppEditNotice();
    if (notice && notice.appId === p.id) {
      return { text: notice.message, canRevert: !!notice.canRevert };
    }
    if (localBanner()) {
      return { text: localBanner()!, canRevert: false };
    }
    return null;
  };

  const runnerOrientations = () => {
    const mode = miniAppOrientation();
    if (mode === "portrait") return ["portrait" as const];
    if (mode === "landscape") return ["landscape" as const, "landscape-left" as const, "landscape-right" as const];
    return undefined;
  };

  function openMenu() {
    hapticSelection();
    confirmingReset.set(false);
    confirmingDelete.set(false);
    showCapabilities.set(false);
    menuOpen.set(true);
  }

  if (!available()) {
    return <NavPage title="小应用" headerVisible={native}>
    <View class="flex-1 bg-background ios:bg-grouped items-center justify-center px-6 gap-4">
      <View class="h-14 w-14 rounded-2xl bg-secondary items-center justify-center">
        <ControlIcon name="apps" size={24} tone="muted"/>
      </View>
      <View class="items-center gap-1.5">
        <Copy bold size={17}>找不到这个小应用了。</Copy>
        <Copy size={13} muted class="text-center">它可能已被删除，或尚未完成校验。</Copy>
      </View>
      {native ? null : <Button testID="miniapp-missing-back" onPress={() => { hapticSelection(); navigation.pop(); }}
        class="min-h-11 rounded-full bg-primary px-6 justify-center active:opacity-80">
        <Copy size={14} bold class="text-primary-foreground">返回</Copy>
      </Button>}
    </View></NavPage>;
  }

  return <NavPage title={centerStatus()?.text ?? title()} headerVisible={native} headerTransparent headerShadowVisible={false}
    headerClass="text-label tint-label" ios={{
      supportedOrientations: runnerOrientations(),
      headerRightItems: [
        ...(centerStatus()?.canRevert ? [{ key: "miniapp-runner-quick-revert", label: "撤销", symbol: "arrow.uturn.backward",
          onPress: () => void revertMiniAppRevision(p.id) }] : []),
        { key: "miniapp-runner-menu", symbol: "ellipsis", label: "小应用操作", onPress: openMenu }
      ]
    }} android={{ supportedOrientations: runnerOrientations() }}>
    <View testID={"miniapp-runner-" + p.id} class="flex-1 bg-background">
    {isWater() ? <NativeWaterTracker
      title={title()}
      source={record()?.source ?? ""}
      stateJson={record()?.stateJson ?? ""}
      onSave={async json => {
        const current = record();
        if (!current || current.kind !== "native_water") throw new Error("找不到饮水记录");
        await saveMiniAppState(p.id, current.sourceRevision, current.stateRevision, json);
        hapticSuccess();
      }}
    /> : isNativeUi() ? <NativeUiApp reloadSerial={miniAppReloadSerials()[p.id] ?? 0}
      title={title()}
      source={record()?.source ?? ""}
      stateJson={record()?.stateJson ?? "{}"}
      onSave={async json => {
        const current = record();
        if (!current || current.kind !== "native_ui") throw new Error("找不到这个应用");
        await saveMiniAppState(p.id, current.sourceRevision, current.stateRevision, json);
        hapticSuccess();
      }}
    /> : <MiniAppWebHost
      appId={p.id}
      kind={isCustom() ? "openui" : "builtin"}
      title={title()}
      source={record()?.source}
      sourceRevision={record()?.sourceRevision}
      stateJson={record()?.stateJson}
      stateRevision={record()?.stateRevision}
      conversationId={record()?.conversationId}
      reloadSerial={miniAppReloadSerials()[p.id] ?? 0}
      onCalendarRequest={req => calendarRequest.set(req)}
    />}

    {native ? null : <View class="absolute left-0 right-0" style={{ top: safeArea().top + 4, pointerEvents: "box-none" }}>
      <View class="px-4 pb-1 flex-row items-center justify-between gap-2" style={{ pointerEvents: "box-none" }}>
        <Button testID="miniapp-runner-back" accessibilityLabel="返回"
          onPress={() => { hapticSelection(); navigation.pop(); }}
          class="w-10 h-10 rounded-full items-center justify-center active:opacity-60 bg-card border border-border">
          <ControlIcon name="back" size={20}/>
        </Button>

        {centerStatus() ? <View
          class="min-h-9 rounded-full px-3.5 flex-row items-center gap-2 bg-card border border-border">
          <Copy size={12} bold lines={1}>{centerStatus()!.text}</Copy>
          {centerStatus()!.canRevert ? <Button testID="miniapp-runner-quick-revert"
            onPress={() => void revertMiniAppRevision(p.id)}
            class="min-h-7 px-1.5 justify-center active:opacity-60">
            <Copy size={12} bold class="text-obf-link">撤销</Copy>
          </Button> : null}
        </View> : <View/>}

        <Button testID="miniapp-runner-menu" accessibilityLabel="小应用操作" hasPopup
          onPress={openMenu}
          class="w-10 h-10 rounded-full items-center justify-center active:opacity-60 bg-card border border-border">
          <ControlIcon name="more" size={20}/>
        </Button>
      </View>
    </View>}

    <TaskSheet open={menuOpen() || editOpen()} title={editOpen() ? "让毕方改一改" : "小应用操作"}
      close={() => { menuOpen.set(false); editOpen.set(false); }}>
      {editOpen() ? <View class="px-5 pt-4 gap-3"
        style={{ paddingBottom: Math.max(20, keyboardFrame().height || safeArea().bottom + 12) }}>
        <View class="flex-row items-center justify-between gap-3">
          <Copy bold size={17}>让毕方改一改</Copy>
          <Button accessibilityLabel="关闭修改框" onPress={() => editOpen.set(false)}
            class="h-11 w-11 items-center justify-center active:opacity-70">
            <ControlIcon name="close" size={16}/>
          </Button>
        </View>

        <View class="flex-row flex-wrap gap-2">
          {(isWater() ? ["目标改为 1800 毫升", "快捷杯量改为 200、300、500 毫升"] : QUICK_EDIT_SUGGESTIONS).map(chip =>
            <Button onPress={() => {
              hapticSelection();
              const cur = editDraft().trim();
              editDraft.set(cur ? `${cur}，${chip}` : chip);
            }}
              class="min-h-9 rounded-full bg-secondary px-3.5 justify-center active:opacity-75">
              <Copy size={12} bold>{chip}</Copy>
            </Button>)}
        </View>

        <Input testID="miniapp-edit-input" value={editDraft()}
          onChange={({ value }) => editDraft.set(value)}
          onSubmit={() => void submitEdit()}
          placeholder={isWater() ? "输入每日目标或快捷杯量…" : "描述你想调整的界面、配色或新功能…"}
          class="min-h-11 rounded-2xl border border-border bg-background px-3.5 text-foreground"/>

        <View class="flex-row items-center justify-between gap-3 pt-0.5">
          <Copy size={11} muted class="flex-1">
            仅向模型发送界面结构，不上传你的私人数据；当前数据将自动保留。
          </Copy>
          <Button testID="miniapp-edit-submit" disabled={!editDraft().trim()}
            onPress={() => void submitEdit()}
            class="min-h-10 rounded-full bg-primary px-5 justify-center disabled:opacity-40 active:opacity-85">
            <Copy size={13} bold class="text-primary-foreground">发送修改</Copy>
          </Button>
        </View>
      </View> :
      <View class="px-5 pt-4 gap-1 pb-5">
        <View class="flex-row items-center justify-between gap-3 pb-1">
          <View class="min-w-0 flex-1 gap-0.5">
            <Copy bold size={17} lines={1}>{title()}</Copy>
            <Copy size={12} muted lines={1}>
              {isCustom()
                ? `个人小应用 · 第 ${Math.max(1, record()?.sourceRevision ?? 1)} 版${pinned() ? " · 已置顶到此刻" : ""}`
                : (pinned() ? "内置小应用 · 已置顶到此刻" : "内置小应用 · 离线本地存储")}
            </Copy>
          </View>
          <Button accessibilityLabel="关闭菜单" onPress={() => menuOpen.set(false)}
            class="h-11 w-11 items-center justify-center active:opacity-70">
            <ControlIcon name="close" size={16}/>
          </Button>
        </View>

        {isCustom() ? <Button testID="miniapp-runner-edit"
          onPress={() => {
            hapticSelection();
            menuOpen.set(false);
            editOpen.set(true);
          }}
          class="min-h-12 rounded-2xl bg-primary px-4 flex-row items-center justify-between active:opacity-85">
          <View class="flex-row items-center gap-3">
            <ControlIcon name="edit" size={18} inverted/>
            <Copy size={15} bold class="text-primary-foreground">让毕方改一改</Copy>
          </View>
          <Copy size={12} class="text-primary-foreground">保留数据</Copy>
        </Button> : null}

        {isCustom() && record()?.prevSource ? <Button testID="miniapp-runner-revert"
          onPress={() => {
            menuOpen.set(false);
            void revertMiniAppRevision(p.id);
          }}
          class="min-h-12 border-t border-border px-1 flex-row items-center justify-between active:opacity-75">
          <View class="flex-row items-center gap-3">
            <ControlIcon name="refresh" size={18} tone="link"/>
            <Copy size={15} bold>撤销上次修改</Copy>
          </View>
          <Copy size={12} muted>保留当前数据</Copy>
        </Button> : null}

        {isCustom() ? <Button testID="miniapp-runner-toggle-save"
          onPress={() => {
            void toggleMiniAppSaved(p.id);
            menuOpen.set(false);
          }}
          class="min-h-12 border-t border-border px-1 flex-row items-center justify-between active:opacity-75">
          <View class="flex-row items-center gap-3">
            <ControlIcon name="memory" size={18} tone={saved() ? "link" : "default"}/>
            <Copy size={15} bold>{saved() ? "移出小应用收藏" : "收藏到小应用"}</Copy>
          </View>
          {saved() ? <Copy size={12} bold class="text-obf-link">已收藏</Copy> : null}
        </Button> : null}

        <Button testID="miniapp-runner-toggle-pin"
          onPress={() => {
            void toggleMiniAppPinned(p.id);
            menuOpen.set(false);
          }}
          class="min-h-12 border-t border-border px-1 flex-row items-center justify-between active:opacity-75">
          <View class="flex-row items-center gap-3">
            <ControlIcon name="pin" size={18} tone={pinned() ? "link" : "default"}/>
            <Copy size={15} bold>{pinned() ? "从「此刻」取消置顶" : "置顶到「此刻」"}</Copy>
          </View>
          {pinned() ? <Copy size={12} bold class="text-obf-link">已置顶</Copy> : null}
        </Button>

        <Button testID="miniapp-runner-toggle-cover"
          onPress={() => {
            void toggleMiniAppHideCoverPreview(p.id);
            menuOpen.set(false);
          }}
          class="min-h-12 border-t border-border px-1 flex-row items-center justify-between active:opacity-75">
          <View class="flex-row items-center gap-3">
            <ControlIcon name="eyeOff" size={18} tone={hideCover() ? "link" : "default"}/>
            <Copy size={15} bold>{hideCover() ? "显示封面预览" : "隐藏封面预览"}</Copy>
          </View>
          {hideCover() ? <Copy size={12} bold class="text-obf-link">已隐藏</Copy> : null}
        </Button>

        {isCustom() ? <Button testID="miniapp-runner-toggle-digest"
          onPress={() => {
            void toggleMiniAppShareNowDigest(p.id);
            menuOpen.set(false);
          }}
          class="min-h-12 border-t border-border px-1 flex-row items-center justify-between active:opacity-75">
          <View class="flex-row items-center gap-3 min-w-0 flex-1">
            <ControlIcon name="now" size={18} tone={shareNowDigest() ? "link" : "default"}/>
            <View class="gap-0.5 min-w-0 flex-1">
              <Copy size={15} bold lines={1}>在「此刻」展示数据摘要</Copy>
              <Copy size={11} muted lines={1}>仅本地计算进度，不上传模型</Copy>
            </View>
          </View>
          {shareNowDigest() ? <Copy size={12} bold class="text-obf-link">已授权</Copy> : null}
        </Button> : null}

        <Button testID="miniapp-runner-copy-link"
          onPress={() => void copyQuickLink()}
          class="min-h-12 border-t border-border px-1 flex-row items-center justify-between active:opacity-75">
          <View class="flex-row items-center gap-3">
            <ControlIcon name="link" size={18} tone="default"/>
            <Copy size={15} bold>复制直达链接</Copy>
          </View>
          <Copy size={12} muted>快捷方式</Copy>
        </Button>

        <Button testID="miniapp-runner-capabilities"
          onPress={() => { hapticSelection(); showCapabilities.set(!showCapabilities()); }}
          class="min-h-12 border-t border-border px-1 flex-row items-center justify-between active:opacity-75">
          <View class="flex-row items-center gap-3">
            <ControlIcon name="shield" size={18} tone="default"/>
            <Copy size={15} bold>当前宿主能力矩阵</Copy>
          </View>
          <Copy size={12} muted>{caps().platform}</Copy>
        </Button>

        {showCapabilities() ? <View class="px-2 pb-3 gap-1.5">
          <Copy size={12} muted>
            {`沙箱运行时：WebView + ${caps().sqlite ? "SQLite" : "Web 存储"} · 搜图代理：${caps().imageSearch ? "可用" : "不支持"}`}
          </Copy>
          <Copy size={12} muted>
            {`系统日历：${caps().calendarMutate ? "读写改删可用" : (caps().calendarRead ? "只读/创建" : "当前平台降级为剪贴板")}`}
          </Copy>
          <Copy size={12} muted>
            {`方向锁定：${caps().orientationLock ? "支持" : "桌面端不支持"} · 捷径入口：${caps().desktopShortcut}`}
          </Copy>
        </View> : null}

        {isCustom() && record()?.conversationId && p.source !== "chat" ? <Button testID="miniapp-runner-origin"
          onPress={jumpToSourceMessage}
          class="min-h-12 border-t border-border px-1 flex-row items-center justify-between active:opacity-75">
          <View class="flex-row items-center gap-3">
            <ControlIcon name="chat" size={18} tone="default"/>
            <Copy size={15} bold>查看来源对话</Copy>
          </View>
          <ControlIcon name="chevron" size={16} tone="muted"/>
        </Button> : null}

        {confirmingReset() ? <View class="rounded-2xl border border-border bg-background p-3.5 gap-2.5">
          <Copy size={13} muted>将清空该小应用保存在本机的全部录入数据，应用本身会保留。</Copy>
          <View class="flex-row gap-2">
            <Button onPress={() => confirmingReset.set(false)}
              class="flex-1 min-h-10 rounded-xl bg-secondary items-center justify-center active:opacity-75">
              <Copy size={13} bold>取消</Copy>
            </Button>
            <Button testID="miniapp-runner-reset-confirm" disabled={resetting()}
              onPress={() => void confirmReset()}
              class="flex-1 min-h-10 rounded-xl bg-destructive items-center justify-center disabled:opacity-50 active:opacity-80">
              <Copy size={13} bold class="text-destructive-foreground">{resetting() ? "重置中…" : "确认重置"}</Copy>
            </Button>
          </View>
        </View> : <Button testID="miniapp-runner-reset"
          onPress={() => {
            hapticSelection();
            confirmingDelete.set(false);
            confirmingReset.set(true);
          }}
          class="min-h-12 border-t border-border px-1 flex-row items-center gap-3 active:opacity-75">
          <ControlIcon name="refresh" size={18} tone="danger"/>
          <Copy size={15} bold class="text-destructive">重置应用数据</Copy>
        </Button>}

        {isCustom() ? (confirmingDelete() ? <View class="rounded-2xl border border-border bg-background p-3.5 gap-2.5">
          <Copy size={13} muted>将彻底删除此小应用及其保存在本机的数据，无法恢复。</Copy>
          <View class="flex-row gap-2">
            <Button onPress={() => confirmingDelete.set(false)}
              class="flex-1 min-h-10 rounded-xl bg-secondary items-center justify-center active:opacity-75">
              <Copy size={13} bold>取消</Copy>
            </Button>
            <Button testID="miniapp-runner-delete-confirm" disabled={deleting()}
              onPress={() => void confirmDelete()}
              class="flex-1 min-h-10 rounded-xl bg-destructive items-center justify-center disabled:opacity-50 active:opacity-80">
              <Copy size={13} bold class="text-destructive-foreground">{deleting() ? "删除中…" : "彻底删除"}</Copy>
            </Button>
          </View>
        </View> : <Button testID="miniapp-runner-delete"
          onPress={() => {
            hapticSelection();
            confirmingReset.set(false);
            confirmingDelete.set(true);
          }}
          class="min-h-12 border-t border-border px-1 flex-row items-center gap-3 active:opacity-75">
          <ControlIcon name="trash" size={18} tone="danger"/>
          <Copy size={15} bold class="text-destructive">彻底删除</Copy>
        </Button>) : null}
      </View>}
    </TaskSheet>

    <TaskSheet open={!!calendarRequest()} title="确认日历操作" close={() => dismissCalendarRequest(false)}>
      {calendarRequest() ? (() => {
        const req = calendarRequest()!;
        const info = formatCalendarActionSummary(req.action, req.params);
        const supported = req.action === "CreateCalendarEvent"
          ? caps().calendarCreate
          : (req.action === "UpdateCalendarEvent" || req.action === "DeleteCalendarEvent" ? caps().calendarMutate : caps().calendarRead);
        return <View class="px-5 pt-4 gap-3" style={{ paddingBottom: Math.max(20, safeArea().bottom + 12) }}>
          <View class="flex-row items-center justify-between gap-3">
            <Copy bold size={17}>{info.actionLabel}</Copy>
            <Button accessibilityLabel="关闭" onPress={() => dismissCalendarRequest(false)}
              class="h-11 w-11 items-center justify-center active:opacity-70">
              <ControlIcon name="close" size={16}/>
            </Button>
          </View>
          <View class="px-2 pb-3 gap-1.5">
            <Copy bold size={15}>{info.title}</Copy>
            <Copy size={13} muted>{info.timeLabel}</Copy>
            {info.locationLabel ? <Copy size={13} muted>{`地点：${info.locationLabel}`}</Copy> : null}
          </View>
          {!supported ? <Copy size={12} muted>
            当前平台暂未开放直接写入系统日历权限，可复制日程文本自行添加。
          </Copy> : null}
          <View class="flex-row gap-2.5 pt-1">
            <Button onPress={() => dismissCalendarRequest(false)}
              class="flex-1 min-h-11 rounded-full bg-secondary items-center justify-center active:opacity-75">
              <Copy size={14} bold>取消</Copy>
            </Button>
            {supported ? <Button testID="miniapp-calendar-confirm" disabled={executingCalendar()}
              onPress={() => void confirmCalendarAction()}
              class="flex-1 min-h-11 rounded-full bg-primary items-center justify-center disabled:opacity-50 active:opacity-85">
              <Copy size={14} bold class="text-primary-foreground">
                {executingCalendar() ? "执行中…" : "确认执行"}
              </Copy>
            </Button> : <Button testID="miniapp-calendar-copy-fallback"
              onPress={() => void copyCalendarFallback(req)}
              class="flex-1 min-h-11 rounded-full bg-primary items-center justify-center active:opacity-85">
              <Copy size={14} bold class="text-primary-foreground">复制日程信息</Copy>
            </Button>}
          </View>
        </View>;
      })() : null}
    </TaskSheet>
    </View>
  </NavPage>;
}
