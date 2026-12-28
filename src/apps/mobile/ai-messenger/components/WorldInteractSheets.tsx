import { platform, Scroll, signal, View, windowSize } from "nsh";
import { Button, Sheet } from "nsh/base";
import { BIFANG_COLORS } from "../assets";
import {
  COMPANION_AVATARS,
  HAIR_STYLES,
  OUTFIT_PALETTES,
  OUTFIT_STYLES,
} from "../domain/appearance.ts";
import {
  computePlantStage,
  type RoomTheme,
  type ScenePreset,
  type TimeOverride,
  type WorldInteractTarget,
} from "../domain/world.ts";
import { CartridgeDeck, DeviceRadio } from "./CabinStations";
import { CabinShelf, TodoBoard, WorkTable } from "./CabinObjects";
import { DoorplateSheetBody, GuestbookSheetBody, MailboxSheetBody } from "./CabinRitualSheets";
import { activeCommunityMilestone } from "../domain/communityWorld.ts";
import type { CommunityTabKey } from "./CommunitySheet";
import {
  addGoal,
  bifangAvatar,
  bifangColor,
  bifangFinish,
  changeRoomTheme,
  changeScenePreset,
  changeTimeOverride,
  communitySnapshot,
  communityStatus,
  hapticSelection,
  playerCharacter,
  setBifangAvatar,
  setBifangColor,
  setBifangFinish,
  stepGoal,
  worldState,
} from "../store";
import { Action, ControlIcon, Copy, FormField } from "../ui";

const ISLAND_STYLES: readonly {
  key: RoomTheme;
  preset: ScenePreset;
  theme: RoomTheme;
  label: string;
  desc: string;
}[] = [
  { key: "warm-wood", preset: "cozy-cabin", theme: "warm-wood", label: "暖木海湾", desc: "暖木广场、青草与海湾日光" },
  { key: "nordic-mist", preset: "cozy-cabin", theme: "nordic-mist", label: "北欧晨雾", desc: "浅橡木、清冷灰蓝与晨雾色调" },
  { key: "midnight-studio", preset: "ai-office", theme: "midnight-studio", label: "星空工坊", desc: "深色星夜工坊材质与青蓝全息光效" },
];

const TIME_OPTIONS: readonly { key: TimeOverride; label: string }[] = [
  { key: "auto", label: "跟随真实时间" },
  { key: "morning", label: "清晨阳光" },
  { key: "afternoon", label: "午后晴空" },
  { key: "evening", label: "傍晚落日" },
  { key: "night", label: "深夜星空" },
];

function sheetTitle(target: Exclude<WorldInteractTarget, "bifang">): string {
  switch (target) {
    case "cartridge": return "小应用卡带机";
    case "radio": return "设备电台";
    case "workbench": return "毕方的工作台";
    case "bookshelf": return "小岛书架";
    case "corkboard": return "待办墙";
    case "calendar": return "小岛日历";
    case "mirror": return "装扮与小岛风格";
    case "plant": return "长期目标花园";
    case "meeting": return "圆桌会议室";
    case "window": return "窗外天色";
    case "door": return "出门去公共小岛";
    case "doorplate": return "小屋门牌";
    case "mailbox": return "门廊信箱";
    case "guestbook": return "串门留言本";
  }
}

