import { defaultWardrobe, isWardrobe, type Wardrobe } from "./appearance.ts";
import { ensureWorkExample } from "./model.ts";
import type { State } from "./types.ts";

const storageKey = "personal-agent.state";
const collections = [
  "agents", "devices", "remoteSessions", "memories", "routines", "spaces",
  "conversations", "messages", "proposals", "tasks", "runs", "approvals",
  "artifacts", "activities", "instructions"
] as const;

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === "string");
}

// Restore the complete reducer snapshot together so that conversation links,
// task approvals and private/shared records keep the same identities.
function readSnapshot(raw: string) {
  const record = JSON.parse(raw);
  if (record?.version !== 1 && record?.version !== 2) throw new Error("Unknown snapshot version");
  const appearance: unknown = record.version === 1 ? defaultWardrobe : record.appearance;
  if (!isWardrobe(appearance)) throw new Error("Damaged wardrobe");
  const state: State = record.state;
  if (!state || !Number.isSafeInteger(state.sequence) || state.sequence < 0 ||
      typeof state.runtime?.mobile !== "boolean" || typeof state.runtime.connected !== "boolean" ||
      typeof state.runtime.connectedLabel !== "string" ||
      !collections.every(key => Array.isArray(state[key]) &&
        state[key].every(row => row && typeof row.id === "string") &&
        new Set(state[key].map(row => row.id)).size === state[key].length)) {
    throw new Error("Incomplete snapshot");
  }
  const messages = new Map(state.messages.map(message => [message.id, message]));
  if (!state.conversations.some(thread => thread.id === "primary" && thread.kind === "primary") ||
      !state.conversations.every(thread => typeof thread.title === "string" &&
        strings(thread.participantIds) && strings(thread.messageIds) &&
        thread.messageIds.every(id => messages.get(id)?.conversationId === thread.id)) ||
      !state.messages.every(message => typeof message.text === "string" && typeof message.authorId === "string" &&
        (message.sourceMessageId === undefined || messages.has(message.sourceMessageId)) &&
        (message.replyToId === undefined || messages.get(message.replyToId)?.conversationId === message.conversationId)) ||
      !state.memories.every(memory => typeof memory.text === "string" && typeof memory.source === "string") ||
      !state.tasks.every(task => strings(task.runIds) && strings(task.instructionIds)) ||
      !state.remoteSessions.every(session => strings(session.recentSteps))) {
    throw new Error("Damaged snapshot");
  }
  const outing = state.outing;
  if (outing !== undefined && (!outing || typeof outing.id !== "string" || !strings(outing.notes) ||
      !["any", "morning", "afternoon", "evening"].includes(outing.period) ||
      !["draft", "shared", "replied", "closed"].includes(outing.phase) ||
      (outing.phase !== "draft" && typeof outing.sharedBody !== "string") ||
      ((outing.phase === "replied" || outing.phase === "closed") && typeof outing.reply !== "string"))) {
    throw new Error("Damaged outing");
  }
  return { state: ensureWorkExample(state), appearance };
}

interface LocalStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export type ChatReadingPosition = { firstId: string; offset: number; lastId: string };

const readingPositionStorageKey = "bifang.chat.reading.v1";
const maxReadingThreads = 40;

function readReadingPositions(raw: string): Map<string, ChatReadingPosition> {
  const record: unknown = JSON.parse(raw);
  if (!record || typeof record !== "object" || Array.isArray(record) ||
      (record as { version?: unknown }).version !== 1 ||
      !(record as { positions?: unknown }).positions ||
      typeof (record as { positions?: unknown }).positions !== "object" ||
      Array.isArray((record as { positions?: unknown }).positions)) {
    throw new Error("Damaged chat reading positions");
  }
  const entries = Object.entries((record as { positions: Record<string, unknown> }).positions);
  if (entries.length > maxReadingThreads) throw new Error("Too many chat reading positions");
  const positions = new Map<string, ChatReadingPosition>();
  for (const [threadId, value] of entries) {
    if (!threadId || threadId.length > 160 || !value || typeof value !== "object") {
      throw new Error("Damaged chat reading position");
    }
    const item = value as Partial<ChatReadingPosition>;
    if (typeof item.firstId !== "string" || !item.firstId || item.firstId.length > 256 ||
        typeof item.lastId !== "string" || !item.lastId || item.lastId.length > 256 ||
        typeof item.offset !== "number" || !Number.isFinite(item.offset) || Math.abs(item.offset) > 100_000) {
      throw new Error("Damaged chat reading position");
    }
    positions.set(threadId, { firstId: item.firstId, offset: item.offset, lastId: item.lastId });
  }
  return positions;
}

