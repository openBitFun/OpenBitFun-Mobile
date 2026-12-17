import test from "node:test";
import assert from "node:assert/strict";
import { waterPage, waterState, waterGoal, changeWater, waterWeek, localDay } from "./water.ts";

test("native hydration pages accept only v1 controls and keep damaged state read-only", () => {
  for (const cupsMl of [[], [0], [250, 250], [1,2,3,4], ["250"]]) {
    assert.equal(waterPage(JSON.stringify({ version: 1, goalMl: 2000, cupsMl })), null);
  }
  assert.equal(waterPage('{"version":2,"goalMl":2000,"cupsMl":[100]}'), null);
  assert.equal(waterState('{"days":{"2026-01-01":-1}}'), null);
  assert.equal(waterState("bad"), null);
});

test("logging across local midnight, undo, reopening and changing goals preserve each day", () => {
  const a = localDay(new Date(2026, 11, 31, 23, 59));
  const b = localDay(new Date(2027, 0, 1));
  const first = changeWater(waterState("{}")!, a, 350);
  assert.equal(changeWater(first, b, "undo"), first);
  const second = changeWater(changeWater(first, b, 250), b, 150);
  const saved = waterState(JSON.stringify(changeWater(second, b, "undo")))!;
  assert.deepEqual(saved.days, { "2026-12-31": 350, "2027-01-01": 250 });
  assert.equal(changeWater(saved, b, "undo"), saved);
  const page = waterPage('{"version":1,"goalMl":2000,"cupsMl":[300,500]}')!;
  saved.goal = { base: 2000, value: 1800 };
  assert.equal(waterGoal(page, saved), 1800);
  assert.equal(waterGoal({ ...page, goalMl: 2300 }, saved), 2300);
});

test("weekly bars preserve calendar gaps across a leap day and exclude out-of-range entries", () => {
  const week = waterWeek({ "2024-02-23": 150, "2024-02-29": 500, "2024-03-02": 800 }, "2024-03-01");
  assert.deepEqual(week.map(d => d.label), ["02/24", "02/25", "02/26", "02/27", "02/28", "02/29", "今天"]);
  assert.deepEqual(week.map(d => d.value), [0, 0, 0, 0, 0, 500, 0]);
});

test("only known, unique water sections may be composed", () => {
  const parse = (sections: unknown) => waterPage(JSON.stringify({version: 1, goalMl: 2000, cupsMl: [250], sections}));
  assert.deepEqual(parse(["history", "trend"])?.sections, ["history", "trend"]);
  assert.deepEqual(parse([])?.sections, []);
  for (const bad of [null, "trend", ["trend", "trend"], ["html"], [{}]]) assert.equal(parse(bad), null);
});
