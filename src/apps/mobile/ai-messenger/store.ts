import { signal } from "nsh";
import { reduce, type Action } from "./domain/model.ts";
import type { State } from "./domain/types.ts";
import { createDemoState } from "./fixtures/demo";

export const appState = signal<State>(createDemoState());
export function dispatch(action: Action) {
  appState.set(reduce(appState(), action));
}
export function resetDemo() {
  appState.set(createDemoState());
}
