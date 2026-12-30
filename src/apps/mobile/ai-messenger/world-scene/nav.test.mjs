import assert from "node:assert/strict";
import test from "node:test";
import {
  AGENT_SLOTS,
  ISLAND_WALK_RADIUS,
  LANDMARK_ANCHORS,
  ZONE_CENTERS,
  clampToWalkable,
  isOnPier,
  isWalkable,
  resolveMovement,
  sampleTerrainY,
  sampleWalkY,
  steerToward,
} from "./engine/NavWorld.ts";

test("terrain heights are finite across the whole island and elevated at terraces", () => {
  const plazaY = sampleTerrainY(0, 0);
  const cabinY = sampleTerrainY(-4.6, -4.0);
  const studioY = sampleTerrainY(4.8, -3.6);
  const seaY = sampleTerrainY(15.0, 0);

  assert.ok(Number.isFinite(plazaY) && Math.abs(plazaY) < 0.05);
  assert.ok(cabinY > 0.24 && cabinY <= 0.30);
  assert.ok(studioY > 0.24 && studioY <= 0.30);
  assert.ok(seaY < -0.5);
  assert.equal(sampleWalkY(0, 10.0), 0.14);
});

test("walkable bounds allow island interior and southern pier while clamping ocean", () => {
  assert.ok(isWalkable(0, 0));
  assert.ok(isWalkable(0, 10.5));
  assert.ok(isOnPier(0, 10.5));
  assert.ok(!isWalkable(25, 0));

  const clamped = clampToWalkable(20, 0);
  assert.ok(Math.hypot(clamped.x, clamped.z) <= ISLAND_WALK_RADIUS + 1e-6);
});

test("collision resolution slides around central command workbench", () => {
  const next = resolveMovement(1.6, -1.6, 0.1, 0, 0.4);
  assert.ok(Math.hypot(next.x - 1.6, next.z - -1.6) >= 1.44);
});

test("steerToward produces unit direction and non-zero distance toward targets", () => {
  const s = steerToward(0, 0, 4, 0, 0.4);
  assert.ok(Math.abs(Math.hypot(s.dx, s.dz) - 1) < 1e-4);
  assert.equal(s.dist, 4);
});

test("all zone centers, landmarks, and agent slots are walkable", () => {
  for (const pos of Object.values(ZONE_CENTERS)) {
    assert.ok(isWalkable(pos.x, pos.z), `zone ${JSON.stringify(pos)} must be walkable`);
  }
  for (const lm of LANDMARK_ANCHORS) {
    assert.ok(isWalkable(lm.x, lm.z), `landmark ${lm.target} must be walkable`);
  }
  for (const group of Object.values(AGENT_SLOTS)) {
    for (const s of group) {
      assert.ok(isWalkable(s.x, s.z), `slot ${JSON.stringify(s)} must be walkable`);
    }
  }
});
