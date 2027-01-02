import { platform, safeArea, Scroll, signal, View, windowSize } from "nsh";
import { Button } from "nsh/base";
import {
  ACCESSORY_STYLES,
  EYE_COLORS,
  FACE_STYLES,
  HAIR_COLORS,
  HAIR_STYLES,
  OUTFIT_PALETTES,
  OUTFIT_STYLES,
  SKIN_TONES,
  randomizePlayerCharacter,
} from "../domain/appearance.ts";
import { hapticSelection, playerCharacter, setPlayerCharacter } from "../store";
import { ControlIcon, Copy } from "../ui";

type CreatorTab = "hair" | "face" | "skin" | "outfit" | "accessory";

const TABS: readonly { key: CreatorTab; label: string }[] = [
  { key: "hair", label: "发型" },
  { key: "face", label: "五官" },
  { key: "skin", label: "肤色" },
  { key: "outfit", label: "穿搭" },
  { key: "accessory", label: "配饰" },
];

export function creatorDrawerHeight() {
  return Math.round(Math.min(415, Math.max(300, windowSize().height * 0.47))) + Math.max(12, safeArea().bottom);
}

export function CharacterCreatorOverlay(p: {
  open: boolean;
  firstTime: boolean;
  closeup?: boolean;
  walking?: boolean;
  onToggleWalk?: () => void;
  onToggleCloseup?: () => void;
  onCameraHint?: (closeup: boolean) => void;
  onConfirm: () => void;
  onCancel?: () => void;
}) {
  const activeTab = signal<CreatorTab>("hair");
  const isIOS = platform.os === "ios";
  const glassStyle = isIOS
    ? { glassEffect: "regular" as const }
    : {};
  const glassClass = isIOS
    ? "border border-white/55 bg-card/75"
    : "bg-card/90 border border-border/70";

  if (!p.open) return null;

  return <View
    testID="character-creator-overlay"
    class="absolute inset-0 flex-col justify-between"
    style={{ pointerEvents: "box-none" }}>
    {/* Top floating header (transparent touch area below for 360° turntable rotation) */}
    <View
      style={{
        paddingTop: Math.max(14, safeArea().top + 8),
        paddingLeft: Math.max(16, safeArea().left + 10),
        paddingRight: Math.max(16, safeArea().right + 10),
        pointerEvents: "box-none",
      }}
      class="gap-2">
      <View class="flex-row items-center justify-between" style={{ pointerEvents: "box-none" }}>
        <View
          class={`h-10 rounded-full px-4 flex-row items-center gap-2 ${glassClass}`}
          style={glassStyle}>
          <ControlIcon name="palette" size={16} tone="link"/>
          <Copy size={14} bold>{p.firstTime ? "打造你的海岛形象" : "小屋试衣间"}</Copy>
        </View>
        <View class="flex-row items-center gap-1.5" style={{ pointerEvents: "box-none" }}>
          {p.onToggleCloseup ? (
            <Button
              testID="creator-zoom-toggle"
              accessibilityLabel={p.closeup ? "切换全身预览" : "切换脸部近景"}
              onPress={() => {
                hapticSelection();
                p.onToggleCloseup?.();
              }}
              class={`h-10 rounded-full px-3 flex-row items-center gap-1 active:opacity-70 ${glassClass}`}
              style={glassStyle}>
              <ControlIcon name={p.closeup ? "zoomOut" : "zoomIn"} size={14}/>
              <Copy size={12} bold>{p.closeup ? "全身" : "近景"}</Copy>
            </Button>
          ) : null}
          <Button
            testID="creator-randomize"
            accessibilityLabel="随机搭配"
            onPress={() => {
              hapticSelection();
              setPlayerCharacter(randomizePlayerCharacter());
            }}
            class={`h-10 rounded-full px-3.5 flex-row items-center gap-1.5 active:opacity-70 ${glassClass}`}
            style={glassStyle}>
            <Copy size={13} bold>随机搭配</Copy>
          </Button>
        </View>
      </View>

      <View class="flex-row items-center justify-center gap-2" style={{ pointerEvents: "box-none" }}>
        <View class="rounded-full px-3 py-1 border border-white/40"
          style={{ pointerEvents: "none", backgroundColor: "rgba(20, 48, 47, 0.46)" }}>
          <Copy size={11} class="text-white">左右滑动旋转 · 点击挥手</Copy>
        </View>
        {!p.closeup && p.onToggleWalk ? (
          <Button
            testID="creator-walk-toggle"
            accessibilityLabel={p.walking ? "停止试走" : "预览走路动作"}
            onPress={() => { hapticSelection(); p.onToggleWalk?.(); }}
            class="h-9 rounded-full px-3 flex-row items-center gap-1 active:opacity-70"
            style={{ backgroundColor: p.walking ? "#D1EEE8" : "#FFFFFF" }}>
            <ControlIcon name={p.walking ? "stop" : "walk"} size={15} tone="link"/>
            <Copy size={12} bold>{p.walking ? "站好" : "试走"}</Copy>
          </Button>
        ) : null}
      </View>
    </View>

    {/* Bottom cozy rounded customization drawer */}
    <View
      testID="creator-drawer"
      class="rounded-t-3xl bg-card/95 border-t border-border/80 px-4 pt-3.5"
      style={{
        height: creatorDrawerHeight(),
        width: "100%", maxWidth: 560, alignSelf: "center",
        paddingBottom: Math.max(16, safeArea().bottom + 8),
        boxShadow: "0 -12px 32px rgba(0, 0, 0, 0.14)",
      }}>
      {/* Handle bar */}
      <View class="items-center mb-2.5">
        <View class="h-1 w-10 rounded-full bg-border"/>
      </View>

      {/* 5 Category Tabs */}
      <View class="flex-row rounded-2xl bg-secondary p-1 gap-1 mb-3">
        {TABS.map(tab => {
          const active = () => activeTab() === tab.key;
          return <Button
            testID={`creator-tab-${tab.key}`}
            onPress={() => {
              hapticSelection();
              activeTab.set(tab.key);
              p.onCameraHint?.(tab.key === "hair" || tab.key === "face" || tab.key === "skin");
            }}
            class={`flex-1 min-h-9 items-center justify-center rounded-xl active:opacity-75 ${active() ? "bg-card border border-border/80" : ""}`}>
            <Copy size={13} bold={active()} muted={!active()}>{tab.label}</Copy>
          </Button>;
        })}
      </View>

      {/* Scrollable Option Area */}
      <Scroll class="flex-1">
        <View class="pb-3 gap-4">
          {activeTab() === "hair" ? (
            <View class="gap-3">
              <View class="gap-1.5">
                <Copy size={12} bold muted>发型款式</Copy>
                <View class="flex-row flex-wrap gap-1.5">
                  {HAIR_STYLES.map(opt => {
                    const selected = () => playerCharacter().hairStyle === opt.id;
                    return <Button
                      testID={`creator-hair-${opt.id}`}
                      onPress={() => { hapticSelection(); setPlayerCharacter({ hairStyle: opt.id }); }}
                      class={`min-h-10 items-center justify-center rounded-2xl px-1.5 border active:opacity-75 ${selected() ? "border-primary bg-accent/60" : "border-border bg-secondary/45"}`}
                      style={{ width: "23.5%" }}>
                      <Copy size={11} bold={selected()} lines={1}>{opt.name}</Copy>
                    </Button>;
                  })}
                </View>
              </View>

              <View class="gap-1.5">
                <Copy size={12} bold muted>发色</Copy>
                <View class="flex-row flex-wrap gap-2">
                  {HAIR_COLORS.map(sw => {
                    const selected = () => playerCharacter().hairColor.toLowerCase() === sw.hex.toLowerCase();
                    return <Button
                      testID={`creator-hair-color-${sw.id}`}
                      onPress={() => { hapticSelection(); setPlayerCharacter({ hairColor: sw.hex }); }}
                      class="items-center gap-0.5 active:opacity-75"
                      style={{ width: "22.5%" }}>
                      <View
                        class="items-center justify-center rounded-full"
                        style={{
                          width: 34,
                          height: 34,
                          borderWidth: selected() ? 2.5 : 1,
                          borderColor: selected() ? "#2E8C86" : "rgba(0,0,0,0.12)",
                          padding: 2,
                        }}>
                        <View class="flex-1 self-stretch rounded-full" style={{ backgroundColor: sw.hex }}/>
                      </View>
                      <Copy size={10} bold={selected()} muted={!selected()} lines={1}>{sw.name}</Copy>
                    </Button>;
                  })}
                </View>
              </View>
            </View>
          ) : null}

          {activeTab() === "face" ? (
            <View class="gap-4">
              <View class="gap-2">
                <Copy size={12} bold muted>眉眼表情</Copy>
                <View class="flex-row flex-wrap gap-2">
                  {FACE_STYLES.map(opt => {
                    const selected = () => playerCharacter().faceStyle === opt.id;
                    return <Button
                      testID={`creator-face-${opt.id}`}
                      onPress={() => { hapticSelection(); setPlayerCharacter({ faceStyle: opt.id }); }}
                      class={`min-h-11 items-center justify-center rounded-2xl px-2 border active:opacity-75 ${selected() ? "border-primary bg-accent/60" : "border-border bg-secondary/45"}`}
                      style={{ width: "31%" }}>
                      <Copy size={12} bold={selected()} lines={1}>{opt.name}</Copy>
                    </Button>;
                  })}
                </View>
              </View>

              <View class="gap-2">
                <Copy size={12} bold muted>瞳色</Copy>
                <View class="flex-row flex-wrap gap-2.5">
                  {EYE_COLORS.map(sw => {
                    const selected = () => playerCharacter().eyeColor.toLowerCase() === sw.hex.toLowerCase();
                    return <Button
                      testID={`creator-eye-color-${sw.id}`}
                      onPress={() => { hapticSelection(); setPlayerCharacter({ eyeColor: sw.hex }); }}
                      class="items-center gap-1 active:opacity-75"
                      style={{ width: "30%" }}>
                      <View
                        class="items-center justify-center rounded-full"
                        style={{
                          width: 42,
                          height: 42,
                          borderWidth: selected() ? 2.5 : 1,
                          borderColor: selected() ? "#2E8C86" : "rgba(0,0,0,0.12)",
                          padding: 2,
                        }}>
                        <View class="flex-1 self-stretch rounded-full" style={{ backgroundColor: sw.hex }}/>
                      </View>
                      <Copy size={11} bold={selected()} muted={!selected()} lines={1}>{sw.name}</Copy>
                    </Button>;
                  })}
                </View>
              </View>
            </View>
          ) : null}

          {activeTab() === "skin" ? (
            <View class="gap-2.5">
              <Copy size={12} bold muted>肤色</Copy>
              <View class="flex-row flex-wrap gap-3">
                {SKIN_TONES.map(sw => {
                  const selected = () => playerCharacter().skinColor.toLowerCase() === sw.hex.toLowerCase();
                  return <Button
                    testID={`creator-skin-${sw.id}`}
                    onPress={() => { hapticSelection(); setPlayerCharacter({ skinColor: sw.hex }); }}
                    class="items-center gap-1.5 py-1 active:opacity-75"
                    style={{ width: "30%" }}>
                    <View
                      class="items-center justify-center rounded-full"
                      style={{
                        width: 52,
                        height: 52,
                        borderWidth: selected() ? 3 : 1,
                        borderColor: selected() ? "#2E8C86" : "rgba(0,0,0,0.12)",
                        padding: 3,
                      }}>
                      <View class="flex-1 self-stretch rounded-full" style={{ backgroundColor: sw.hex }}/>
                    </View>
                    <Copy size={12} bold={selected()} muted={!selected()} lines={1}>{sw.name}</Copy>
                  </Button>;
                })}
              </View>
            </View>
          ) : null}

          {activeTab() === "outfit" ? (
            <View class="gap-3">
              <View class="gap-1.5">
                <Copy size={12} bold muted>服装款式</Copy>
                <View class="flex-row flex-wrap gap-2">
                  {OUTFIT_STYLES.map(opt => {
                    const selected = () => playerCharacter().outfitStyle === opt.id;
                    return <Button
                      testID={`creator-outfit-${opt.id}`}
                      onPress={() => { hapticSelection(); setPlayerCharacter({ outfitStyle: opt.id }); }}
                      class={`min-h-10 items-center justify-center rounded-2xl px-2 border active:opacity-75 ${selected() ? "border-primary bg-accent/60" : "border-border bg-secondary/45"}`}
                      style={{ width: "31%" }}>
                      <Copy size={12} bold={selected()} lines={1}>{opt.name}</Copy>
                    </Button>;
                  })}
                </View>
              </View>

              <View class="gap-1.5">
                <Copy size={12} bold muted>服装配色</Copy>
                <View class="flex-row flex-wrap gap-2">
                  {OUTFIT_PALETTES.map(pal => {
                    const selected = () => playerCharacter().outfitPaletteId === pal.id;
                    return <Button
                      testID={`creator-palette-${pal.id}`}
                      onPress={() => { hapticSelection(); setPlayerCharacter({ outfitPaletteId: pal.id }); }}
                      class="items-center gap-0.5 active:opacity-75"
                      style={{ width: "22.5%" }}>
                      <View
                        class="flex-row overflow-hidden rounded-full"
                        style={{
                          width: 34,
                          height: 34,
                          borderWidth: selected() ? 2.5 : 1,
                          borderColor: selected() ? "#2E8C86" : "rgba(0,0,0,0.12)",
                        }}>
                        <View class="flex-1" style={{ backgroundColor: pal.topHex }}/>
                        <View class="flex-1" style={{ backgroundColor: pal.bottomHex }}/>
                      </View>
                      <Copy size={10} bold={selected()} muted={!selected()} lines={1}>{pal.name}</Copy>
                    </Button>;
                  })}
                </View>
              </View>
            </View>
          ) : null}

          {activeTab() === "accessory" ? (
            <View class="gap-2.5">
              <Copy size={12} bold muted>头饰与眼镜</Copy>
              <View class="flex-row flex-wrap gap-2">
                {ACCESSORY_STYLES.map(opt => {
                  const selected = () => playerCharacter().accessory === opt.id;
                  return <Button
                    testID={`creator-acc-${opt.id}`}
                    onPress={() => { hapticSelection(); setPlayerCharacter({ accessory: opt.id }); }}
                    class={`min-h-12 items-center justify-center rounded-2xl px-3 border active:opacity-75 ${selected() ? "border-primary bg-accent/60" : "border-border bg-secondary/45"}`}
                    style={{ width: "48%" }}>
                    <Copy size={13} bold={selected()} lines={1}>{opt.name}</Copy>
                  </Button>;
                })}
              </View>
            </View>
          ) : null}
        </View>
      </Scroll>

      {/* Bottom Action Bar */}
      <View class="pt-2.5 flex-row gap-2.5">
        {p.onCancel ? (
          <Button
            testID={p.firstTime ? "world-back-to-messages" : "creator-cancel"}
            onPress={() => { hapticSelection(); p.onCancel?.(); }}
            class="h-12 px-5 rounded-full bg-secondary items-center justify-center active:opacity-75">
            <Copy size={14} bold muted>{p.firstTime ? "返回消息" : "取消"}</Copy>
          </Button>
        ) : null}
        <Button
          testID="creator-confirm"
          onPress={() => { hapticSelection(); p.onConfirm(); }}
          class="flex-1 h-12 rounded-full bg-primary items-center justify-center active:opacity-85">
          <Copy size={15} bold class="text-primary-foreground">
            {p.firstTime ? "完成创建，入住小屋" : "保存造型"}
          </Copy>
        </Button>
      </View>
    </View>
  </View>;
}
