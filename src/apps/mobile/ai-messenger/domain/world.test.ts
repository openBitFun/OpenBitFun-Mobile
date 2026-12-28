import assert from "node:assert/strict";
import test from "node:test";
import { cabinRadio, cartridgeFor } from "./cabinStations.ts";
import { defaultWardrobe } from "./appearance.ts";
import { createCleanState } from "./model.ts";
import {
  addGuestbookEntry,
  addMailboxNote,
  addWorldGoal,
  addWorldNote,
  advanceWorldGoal,
  boardNotes,
  computePlantStage,
  createDefaultWorldState,
  deleteWorldNote,
  deriveHouseNumber,
  greetingForTime,
  localDateKey,
  markGuestbookRead,
  markMailboxRead,
  projectWorldSnapshot,
  recordWorldPet,
  recordWorldVisit,
  replyGuestbookEntry,
  resolveTimeOfDay,
  setActiveRoom,
  setHouseMotto,
  setRoomTheme,
  setScenePreset,
  setTimeOverride,
  shouldPlayWakeUp,
  toggleWorldNote,
  worldArchive,
} from "./world.ts";

test("resolveTimeOfDay maps local hours and respects overrides", () => {
  const morning = new Date(2026, 11, 15, 8, 30).getTime();
  const afternoon = new Date(2026, 11, 15, 14, 0).getTime();
  const evening = new Date(2026, 11, 15, 18, 45).getTime();
  const night = new Date(2026, 11, 15, 23, 15).getTime();
  const lateNight = new Date(2026, 11, 15, 3, 10).getTime();

  assert.equal(resolveTimeOfDay("auto", morning), "morning");
  assert.equal(resolveTimeOfDay("auto", afternoon), "afternoon");
  assert.equal(resolveTimeOfDay("auto", evening), "evening");
  assert.equal(resolveTimeOfDay("auto", night), "night");
  assert.equal(resolveTimeOfDay("auto", lateNight), "night");
  assert.equal(resolveTimeOfDay("evening", morning), "evening");
  assert.equal(greetingForTime("morning"), "早上好，欢迎回来");
  assert.equal(greetingForTime("night"), "夜深了，欢迎回来");
});

test("shouldPlayWakeUp triggers on first launch, new calendar day, or >= 4h absence", () => {
  const t1 = new Date(2026, 11, 15, 9, 0).getTime();
  const fresh = createDefaultWorldState(t1);
  assert.equal(fresh.activeRoom, "cabin");
  assert.equal(shouldPlayWakeUp(fresh, t1), true);

  const visited = recordWorldVisit(fresh, t1);
  assert.equal(shouldPlayWakeUp(visited, t1 + 30 * 60 * 1000), false);
  assert.equal(shouldPlayWakeUp(visited, t1 + 4 * 60 * 60 * 1000), true);

  const late = new Date(2026, 11, 15, 23, 0).getTime();
  const visitedLate = recordWorldVisit(fresh, late);
  const nextDayEarly = new Date(2026, 11, 16, 1, 30).getTime();
  assert.notEqual(localDateKey(late), localDateKey(nextDayEarly));
  assert.equal(shouldPlayWakeUp(visitedLate, nextDayEarly), true);
});

test("computePlantStage grows across goal progress thresholds", () => {
  assert.equal(computePlantStage([]), 0);
  assert.equal(computePlantStage([{ id: "g1", title: "A", progress: 0, maxSteps: 4, updatedAt: 1 }]), 0);
  assert.equal(computePlantStage([{ id: "g1", title: "A", progress: 1, maxSteps: 4, updatedAt: 1 }]), 1);
  assert.equal(computePlantStage([{ id: "g1", title: "A", progress: 2, maxSteps: 4, updatedAt: 1 }]), 1);
  assert.equal(computePlantStage([{ id: "g1", title: "A", progress: 3, maxSteps: 4, updatedAt: 1 }]), 2);
  assert.equal(computePlantStage([{ id: "g1", title: "A", progress: 5, maxSteps: 6, updatedAt: 1 }]), 2);
  assert.equal(computePlantStage([{ id: "g1", title: "A", progress: 6, maxSteps: 8, updatedAt: 1 }]), 3);
});

