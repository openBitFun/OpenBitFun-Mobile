// Authored once in cabin coordinates. The asset exporter samples the same
// tracks for wgpu so the native view doesn't need JS updates on every frame.
export type Routine = "read" | "letter" | "bed" | "deliver" | "file" | "check";
type Point = [number, number, number];
// xyz is a contact point in prop space, or face space while rubbing an eye.
// The fourth channel blends from a tucked shoulder to a full mitten.
export type Grip = [number, number, number, number];
const home: Point = [1.56, 0.705, -0.66];
const desk: Point = [-0.37, 0.835, -0.24];
const mix = (a: number, b: number, w: number) => a + (b - a) * w;
function lerp(a: Point, b: Point, w: number): Point {
  return [mix(a[0], b[0], w), mix(a[1], b[1], w), mix(a[2], b[2], w)];
}
function ease(t: number, a: number, b: number) {
  const u = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
}
function pulse(t: number, a: number, b: number, c: number) {
  return ease(t, a, b) - ease(t, b, c);
}

export function poseAt(action: Routine | null, t: number) {
  let pos = home;
  let left: Grip = [0, 0, 0, 0], right: Grip = [0, 0, 0, 0];
  let yaw = 0, pitch = 0, roll = 0, joy = 0, rest = 0, stretch = 0, floor = 0;
  let prop: Point = [0, 0, 0];
  let turn = 0, lean = 0, twist = 0, scale = 0, page = 0;
  const ramp = (a: number, b: number) => ease(t, a, b);
  const beat = (a: number, b: number, c: number) => pulse(t, a, b, c);
  // Compress before takeoff, follow a ballistic arc, absorb the landing.
  function hop(a: number, b: number, dest: Point, height: number, bank: number) {
    const u = Math.max(0, Math.min(1, (t - a) / (b - a)));
    const arc = 4 * u * (1 - u);
    const squash = beat(a - 0.15, a - 0.035, a + 0.07) + beat(b - 0.055, b + 0.045, b + 0.18);
    pos = lerp(pos, dest, u * u * (3 - 2 * u));
    pos[1] += height * arc - 0.068 * squash;
    stretch += 0.065 * arc - 0.113 * squash;
    roll += bank * arc;
    yaw -= bank * 2.4 * arc;
  }
  if (action === "read") {
    hop(0.18, 0.63, [0.57, 0.72, -0.61], 0.19, 0.16);
    hop(0.75, 1.25, desk, 0.26, 0.14);
    const read = ramp(1.18, 1.85);
    const scan = Math.sin((t - 2) * Math.PI);
    const glance = beat(4.48, 4.92, 5.7);
    pitch = read * (0.315 + 0.047 * scan - 0.355 * glance);
    yaw += read * (0.065 + 0.14 * scan);
    roll += read * (0.055 * scan - 0.14 * glance);
    prop = lerp([0.5, 0.41, 0.74], [0.145, 0.559, 0.24], read);
    turn = 0.79;
    lean = -0.62 - 0.3 * read;
    scale = ramp(1.23, 1.65);
    page = -Math.PI * (ramp(2.57, 3.35) - ramp(4.03, 4.76));
    // Follow the lower corner to the spine, release it, then catch it on
    // the way back. The supporting paw stays wrapped around the left cover.
    const lift = ramp(2.29, 2.57) - ramp(2.96, 3.24) + ramp(4.14, 4.41) - ramp(4.81, 5.12);
    const end = Math.max(page, -Math.PI * 0.48);
    left = [-0.405, -0.054, 0.089, ramp(1.21, 1.68)];
    right = [mix(0.405, 0.354 * Math.cos(end) + 0.065, lift),
      mix(-0.054, -0.146, lift), mix(0.089, 0.138 - 0.354 * Math.sin(end), lift), ramp(1.28, 1.74)];
  } else if (action === "letter") {
    hop(0.18, 0.76, [1.04, 0.73, -0.25], 0.18, 0.16);
    hop(1.26, 1.80, [1.48, 0.76, 0.28], 0.22, -0.17);
    const lift = ramp(0.77, 1.27);
    const glance = beat(2.16, 2.65, 3.65) + beat(4.72, 5.13, 5.69);
    const nod = beat(0.55, 0.82, 1.22);
    yaw -= 0.76 * nod + 0.12 * glance;
    pitch = 0.43 * nod + lift * (0.095 - 0.34 * glance);
    roll += lift * (0.058 + 0.17 * glance);
    prop = lerp([0.19, 0.54, 0.30], [pos[0] + 0.42, pos[1] - 0.24 + 0.048 * glance, pos[2] + 0.48], lift);
    prop[1] += 0.20 * beat(0.77, 1, 1.27);
    turn = 0.73;
    lean = -0.27;
    twist = 0.08 + 0.1 * glance;
    scale = ramp(0.76, 1.16);
    left = [-0.354, -0.026, 0.097, ramp(0.64, 1.03)];
    right = [0.354, -0.038 + 0.035 * glance, 0.097, ramp(0.76, 1.18)];
  } else if (action === "bed") {
    hop(0.18, 0.74, [0.46, 0.71, -0.78], 0.16, 0.12);
    hop(0.91, 1.65, [-0.54, 1.24, -0.97], 0.42, 0.23);
    hop(1.83, 2.36, [-1.3, 1.16, -1.12], 0.13, 0.13);
    floor = 0.525 * ramp(0.94, 1.45);
    rest = ramp(2.46, 3.65);
    pos[1] -= rest * 0.045;
    yaw += 0.18 * rest;
    roll += 0.29 * rest;
    pitch = -0.16 * rest - 0.23 * beat(2.28, 2.59, 3.14);
    stretch -= rest * 0.055;
    // Two small circles with a staggered start. Close the eyelids before
    // the paws reach the eyes, then slide the paws down over the cheeks.
    const rub = (side: number, time: number): Grip => {
      const up = ease(time, 2.43, 2.85) - ease(time, 3.39, 3.79);
      const angle = (time - 2.86) * 18;
      return [side * (0.203 - up * (0.098 + 0.021 * Math.sin(angle))),
        -0.084 + up * (0.104 + 0.017 * Math.cos(angle)), 0.29 + up * 0.038,
        ease(time, 2.36, 2.73) - ease(time, 3.57, 3.91)];
    };
    left = rub(-1, t);
    right = rub(1, t - 0.085);
    rest = Math.max(rest, ramp(2.51, 2.84));
  } else if (action === "deliver" || action === "file") {
    // Close the book at the table if a result arrived while reading.
    if (action === "file") {
      pos = desk;
      pitch = 0.31 * (1 - ramp(0.12, 0.68));
      hop(0.63, 1.49, [-0.37, 1.23, -0.93], 0.42, -0.17);
    } else {
      hop(0.2, 0.75, [0.55, 0.74, -0.6], 0.21, 0.14);
      hop(0.9, 1.49, [-0.37, 1.23, -0.93], 0.39, 0.21);
    }
    hop(1.62, 2.15, [-1.21, 1.29, -1.19], 0.24, 0.14);
    hop(3.12, 3.79, [-0.31, 1.21, -0.85], 0.29, -0.2);
    hop(3.89, 4.49, [0.67, 0.71, -0.6], 0.18, -0.21);
    hop(4.60, 5.08, home, 0.19, -0.16);
    floor = 0.52 * (ramp(0.94, 1.48) - ramp(3.79, 4.26));
    const shelve = ramp(2.03, 2.91);
    yaw += 1.98 * beat(1.65, 2.57, 3.3);
    pitch = -0.22 * beat(2, 2.72, 3.1);
    prop = lerp([pos[0] + 0.43, pos[1] - 0.24, pos[2] + 0.46], [-1.486, 1.615, -2.122], shelve);
    prop[0] += 0.61 * beat(1.95, 2.37, 2.83);
    prop[1] += 0.72 * beat(2, 2.52, 2.91);
    turn = 0.74 + 0.83 * shelve;
    twist = -0.18 * (1 - shelve);
    scale = (action === "file" ? 1 : ramp(0, 0.24)) * (1 - 0.45 * shelve);
    const hold = (action === "file" ? 1 : ramp(0, 0.26));
    left = [-0.235, -0.06, 0.13, hold * (1 - ramp(2.33, 2.72))];
    right = [0.23, -0.067, 0.13, hold * (1 - ramp(2.69, 3.07))];
    joy = beat(3.19, 3.73, 4.23) + beat(4.49, 4.97, 5.59);
  } else if (action === "check") {
    hop(0.17, 0.7, [0.58, 0.72, -0.6], 0.2, 0.18);
    hop(0.82, 1.34, [-0.44, 0.83, -0.12], 0.32, 0.2);
    hop(1.45, 1.95, [-1.46, 0.73, 0.39], 0.24, 0.17);
    hop(2.19, 2.98, [-1.39, 0.72, 0.41], 0.85, 0.21);
    hop(3.33, 3.88, [-0.44, 0.83, -0.12], 0.28, -0.14);
    hop(3.99, 4.52, [0.58, 0.72, -0.6], 0.29, -0.21);
    hop(4.63, 5.12, home, 0.18, -0.16);
    yaw -= 1.39 * beat(1.75, 2.43, 2.97);
    pitch -= 0.24 * beat(1.72, 2.16, 2.61);
    joy = beat(2.56, 2.97, 3.84);
    const peel = ramp(2.42, 2.98);
    page = 1 - peel; // fraction still attached at the original thumbtack
    prop = lerp([-2.23, 1.56, -0.02], [-1.06, 0.64, 1.14], peel);
    // Curl the detached corner around the outside of the coat.
    prop[2] += 0.85 * beat(2.42, 2.71, 2.99);
    prop[0] -= 0.17 * beat(2.42, 2.67, 2.93);
    prop[1] += 0.43 * beat(2.47, 2.73, 3.04) - 0.48 * ramp(3.16, 3.62);
    turn = mix(1.57, 0.74, peel);
    lean = -0.35 * peel;
    twist = 0.28 * Math.sin(peel * 7) - 0.48 * ramp(3, 3.62);
    left = [-0.12, -0.19, 0.063, ramp(2.02, 2.4) - ramp(3.22, 3.58)];
    right = [0.193, -0.11, 0.085, ramp(2.8, 3.02) - ramp(3.16, 3.43)];
    scale = (0.46 + 0.54 * peel) * (1 - ramp(3.21, 3.61));
  }
  return { pos, yaw, pitch, roll, rest, joy, stretch, floor, prop, turn, lean, twist, scale, page, left, right };
}

