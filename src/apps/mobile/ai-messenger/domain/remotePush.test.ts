import { test } from "node:test";
import assert from "node:assert/strict";
import { registration, pushDestination } from "./remotePush.ts";
import { defaultPreferences } from "./messageNotifications.ts";

test("registration sends notification preferences without account or token", () => {
  assert.deepEqual(registration({ ...defaultPreferences, quiet: true, system: true }, false),
    { messages:true, mentions:true, assistants:true, preview:false, quiet:true, active:false });
});

test("remote clicks accept only scoped routes with consistent message references", () => {
  const dm = { space: "dm:gh-34", seq: 4, messageId: "im-4-" + "a".repeat(24) };
  assert.equal(pushDestination(dm)?.space, dm.space);
  assert.equal(pushDestination({ ...dm, seq: 5 }), null);
  assert.equal(pushDestination({ ...dm, space: "dm:gh-1/../lobby" }), null);
  assert.equal(pushDestination({ ...dm, space: "https://example.invalid/" }), null);
  assert.equal(pushDestination({ space: "lobby", seq: 0, messageId: "1".repeat(32) })?.space, "lobby");
  assert.equal(pushDestination({}), null);
});
