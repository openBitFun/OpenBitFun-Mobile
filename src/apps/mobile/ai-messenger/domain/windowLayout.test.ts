import assert from "node:assert/strict";
import test from "node:test";
import { windowLayout } from "./windowLayout.ts";

test("Duo keeps island chat available while folding and rotating", () => {
  for (const [width, height, split] of [[466, 678, false], [951, 669, true], [669, 951, false], [466, 678, false]] as const) {
    const layout = windowLayout({ width, height });
    assert.equal(layout.shortLandscape, false);
    assert.equal(layout.sidebarWidth > 0, split);
    assert.ok(width - layout.sidebarWidth >= 420);
  }
});

test("short phone landscapes stay compact, and both columns fit at the breakpoint", () => {
  assert.deepEqual(windowLayout({ width: 874, height: 402 }), { shortLandscape: true, sidebarWidth: 0 });
  assert.equal(windowLayout({ width: 402, height: 874 }).sidebarWidth, 0);
  assert.equal(windowLayout({ width: 759, height: 600 }).sidebarWidth, 0);
  assert.equal(windowLayout({ width: 760, height: 540 }).sidebarWidth, 320);
  assert.equal(windowLayout({ width: 1366, height: 1024 }).sidebarWidth, 388);
});
