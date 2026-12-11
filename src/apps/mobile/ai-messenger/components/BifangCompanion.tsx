import { effect, Image, reduceMotion, signal, View } from "nsh";
import {
  cushionForColor, mascotImage, orbColorForMood,
  type BifangColor, type BifangFinish, type BifangMood
} from "../assets";
import { bifangColor, bifangFinish, hapticImpact } from "../store";
import type { State } from "../domain/types";

const PET_QUIPS = [
  "充能完毕！随时吩咐我",
  "天线球亮着呢，电脑那边我也帮你盯着",
  "换新皮肤好开心，随时出发～",
  "揉揉头！今天也会顺顺利利"
];

export function BifangSprite(p: {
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
    if (reduceMotion()) return "none";
    if (phase() === "jump") return "translateY(-5px) scale(1.035) rotate(-3deg)";
    if (phase() === "land") return "translateY(1px) scale(1.025, 0.98) rotate(1deg)";
    return "translateY(0px) scale(1, 1) rotate(0deg)";
  };

  const color = () => p.colorOverride ?? bifangColor();
  const finish = () => p.finishOverride ?? bifangFinish();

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
      transitionTimingFunction: "spring(340, 24)"
    }}>
    <Image
      src={mascotImage(color(), finish(), effectiveMood())}
      style={{ width: size(), height: size(), objectFit: "contain" }}
    />
  </View>;
}

export function BifangAvatar(p: {
  id?: string;
  size?: number;
  state?: State;
  mood?: BifangMood;
  showOrb?: boolean;
}) {
  const size = p.size ?? 44;
  const color = bifangColor();
  const finish = bifangFinish();
  const imgSize = Math.round(size * 0.92);
  const orb = p.mood ? orbColorForMood(p.mood) : "#2FCFD8";

  return <View style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
    <View style={{
      width: size,
      height: size,
      borderRadius: Math.round(size * 0.36),
      backgroundColor: cushionForColor(color),
      alignItems: "center",
      justifyContent: "center"
    }}>
      <Image src={mascotImage(color, finish, p.mood ?? "idle")} style={{ width: imgSize, height: imgSize, objectFit: "contain" }}/>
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
