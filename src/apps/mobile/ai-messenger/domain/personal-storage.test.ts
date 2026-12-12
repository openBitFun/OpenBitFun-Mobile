import assert from "node:assert/strict";
import test from "node:test";
import { createCleanState, reduce } from "./model.ts";
import { createDemoState } from "../fixtures/demo.ts";
import { outingConversationId, outingMemoryId } from "./outings.ts";
import { workConversationId, workQuestionId } from "./work-reply.ts";
import { defaultWardrobe } from "./appearance.ts";
import { liveArchive, personalArchive } from "./personal-storage.ts";

function memoryDisk(initial: string | null = null) {
  let value = initial;
  return {
    async getItem() { return value; },
    async setItem(_key: string, data: string) { value = data; }
  };
}

test("reopen restores the exact private and shared threads, then remembers a forgotten preference", async () => {
  const disk = memoryDisk();
  const archive = personalArchive(disk, () => {});
  assert.equal(await archive.load(), null);
  let state = createDemoState(1000000);
  state = reduce(state, { type: "add_memory", conversationId: null, id: outingMemoryId, scope: "偏好", source: "我的毕方", text: "优先下午" });
  state = reduce(state, { type: "start_outing", now: 1000001 });
  state = reduce(state, { type: "outing_note", text: "这周想避开人多的地方", now: 1000002 });
  state = reduce(state, { type: "share_outing", body: "小林，周六去看展吗？", now: 1000003 });
  await archive.save(state, defaultWardrobe);

  const reopened = personalArchive(disk, () => {});
  const restored = (await reopened.load())?.state;
  assert.ok(restored);
  assert.deepEqual(restored, JSON.parse(JSON.stringify(state)));
  assert.equal(restored?.outing?.phase, "shared");
  assert.equal(restored?.outing?.period, "afternoon");
  assert.deepEqual(restored.messages.filter(m => m.conversationId === outingConversationId).map(m => m.text), ["小林，周六去看展吗？"]);

  const forgotten = reduce(restored, { type: "forget_memory", memoryId: outingMemoryId });
  await reopened.save(forgotten, defaultWardrobe);
  assert.equal((await reopened.load())?.state.memories.some(item => item.id === outingMemoryId), false);
});

test("reopen preserves a GenUI checklist selection with its message archive", async () => {
  const disk = memoryDisk();
  const archive = liveArchive(disk, () => {});
  await archive.load();
  let state = createCleanState();
  state = reduce(state, {
    type: "publish_genui_card",
    conversationId: "primary",
    cardId: "archive-card",
    payloadJson: JSON.stringify({ schemaVersion: 1, title: "清单", fallbackText: "清单", blocks: [
      { type: "checklist", items: [{ id: "first", label: "核对标题", checked: false }] }
    ] }),
    fallbackText: "清单",
    now: 1000001,
  });
  state = reduce(state, { type: "set_genui_checklist_item", cardId: "archive-card", itemId: "first", checked: true });
  await archive.save(state, defaultWardrobe);
  const restored = (await liveArchive(disk, () => {}).load())?.state;
  assert.deepEqual(restored?.messages.find(message => message.genUiCard?.cardId === "archive-card")?.genUiCard?.checklistState, { first: true });
});

test("unknown, malformed or incomplete records are preserved until explicit reset", async () => {
  const fresh = createDemoState();
  for (const raw of ["{", JSON.stringify({ version: 8, state: fresh }),
    JSON.stringify({ version: 1, state: { ...fresh, messages: null } }),
    JSON.stringify({ version: 2, state: fresh, appearance: { color: "corrupt", finish: "plush" } })]) {
    const disk = memoryDisk(raw);
    const notices: (string | null)[] = [];
    const archive = personalArchive(disk, message => notices.push(message));
    assert.equal(await archive.load(), null);
    await archive.save(fresh, defaultWardrobe);
    assert.equal(await disk.getItem(), raw);
    assert.ok(notices[0]);
    await archive.reset(fresh);
    assert.deepEqual(await archive.load(), { state: JSON.parse(JSON.stringify(fresh)), appearance: defaultWardrobe });
    assert.equal(notices.at(-1), null);
  }
});

test("a slower write cannot replace a later thread or wardrobe change", async () => {
  const disk = memoryDisk();
  let releaseWrite!: () => void;
  const firstWrite = new Promise<void>(resolve => { releaseWrite = resolve; });
  let writes = 0;
  const archive = personalArchive({
    getItem: disk.getItem,
    async setItem(key, value) {
      if (++writes === 1) await firstWrite;
      await disk.setItem(key, value);
    }
  }, () => {});
  await archive.load();
  const before = createDemoState();
  const firstSave = archive.save(before, defaultWardrobe);
  await Promise.resolve();
  const after = reduce(before, { type: "create_topic", id: "private-project", title: "读书", now: 400 });
  void archive.save(after, { color: "cyan", finish: "plush" });
  const look = { color: "cyan", finish: "smooth" } as const;
  const lastSave = archive.save(after, look);
  releaseWrite();
  await lastSave;
  await firstSave;
  assert.deepEqual(await archive.load(), { state: JSON.parse(JSON.stringify(after)), appearance: look });
});

test("old snapshots keep existing content and acquire the default wardrobe until the user changes it", async () => {
  const initial = createDemoState(10000);
  const state = reduce(initial, { type: "create_topic", id: "kept", title: "周末", now: 10001 });
  const oldState = {
    ...state,
    conversations: state.conversations.filter(item => item.id !== workConversationId),
    messages: state.messages.filter(item => item.id !== workQuestionId)
  };
  const legacy = JSON.stringify({ version: 1, state: oldState });
  const disk = memoryDisk(legacy);
  const archive = personalArchive(disk, () => {});
  const saved = await archive.load();
  assert.ok(saved);
  assert.deepEqual(saved.appearance, defaultWardrobe);
  assert.deepEqual(saved.state.conversations.filter(item => item.id !== workConversationId), oldState.conversations);
  assert.deepEqual(saved.state.messages.filter(item => item.id !== workQuestionId), JSON.parse(JSON.stringify(oldState.messages)));
  assert.deepEqual(saved.state.conversations.find(item => item.id === workConversationId)?.messageIds, [workQuestionId]);
  assert.equal(await disk.getItem(), legacy);

  const look = { color: "tomato", finish: "smooth" } as const;
  await archive.save(saved.state, look);
  const reopened = personalArchive(disk, () => {});
  assert.deepEqual(await reopened.load(), { state: saved.state, appearance: look });
  await reopened.reset(initial);
  assert.deepEqual((await reopened.load())?.appearance, defaultWardrobe);
});


test("live device session listings are discarded on upgrade and excluded from saved snapshots", async () => {
  const state = createDemoState(1000);
  assert.ok(state.remoteSessions.length);
  const disk = memoryDisk(JSON.stringify({ version: 3, state, appearance: defaultWardrobe }));
  const archive = liveArchive(disk, () => {});
  assert.deepEqual((await archive.load())?.state.remoteSessions, []);
  await archive.save(state, defaultWardrobe);
  assert.deepEqual(JSON.parse((await disk.getItem())!).state.remoteSessions, []);
});
