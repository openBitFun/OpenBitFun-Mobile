import assert from "node:assert/strict";
import test from "node:test";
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
