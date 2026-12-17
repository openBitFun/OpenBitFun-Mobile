// Android's NSH development host cannot accept "test --attach". Exercise
// its real controls with UI Automator bounds and capture the TextureView
// through the system compositor, which includes GPU surfaces.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import sharp from "sharp";

const out = ".nsh/review-android";
mkdirSync(out, { recursive: true });
const adb = (...args) => execFileSync("adb", args, { maxBuffer: 32 * 1024 * 1024, timeout: 20000 });
const inspect = () => {
  const dump = adb("exec-out", "uiautomator", "dump", "/dev/tty").toString();
  const controls = new Map();
  for (const [node] of dump.matchAll(/<node\s[^>]*>/g)) {
    const attribute = (name) => node.match(new RegExp(name + '="([^"]*)"'))?.[1];
    if (attribute("package") !== "com.openbitfun.bifang.world") continue;
    const id = attribute("resource-id");
    if (!id) continue;
    const [x, y, right, bottom] = attribute("bounds").match(/\d+/g).map(Number);
    controls.set(id, [String((x + right) >> 1), String((y + bottom) >> 1)]);
  }
  assert(controls.has("bifang-cabin") && dump.includes("摸摸头"), "Open the GPU preview and wait for the first frame");
  return { controls, dump };
};
const tap = (state, id) => {
  assert(state.controls.has(id), "Missing preview control " + id);
  adb("shell", "input", "tap", ...state.controls.get(id));
};
const capture = async (name, delay = 500) => {
  await wait(delay);
  const png = adb("exec-out", "screencap", "-p");
  writeFileSync(join(out, name + ".png"), png);
  const data = await sharp(png).resize(120, 240, { fit: "fill" }).removeAlpha().raw().toBuffer();
  let teal = 0;
  for (let i = 120 * 80 * 3; i < 120 * 175 * 3; i += 3) {
    const [r, g, b] = data.subarray(i, i + 3);
    if (g > r + 24 && b > r + 18 && g + 10 >= b) teal++;
  }
  assert(teal > (name === "room" ? 90 : 700), "Missing Bifang in " + name);
};
const start = inspect();
if (start.dump.includes("看小屋")) tap(start, "change-camera");
if (start.dump.includes("切到午后")) tap(start, "change-light");
if (start.dump.includes("叫醒它")) tap(start, "rest");
await capture("room");
tap(start, "change-camera");
await capture("close");
tap(start, "rest");
await capture("rest");
const resting = inspect();
assert(resting.dump.includes("叫醒它"));
tap(resting, "bifang-cabin");
await capture("pet", 300);
const awake = inspect();
assert(awake.dump.includes("打个盹"));
tap(awake, "change-light");
await capture("night");
const night = inspect();
assert(night.dump.includes("切到午后"));
tap(night, "change-light");
tap(night, "change-camera");
console.log("Android preview passed. Screenshots in " + out);
