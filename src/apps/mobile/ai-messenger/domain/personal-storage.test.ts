import assert from "node:assert/strict";
import test from "node:test";
import { reduce } from "./model.ts";
import { createDemoState } from "../fixtures/demo.ts";
import { outingConversationId, outingMemoryId } from "./outings.ts";
import { personalArchive } from "./personal-storage.ts";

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
  state = reduce(state, { type: "add_memory", id: outingMemoryId, scope: "偏好", source: "我的毕方", text: "优先下午" });
  state = reduce(state, { type: "start_outing", now: 1000001 });
  state = reduce(state, { type: "outing_note", text: "这周想避开人多的地方", now: 1000002 });
  state = reduce(state, { type: "share_outing", body: "小林，周六去看展吗？", now: 1000003 });
  await archive.save(state);

  const reopened = personalArchive(disk, () => {});
  const restored = await reopened.load();
  assert.deepEqual(restored, JSON.parse(JSON.stringify(state)));
  assert.equal(restored?.outing?.phase, "shared");
  assert.equal(restored?.outing?.period, "afternoon");
  assert.deepEqual(restored.messages.filter(m => m.conversationId === outingConversationId).map(m => m.text), ["小林，周六去看展吗？"]);

  const forgotten = reduce(restored, { type: "forget_memory", memoryId: outingMemoryId });
  await reopened.save(forgotten);
  assert.equal((await reopened.load())?.memories.some(item => item.id === outingMemoryId), false);
});

test("unknown, malformed or incomplete records are preserved until explicit reset", async () => {
  const fresh = createDemoState();
  for (const raw of ["{", JSON.stringify({ version: 8, state: fresh }),
    JSON.stringify({ version: 1, state: { ...fresh, messages: null } })]) {
    const disk = memoryDisk(raw);
    const notices: (string | null)[] = [];
    const archive = personalArchive(disk, message => notices.push(message));
    assert.equal(await archive.load(), null);
    await archive.save(fresh);
    assert.equal(await disk.getItem(), raw);
    assert.ok(notices[0]);
    await archive.reset(fresh);
    assert.deepEqual(await archive.load(), JSON.parse(JSON.stringify(fresh)));
    assert.equal(notices.at(-1), null);
  }
});

test("a slower earlier write cannot replace a newer change", async () => {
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
  const firstSave = archive.save(before);
  const after = reduce(before, { type: "create_topic", id: "private-project", title: "读书", now: 400 });
  void archive.save(after);
  releaseWrite();
  await firstSave;
  assert.deepEqual(await archive.load(), JSON.parse(JSON.stringify(after)));
});
