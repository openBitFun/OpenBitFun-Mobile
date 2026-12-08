import { signal } from "nsh";
import { reduce } from "./domain/model.ts";
import type { Action, State } from "./domain/types.ts";
import { createDemoState } from "./fixtures/demo";

export const appState = signal<State>(createDemoState());
export function dispatch(action: Action) {
  appState.set(reduce(appState(), action));
}
export function resetDemo() {
  appState.set(createDemoState());
}
