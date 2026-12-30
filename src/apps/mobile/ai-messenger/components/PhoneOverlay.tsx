import { computed, reduceMotion, signal, View, type JSX } from "nsh";

export type PhonePhase = "closed" | "raising" | "open" | "lowering";

// Native frames own the hand-off. A suspended or replaced surface must
// never leave the player stuck waiting for the last frame.
export function createPhoneTransition(initial: "closed" | "open" = "closed") {
  const phase = signal<PhonePhase>(initial);
  let timer: ReturnType<typeof setTimeout> | undefined;
  function cancelTimer() {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  }
  function ready() {
    if (phase() !== "raising") return;
    cancelTimer();
    phase.set("open");
  }
  function closed() {
    if (phase() !== "lowering") return;
    cancelTimer();
    phase.set("closed");
  }
  function open(animated: boolean) {
    if (phase() === "open" || phase() === "raising") return;
    cancelTimer();
    phase.set(animated ? "raising" : "open");
    if (animated) timer = setTimeout(ready, 3600);
  }
  function close(animated: boolean) {
    if (phase() === "closed" || phase() === "lowering") return;
    cancelTimer();
    phase.set(animated ? "lowering" : "closed");
    if (animated) timer = setTimeout(closed, 3900);
  }
  return { phase, open, close, ready, closed, dispose: cancelTimer };
}

export function PhoneOverlay(p: { phase: PhonePhase; content: () => JSX.Element }) {
  const mounted = computed(() => p.phase !== "closed");
  const isExpanded = () => p.phase === "open";
  // Keep the fading layer mounted across frame events. Recreating it on
  // "open" would draw the first frame of the UI at full opacity.
  return <View class="absolute inset-0" style={{
    opacity: isExpanded() ? 1 : 0,
    transform: p.phase === "lowering" && !reduceMotion() ? "scale(0.70)" : "scale(1)",
    transitionProperty: reduceMotion() ? "none" : "opacity, transform",
    transitionDuration: reduceMotion() ? 0 : isExpanded() ? 320 : 360,
    transitionDelay: p.phase === "lowering" && !reduceMotion() ? 35 : 0,
    transitionTimingFunction: isExpanded() ? "ease-out" : "ease-in-out",
    pointerEvents: isExpanded() ? "auto" : "none",
  }}>
    {mounted() ? p.content() : null}
  </View>;
}
