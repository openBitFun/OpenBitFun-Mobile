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
function readSnapshot(raw: string): State {
  const record = JSON.parse(raw);
  if (record?.version !== 1) throw new Error("Unknown snapshot version");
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
      !state.messages.every(message => typeof message.text === "string" && typeof message.authorId === "string") ||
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
  return state;
}

interface LocalStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export function personalArchive(storage: LocalStorage, report: (message: string | null) => void) {
  let writable = false;
  let pending: State | undefined;
  let writing = false;

  async function load() {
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

  async function save(state: State) {
    if (!writable) return;
    pending = state;
    if (writing) return;
    writing = true;
    while (pending) {
      const current = pending;
      pending = undefined;
      try {
        await storage.setItem(storageKey, JSON.stringify({ version: 1, state: current }));
        report(null);
      } catch {
        report("本次更改尚未保存到本机。");
      }
    }
    writing = false;
  }

  function reset(state: State) {
    // Explicitly confirmed in Studio. A failed load alone never overwrites data.
    writable = true;
    return save(state);
  }
  return { load, save, reset };
}
