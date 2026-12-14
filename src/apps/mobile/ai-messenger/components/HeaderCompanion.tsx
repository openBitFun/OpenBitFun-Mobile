import { colorScheme, createMotion, effect, Image, lifecycle, reduceMotion, signal, View } from "nsh";
import { mascotImage } from "../assets";
import { bifangColor, bifangFinish, hapticImpact } from "../store";

const portrait = 50;
// The antenna meets the shell one quarter of the way down every wardrobe sprite.
const antennaHeight = portrait / 4;

export function HeaderCompanion(p: { mood?: "idle" | "running" | "awaiting"; running?: boolean; visible: boolean }) {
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
    if (animated) {
      void breath.play({
        keyframes: { scaleY: [1, 1.016, 1] }, duration: 5400, easing: "easeInOut", iterations: "infinite",
      });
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

  return <View role="button" focusable testID="bifang-window" accessibilityLabel="摸摸毕方" onPress={greet}
    class="items-center justify-center bg-card" style={{
      width: 68, height: 54, borderRadius: 20, overflow: "hidden",
      backgroundImage: dark() ? "linear-gradient(#242420, #2D2D28)" : "linear-gradient(#F3F5F4, #FFFFFF)",
    }}>
    <View class="absolute inset-0" style={{ borderRadius: 20,
      boxShadow: [{ inset: true, x: 0, y: 1, blur: 3, color: "rgba(22,22,20,0.07)" }],
    }}/>
    <View style={{ position: "absolute", bottom: 2, width: 28, height: 4, borderRadius: 14,
      backgroundImage: "radial-gradient(ellipse, rgba(22,22,20,0.16), transparent)",
    }}/>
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
    {effective() !== "idle" ? <View class={`absolute right-1.5 bottom-1.5 h-2.5 w-2.5 rounded-full border-2 border-card ${effective() === "awaiting" ? "bg-obf-warning-ink" : "bg-obf-brand-dot"}`}/> : null}
    <View class="pointer-events-none absolute inset-0 border border-border" style={{ borderRadius: 20 }}/>
  </View>;
}
