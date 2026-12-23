import { platform, Scroll, signal, View, windowSize } from "nsh";
import { Button, Sheet } from "nsh/base";
import { BIFANG_COLORS } from "../assets";
import {
  computePlantStage,
  type RoomTheme,
  type ScenePreset,
  type TimeOverride,
  type WorldInteractTarget,
} from "../domain/world.ts";
import { CartridgeDeck, DeviceRadio } from "./CabinStations";
import { CabinShelf, TodoBoard, WorkTable } from "./CabinObjects";
import {
  addGoal,
  bifangColor,
  bifangFinish,
  bifangForm,
  changeRoomTheme,
  changeScenePreset,
  changeTimeOverride,
  hapticSelection,
  setBifangColor,
  setBifangFinish,
  setBifangForm,
  stepGoal,
  worldState,
} from "../store";
import { Action, ControlIcon, Copy, FormField } from "../ui";

const SCENE_PRESETS: readonly { key: ScenePreset; label: string; desc: string }[] = [
  { key: "cozy-cabin", label: "暖木海湾", desc: "暖木生活广场与开放式 3D 海湾小岛" },
  { key: "ai-office", label: "星空工坊", desc: "深色星夜工坊材质与全息光效主题" },
];

const ROOM_THEMES: readonly { key: RoomTheme; label: string; desc: string }[] = [
  { key: "warm-wood", label: "暖木小屋", desc: "松木地板与赤陶暖调" },
  { key: "nordic-mist", label: "北欧晨雾", desc: "浅橡木与灰蓝织物" },
  { key: "midnight-studio", label: "深夜工坊", desc: "深灰墙面与专注微光" },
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
    case "bookshelf": return "小屋书架";
    case "corkboard": return "待办墙";
    case "calendar": return "小屋日历";
    case "mirror": return "换装镜与装修";
    case "plant": return "长期目标花园";
    case "window": return "窗外天色";
  }
}

export function WorldInteractSheet(p: {
  target: Exclude<WorldInteractTarget, "bifang"> | null;
  onClose: () => void;
  clock: number;
  onOpen: (target: Exclude<WorldInteractTarget, "bifang">) => void;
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
    if (target === "cartridge") return <CartridgeDeck close={closeSheet}/>;
    if (target === "radio") return <DeviceRadio close={closeSheet}/>;
    if (target === "workbench") return <WorkTable close={closeSheet} open={p.onOpen} clock={p.clock}/>;
    if (target === "bookshelf") return <CabinShelf close={closeSheet}/>;
    if (target === "corkboard" || target === "calendar") {
      return <TodoBoard calendar={target === "calendar"} clock={p.clock}
        close={closeSheet} open={p.onOpen} celebrate={p.onCelebrate}/>;
    }
    const world = worldState();
    if (target === "mirror") {
      return <View class="gap-4">
        <View class="gap-2">
          <Copy size={13} bold muted>毕方主形象</Copy>
          <View class="flex-row rounded-2xl bg-secondary p-1 gap-1">
            {([
              { key: "mascot", label: "3D 毛绒小毕方" },
              { key: "chibi", label: "Q 版娘化毕方" },
            ] as const).map(item => {
              const active = () => bifangForm() === item.key;
              return <Button onPress={() => { hapticSelection(); setBifangForm(item.key); }}
                class={`flex-1 min-h-10 items-center justify-center rounded-xl active:opacity-70 ${active() ? "bg-card border border-border" : ""}`}>
                <Copy size={13} bold={active()} muted={!active()}>
                  {item.label}
                </Copy>
              </Button>;
            })}
          </View>
          <Copy size={11} muted>
            同屏只显示所选主形象；桌面端派出 ACP 会话时将由对应模型的娘化角色出场
          </Copy>
        </View>

        {bifangForm() === "mascot" ? <>
          <View class="gap-2">
            <Copy size={13} bold muted>毕方材质</Copy>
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

          <View class="gap-2">
            <Copy size={13} bold muted>毕方配色（箱庭内同步变色）</Copy>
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
        </> : null}

        <View class="gap-2">
          <Copy size={13} bold muted>箱庭场景</Copy>
          <View class="gap-2">
            {SCENE_PRESETS.map(s => {
              const active = () => (world.scenePreset ?? "cozy-cabin") === s.key;
              return <Button onPress={() => { hapticSelection(); changeScenePreset(s.key); }}
                class={`flex-row items-center justify-between rounded-2xl border px-3.5 py-2.5 active:opacity-70 ${active() ? "border-primary bg-accent/50" : "border-border bg-card"}`}>
                <View class="gap-0.5">
                  <Copy size={14} bold={active()}>{s.label}</Copy>
                  <Copy size={12} muted>{s.desc}</Copy>
                </View>
                {active() ? <ControlIcon name="check" size={18} tone="link"/> : null}
              </Button>;
            })}
          </View>
        </View>

        <View class="gap-2">
          <Copy size={13} bold muted>小屋装修风格</Copy>
          <View class="gap-2">
            {ROOM_THEMES.map(t => {
              const active = () => world.roomTheme === t.key;
              return <Button onPress={() => { hapticSelection(); changeRoomTheme(t.key); }}
                class={`flex-row items-center justify-between rounded-2xl border px-3.5 py-2.5 active:opacity-70 ${active() ? "border-primary bg-accent/50" : "border-border bg-card"}`}>
                <View class="gap-0.5">
                  <Copy size={14} bold={active()}>{t.label}</Copy>
                  <Copy size={12} muted>{t.desc}</Copy>
                </View>
                {active() ? <ControlIcon name="check" size={18} tone="link"/> : null}
              </Button>;
            })}
          </View>
        </View>
      </View>;
    }

    if (target === "plant") {
      const stage = computePlantStage(world.goals);
      const stageNames = ["刚发芽", "抽枝长叶", "含苞待放", "繁花盛开"] as const;
      return <View class="gap-4">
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
