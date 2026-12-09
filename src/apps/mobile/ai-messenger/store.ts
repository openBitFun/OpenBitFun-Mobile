import { signal } from "nsh";
import { Haptics, isAvailable } from "nsh/mobile";
import { directConversationIdForAgent, reduce, type Action } from "./domain/model.ts";
import type { State } from "./domain/types.ts";
import type { BifangColor, BifangFinish } from "./assets";
import { createDemoState } from "./fixtures/demo";

export type Tab = "毕方" | "消息" | "我的";

export const activeTab = signal<Tab>("毕方");
export const appState = signal<State>(createDemoState());
export const focusedTaskId = signal<string>("task-research");
export const hopPulse = signal<number>(0);

export const bifangColor = signal<BifangColor>("bifang");
export const bifangFinish = signal<BifangFinish>("plush");
export const wardrobeBounce = signal<number>(0);

export function dispatch(action: Action) {
  appState.set(reduce(appState(), action));
}

export function ensureAgentConversation(agentId: string): string {
  dispatch({ type: "open_agent_conversation", agentId });
  return directConversationIdForAgent(appState(), agentId);
}

export function setBifangColor(color: BifangColor) {
  bifangColor.set(color);
  wardrobeBounce.set(wardrobeBounce() + 1);
  if (isAvailable) Haptics.impact("light");
}

export function setBifangFinish(finish: BifangFinish) {
  bifangFinish.set(finish);
  wardrobeBounce.set(wardrobeBounce() + 1);
  if (isAvailable) Haptics.selection();
}

export function hopBifangToTask(taskId: string) {
  focusedTaskId.set(taskId);
  hopPulse.set(hopPulse() + 1);
  if (isAvailable) Haptics.impact("medium");
}

export function hopBifangToNextTask() {
  const tasks = appState().tasks;
  if (!tasks.length) return;
  const idx = tasks.findIndex(item => item.id === focusedTaskId());
  const next = tasks[(idx + 1) % tasks.length];
  if (next) hopBifangToTask(next.id);
}

export function resetDemo() {
  appState.set(createDemoState());
  focusedTaskId.set("task-research");
  hopPulse.set(hopPulse() + 1);
}

export function hapticSelection() {
  if (isAvailable) Haptics.selection();
}

export function hapticImpact() {
  if (isAvailable) Haptics.impact("medium");
}

export function hapticSuccess() {
  if (isAvailable) Haptics.notification("success");
}
