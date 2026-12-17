import { Clipboard, createAnimatedValue, Image, platform, reduceMotion, safeArea, Scroll, signal, View, windowSize } from "nsh";
import { Button, Sheet } from "nsh/base";
import { miniAppCoverAsset } from "../assets";
import {
  chunkIntoPairs,
  computeDeckCardLayout,
  deckCardTransform,
  formatMiniAppLastUsed,
  miniAppDeepLinkUrl,
  resolveDeckFocusIndex,
  type MiniAppSummary,
} from "../domain/miniapp";
import { conversationById } from "../domain/model";
import { navigation, openChat, openMessage } from "../navigation";
import {
  appState,
  chatDrafts,
  hapticSelection,
  hapticSuccess,
  miniAppCatalog,
  miniAppDeckFocusedId,
  miniAppGalleryMode,
  recentMiniApps,
  setMiniAppDeckFocusedId,
  setMiniAppGalleryMode,
  toggleMiniAppHideCoverPreview,
  toggleMiniAppPinned,
  toggleMiniAppSaved,
  toggleMiniAppShareNowDigest,
} from "../store";
import { ControlIcon, Copy, EdgeFade } from "../ui";

export function MiniAppListScreen() {
  const actionTargetId = signal<string | null>(null);
  const dragX = createAnimatedValue(0);

  const catalog = () => miniAppCatalog();
  const customApps = () => catalog().filter(item => item.kind !== "builtin");
  const builtins = () => catalog().filter(item => item.kind === "builtin");
  const recent = () => recentMiniApps();
  const viewMode = () => miniAppGalleryMode();
  const actionApp = () => {
    const targetId = actionTargetId();
    return targetId ? catalog().find(item => item.id === targetId) ?? null : null;
  };

  const glassChrome = platform.os === "ios";
  const floatingPillClass = glassChrome ? "" : "bg-card border border-border";
  const floatingGlassStyle = glassChrome ? { glassEffect: "regular" as const } : undefined;
  const headerTop = () => safeArea().top + 4;

  function openApp(app: MiniAppSummary) {
    hapticSelection();
    setMiniAppDeckFocusedId(app.id);
    navigation.push({ name: "miniapp_runner", id: app.id, source: "list" });
  }

  function startCreatingInChat() {
    hapticSelection();
    const current = (chatDrafts().primary ?? "").trim();
    if (!current) {
      chatDrafts.set({ ...chatDrafts(), primary: "帮我做一个小应用：" });
    }
    openChat("primary");
  }

  function toggleViewMode() {
    hapticSelection();
    dragX.set(0);
    setMiniAppGalleryMode(viewMode() === "grid" ? "deck" : "grid");
  }

  function openActionSheet(app: MiniAppSummary) {
    hapticSelection();
    actionTargetId.set(app.id);
  }

  function jumpToSourceMessage(app: MiniAppSummary) {
    if (!app.conversationId) return;
    hapticSelection();
    actionTargetId.set(null);
    const convId = app.conversationId;
    const msgId = app.messageId || `msg-miniapp-${app.id}`;
    const messageIds = conversationById(appState(), convId)?.messageIds;
    if (messageIds?.includes(msgId)) {
      openMessage(convId, msgId, messageIds);
    } else {
      openChat(convId);
    }
  }

  function resolvedDeckIndex(items: readonly MiniAppSummary[]): number {
    return resolveDeckFocusIndex(items, miniAppDeckFocusedId());
  }

  function focusDeckApp(id: string) {
    hapticSelection();
    setMiniAppDeckFocusedId(id);
  }

  function stepDeck(delta: number) {
    const items = catalog();
    if (items.length <= 1) return;
    const current = resolvedDeckIndex(items);
    const next = Math.max(0, Math.min(items.length - 1, current + delta));
    if (next === current) return;
    hapticSelection();
    setMiniAppDeckFocusedId(items[next]!.id);
  }

  function renderCoverBadgeRow(app: MiniAppSummary, isTall: boolean) {
    const tagText = app.kind === "builtin"
      ? (isTall ? "内置 · 离线可用" : "内置")
      : `第 ${Math.max(1, app.sourceRevision ?? 1)} 版`;
    return <View class="absolute left-2.5 right-2.5 top-2.5 flex-row items-center justify-between gap-1.5"
      style={{ pointerEvents: "none" }}>
      <View class="rounded-full bg-card border border-border px-2 py-0.5">
        <Copy size={10} bold lines={1}>{tagText}</Copy>
      </View>
      {app.pinnedToNow ? <View class="rounded-full bg-card border border-border px-2 py-0.5 flex-row items-center gap-1">
        <ControlIcon name="pin" size={10} tone="link"/>
        {isTall ? <Copy size={10} bold class="text-obf-link">已置顶</Copy> : null}
      </View> : null}
    </View>;
  }

  function renderCoverPreview(app: MiniAppSummary, tall: boolean, customHeight?: number) {
    const heightClass = customHeight ? "" : tall ? "h-64" : "h-28";
    const coverStyle = customHeight ? { height: customHeight } : undefined;
    const cover = miniAppCoverAsset(app.id);

    if (app.hideCoverPreview) {
      return <View class={`relative w-full ${heightClass} bg-secondary items-center justify-center gap-2 overflow-hidden`} style={coverStyle}>
        <View class="h-10 w-10 rounded-2xl bg-card border border-border items-center justify-center">
          <ControlIcon name="eyeOff" size={18} tone="muted"/>
        </View>
        <Copy size={11} muted>封面预览已隐藏</Copy>
        {renderCoverBadgeRow(app, tall)}
      </View>;
    }

    if (cover) {
      return <View class={`relative w-full ${heightClass} bg-secondary overflow-hidden`} style={coverStyle}>
        <Image src={cover} style={{ width: "100%", height: "100%", objectFit: "cover" }}/>
        {renderCoverBadgeRow(app, tall)}
      </View>;
    }

    return <View class={`relative w-full ${heightClass} bg-accent p-3.5 justify-end overflow-hidden`} style={coverStyle}>
      <View class={`rounded-2xl border border-border bg-card p-3 gap-2 ${tall ? "mb-1" : ""}`}>
        <View class="flex-row items-center gap-2">
          <View class="h-6 w-6 rounded-lg bg-secondary items-center justify-center">
            <ControlIcon name="apps" size={13} tone="accent"/>
          </View>
          <Copy size={12} bold lines={1} class="flex-1">{app.title}</Copy>
        </View>
        <View class="gap-1.5">
          <View class="h-2 rounded-full bg-secondary w-full"/>
          <View class="h-2 rounded-full bg-secondary w-3/4"/>
        </View>
      </View>
      {renderCoverBadgeRow(app, tall)}
    </View>;
  }

  function renderGridCard(app: MiniAppSummary, fallbackMeta: string) {
    const lastUsed = formatMiniAppLastUsed(app.lastOpenedAt);
    const metaLine = lastUsed || fallbackMeta;

    return <View class="flex-1 rounded-3xl border border-border bg-card overflow-hidden">
      <Button testID={"miniapp-card-" + app.id}
        onPress={() => openApp(app)}
        class="active:opacity-85">
        {renderCoverPreview(app, false)}
        <View class="p-3 pb-2 gap-1">
          <Copy size={15} bold lines={1}>{app.title}</Copy>
          <Copy size={11} muted lines={1}>{metaLine}</Copy>
        </View>
      </Button>
      <View class="px-3 pb-3 pt-0.5 flex-row items-center justify-between gap-1.5">
        <Button testID={"miniapp-pin-" + app.id}
          onPress={() => void toggleMiniAppPinned(app.id)}
          class="min-h-8 rounded-full bg-secondary px-2.5 flex-row items-center gap-1 active:opacity-75">
          <ControlIcon name="pin" size={12} tone={app.pinnedToNow ? "link" : "muted"}/>
          <Copy size={11} bold class={app.pinnedToNow ? "text-obf-link" : "text-muted-foreground"} lines={1}>
            {app.pinnedToNow ? "已置顶" : "置顶"}
          </Copy>
        </Button>
        <Button testID={"miniapp-card-more-" + app.id}
          accessibilityLabel={`更多操作：${app.title}`}
          hasPopup
          onPress={() => openActionSheet(app)}
          class="h-8 w-8 rounded-full bg-secondary items-center justify-center active:opacity-75">
          <ControlIcon name="more" size={14} tone="muted"/>
        </Button>
      </View>
    </View>;
  }

  function renderGridPairSection(items: readonly MiniAppSummary[], fallbackMetaFor: (app: MiniAppSummary) => string) {
    const pairs = chunkIntoPairs(items);
    return <View class="gap-3">
      {pairs.map(([left, right]) =>
        <View class="flex-row gap-3 items-stretch">
          {renderGridCard(left, fallbackMetaFor(left))}
          {right ? renderGridCard(right, fallbackMetaFor(right)) : <View class="flex-1"/>}
        </View>)}
    </View>;
  }

  function renderRecentStrip() {
    const items = recent();
    if (!items.length) return null;
    return <View class="gap-2.5">
      <Copy size={13} bold muted class="px-1">最近使用</Copy>
      <Scroll horizontal scrollbar={false} contentClass="flex-row gap-2.5">
        {items.map(app => {
          const cover = !app.hideCoverPreview ? miniAppCoverAsset(app.id) : undefined;
          const usedLabel = formatMiniAppLastUsed(app.lastOpenedAt) || (app.pinnedToNow ? "已置顶到此刻" : "点击继续");
          return <Button testID={"miniapp-recent-" + app.id}
            onPress={() => openApp(app)}
            class="rounded-2xl border border-border bg-card px-3 py-2.5 flex-row items-center gap-2.5 active:bg-secondary">
            <View class="h-10 w-10 rounded-xl bg-accent overflow-hidden items-center justify-center">
              {cover
                ? <Image src={cover} style={{ width: 40, height: 40, objectFit: "cover" }}/>
                : <ControlIcon name={app.hideCoverPreview ? "eyeOff" : "apps"} size={17} tone={app.hideCoverPreview ? "muted" : "accent"}/>}
            </View>
            <View class="gap-0.5 pr-1">
              <Copy size={14} bold lines={1}>{app.title}</Copy>
              <Copy size={11} muted lines={1}>{usedLabel}</Copy>
            </View>
          </Button>;
        })}
      </Scroll>
    </View>;
  }

  function renderDeckShowcase() {
    const items = catalog();
    if (!items.length) return null;
    // Read miniAppDeckFocusedId() inside reactive closures so card views stay mounted across focus changes.
    const activeIdx = () => resolvedDeckIndex(items);
    const cardWidth = () => {
      const w = windowSize().width;
      const cap = w >= 840 ? 340 : w >= 600 ? 260 : 280;
      return Math.round(Math.min(w * 0.76, cap));
    };
    const cardHeight = () => {
      const win = windowSize();
      const cap = win.width >= 840 ? 440 : win.width >= 600 ? 360 : 416;
      const avail = win.height - safeArea().top - safeArea().bottom - 200;
      return Math.round(Math.min(cap, Math.max(320, avail)));
    };
    const coverHeight = () => Math.round(cardHeight() * 0.6);
    const stageHeight = () => cardHeight() + 68;

    return <View testID="miniapp-deck-view" class="flex-1 justify-center items-center"
      style={{ paddingTop: safeArea().top + 56, paddingBottom: Math.max(20, safeArea().bottom + 16) }}>
      <View class="w-full items-center gap-3">
        <View
          pan={{ x: dragX }}
          panActivation={{ activeOffsetX: 12, failOffsetY: 20 }}
          onPanEnd={e => {
            if (!e.cancelled) {
              if (e.translation.x < -44 || e.velocity.x < -380) {
                stepDeck(1);
              } else if (e.translation.x > 44 || e.velocity.x > 380) {
                stepDeck(-1);
              }
            }
            void dragX.timing(0, { duration: 180, easing: "easeOut" });
          }}
          class="w-full items-center justify-center overflow-hidden"
          style={{ height: stageHeight() }}>
          <View class="w-full items-center justify-center"
            style={{ height: stageHeight(), transform: [{ translateX: dragX }] }}>
            {items.map((app, index) => {
              const layout = () => computeDeckCardLayout(index - activeIdx(), windowSize().width);
              const isActive = () => index === activeIdx();
              const lastUsed = formatMiniAppLastUsed(app.lastOpenedAt);
              const metaSub = [
                app.kind === "builtin" ? "内置 · 离线可用" : `个人 · 第 ${Math.max(1, app.sourceRevision ?? 1)} 版`,
                lastUsed,
              ].filter(Boolean).join(" · ");

              return <View testID={"miniapp-deck-card-" + app.id}
                class="absolute rounded-3xl border border-border bg-card overflow-hidden"
                style={{
                  width: cardWidth(),
                  height: cardHeight(),
                  transformOrigin: "50% 88%",
                  transform: deckCardTransform(layout()),
                  opacity: layout().opacity,
                  zIndex: layout().zIndex,
                  pointerEvents: layout().interactive ? "auto" : "none",
                  transitionProperty: "transform, opacity",
                  transitionDuration: reduceMotion() ? 0 : 240,
                  transitionTimingFunction: "ease-out",
                }}>
                <Button testID={"miniapp-deck-open-" + app.id}
                  onPress={() => isActive() ? openApp(app) : focusDeckApp(app.id)}
                  class="flex-1 active:opacity-90">
                  {renderCoverPreview(app, true, coverHeight())}
                  <View class="flex-1 px-4 pt-3 pb-1.5 justify-center gap-1">
                    <Copy size={19} bold lines={1}>{app.title}</Copy>
                    <Copy size={12} muted lines={1}>{metaSub}</Copy>
                    {app.description
                      ? <Copy size={13} muted lines={2} class="pt-0.5">{app.description}</Copy>
                      : null}
                  </View>
                </Button>
                <View class="px-4 pb-3.5 pt-1 flex-row items-center justify-between gap-2"
                  style={{
                    opacity: isActive() ? 1 : 0.4,
                    pointerEvents: isActive() ? "auto" : "none",
                  }}>
                  <Button testID={"miniapp-deck-pin-" + app.id}
                    onPress={() => void toggleMiniAppPinned(app.id)}
                    class="min-h-9 rounded-full bg-secondary px-3 flex-row items-center gap-1.5 active:opacity-75">
                    <ControlIcon name="pin" size={13} tone={app.pinnedToNow ? "link" : "default"}/>
                    <Copy size={12} bold class={app.pinnedToNow ? "text-obf-link" : "text-foreground"}>
                      {app.pinnedToNow ? "已置顶" : "置顶"}
                    </Copy>
                  </Button>
                  <Button testID={"miniapp-deck-more-" + app.id}
                    accessibilityLabel={`更多操作：${app.title}`}
                    hasPopup
                    onPress={() => openActionSheet(app)}
                    class="w-9 h-9 rounded-full bg-secondary items-center justify-center active:opacity-75">
                    <ControlIcon name="more" size={15}/>
                  </Button>
                </View>
              </View>;
            })}
          </View>
        </View>

        <View class="flex-row items-center justify-center gap-3">
          <Button testID="miniapp-deck-prev" accessibilityLabel="上一个小应用"
            disabled={activeIdx() === 0}
            onPress={() => stepDeck(-1)}
            class="h-10 w-10 rounded-full bg-card border border-border items-center justify-center disabled:opacity-35 active:opacity-70">
            <ControlIcon name="back" size={17}/>
          </Button>
          <View class="flex-row items-center gap-1.5 px-2">
            {items.map((item, itemIdx) =>
              <Button accessibilityLabel={`切换到 ${item.title}`}
                onPress={() => focusDeckApp(item.id)}
                class={itemIdx === activeIdx() ? "h-2 w-6 rounded-full bg-foreground" : "h-2 w-2 rounded-full bg-border"}/>)}
          </View>
          <Button testID="miniapp-deck-next" accessibilityLabel="下一个小应用"
            disabled={activeIdx() >= items.length - 1}
            onPress={() => stepDeck(1)}
            class="h-10 w-10 rounded-full bg-card border border-border items-center justify-center disabled:opacity-35 active:opacity-70">
            <ControlIcon name="chevron" size={17}/>
          </Button>
        </View>
        <Copy size={11} muted>{`${activeIdx() + 1} / ${items.length} · 左右滑动或点击侧边卡片切换`}</Copy>
      </View>
    </View>;
  }

  return <View testID="miniapp-list-screen" class="flex-1 bg-background">
    {viewMode() === "deck" ? renderDeckShowcase() : <Scroll class="flex-1" contentClass="px-4 gap-5"
      contentStyle={{ paddingTop: safeArea().top + 68, paddingBottom: Math.max(28, safeArea().bottom + 24) }}>
      {renderRecentStrip()}

      <View class="gap-2.5">
        <Copy size={13} bold muted class="px-1">我的小应用</Copy>
        {customApps().length
          ? renderGridPairSection(customApps(), app => `第 ${Math.max(1, app.sourceRevision ?? 1)} 版`)
          : <View class="rounded-2xl border border-border bg-card p-4 gap-2.5">
            <Copy size={14} bold>在对话里让毕方为你做第一个小应用</Copy>
            <Copy size={13} muted>
              例如「帮我做一个每天记录咖啡摄入的工具」「做一个可玩的 2048 小游戏」，生成后收藏即可留在这里长期使用。
            </Copy>
            <View class="pt-0.5 flex-row">
              <Button testID="miniapp-list-create" onPress={startCreatingInChat}
                class="min-h-9 rounded-full bg-primary px-4 justify-center active:opacity-85">
                <Copy size={12} bold class="text-primary-foreground">去对话制作 ›</Copy>
              </Button>
            </View>
          </View>}
      </View>

      <View class="gap-2.5">
        <Copy size={13} bold muted class="px-1">内置小应用</Copy>
        {renderGridPairSection(builtins(), app => app.description || "内置 · 离线可用")}
      </View>
    </Scroll>}

    <EdgeFade edge="top" height={safeArea().top + 68} solidStop={44}/>

    <View class="absolute left-0 right-0" style={{ top: headerTop(), pointerEvents: "box-none" }}>
      <View class="px-4 pb-1 flex-row items-center justify-between gap-2" style={{ pointerEvents: "box-none" }}>
        <Button testID="miniapp-list-back" accessibilityLabel="返回"
          onPress={() => { hapticSelection(); navigation.pop(); }}
          class={`w-10 h-10 rounded-full items-center justify-center active:opacity-60 ${floatingPillClass}`}
          style={floatingGlassStyle}>
          <ControlIcon name="back" size={20}/>
        </Button>
        <View class={`min-h-10 rounded-full px-4 justify-center ${floatingPillClass}`} style={floatingGlassStyle}>
          <Copy bold size={16} lines={1}>小应用</Copy>
        </View>
        <View class="flex-row items-center gap-2" style={{ pointerEvents: "box-none" }}>
          <Button testID="miniapp-list-view-toggle"
            accessibilityLabel={viewMode() === "grid" ? "切换卡片堆叠视图" : "切换网格视图"}
            onPress={toggleViewMode}
            class={`w-10 h-10 rounded-full items-center justify-center active:opacity-60 ${floatingPillClass}`}
            style={floatingGlassStyle}>
            <ControlIcon name={viewMode() === "grid" ? "cards" : "grid"} size={18}/>
          </Button>
          <Button testID="miniapp-list-new" accessibilityLabel="制作新小应用"
            onPress={startCreatingInChat}
            class={`w-10 h-10 rounded-full items-center justify-center active:opacity-60 ${floatingPillClass}`}
            style={floatingGlassStyle}>
            <ControlIcon name="plus" size={20}/>
          </Button>
        </View>
      </View>
    </View>

    <Sheet open={!!actionApp()} side="bottom" closeOnSwipe accessibilityLabel="小应用管理"
      onOpenChange={e => { if (!e.open) actionTargetId.set(null); }}
      popupClass="bg-card rounded-t-3xl border-t border-border">
      {actionApp() ? <View class="px-5 pt-4 gap-2.5" style={{ paddingBottom: Math.max(20, safeArea().bottom + 12) }}>
        <View class="flex-row items-center justify-between gap-3 pb-1">
          <View class="min-w-0 flex-1 gap-0.5">
            <Copy bold size={17} lines={1}>{actionApp()!.title}</Copy>
            <Copy size={12} muted lines={1}>
              {actionApp()!.kind === "builtin"
                ? "内置小应用 · 离线本地存储"
                : `个人小应用 · 第 ${Math.max(1, actionApp()!.sourceRevision ?? 1)} 版`}
            </Copy>
          </View>
          <Button accessibilityLabel="关闭菜单" onPress={() => actionTargetId.set(null)}
            class="h-10 w-10 rounded-full bg-secondary items-center justify-center active:opacity-70">
            <ControlIcon name="close" size={16}/>
          </Button>
        </View>

        <Button testID="miniapp-sheet-open"
          onPress={() => {
            const target = actionApp()!;
            actionTargetId.set(null);
            openApp(target);
          }}
          class="min-h-12 rounded-2xl bg-primary px-4 flex-row items-center justify-between active:opacity-85">
          <View class="flex-row items-center gap-3">
            <ControlIcon name="apps" size={18} inverted/>
            <Copy size={15} bold class="text-primary-foreground">打开小应用</Copy>
          </View>
          <ControlIcon name="chevron" size={16} inverted/>
        </Button>

        <Button testID="miniapp-sheet-pin"
          onPress={() => {
            const target = actionApp()!;
            actionTargetId.set(null);
            void toggleMiniAppPinned(target.id);
          }}
          class="min-h-12 rounded-2xl bg-secondary px-4 flex-row items-center justify-between active:opacity-75">
          <View class="flex-row items-center gap-3">
            <ControlIcon name="pin" size={18} tone={actionApp()!.pinnedToNow ? "link" : "default"}/>
            <Copy size={15} bold>{actionApp()!.pinnedToNow ? "从「此刻」取消置顶" : "置顶到「此刻」"}</Copy>
          </View>
          {actionApp()!.pinnedToNow ? <Copy size={12} bold class="text-obf-link">已置顶</Copy> : null}
        </Button>

        <Button testID="miniapp-sheet-cover"
          onPress={() => {
            const target = actionApp()!;
            actionTargetId.set(null);
            void toggleMiniAppHideCoverPreview(target.id);
          }}
          class="min-h-12 rounded-2xl bg-secondary px-4 flex-row items-center justify-between active:opacity-75">
          <View class="flex-row items-center gap-3">
            <ControlIcon name="eyeOff" size={18} tone={actionApp()!.hideCoverPreview ? "link" : "default"}/>
            <Copy size={15} bold>{actionApp()!.hideCoverPreview ? "显示封面预览" : "隐藏封面预览"}</Copy>
          </View>
          {actionApp()!.hideCoverPreview ? <Copy size={12} bold class="text-obf-link">已隐藏</Copy> : null}
        </Button>

        {actionApp()!.kind !== "builtin" ? <Button testID="miniapp-sheet-digest"
          onPress={() => {
            const target = actionApp()!;
            actionTargetId.set(null);
            void toggleMiniAppShareNowDigest(target.id);
          }}
          class="min-h-12 rounded-2xl bg-secondary px-4 flex-row items-center justify-between active:opacity-75">
          <View class="flex-row items-center gap-3 min-w-0 flex-1">
            <ControlIcon name="now" size={18} tone={actionApp()!.shareNowDigest ? "link" : "default"}/>
            <View class="gap-0.5 min-w-0 flex-1">
              <Copy size={15} bold lines={1}>在「此刻」展示数据摘要</Copy>
              <Copy size={11} muted lines={1}>仅本地计算进度，不上传模型</Copy>
            </View>
          </View>
          {actionApp()!.shareNowDigest ? <Copy size={12} bold class="text-obf-link">已授权</Copy> : null}
        </Button> : null}

        <Button testID="miniapp-sheet-link"
          onPress={() => {
            const target = actionApp()!;
            actionTargetId.set(null);
            void Clipboard.writeText(miniAppDeepLinkUrl(target.id))
              .then(() => hapticSuccess())
              .catch(() => {});
          }}
          class="min-h-12 rounded-2xl bg-secondary px-4 flex-row items-center justify-between active:opacity-75">
          <View class="flex-row items-center gap-3">
            <ControlIcon name="link" size={18} tone="default"/>
            <Copy size={15} bold>复制直达链接</Copy>
          </View>
          <Copy size={12} muted>快捷方式</Copy>
        </Button>

        {actionApp()!.kind !== "builtin" && actionApp()!.conversationId ? <Button testID="miniapp-sheet-origin"
          onPress={() => jumpToSourceMessage(actionApp()!)}
          class="min-h-12 rounded-2xl bg-secondary px-4 flex-row items-center justify-between active:opacity-75">
          <View class="flex-row items-center gap-3">
            <ControlIcon name="chat" size={18} tone="default"/>
            <Copy size={15} bold>查看来源对话</Copy>
          </View>
          <ControlIcon name="chevron" size={16} tone="muted"/>
        </Button> : null}

        {actionApp()!.kind !== "builtin" ? <Button testID="miniapp-sheet-unsave"
          onPress={() => {
            const target = actionApp()!;
            actionTargetId.set(null);
            void toggleMiniAppSaved(target.id);
          }}
          class="min-h-12 rounded-2xl bg-secondary px-4 flex-row items-center gap-3 active:opacity-75">
          <ControlIcon name="memory" size={18} tone="danger"/>
          <Copy size={15} bold class="text-destructive">移出小应用收藏</Copy>
        </Button> : null}
      </View> : null}
    </Sheet>
  </View>;
}
