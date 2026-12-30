import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultPlayerCharacter, defaultWardrobe, isPlayerCharacter, isWardrobe, resolvePlayerStylePayload,
} from "./appearance.ts";

test("the postal uniform, cap and harbor colors save independently", () => {
  for (const patch of [
    { outfitStyle: "postman" },
    { accessory: "postcap" },
    { outfitStyle: "postman", accessory: "postcap", outfitPaletteId: "harbor" },
  ]) {
    const playerCharacter = { ...defaultPlayerCharacter, ...patch };
    const restored = JSON.parse(JSON.stringify({ ...defaultWardrobe, playerCharacter }));
    assert.ok(isWardrobe(restored));
    assert.ok(isPlayerCharacter(restored.playerCharacter));
    const style = resolvePlayerStylePayload(restored.playerCharacter);
    assert.equal(style.outfitStyle, playerCharacter.outfitStyle);
    assert.equal(style.accessory, playerCharacter.accessory);
    assert.equal(style.eyeColor, defaultPlayerCharacter.eyeColor);
    if (patch.outfitPaletteId === "harbor") assert.equal(style.topColor, "#437C99");
  }
  assert.ok(isPlayerCharacter(defaultPlayerCharacter));
  assert.ok(!isPlayerCharacter({ ...defaultPlayerCharacter, accessory: "unknown" }));
});

test("new characters wear the oat dress without replacing a saved cardigan", () => {
  const fresh = resolvePlayerStylePayload(defaultPlayerCharacter);
  assert.equal(fresh.outfitStyle, "dress");
  assert.equal(fresh.topColor, "#C9B093");
  assert.equal(fresh.bottomColor, "#6B5749");
  const saved = { ...defaultPlayerCharacter, outfitStyle: "cardigan", outfitPaletteId: "seasalt" };
  assert.ok(isPlayerCharacter(saved));
  const style = resolvePlayerStylePayload(saved);
  assert.equal(style.outfitStyle, "cardigan");
  assert.equal(style.topColor, "#3E9C94");
});
