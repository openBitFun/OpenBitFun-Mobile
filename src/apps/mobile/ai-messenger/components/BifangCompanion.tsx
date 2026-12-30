import { Canvas, colorScheme, effect, Image, Path2D, reduceMotion, signal, View } from "nsh";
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

export function BifangGreeting(p: { mood: BifangMood; interactive?: boolean }) {
  return <View class="items-center justify-center w-[188px] h-[148px]">
    <Canvas class="absolute inset-0" style={{ pointerEvents: "none" }} draw={cx => {
      const dark = colorScheme() === "dark";
      const halo = cx.createRadialGradient(94, 73, 13, 94, 73, 74);
      halo.addColorStop(0, dark ? "#204D4B" : "#BCECE2");
      halo.addColorStop(1, dark ? "#204D4B00" : "#BCECE200");
      cx.fillStyle = halo;
      cx.fillRect(0, 0, 188, 148);
      cx.fillStyle = dark ? "#59BBB4" : "#80CEC5";
      cx.fill(new Path2D("M29 67Q30 77 40 78Q30 79 29 89Q28 79 18 78Q28 77 29 67Z M136 20Q137 26 143 27Q137 28 136 34Q135 28 129 27Q135 26 136 20Z"));
      cx.fillStyle = "#F3B352";
      cx.fill(new Path2D("M157 42Q158 54 170 55Q158 56 157 68Q156 56 144 55Q156 54 157 42Z M56 33Q57 38 62 39Q57 40 56 45Q55 40 50 39Q55 38 56 33Z"));
      cx.fillStyle = dark ? "#0C151B" : "#D6E6E5";
      cx.beginPath();
      cx.ellipse(94, 127, 38, 4.5, 0, 0, Math.PI * 2);
      cx.fill();
    }}/>
    <BifangSprite size={108} mood={p.mood} interactive={p.interactive}/>
  </View>;
}

export function BifangAvatar(p: {
  id?: string;
  size?: number;
  state?: State;
  mood?: BifangMood;
  showOrb?: boolean;
}) {
  const size = () => p.size ?? 44;
  const imgSize = () => Math.round(size() * 0.92);
  const orb = () => p.mood ? orbColorForMood(p.mood) : "#2FCFD8";

  return <View style={{ position: "relative", width: size(), height: size(), flexShrink: 0 }}>
    <View style={{
      width: size(),
      height: size(),
      borderRadius: Math.round(size() * 0.36),
      backgroundColor: cushionForColor(bifangColor()),
      alignItems: "center",
      justifyContent: "center"
    }}>
      <Image src={mascotImage(bifangColor(), bifangFinish(), p.mood ?? "idle")} style={{ width: imgSize(), height: imgSize(), objectFit: "contain" }}/>
    </View>
    {p.showOrb ? <View class="border-card" style={{
      position: "absolute",
      right: -1,
      bottom: -1,
      width: 11,
      height: 11,
      borderRadius: 6,
      backgroundColor: orb(),
      borderWidth: 2
    }}/> : null}
  </View>;
}