export function WorldInteractSheet(p: {
  target: Exclude<WorldInteractTarget, "bifang"> | null;
  onClose: () => void;
  clock: number;
  onOpen: (target: Exclude<WorldInteractTarget, "bifang">) => void;
  onOpenCommunity?: (tab?: CommunityTabKey, chatSpace?: string) => void;
  onOpenCreator?: () => void;
  onGoOutside?: () => void;
  onCelebrate: (speech: string) => void;
}) {
  const goalDraft = signal("");

  const open = () => p.target !== null;
  const maxHeight = () => Math.round(windowSize().height * 0.68);

  function closeSheet() {
    p.onClose();
  }

  function handleAddGoal() {
    const text = goalDraft().trim();
    if (!text) return;
    addGoal(text, 4);
    goalDraft.set("");
    p.onCelebrate("新目标种下啦，我们一步步把它养大～");
  }

  function handleStepGoal(goalId: string) {
    stepGoal(goalId);
    p.onCelebrate("太棒了！小植物又长高了一截～");
  }

  function renderBody(target: Exclude<WorldInteractTarget, "bifang">) {
    if (target === "doorplate") {
      return <DoorplateSheetBody
        onClose={closeSheet}
        onGoOutside={() => p.onGoOutside?.()}
        onOpenTarget={next => p.onOpen(next)}
      />;
    }
    if (target === "mailbox") {
      return <MailboxSheetBody
        onClose={closeSheet}
        onOpenCommunity={p.onOpenCommunity}
      />;
    }
    if (target === "guestbook") {
      return <GuestbookSheetBody/>;
    }
    if (target === "door") {
      return <View class="gap-3">
        <Copy size={13} muted>推开海景小屋的木门，前往公共小岛和其他伙伴一起溜达吧。</Copy>
        <Action
          title="出门去公共小岛"
          onPress={() => {
            closeSheet();
            p.onGoOutside?.();
          }}
        />
      </View>;
    }
    if (target === "cartridge") return <CartridgeDeck close={closeSheet}/>;
    if (target === "radio") {
      return <View class="gap-3">
        {communityStatus().connected && p.onOpenCommunity ? (
          <Button
            onPress={() => {
              hapticSelection();
              closeSheet();
              p.onOpenCommunity?.("lobby");
            }}
            class="rounded-2xl border border-border/70 bg-accent/60 px-3.5 py-3 flex-row items-center justify-between gap-2 active:opacity-75">
            <View class="gap-0.5 flex-1 min-w-0">
              <Copy size={13} bold lines={1}>社区传讯信箱 · 私聊与 @提及</Copy>
              <Copy size={11} muted lines={1}>直达大厅与私聊会话</Copy>
            </View>
            <ControlIcon name="chevron" size={15} tone="link"/>
          </Button>
        ) : null}
        <DeviceRadio close={closeSheet}/>
      </View>;
    }
    if (target === "meeting") {
      return <View class="gap-3">
        <Copy size={13} muted>
          圆桌会议室连接 OpenBitFun 社区大厅群聊、热议话题串与每日场务摘要。
        </Copy>
        <Action
          title={communityStatus().connected ? "进入社区大厅" : "连接社区"}
          onPress={() => {
            closeSheet();
            p.onOpenCommunity?.("lobby");
          }}
        />
      </View>;
    }
    if (target === "workbench") return <WorkTable close={closeSheet} open={p.onOpen} clock={p.clock}/>;
    if (target === "bookshelf") return <CabinShelf close={closeSheet}/>;
    if (target === "corkboard" || target === "calendar") {
      const cSnap = communitySnapshot();
      return <View class="gap-3">
        {target === "corkboard" && cSnap && cSnap.issues.length > 0 && p.onOpenCommunity ? (
          <Button
            onPress={() => {
              hapticSelection();
              closeSheet();
              p.onOpenCommunity?.("issues");
            }}
            class="rounded-2xl border border-border/70 bg-accent/60 px-3.5 py-2.5 flex-row items-center justify-between active:opacity-75">
            <Copy size={12} bold class="text-obf-link">{`查看 ${cSnap.issues.length} 条社区议题`}</Copy>
            <ControlIcon name="chevron" size={14} tone="link"/>
          </Button>
        ) : null}
        <TodoBoard calendar={target === "calendar"} clock={p.clock}
          close={closeSheet} open={p.onOpen} celebrate={p.onCelebrate}/>
      </View>;
    }
    const world = worldState();
    if (target === "mirror") {
      const isStarlight = () =>
        (world.scenePreset ?? "cozy-cabin") === "ai-office" || world.roomTheme === "midnight-studio";
      const curAvatar = () => bifangAvatar();
      return <View class="gap-4">
        <View class="gap-2">
          <Copy size={13} bold muted>主角造型</Copy>
          <Button
            testID="mirror-open-creator"
            onPress={() => {
              hapticSelection();
              closeSheet();
              p.onOpenCreator?.();
            }}
            class="rounded-2xl border border-primary/50 bg-accent/55 px-3.5 py-3 flex-row items-center justify-between gap-3 active:opacity-75">
            <View class="flex-row items-center gap-2.5 flex-1 min-w-0">
              <View class="flex-row items-center">
                <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: playerCharacter().skinColor, borderWidth: 1.5, borderColor: "#FFFFFF" }}/>
                <View style={{ width: 22, height: 22, borderRadius: 11, marginLeft: -8, backgroundColor: playerCharacter().hairColor, borderWidth: 1.5, borderColor: "#FFFFFF" }}/>
                <View style={{ width: 22, height: 22, borderRadius: 11, marginLeft: -8, backgroundColor: (OUTFIT_PALETTES.find(pl => pl.id === playerCharacter().outfitPaletteId) ?? OUTFIT_PALETTES[0]).topHex, borderWidth: 1.5, borderColor: "#FFFFFF" }}/>
              </View>
              <View class="flex-1 min-w-0 gap-0.5">
                <Copy size={14} bold lines={1}>进入 3D 换装间</Copy>
                <Copy size={11} muted lines={1}>
                  {`${HAIR_STYLES.find(h => h.id === playerCharacter().hairStyle)?.name ?? "波波头"} · ${OUTFIT_STYLES.find(o => o.id === playerCharacter().outfitStyle)?.name ?? "针织开衫"}`}
                </Copy>
              </View>
            </View>
            <ControlIcon name="chevron" size={16} tone="link"/>
          </Button>
        </View>

        <View class="gap-2">
          <Copy size={13} bold muted>毕方形象</Copy>
          <View class="flex-row flex-wrap gap-2">
            {COMPANION_AVATARS.map(opt => {
              const active = () => curAvatar() === opt.id;
              return <Button
                testID={`mirror-avatar-${opt.id}`}
                onPress={() => { hapticSelection(); setBifangAvatar(opt.id); }}
                class={`min-h-12 flex-row items-center gap-2 rounded-2xl px-3 py-2 bg-card border active:opacity-70 ${active() ? "border-primary bg-accent/40" : "border-border"}`}
                style={{ width: "48%" }}>
                <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: opt.swatchHex }}/>
                <View class="flex-1 min-w-0">
                  <Copy size={12} bold={active()} lines={1}>{opt.name}</Copy>
                  <Copy size={10} muted lines={1}>{opt.subtitle}</Copy>
                </View>
              </Button>;
            })}
          </View>
        </View>

        <View class="gap-2">
          <Copy size={13} bold muted>团子材质</Copy>
          <View class="flex-row rounded-2xl bg-secondary p-1 gap-1">
            {(["plush", "smooth"] as const).map(item => {
              const active = () => bifangFinish() === item;
              return <Button onPress={() => { hapticSelection(); setBifangFinish(item); }}
                class={`flex-1 min-h-10 items-center justify-center rounded-xl active:opacity-70 ${active() ? "bg-card border border-border" : ""}`}>
                <Copy size={13} bold={active()} muted={!active()}>
                  {item === "plush" ? "3D 毛绒" : "3D 光滑"}
                </Copy>
              </Button>;
            })}
          </View>
        </View>

        {curAvatar() === "bifang" ? (
          <View class="gap-2">
            <Copy size={13} bold muted>毕方配色</Copy>
            <View class="flex-row flex-wrap gap-2">
              {BIFANG_COLORS.map(opt => {
                const active = () => bifangColor() === opt.key;
                return <Button onPress={() => { hapticSelection(); setBifangColor(opt.key); }}
                  class={`min-h-10 flex-row items-center gap-2 rounded-2xl px-3 py-2 bg-card border active:opacity-70 ${active() ? "border-primary" : "border-border"}`}
                  style={{ width: "31%" }}>
                  <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: opt.hex }}/>
                  <Copy size={12} bold={active()} lines={1} class="flex-1">{opt.name}</Copy>
                </Button>;
              })}
            </View>
          </View>
        ) : null}

        <View class="gap-2">
          <Copy size={13} bold muted>小岛风格</Copy>
          <View class="gap-2">
            {ISLAND_STYLES.map(opt => {
              const active = () => opt.key === "midnight-studio"
                ? isStarlight()
                : !isStarlight() && world.roomTheme === opt.key;
              return <Button onPress={() => {
                hapticSelection();
                changeScenePreset(opt.preset);
                changeRoomTheme(opt.theme);
              }}
                class={`flex-row items-center justify-between rounded-2xl border px-3.5 py-2.5 active:opacity-70 ${active() ? "border-primary bg-accent/50" : "border-border bg-card"}`}>
                <View class="gap-0.5">
                  <Copy size={14} bold={active()}>{opt.label}</Copy>
                  <Copy size={12} muted>{opt.desc}</Copy>
                </View>
                {active() ? <ControlIcon name="check" size={18} tone="link"/> : null}
              </Button>;
            })}
          </View>
        </View>
      </View>;
    }

    if (target === "plant") {
      const cSnap = communitySnapshot();
      const activeMs = cSnap ? activeCommunityMilestone(cSnap) : null;
      const stage = computePlantStage(world.goals);
      const stageNames = ["刚发芽", "抽枝长叶", "含苞待放", "繁花盛开"] as const;
      return <View class="gap-4">
        {activeMs && p.onOpenCommunity ? (
          <Button
            onPress={() => {
              hapticSelection();
              closeSheet();
              p.onOpenCommunity?.("roadmap");
            }}
            class="rounded-2xl border border-border/70 bg-accent/60 px-3.5 py-3 flex-row items-center justify-between gap-2 active:opacity-75">
            <View class="gap-0.5 flex-1 min-w-0">
              <Copy size={13} bold lines={1}>{`社区版本里程碑 · ${activeMs.version || activeMs.title}`}</Copy>
              <Copy size={11} muted lines={1}>
                {activeMs.issueCount > 0 ? `已完成 ${activeMs.closedCount}/${activeMs.issueCount} 项议题` : "正在规划中"}
              </Copy>
            </View>
            <ControlIcon name="chevron" size={15} tone="link"/>
          </Button>
        ) : null}
        <View class="rounded-2xl bg-accent/60 p-3.5 flex-row items-center justify-between">
          <View class="flex-row items-center gap-2.5">
            <ControlIcon name="leaf" size={20} tone="accent"/>
            <View class="gap-0.5">
              <Copy bold size={15}>成长阶段：{stageNames[stage]}</Copy>
              <Copy size={12} muted>现实中的每一步进展，都会让花园里的植物真实成长</Copy>
            </View>
          </View>
        </View>

        <View class="gap-2">
          {world.goals.map(g => {
            const done = g.progress >= g.maxSteps;
            return <View class="rounded-2xl border border-border bg-card p-3 gap-2">
              <View class="flex-row items-center justify-between gap-2">
                <Copy bold size={14} class="flex-1">{g.title}</Copy>
                <Copy size={12} muted>{g.progress}/{g.maxSteps}</Copy>
              </View>
              <View class="h-2 rounded-full bg-secondary overflow-hidden">
                <View class="h-2 rounded-full bg-obf-link" style={{ width: `${Math.round((g.progress / g.maxSteps) * 100)}%` }}/>
              </View>
              <View class="flex-row justify-end">
                <Action
                  variant={done ? "secondary" : "primary"}
                  title={done ? "已达成" : "推进一小步"}
                  disabled={done}
                  onPress={() => handleStepGoal(g.id)}
                />
              </View>
            </View>;
          })}
        </View>

        <View class="gap-2">
          <FormField
            label="种下新的长期目标"
            value={goalDraft()}
            onChange={v => goalDraft.set(v)}
            placeholder="例如：本周完成 3 次运动 / 读完一本书"
          />
          <Action variant="secondary" title="添加目标" disabled={!goalDraft().trim()} onPress={handleAddGoal}/>
        </View>
      </View>;
    }

    // window
    return <View class="gap-4">
      <Copy size={13} muted>
        窗外与天色默认跟随现实本地时间呈现晨光、午后、暮色与夜景。你也可以手动切换预览不同时段的光影：
      </Copy>
      <View class="gap-2">
        {TIME_OPTIONS.map(opt => {
          const active = () => world.timeOverride === opt.key;
          return <Button onPress={() => { hapticSelection(); changeTimeOverride(opt.key); }}
            class={`flex-row items-center justify-between rounded-2xl border px-3.5 py-2.5 active:opacity-70 ${active() ? "border-primary bg-accent/50" : "border-border bg-card"}`}>
            <Copy size={14} bold={active()}>{opt.label}</Copy>
            {active() ? <ControlIcon name="check" size={18} tone="link"/> : null}
          </Button>;
        })}
      </View>
    </View>;
  }

  return <Sheet
    open={open()}
    side="bottom"
    closeOnSwipe
    closeOnBackdropPress
    accessibilityLabel={p.target ? sheetTitle(p.target) : "互动"}
    onOpenChange={e => { if (!e.open) closeSheet(); }}
    popupClass={`rounded-t-[30px] border-t border-border/60 ${platform.os === "ios" ? "bg-background/85" : "bg-card"}`}
    popupStyle={{ maxHeight: maxHeight(), backdropFilter: "blur(24px)" }}
    backdropClass="bg-foreground/20">
    {p.target ? <View class="pt-3 pb-[env(safe-area-inset-bottom)]">
      <View class="items-center pb-2">
        <View class="h-1 w-10 rounded-full bg-border"/>
      </View>
      <View class="flex-row items-center justify-between px-5 pb-3 border-b border-border">
        <Copy bold size={18}>{sheetTitle(p.target)}</Copy>
        <Button testID="world-sheet-close" accessibilityLabel="关闭" onPress={closeSheet}
          class={`h-9 w-9 rounded-full items-center justify-center active:opacity-60 ${platform.os === "ios" ? "" : "bg-secondary"}`}
          style={platform.os === "ios" ? { glassEffect: "regular", overflow: "hidden" } : undefined}>
          <ControlIcon name="close" size={16} tone="muted"/>
        </Button>
      </View>
      <Scroll keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" style={{ maxHeight: maxHeight() - 78 }} contentClass="px-5 py-4 pb-6">
        {renderBody(p.target)}
      </Scroll>
    </View> : null}
  </Sheet>;
}
