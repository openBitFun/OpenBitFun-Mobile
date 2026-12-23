import { colorScheme, createMotion, effect, Image, lifecycle, platform, reduceMotion, signal, View } from "nsh";
import { mascotImage } from "../assets";
import { bifangColor, bifangFinish, hapticImpact } from "../store";

const portrait = 32;
// The antenna meets the shell one quarter of the way down every wardrobe sprite.
const antennaHeight = portrait / 4;

export function HeaderCompanion(p: { onActivity?: () => void; mood?: "idle" | "running" | "awaiting"; running?: boolean; visible: boolean }) {
  const breath = createMotion();
  const greeting = createMotion();
  const antenna = createMotion();
  const blinking = signal(false);
  const happy = signal(false);
  const awake = () => p.visible && lifecycle() === "active";
  const effective = () => p.mood ?? (p.running ? "running" : "idle");
  const mood = () => happy() ? "done" : effective();
  const image = () => mascotImage(bifangColor(), bifangFinish(), mood());
  const dark = () => colorScheme() === "dark";
  let greetingTimer: ReturnType<typeof setTimeout>;

  effect(() => {
    if (!awake()) return;
    const animated = !reduceMotion();
    let blinkTimer: ReturnType<typeof setTimeout>;
    function blink() {
      blinking.set(true);
      blinkTimer = setTimeout(() => {
        blinking.set(false);
        blinkTimer = setTimeout(blink, 3200 + Math.random() * 2000);
      }, 145);
    }
    if (animated && platform.os === "ios") {
      void breath.play({
        keyframes: { scaleY: [1, 1.016, 1] }, duration: 5400, easing: "easeInOut", iterations: "infinite",
      });
    }
    if (animated) {
      blinkTimer = setTimeout(blink, 2200);
    }
    return () => {
      clearTimeout(blinkTimer);
      clearTimeout(greetingTimer);
      blinking.set(false);
      happy.set(false);
      breath.reset();
      greeting.reset();
      antenna.reset();
    };
  });

  function greet() {
    hapticImpact();
    happy.set(true);
    clearTimeout(greetingTimer);
    greetingTimer = setTimeout(() => happy.set(false), 850);
    if (reduceMotion()) return;
    void greeting.play({
      keyframes: { rotate: [0, -3.2, .5, 0], scale: [1, 1.04, 1.01, 1] },
      duration: 520, easing: "easeInOut",
    });
    void antenna.play({
      keyframes: [
        { offset: 0, rotate: 0 }, { offset: .16, rotate: 0 },
        { offset: .41, rotate: 6 }, { offset: .7, rotate: -2.4 }, { offset: 1, rotate: 0 },
      ], duration: 680, easing: "easeInOut",
    });
  }

  return <View role="button" focusable testID="bifang-window" accessibilityLabel={p.onActivity ? "查看毕方的工作" : "摸摸毕方"} onPress={p.onActivity ?? greet}
    class="items-center justify-center" style={{
      width: 34, height: 34, borderRadius: 17, overflow: "hidden",
      backgroundImage: dark() ? "linear-gradient(rgba(36,36,32,0.55), rgba(45,45,40,0.45))" : "linear-gradient(rgba(235,244,244,0.75), rgba(255,255,255,0.65))",
    }}>
    <View style={{ width: portrait, height: portrait, transformOrigin: "50% 95%", ...breath.style }}>
      <View style={{ width: portrait, height: portrait, transformOrigin: "50% 95%", ...greeting.style }}>
        <View style={{ width: portrait, height: antennaHeight, overflow: "hidden",
          transformOrigin: "50% 100%", ...antenna.style }}>
          <Image src={image()} style={{ width: portrait, height: portrait, flexShrink: 0 }}/>
        </View>
        <View style={{ width: portrait, height: portrait - antennaHeight, overflow: "hidden" }}>
          <Image src={image()} style={{ position: "absolute", top: -antennaHeight, width: portrait, height: portrait }}/>
          {blinking() ? <View style={{ position: "absolute", bottom: 0, width: portrait,
            height: portrait / 2, overflow: "hidden" }}>
            <Image src={mascotImage(bifangColor(), bifangFinish(), "sleeping")} style={{
              position: "absolute", bottom: 0, width: portrait, height: portrait,
            }}/>
          </View> : null}
        </View>
      </View>
    </View>
    {effective() !== "idle" ? <View class={`absolute right-0.5 bottom-0.5 h-2 w-2 rounded-full border border-card ${effective() === "awaiting" ? "bg-obf-warning-ink" : "bg-obf-brand-dot"}`}/> : null}
  </View>;
}