/** Persist only conversation and message identities plus a pixel offset. Draft text is never included. */
export function chatReadingArchive(storage: LocalStorage, report: (message: string | null) => void) {
  let writable = false;
  let positions = new Map<string, ChatReadingPosition>();
  let pending: Map<string, ChatReadingPosition> | undefined;
  let writing: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function load() {
    writable = false;
    try {
      const raw = await storage.getItem(readingPositionStorageKey);
      positions = raw === null ? new Map() : readReadingPositions(raw);
    } catch {
      positions = new Map();
      report("阅读位置未能恢复，将从最新消息打开。");
    }
    writable = true;
    return new Map(positions);
  }

  async function flush() {
    if (timer) clearTimeout(timer);
    timer = undefined;
    if (writing) return writing;
    writing = (async () => {
      while (pending) {
        const current = pending;
        pending = undefined;
        try {
          await storage.setItem(readingPositionStorageKey, JSON.stringify({
            version: 1,
            positions: Object.fromEntries([...current].slice(-maxReadingThreads)),
          }));
          report(null);
        } catch {
          report("阅读位置尚未保存到本机。");
        }
      }
    })().finally(() => { writing = undefined; });
    return writing;
  }

  function update(next: Map<string, ChatReadingPosition>) {
    positions = next;
    if (!writable) return;
    pending = new Map([...positions].slice(-maxReadingThreads));
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { void flush(); }, 250);
  }

  return {
    load,
    save(threadId: string, position: ChatReadingPosition) {
      const next = new Map(positions);
      next.delete(threadId);
      next.set(threadId, position);
      update(next);
    },
    remove(threadId: string) {
      const next = new Map(positions);
      next.delete(threadId);
      update(next);
    },
    clear() { update(new Map()); },
    flush,
  };
}

export function personalArchive(storage: LocalStorage, report: (message: string | null) => void) {
  let writable = false;
  let pending: { state: State; appearance: Wardrobe } | undefined;
  let writing: Promise<void> | undefined;

  async function load() {
    writable = false;
    try {
      const raw = await storage.getItem(storageKey);
      const saved = raw === null ? null : readSnapshot(raw);
      writable = true;
      return saved;
    } catch {
      report("本机记录暂时无法读取。本次更改仅保留在当前会话，请重新打开再试。");
      return null;
    }
  }

  async function flush() {
    while (pending) {
      const current = pending;
      pending = undefined;
      try {
        await storage.setItem(storageKey, JSON.stringify({ version: 2, ...current }));
        report(null);
      } catch {
        report("本次更改尚未保存到本机。");
      }
    }
    writing = undefined;
  }

  function save(state: State, appearance: Wardrobe) {
    if (!writable) return;
    pending = { state, appearance };
    writing ??= Promise.resolve().then(flush);
    return writing;
  }

  function reset(state: State) {
    // Explicitly confirmed in Studio. A failed load alone never overwrites data.
    writable = true;
    return save(state, defaultWardrobe);
  }
  return { load, save, reset };
}

const liveStorageKey = "bifang.live.state";

// These three built-in suggestions never had a scheduler or an actual subscription.
function liveState(state: State) {
  // A lookup name is a transient aid to review, not part of the durable authorization.
  const messages = state.messages.map(message => message.liveApproval?.workLabel
    ? { ...message, liveApproval: { ...message.liveApproval, workLabel: undefined } } : message);
  return { ...state, messages, remoteSessions: [], routines: state.routines.filter(item => !["rt-1", "rt-2", "rt-3"].includes(item.id)) };
}

function readLiveSnapshot(raw: string) {
  const record = JSON.parse(raw);
  if (record?.version !== 3) throw new Error("Unknown live snapshot version");
  const appearance: unknown = record.appearance;
  if (!isWardrobe(appearance)) throw new Error("Damaged wardrobe");
  const state: State = record.state;
  if (!state || !Number.isSafeInteger(state.sequence) || state.sequence < 0 ||
      typeof state.runtime?.mobile !== "boolean" || typeof state.runtime.connected !== "boolean" ||
      typeof state.runtime.connectedLabel !== "string" ||
      !collections.every(key => Array.isArray(state[key]) &&
        state[key].every(row => row && typeof row.id === "string") &&
        new Set(state[key].map(row => row.id)).size === state[key].length)) {
    throw new Error("Incomplete live snapshot");
  }
  if (!state.conversations.some(thread => thread.id === "primary" && thread.kind === "primary")) {
    throw new Error("Missing primary thread");
  }
  return { state: liveState(state), appearance };
}

export function liveArchive(storage: LocalStorage, report: (message: string | null) => void) {
  let writable = false;
  let pending: { state: State; appearance: Wardrobe } | undefined;
  let writing: Promise<void> | undefined;

  async function load() {
    writable = false;
    try {
      const raw = await storage.getItem(liveStorageKey);
      const saved = raw === null ? null : readLiveSnapshot(raw);
      writable = true;
      return saved;
    } catch {
      writable = true;
      return null;
    }
  }

  async function flush() {
    while (pending) {
      const current = pending;
      pending = undefined;
      try {
        await storage.setItem(liveStorageKey, JSON.stringify({ version: 3, ...current, state: liveState(current.state) }));
        report(null);
      } catch {
        report("本次更改尚未保存到本机。");
      }
    }
    writing = undefined;
  }

  function save(state: State, appearance: Wardrobe) {
    if (!writable) return;
    pending = { state, appearance };
    writing ??= Promise.resolve().then(flush);
    return writing;
  }

  function reset(state: State) {
    writable = true;
    return save(state, defaultWardrobe);
  }

  return { load, save, reset };
}
