import assert from "node:assert/strict";
import test from "node:test";
import { CabinLife, bakeLife, poseAt } from "./cabinLife.ts";
import { createCadence } from "./cadence.ts";
import { CELEBRATE_DURATION, PET_DURATION, expression, sampleGesture } from "./motion.ts";

test("petting anticipates, leaps, lands and settles into the idle pose", () => {
  const at = (t) => sampleGesture(PET_DURATION - t, 0);
  assert.deepEqual(at(0), at(PET_DURATION));
  assert.ok(at(0.12).stretch < 0);
  assert.ok(at(0.4).lift > 0.4 && at(0.4).joy === 1);
  assert.ok(at(0.7).lift < 0);
  assert.ok(at(0.85).lift > 0 && at(0.85).lift < at(0.4).lift);
  assert.equal(at(PET_DURATION).lift, 0);
});

test("celebration has three progressively smaller jumps and no end snap", () => {
  const at = (t) => sampleGesture(0, CELEBRATE_DURATION - t);
  assert.ok(at(0.38).lift > at(0.99).lift);
  assert.ok(at(0.99).lift > at(1.53).lift);
  assert.ok(at(1.53).lift > 0);
  for (const time of [0, CELEBRATE_DURATION]) {
    assert.ok(Object.values(at(time)).every(value => Math.abs(value) < 1e-8));
  }
});

test("rest, touch, attention and work have distinct expressions", () => {
  const sleep = expression("sleeping", 0, 0, 0, 0, 1);
  assert.ok(sleep.openness < 0.3 && sleep.curve < 0);
  assert.ok(expression("sleeping", 0, 0, 1, 0, 1).curve > 0);
  assert.ok(expression("awaiting", 0, 0, 0, 0, 0).raised > 0);
  assert.ok(expression("running", 0, 0, 0, 0, 0).openness < 1);
  assert.equal(expression("idle", 0, 0, 0, 0, 0).openness, 1);
});


test("idle caps at 30 Hz, input at 60 Hz across refresh rates", () => {
  for (const hz of [60, 90, 120]) {
    for (const active of [false, true]) {
      const draw = createCadence();
      let frames = 0;
      for (let i = 0; i < hz * 5; i++) {
        if (draw((i * 1000) / hz, active)) frames++;
      }
      assert.equal(frames, (active ? 60 : 30) * 5);
    }
  }
});

test("touch and return from background draw without waiting or catching up", () => {
  const draw = createCadence();
  assert.ok(draw(0, false));
  assert.ok(!draw(8, false));
  assert.ok(draw(16, true));
  assert.ok(draw(10000, true));
  assert.ok(!draw(10008, true));
});

test("night sleep yields to a request, the letter appears and a checked note lifts from its original slot", () => {
  const life = new CabinLife();
  function run(seconds, routine) {
    let pose;
    for (let i = 0; i < seconds * 60; i++) pose = life.update(1 / 60, routine, true, false);
    return pose;
  }
  assert.equal(run(18, null).rest, 1);
  assert.equal(run(6, "letter").scale, 1);
  assert.equal(life.action, "letter");
  life.queuedSlot = 5;
  life.pending = "check";
  const paper = run(2.5, "letter");
  assert.equal(life.action, "check");
  assert.deepEqual(paper.prop, [-3.03, 1.31, -0.58]);
  run(7, "letter");
  assert.equal(life.action, "letter");
});

test("new delivery goes straight from the desk to the shelf and returns home", () => {
  const life = new CabinLife();
  for (let i = 0; i < 300; i++) life.update(1 / 60, "read", false, false);
  life.pending = "deliver";
  const start = life.update(1 / 60, null, false, false);
  assert.deepEqual(start.pos, poseAt("read", 2).pos);
  assert.equal(life.action, "file");
  for (let i = 0; i < 360; i++) life.update(1 / 60, null, false, false);
  assert.equal(life.action, null);
});

test("native clips are finite, sampled from the cabin poses and seamless at loop boundaries", () => {
  const { rate, clips } = bakeLife();
  for (const { name, frames, loopAt } of clips) {
    for (const [i, frame] of frames.entries()) {
      assert.equal(frame.length, 26);
      assert.ok(frame.every(Number.isFinite));
      assert.ok(Math.abs(frame[1] - poseAt(name, i / rate).pos[1]) < 0.0001);
    }
    if (loopAt) assert.ok(frames[loopAt].every((v, i) => v === frames.at(-1)[i]), name);
  }
});

test("page turn follows the corner while the other mitten braces the cover", () => {
  const open = poseAt("read", 2);
  const turn = poseAt("read", 2.94);
  assert.deepEqual(turn.left, open.left);
  assert.ok(turn.right[0] < 0.14 && turn.right[2] > 0.45);
  assert.deepEqual(poseAt("read", 5.3).right, open.right);
  for (const name of ["read", "letter", "deliver", "check", "bed"]) {
    const { left, right } = poseAt(name, 0);
    assert.equal(left[3] + right[3], 0);
  }
});

test("the two hands reach the sleepy face in sequence and disappear once asleep", () => {
  const reaching = poseAt("bed", 2.58);
  assert.ok(reaching.left[3] > reaching.right[3]);
  const rub = poseAt("bed", 3.1);
  assert.equal(rub.rest, 1);
  assert.ok(rub.left[0] < 0 && rub.right[0] > 0);
  assert.ok(rub.left[3] === 1 && rub.right[3] === 1);
  const asleep = poseAt("bed", 4);
  assert.equal(asleep.left[3] + asleep.right[3], 0);
});
