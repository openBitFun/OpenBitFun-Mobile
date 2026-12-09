import { signal, Storage } from "nsh";
import { Haptics, isAvailable } from "nsh/mobile";
import { reduce, type Action } from "./domain/model.ts";
import type { State } from "./domain/types.ts";
import type { BifangColor, BifangFinish } from "./assets";
import { createDemoState } from "./fixtures/demo";
import { personalArchive } from "./domain/personal-storage";

export type Tab = "对话" | "此刻";

export const activeTab = signal<Tab>("对话");
export const activeConversationId = signal<string>("primary");
export const appState = signal<State>(createDemoState());
export const archiveReady = signal(false);
export const archiveNotice = signal<string | null>(null);
export const focusedCardId = signal<string>("sess-mobile-ui");
export const hopPulse = signal<number>(0);

export const bifangColor = signal<BifangColor>("bifang");
export const bifangFinish = signal<BifangFinish>("plush");
export const wardrobeBounce = signal<number>(0);

const archive = personalArchive(Storage, message => archiveNotice.set(message));
void archive.load().then(saved => {
  if (saved) appState.set(saved);
  archiveReady.set(true);
});

export function dispatch(action: Action) {
  if (!archiveReady()) return;
  const previous = appState();
  const next = reduce(previous, action);
  if (next === previous) return;
  void archive.save(next);
  appState.set(next);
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

export function hopBifangToCard(cardId: string) {
  focusedCardId.set(cardId);
  hopPulse.set(hopPulse() + 1);
  if (isAvailable) Haptics.impact("medium");
}

export function resetDemo() {
  const fresh = createDemoState();
  void archive.reset(fresh);
  appState.set(fresh);
  activeConversationId.set("primary");
  focusedCardId.set("sess-mobile-ui");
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
