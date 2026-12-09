import { effect, Image, signal, View } from "nsh";
import { mascotForAgent, orbColorForMood, type BifangMood } from "../assets";
import { hapticImpact } from "../store";
import type { State } from "../domain/types";
import { Copy } from "./Primitives";

const PET_QUIPS = [
  "毛绒绒充能完毕！随时出发",
  "天线球亮着呢，有事直接叫我",
  "刚巡检了一圈，工作站也在待命",
  "揉揉头很开心，今天也要顺顺利利！"
];

export function BifangSprite(p: {
  agentId?: string;
  mood?: BifangMood;
  size?: number;
  hopTrigger?: number;
  interactive?: boolean;
  onPet?: (quip: string) => void;
}) {
  const phase = signal<"rest" | "jump" | "land">("rest");
  const happyFlash = signal(false);
  const petIdx = signal(0);
  const size = () => p.size ?? 88;
  const effectiveMood = (): BifangMood => happyFlash() ? "done" : (p.mood ?? "idle");

  function playJump(withFlash = false) {
    phase.set("jump");
    if (withFlash) happyFlash.set(true);
    setTimeout(() => phase.set("land"), 180);
    setTimeout(() => phase.set("rest"), 360);
    if (withFlash) setTimeout(() => happyFlash.set(false), 950);
  }

  let prevTrigger: number | undefined = undefined;
  effect(() => {
    const trigger = p.hopTrigger;
    if (trigger !== undefined && prevTrigger !== undefined && trigger !== prevTrigger) {
      playJump(false);
    }
    prevTrigger = trigger;
  });

  function handlePress() {
    if (!p.interactive) return;
    hapticImpact();
    playJump(true);
    const nextIdx = (petIdx() + 1) % PET_QUIPS.length;
    petIdx.set(nextIdx);
    p.onPet?.(PET_QUIPS[nextIdx]);
  }

  const transformStyle = () => {
    if (phase() === "jump") return "translateY(-18px) scale(1.07, 1.09) rotate(-6deg)";
    if (phase() === "land") return "translateY(2px) scale(1.06, 0.93) rotate(2deg)";
    return "translateY(0px) scale(1, 1) rotate(0deg)";
  };

  return <View
    role={p.interactive ? "button" : undefined}
    focusable={p.interactive}
    onPress={p.interactive ? handlePress : undefined}
    style={{
      width: size(),
      height: size(),
      alignItems: "center",
      justifyContent: "center",
      transform: transformStyle(),
      transitionProperty: "transform",
      transitionTimingFunction: "spring(320, 16)"
    }}>
    <Image
      src={mascotForAgent(p.agentId ?? "assistant", effectiveMood())}
      style={{ width: size(), height: size(), objectFit: "contain" }}
    />
  </View>;
}

export function BifangAvatar(p: {
  id: string;
  size?: number;
  state: State;
  mood?: BifangMood;
  showOrb?: boolean;
}) {
  const size = p.size ?? 48;

  if (p.id === "group") {
    const mini = Math.round(size * 0.62);
    return <View style={{
      width: size,
      height: size,
      borderRadius: Math.round(size * 0.34),
      backgroundColor: "rgba(46, 140, 134, 0.12)",
      overflow: "hidden",
      position: "relative"
    }}>
      <Image src={mascotForAgent("assistant", "idle")} style={{ position: "absolute", left: 2, bottom: 2, width: mini, height: mini, objectFit: "contain" }}/>
      <Image src={mascotForAgent("research", "idle")} style={{ position: "absolute", right: 2, top: 2, width: mini, height: mini, objectFit: "contain" }}/>
      <Image src={mascotForAgent("writing", "idle")} style={{ position: "absolute", right: 4, bottom: 1, width: Math.round(mini * 0.85), height: Math.round(mini * 0.85), objectFit: "contain" }}/>
    </View>;
  }

  const cushionBg = p.id === "assistant"
    ? "rgba(46, 140, 134, 0.14)"
    : p.id === "research"
      ? "rgba(7, 135, 154, 0.14)"
      : p.id === "writing"
        ? "rgba(212, 118, 40, 0.15)"
        : "rgba(47, 207, 216, 0.13)";

  const imgSize = Math.round(size * 0.92);
  const orb = p.mood ? orbColorForMood(p.mood) : "#2FCFD8";

  return <View style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
    <View style={{
      width: size,
      height: size,
      borderRadius: Math.round(size * 0.34),
      backgroundColor: cushionBg,
      alignItems: "center",
      justifyContent: "center"
    }}>
      <Image src={mascotForAgent(p.id, p.mood ?? "idle")} style={{ width: imgSize, height: imgSize, objectFit: "contain" }}/>
    </View>
    {p.showOrb ? <View class="border-card" style={{
      position: "absolute",
      right: -1,
      bottom: -1,
      width: 11,
      height: 11,
      borderRadius: 6,
      backgroundColor: orb,
      borderWidth: 2
    }}/> : null}
  </View>;
}

export function SpeechPill(p: { text: string; accent?: boolean }) {
  return <View class={`self-start rounded-2xl px-3 py-1.5 ${p.accent ? "bg-obf-warning" : "bg-card border border-border"}`}
    style={{ boxShadow: [{ x: 0, y: 4, blur: 12, color: "rgba(23, 23, 23, 0.08)" }] }}>
    <Copy size={12} bold={p.accent} class={p.accent ? "text-obf-warning-ink" : "text-foreground"}>{p.text}</Copy>
  </View>;
}
