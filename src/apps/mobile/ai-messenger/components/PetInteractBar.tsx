import { platform, safeArea, View } from "nsh";
import { Button } from "nsh/base";
import type { PetActionKind } from "../domain/petReactions.ts";
import type { WorldSpace } from "../domain/world.ts";
import { hapticSelection } from "../store";
import { ControlIcon, Copy } from "../ui";

export function PetInteractBar(p: {
  open: boolean;
  space: WorldSpace;
  onAction: (kind: PetActionKind) => void;
  onPhoto: () => void;
  onClose: () => void;
}) {
  if (!p.open) return null;
  const isIOS = platform.os === "ios";
  const barClass = isIOS
    ? "rounded-full border border-border/70 bg-card/85 px-2 py-1.5 flex-row items-center gap-1"
    : "rounded-full border border-border/70 bg-card/95 px-2 py-1.5 flex-row items-center gap-1";

  const items: { key: PetActionKind | "photo"; label: string }[] = [
    { key: "pet", label: "摸摸头" },
    { key: "feed", label: "投喂" },
    { key: "play", label: "逗玩" },
    ...(p.space === "island" ? [{ key: "wave" as const, label: "打招呼" }] : []),
    { key: "photo", label: "拍照" },
  ];

  return <View
    testID="pet-interact-bar"
    style={{
      position: "absolute",
      left: 0,
      right: 0,
      bottom: Math.max(82, safeArea().bottom + 78),
      alignItems: "center",
      pointerEvents: "box-none",
    }}>
    <View
      class={barClass}
      style={isIOS ? { glassEffect: "regular" as const } : { boxShadow: "0 10px 24px rgba(0,0,0,0.16)" }}>
      {items.map(it => (
        <Button
          testID={`pet-action-${it.key}`}
          onPress={() => {
            hapticSelection();
            if (it.key === "photo") p.onPhoto();
            else p.onAction(it.key);
          }}
          class="min-h-8 rounded-full px-3 items-center justify-center active:opacity-65">
          <Copy size={12} bold>{it.label}</Copy>
        </Button>
      ))}
      <View class="w-[1px] h-4 bg-border/60 mx-0.5"/>
      <Button
        accessibilityLabel="收起互动条"
        onPress={() => { hapticSelection(); p.onClose(); }}
        class="h-7 w-7 rounded-full items-center justify-center active:opacity-60">
        <ControlIcon name="close" size={13} tone="muted"/>
      </Button>
    </View>
  </View>;
}