// Timings are exact multiples of the sample interval. Loops exit via their
// approach in reverse, so interrupting a hop never teleports the character.
export const tracks = {
  read: { duration: 6, loop: 2 }, letter: { duration: 6, loop: 2 },
  bed: { duration: 4.5, loop: 4 }, deliver: { duration: 5.6, loop: 0 },
  file: { duration: 5.6, loop: 0 }, check: { duration: 5.4, loop: 0 },
};
export function bakeLife() {
  const rate = 24;
  const clips = Object.entries(tracks).map(([name, { duration, loop }]) => ({
    name, loopAt: loop * rate,
    frames: Array.from({ length: 1 + Math.round(duration * rate) }, (_, i) => {
      const p = poseAt(name as Routine, i / rate);
      return [...p.pos, p.yaw, p.pitch, p.roll, p.rest, p.joy, p.stretch, p.floor,
        ...p.prop, p.turn, p.lean, p.twist, p.scale, p.page, ...p.left, ...p.right].map(v => Math.round(v * 10000) / 10000);
    }),
  }));
  return { rate, clips };
}

export class CabinLife {
  action: Routine | null = null;
  pending: "deliver" | "check" | null = null;
  slot = 0;
  color = "amber";
  queuedColor = "amber";
  queuedSlot = 0;
  clock = 0;
  idle = 0;
  update(dt: number, work: "read" | "letter" | null, night: boolean, engaged: boolean, nap = false) {
    this.idle = work || engaged || this.pending ? 0 : this.idle + dt;
    const desired = this.pending ?? work ?? (nap || (night && this.idle > 14) ? "bed" : null);
    if (this.action === "read" && this.clock >= 1.6 && this.pending === "deliver") {
      this.action = "file";
      this.clock = 0;
      this.pending = null;
    }
    if (!this.action && desired) {
      this.action = desired;
      this.slot = this.queuedSlot;
      this.color = this.queuedColor;
      this.pending = null;
    }
    if (this.action) {
      const { loop, duration } = tracks[this.action];
      if (loop && this.action !== desired) {
        this.clock = Math.min(this.clock, loop) - dt * 1.4;
        if (this.clock <= 0) this.action = null;
      } else {
        this.clock += dt;
        if (this.clock >= duration) {
          if (loop) this.clock -= duration - loop;
          else this.action = null;
        }
      }
      if (!this.action) this.clock = 0;
    }
    const p = poseAt(this.action, this.clock);
    if (this.action === "check") {
      p.prop[1] -= p.page * Math.floor(this.slot / 4) * 0.28;
      p.prop[2] += p.page * (this.slot % 4) * 0.24;
    }
    return p;
  }
}