test("world state reducers update notes, goals, room, theme, time, and pet count", () => {
  const base = createDefaultWorldState(1000);
  const withNote = addWorldNote(base, "买一盆新绿植", "coral", 2000);
  assert.equal(withNote.notes.length, base.notes.length + 1);
  assert.equal(withNote.notes[0].text, "买一盆新绿植");
  assert.equal(withNote.notes[0].done, false);

  const toggled = toggleWorldNote(withNote, withNote.notes[0].id);
  assert.equal(toggled.notes[0].done, true);

  const removed = deleteWorldNote(toggled, withNote.notes[0].id);
  assert.equal(removed.notes.length, base.notes.length);

  const withGoal = addWorldGoal(base, "完成原型演示", 3, 3000);
  assert.equal(withGoal.goals[0].progress, 0);
  const advanced = advanceWorldGoal(withGoal, withGoal.goals[0].id, 4000);
  assert.equal(advanced.goals[0].progress, 1);

  const roomed = setActiveRoom(
    setRoomTheme(setTimeOverride(advanced, "night"), "midnight-studio"),
    "studio",
  );
  assert.equal(roomed.activeRoom, "studio");
  assert.equal(roomed.roomTheme, "midnight-studio");
  assert.equal(roomed.timeOverride, "night");

  const petted = recordWorldPet(roomed);
  assert.equal(petted.petCount, 1);
});

test("the wall prioritizes open dated notes and only passes eight anonymous papers to the scene", () => {
  let world = createDefaultWorldState(1);
  world = addWorldNote(world, "私人笔记", "teal", 2, "2026-12-15");
  const first = world.notes[0];
  for (let i = 0; i < 20; i++) world = addWorldNote(world, "无日期", "amber", i + 3);
  assert.equal(boardNotes(world).length, 21);
  assert.equal(boardNotes(world)[0].id, first.id);
  const { environment } = projectWorldSnapshot({ world, state: createCleanState(), wardrobe: defaultWardrobe,
    modelReady: false, activeTurn: false, now: 100 });
  assert.equal(environment.notes.length, 8);
  assert.deepEqual(environment.notes[0], { id: first.id, color: "teal", done: false });
  assert.equal(boardNotes(toggleWorldNote(world, first.id)).at(-1)?.id, first.id);
});

test("projectWorldSnapshot reflects unconfigured, running, and awaiting-approval states honestly", () => {
  const now = new Date(2026, 11, 15, 10, 0).getTime();
  const world = setActiveRoom(createDefaultWorldState(now), "garden");
  const clean = createCleanState();

  const noModelSnap = projectWorldSnapshot({
    state: clean,
    wardrobe: defaultWardrobe,
    modelReady: false,
    activeTurn: false,
    world,
    now,
  });
  assert.equal(noModelSnap.bifang.modelReady, false);
  assert.equal(noModelSnap.bifang.mood, "idle");
  assert.equal(noModelSnap.bifang.activity, "idle");
  assert.equal(noModelSnap.bifang.statusLabel, "基础陪伴模式");
  assert.equal(noModelSnap.environment.activeRoom, "garden");
  assert.equal(noModelSnap.environment.timeOfDay, "morning");
  assert.equal(noModelSnap.environment.plantStage, 1);

  const workingSnap = projectWorldSnapshot({
    state: clean,
    wardrobe: { color: "cyan", finish: "smooth" },
    modelReady: true,
    activeTurn: true,
    world,
    now,
  });
  assert.equal(workingSnap.bifang.color, "cyan");
  assert.equal(workingSnap.bifang.finish, "smooth");
  assert.equal(workingSnap.bifang.mood, "running");
  assert.equal(workingSnap.bifang.activity, "working");

  const approvalState = {
    ...clean,
    messages: [
      {
        id: "m-app",
        conversationId: "primary",
        authorId: "bifang",
        text: "请确认",
        createdAt: now,
        kind: "live_approval" as const,
        liveApproval: {
          approvalId: "ap-1",
          turnId: "t-1",
          toolName: "remote_send_session_input",
          resource: "MacBook Pro",
          operation: "write",
          purpose: "发送指令",
          argumentsPreview: "pnpm test",
          expiresAt: now + 60_000,
          status: "pending" as const,
        },
      },
    ],
  };
  const awaitingSnap = projectWorldSnapshot({
    state: approvalState,
    wardrobe: defaultWardrobe,
    modelReady: true,
    activeTurn: true,
    world,
    now,
  });
  assert.equal(awaitingSnap.bifang.mood, "awaiting");
  assert.equal(awaitingSnap.bifang.activity, "awaiting");
  assert.equal(awaitingSnap.workstation.pendingApprovalsCount, 1);

  const remoteSessionState = {
    ...clean,
    devices: [{ id: "d1", name: "Studio Mac", platform: "macOS" as const, online: true, summary: "在线" }],
    remoteSessions: [
      {
        id: "s1",
        deviceId: "d1",
        workspaceName: "OpenBitFun-Mobile",
        title: "Build prototype",
        status: "running" as const,
        headline: "Running",
        recentSteps: [],
        updatedLabel: "刚刚",
      },
    ],
  };
  const remoteSnap = projectWorldSnapshot({
    state: remoteSessionState,
    wardrobe: defaultWardrobe,
    modelReady: true,
    activeTurn: false,
    world,
    now,
  });
  assert.equal(remoteSnap.workstation.onlineDevicesCount, 1);
  assert.equal(remoteSnap.workstation.runningSessionsCount, 1);
  assert.equal(remoteSnap.bifang.activity, "working");
  assert.equal(remoteSnap.workstation.radio, "busy");
  assert.equal(cabinRadio({ ...remoteSessionState, remoteSessions: [] }).light, "online");
  const pending = { ...remoteSessionState.remoteSessions[0]!, status: "awaiting_approval" as const, id: "waiting" };
  const both = { ...remoteSessionState, remoteSessions: [...remoteSessionState.remoteSessions, pending] };
  assert.equal(cabinRadio(both).light, "waiting");
  for (const directory of ["loading", "failed"] as const) {
    assert.equal(cabinRadio(both, directory).light, "quiet");
  }
  for (const issue of [{ awarenessEnabled: false }, { online: false }, { compatible: false }, { presenceUnknown: true }]) {
    const radio = cabinRadio({ ...both, devices: [{ ...both.devices[0]!, ...issue }] });
    assert.equal(radio.available, 0);
    assert.equal(radio.light, "quiet");
    assert.deepEqual(radio.channels[0]?.sessions, []);
  }
});

