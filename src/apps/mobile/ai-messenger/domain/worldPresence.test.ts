import assert from "node:assert/strict";
import test from "node:test";
import type { CommunitySnapshot } from "./communityWorld.ts";
import { createLocalPresenceTransport, resolvePeerPresences } from "./worldPresence.ts";
import { deriveHouseNumber } from "./world.ts";

test("resolvePeerPresences derives house numbers, zones, and phoneRaised cleanly", () => {
  const now = 1_700_000_000_000;
  const snap = {
    users: [
      { id: "alice", name: "Alice", online: true, connected: false, removed: false, role: "member" },
      { id: "bob", name: "Bob", online: true, connected: true, removed: false, role: "developer" },
      { id: "carol", name: "Carol", online: false, connected: false, removed: false, role: "member" },
      { id: "gone", name: "Gone", online: true, connected: false, removed: true, role: "member" },
    ],
  } as unknown as CommunitySnapshot;

  const map = resolvePeerPresences(
    snap,
    {
      alice: { text: "嗨～", createdAt: now - 15_000 },
    },
    now,
  );

  assert.equal(Object.keys(map).length, 3);
  assert.equal(map.gone, undefined);
  assert.equal(map.alice.space, "island");
  assert.equal(map.alice.zone, "garden");
  assert.equal(map.alice.phoneRaised, true);
  assert.equal(map.alice.houseNumber, deriveHouseNumber("alice"));
  assert.equal(map.bob.zone, "studio");
  assert.equal(map.bob.phoneRaised, true);
  assert.equal(map.carol.space, "cabin");
  assert.equal(map.carol.phoneRaised, false);
});

test("createLocalPresenceTransport broadcasts remote peer updates", () => {
  const transport = createLocalPresenceTransport();
  let seen = 0;
  const unsub = transport.subscribePeers(next => {
    seen = Object.keys(next).length;
  });
  transport.receiveRemote({
    userId: "u1",
    name: "Nono",
    space: "island",
    zone: "garden",
    phoneRaised: true,
    houseNumber: deriveHouseNumber("u1"),
    online: true,
    statusText: "正在看手机",
    updatedAt: Date.now(),
  });
  assert.equal(seen, 1);
  assert.equal(transport.snapshot().u1.phoneRaised, true);
  unsub();
});
