import { computerIssue } from "./task-draft.ts";
import type { State } from "./types.ts";

export type RadioLight = "quiet" | "online" | "busy" | "waiting";
export type Cartridge = "board" | "code" | "star" | "grid";
export type CabinApp = {
  id: string;
  title: string;
  description: string;
  pinnedToNow?: boolean;
  lastOpenedAt?: number;
  status?: string;
};

export function cartridgeFor(id: string): Cartridge {
  if (id === "builtin-gomoku") return "board";
  if (id === "builtin-regex-playground") return "code";
  if (id === "builtin-daily-divination") return "star";
  return "grid";
}

// Only the lamp state and a count cross the renderer boundary.
export function cabinRadio(state: State, directory: Parameters<typeof computerIssue>[2] = "ready") {
  const channels = state.devices.map(device => {
    const issue = computerIssue(state, device.id, directory);
    const sessions = issue ? [] : state.remoteSessions.filter(s => s.deviceId === device.id &&
      (s.status === "running" || s.status === "awaiting_approval"));
    return { device, issue, sessions };
  });
  const available = channels.filter(c => !c.issue).length;
  const active = channels.flatMap(c => c.sessions);
  const light: RadioLight = active.some(s => s.status === "awaiting_approval") ? "waiting"
    : active.length ? "busy" : available ? "online" : "quiet";
  return { available, light, channels };
}