test("cartridge art follows the miniapp catalog ids with a fallback for generated apps", () => {
  assert.deepEqual(["builtin-gomoku", "builtin-regex-playground", "builtin-daily-divination", "personal-1"]
    .map(cartridgeFor), ["board", "code", "star", "grid"]);
});

test("worldArchive persists, restores backward-compatible v1 states, and recovers from corruption", async () => {
  const mem = new Map<string, string>();
  const storage = {
    async getItem(key: string) {
      return mem.get(key) ?? null;
    },
    async setItem(key: string, value: string) {
      mem.set(key, value);
    },
  };
  const notices: Array<string | null> = [];
  const archive = worldArchive(storage, msg => notices.push(msg));
  assert.equal(await archive.load(), null);

  const next = setActiveRoom(
    addWorldNote(createDefaultWorldState(1000), "测试便签", "lavender", 2000, "2026-12-16"),
    "studio",
  );
  archive.save(next);
  await archive.flush();

  const restored = await archive.load();
  assert.ok(restored);
  assert.equal(restored.activeRoom, "studio");
  assert.equal(restored.notes[0].text, "测试便签");
  assert.equal(restored.notes[0].due, "2026-12-16");

  // Backward compatibility when activeRoom wasn't stored yet
  const legacy = { ...next };
  delete (legacy as { activeRoom?: string }).activeRoom;
  mem.set("bifang.world.state.v1", JSON.stringify(legacy));
  const legacyRestored = await archive.load();
  assert.ok(legacyRestored);
  assert.equal(legacyRestored.activeRoom, "cabin");

  mem.set("bifang.world.state.v1", "{bad json");
  const recovered = await archive.load();
  assert.equal(recovered, null);
  assert.ok(notices.some(n => typeof n === "string" && n.includes("恢复")));
});

test("completed notes leave the scene but remain recoverable on the board", () => {
  const world = addWorldNote(createDefaultWorldState(0), "复盘", "coral", 101);
  const note = world.notes[0];
  const snapshot = (current: typeof world) => projectWorldSnapshot({
    state: createCleanState(), wardrobe: defaultWardrobe, world: current, activeTurn: false, modelReady: false,
  });
  const done = toggleWorldNote(world, note.id);
  assert.deepEqual(snapshot(done).environment.notes, []);
  assert.equal(boardNotes(done)[0].done, true);
  assert.equal(snapshot(toggleWorldNote(done, note.id)).environment.notes[0].id, note.id);
});

test("bedtime starts at 23 local time, ends at 5 and follows the explicit lighting override", () => {
  function bedtime(hour: number, override: "auto" | "night" | "afternoon" = "auto") {
    const now = new Date(2026, 11, 15, hour, 0).getTime();
    return projectWorldSnapshot({ state: createCleanState(), world: setTimeOverride(createDefaultWorldState(now), override),
      wardrobe: defaultWardrobe, activeTurn: false, modelReady: false, now }).environment.bedtime;
  }
  assert.equal(bedtime(22), false);
  assert.equal(bedtime(23), true);
  assert.equal(bedtime(4), true);
  assert.equal(bedtime(5), false);
  assert.equal(bedtime(15, "night"), true);
  assert.equal(bedtime(1, "afternoon"), false);
});

