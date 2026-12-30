import type { BifangMood } from "../domain/world.ts";

export const PET_DURATION = 1.18;
export const CELEBRATE_DURATION = 2.1;

function ramp(t: number, start: number, end: number) {
  const a = Math.min(1, Math.max(0, (t - start) / (end - start)));
  return a * a * (3 - 2 * a);
}

function pulse(t: number, start: number, peak: number, end: number) {
  return ramp(t, start, peak) - ramp(t, peak, end);
}

function arc(t: number, from: number, to: number) {
  const u = (t - from) / (to - from);
  return Math.max(0, 4 * u * (1 - u));
}

// Timers count down in scene time, so backgrounding cannot skip a landing.
export function sampleGesture(petTimer: number, celebrateTimer: number) {
  const pet = PET_DURATION - petTimer;
  const cheer = CELEBRATE_DURATION - celebrateTimer;
  const jump = arc(pet, 0.15, 0.66) + 0.21 * arc(pet, 0.74, 0.97);
  const dance = arc(cheer, 0.12, 0.65) + 0.72 * arc(cheer, 0.76, 1.22) + 0.46 * arc(cheer, 1.33, 1.72);
  const squash =
    pulse(pet, 0, 0.12, 0.22) +
    0.85 * pulse(pet, 0.59, 0.7, 0.82) +
    0.27 * pulse(pet, 0.93, 1, PET_DURATION) +
    0.75 *
      (pulse(cheer, 0, 0.1, 0.2) +
        pulse(cheer, 0.6, 0.71, 0.83) +
        pulse(cheer, 1.17, 1.27, 1.38) +
        pulse(cheer, 1.68, 1.79, 2));
  const joy = Math.max(
    ramp(pet, 0.1, 0.24) - ramp(pet, 0.87, PET_DURATION),
    ramp(cheer, 0.1, 0.24) - ramp(cheer, 1.72, CELEBRATE_DURATION),
  );
  return {
    joy,
    squash,
    lift: jump * 0.41 + dance * 0.47 - squash * 0.083,
    stretch: 0.11 * pulse(pet, 0.15, 0.24, 0.44) + 0.075 * dance - squash * 0.15,
    tilt: -0.18 * jump + 0.21 * dance * Math.sin(cheer * 7.5),
    flick: 0.29 * pulse(pet, 0.06, 0.16, 0.32) - 0.18 * pulse(pet, 0.52, 0.68, 0.84),
  };
}

export type Gesture = ReturnType<typeof sampleGesture>;

export function expression(
  mood: BifangMood,
  joy: number,
  blink: number,
  press: number,
  time: number,
  drowsiness: number,
) {
  const curious = mood === "awaiting";
  const happy = Math.max(joy, press * 0.9, mood === "done" ? pulse(time % 5, 0, 0.35, 2) : 0);
  const rest = drowsiness * (1 - happy);
  const closed = Math.max(rest, happy, blink);
  const focus = mood === "running" ? 0.76 + 0.08 * Math.sin(time * 4) : 1;
  return {
    openness: (1 - closed) * focus + 0.2 * closed,
    curve: ((happy - rest * 0.74) * 0.2) / (1 - 0.8 * closed),
    width: 1 + closed * 0.51,
    raised: curious ? 0.16 + 0.08 * Math.sin(time * 3) : 0,
    happy,
  };
}
