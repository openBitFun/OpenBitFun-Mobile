import { effect, Image, signal, View } from "nsh";
import {
  cushionForColor, mascotImage, orbColorForMood,
  type BifangColor, type BifangFinish, type BifangMood
} from "../assets";
import { bifangColor, bifangFinish, hapticImpact } from "../store";
import { agentById } from "../domain/model";
import type { State } from "../domain/types";
import { Copy } from "./Primitives";

const PET_QUIPS = [
  "充能完毕！随时出发",
  "天线球亮着呢，有事直接说",
  "换新皮肤好开心，去巡检一圈～",
  "揉揉头！今天也要顺顺利利"
];

export function resolveMascotLook(
  participantId: string,
  state?: State
): { color: BifangColor; finish: BifangFinish; isHuman: boolean } {
  const agent = state ? agentById(state, participantId) : undefined;
  if (agent?.kind === "human") {
    return { color: "orange", finish: "smooth", isHuman: true };
  }
  if (agent?.kind === "external_agent") {
    return {
      color: agent.mascotColor ?? "lavender",
      finish: agent.mascotFinish ?? "plush",
      isHuman: false
    };
  }
  return {
    color: bifangColor(),
    finish: bifangFinish(),
    isHuman: false
  };
}

export function BifangSprite(p: {
  agentId?: string;
  state?: State;
  colorOverride?: BifangColor;
  finishOverride?: BifangFinish;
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

  const look = () => {
    if (p.colorOverride || p.finishOverride) {
      return {
        color: p.colorOverride ?? bifangColor(),
        finish: p.finishOverride ?? bifangFinish()
      };
    }
    return resolveMascotLook(p.agentId ?? "bifang", p.state);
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
      src={mascotImage(look().color, look().finish, effectiveMood())}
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
    const mini = Math.round(size * 0.58);
    const selfImg = mascotImage(bifangColor(), bifangFinish(), "idle");
    const peerImg = mascotImage("lavender", "plush", "idle");
    return <View style={{
      width: size,
      height: size,
      borderRadius: Math.round(size * 0.34),
      backgroundColor: cushionForColor(bifangColor()),
      overflow: "hidden",
      position: "relative"
    }}>
      <Image src={selfImg} style={{ position: "absolute", left: 1, bottom: 1, width: mini, height: mini, objectFit: "contain" }}/>
      <Image src={peerImg} style={{ position: "absolute", right: 1, top: 2, width: mini, height: mini, objectFit: "contain" }}/>
      <View style={{
        position: "absolute", right: 3, bottom: 3,
        width: Math.round(size * 0.36), height: Math.round(size * 0.36),
        borderRadius: 999, backgroundColor: "#E87A5D",
        alignItems: "center", justifyContent: "center"
      }}>
        <Copy size={Math.max(9, Math.round(size * 0.19))} bold class="text-white">林</Copy>
      </View>
    </View>;
  }

  const agent = agentById(p.state, p.id);
  if (agent?.kind === "human") {
    return <View style={{
      width: size,
      height: size,
      borderRadius: Math.round(size * 0.5),
      backgroundImage: "linear-gradient(145deg, #F3B391 0%, #E87A5D 100%)",
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0
    }}>
      <Copy size={Math.round(size * 0.42)} bold class="text-white">{agent.name.slice(0, 1)}</Copy>
    </View>;
  }

  const look = resolveMascotLook(p.id, p.state);
  const imgSize = Math.round(size * 0.92);
  const orb = p.mood ? orbColorForMood(p.mood) : "#2FCFD8";

  return <View style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
    <View style={{
      width: size,
      height: size,
      borderRadius: Math.round(size * 0.34),
      backgroundColor: cushionForColor(look.color),
      alignItems: "center",
      justifyContent: "center"
    }}>
      <Image src={mascotImage(look.color, look.finish, p.mood ?? "idle")} style={{ width: imgSize, height: imgSize, objectFit: "contain" }}/>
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