test("scenePreset switches cleanly and defaults to cozy-cabin for legacy archives", async () => {
  const now = new Date(2026, 11, 22, 14, 0).getTime();
  const base = createDefaultWorldState(now);
  assert.equal(base.scenePreset, "cozy-cabin");
  const office = setScenePreset(base, "ai-office");
  assert.equal(office.scenePreset, "ai-office");
  const snap = projectWorldSnapshot({
    state: createCleanState(),
    world: office,
    wardrobe: defaultWardrobe,
    activeTurn: false,
    modelReady: true,
    now,
  });
  assert.equal(snap.environment.scenePreset, "ai-office");
  assert.deepEqual(snap.agents.map(a => a.id), ["bifang"]);

  const mem = new Map<string, string>();
  const archive = worldArchive({
    getItem: async k => mem.get(k) ?? null,
    setItem: async (k, v) => { mem.set(k, v); },
  }, () => {});
  const legacy = { ...base };
  delete (legacy as { scenePreset?: string }).scenePreset;
  mem.set("bifang.world.state.v1", JSON.stringify(legacy));
  const restored = await archive.load();
  assert.equal(restored?.scenePreset, "cozy-cabin");
});

test("projectWorldSnapshot defaults bifang.form to mascot and respects chibi override", () => {
  const now = new Date(2026, 11, 22, 14, 0).getTime();
  const base = createDefaultWorldState(now);
  const state = createCleanState();

  const defaultSnap = projectWorldSnapshot({
    state,
    world: base,
    wardrobe: defaultWardrobe,
    activeTurn: false,
    modelReady: true,
    now,
  });
  assert.equal(defaultSnap.bifang.form, "mascot");

  const legacySnap = projectWorldSnapshot({
    state,
    world: base,
    wardrobe: { color: "bifang", finish: "plush" },
    activeTurn: false,
    modelReady: true,
    now,
  });
  assert.equal(legacySnap.bifang.form, "mascot");

  const chibiSnap = projectWorldSnapshot({
    state,
    world: base,
    wardrobe: { color: "bifang", finish: "plush", form: "chibi" },
    activeTurn: false,
    modelReady: true,
    now,
  });
  assert.equal(chibiSnap.bifang.form, "chibi");
});

test("cabin houseplate, guestbook, and mailbox helpers manage state cleanly", async () => {
  const num = deriveHouseNumber("user-wgq");
  assert.match(num, /^NO\.\d{3}$/);
  assert.equal(deriveHouseNumber("user-wgq"), num);
  assert.equal(deriveHouseNumber(""), "NO.007");

  let world = createDefaultWorldState(1000);
  world = setHouseMotto(world, "海边喝茶，欢迎敲门");
  assert.equal(world.houseMotto, "海边喝茶，欢迎敲门");

  world = addGuestbookEntry(world, "小鲸", "tea", "小屋超舒服！", 2000);
  assert.equal(world.guestbook?.[0].authorName, "小鲸");
  assert.equal(world.guestbook?.[0].stamp, "tea");
  assert.equal(world.guestbook?.[0].read, false);

  world = replyGuestbookEntry(world, world.guestbook![0].id, "下次再来喝茶～", 3000);
  assert.equal(world.guestbook?.[0].reply, "下次再来喝茶～");
  assert.equal(world.guestbook?.[0].read, true);

  world = addMailboxNote(world, "伙伴助理", "帮主人带了一张提醒纸条", "relay", 4000);
  assert.equal(world.mailboxNotes?.length, 1);
  assert.equal(world.mailboxNotes?.[0].read, false);

  world = markGuestbookRead(world);
  world = markMailboxRead(world);
  assert.equal(world.guestbook?.every(e => e.read), true);
  assert.equal(world.mailboxNotes?.every(m => m.read), true);

  // Legacy archive without guestbook / mailboxNotes / houseMotto still loads cleanly
  const mem = new Map<string, string>();
  const archive = worldArchive({
    getItem: async k => mem.get(k) ?? null,
    setItem: async (k, v) => { mem.set(k, v); },
  }, () => {});
  const legacy: Record<string, unknown> = { ...createDefaultWorldState(500) };
  delete legacy.guestbook;
  delete legacy.mailboxNotes;
  delete legacy.houseMotto;
  mem.set("bifang.world.state.v1", JSON.stringify(legacy));
  const restored = await archive.load();
  assert.ok((restored?.guestbook?.length ?? 0) >= 1);
  assert.deepEqual(restored?.mailboxNotes, []);
  assert.ok(typeof restored?.houseMotto === "string" && restored.houseMotto.length > 0);
});
