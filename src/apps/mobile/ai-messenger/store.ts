import { signal } from "nsh";
import { Haptics, isAvailable } from "nsh/mobile";
import { directConversationIdForAgent, reduce, type Action } from "./domain/model.ts";
import type { State } from "./domain/types.ts";
import { createDemoState } from "./fixtures/demo";

export type Tab = "消息" | "动态" | "我的";

export const activeTab = signal<Tab>("消息");
export const appState = signal<State>(createDemoState());

export function dispatch(action: Action) {
  appState.set(reduce(appState(), action));
}

export function ensureAgentConversation(agentId: string): string {
  dispatch({ type: "open_agent_conversation", agentId });
  return directConversationIdForAgent(appState(), agentId);
}

export function resetDemo() {
  appState.set(createDemoState());
}

export function hapticSelection() {
  if (isAvailable) Haptics.selection();
}

export function hapticSuccess() {
  if (isAvailable) Haptics.notification("success");
}
