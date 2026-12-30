import { effect, reduceMotion, signal, Text, View } from "nsh";
import type { TimeOfDay } from "../domain/world.ts";
import { BifangSprite } from "./BifangCompanion";

function splashPalette(timeOfDay?: TimeOfDay, isStarlight?: boolean) {
  if (isStarlight || timeOfDay === "night") {
    return {
      bg: "#0F182E",
      ringOuter: "rgba(103, 232, 249, 0.08)",
      ringInner: "rgba(103, 232, 249, 0.16)",
      title: "#F1F5F9",
      muted: "#94A3B8",
    };
  }
  if (timeOfDay === "evening") {
    return {
      bg: "#26203C",
      ringOuter: "rgba(252, 171, 117, 0.08)",
      ringInner: "rgba(252, 171, 117, 0.18)",
      title: "#FFF7ED",
      muted: "#D6C3B8",
    };
  }
  return {
    bg: "#EAF4FA",
    ringOuter: "rgba(56, 189, 248, 0.08)",
    ringInner: "rgba(47, 207, 216, 0.16)",
    title: "#1E293B",
    muted: "#64748B",
  };
}

export function WorldSplashOverlay(p: {
  visible: boolean;
  subtitle?: string;
  timeOfDay?: TimeOfDay;
  isStarlight?: boolean;
}) {
  const mounted = signal(p.visible);
  const pulse = signal(false);
  const hopTick = signal(0);
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let wasVisible = p.visible;

  effect(() => {
    const visible = p.visible;
    if (visible === wasVisible) return;
    wasVisible = visible;
    if (hideTimer !== undefined) {
      clearTimeout(hideTimer);
      hideTimer = undefined;
    }
    if (visible) {
      mounted.set(true);
      return;
    }
    if (reduceMotion()) {
      mounted.set(false);
      return;
    }
    hideTimer = setTimeout(() => {
      hideTimer = undefined;
      mounted.set(false);
    }, 540);
  });

  effect(() => {
    return () => {
      if (hideTimer !== undefined) {
        clearTimeout(hideTimer);
        hideTimer = undefined;
      }
    };
  });

  effect(() => {
    if (!p.visible || reduceMotion()) return;
    const pulseTimer = setInterval(() => pulse.set(!pulse()), 950);
    const hopTimer = setInterval(() => hopTick.set(hopTick() + 1), 1350);
    const firstPulse = setTimeout(() => pulse.set(true), 60);
    return () => {
      clearTimeout(firstPulse);
      clearInterval(pulseTimer);
      clearInterval(hopTimer);
    };
  });

  const palette = () => splashPalette(p.timeOfDay, p.isStarlight);
  const leaving = () => !p.visible;

  return <View class="absolute inset-0" style={{ pointerEvents: p.visible ? "auto" : "none" }}>
    {mounted() ? <View
      testID="world-splash-overlay"
      class="absolute inset-0 items-center justify-center"
      style={{
        backgroundColor: palette().bg,
        pointerEvents: p.visible ? "auto" : "none",
        opacity: leaving() ? 0 : 1,
        transform: leaving() && !reduceMotion() ? "scale(1.06)" : "scale(1)",
        transitionProperty: reduceMotion() ? "none" : "opacity, transform",
        transitionDuration: reduceMotion() ? 0 : 520,
        transitionTimingFunction: "ease-out",
      }}>
      <View class="items-center justify-center gap-4 pb-10">
        <View style={{ width: 220, height: 220, alignItems: "center", justifyContent: "center" }}>
          <View
            style={{
              position: "absolute",
              width: 210,
              height: 210,
              borderRadius: 105,
              backgroundColor: palette().ringOuter,
              transform: !reduceMotion() && pulse() ? "scale(1.16)" : "scale(0.96)",
              transitionProperty: reduceMotion() ? "none" : "transform",
              transitionTimingFunction: "spring(180, 18)",
            }}
          />
          <View
            style={{
              position: "absolute",
              width: 156,
              height: 156,
              borderRadius: 78,
              backgroundColor: palette().ringInner,
              transform: !reduceMotion() && pulse() ? "scale(1.10)" : "scale(0.98)",
              transitionProperty: reduceMotion() ? "none" : "transform",
              transitionTimingFunction: "spring(210, 20)",
            }}
          />
          <BifangSprite size={116} mood="done" hopTrigger={hopTick()}/>
        </View>
        <View class="items-center gap-1.5">
          <Text style={{ fontSize: 24, fontWeight: "bold", color: palette().title, letterSpacing: 1 }}>
            毕方世界
          </Text>
          <Text style={{ fontSize: 13, color: palette().muted }}>
            {p.subtitle ?? "正在唤醒你的海湾小岛…"}
          </Text>
        </View>
      </View>
    </View> : null}
  </View>;
}
