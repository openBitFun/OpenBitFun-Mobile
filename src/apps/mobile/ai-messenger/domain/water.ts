export type WaterSection = "trend" | "history";
export const defaultSections: WaterSection[] = ["trend", "history"];

export interface WaterPage {
  version: 1;
  goalMl: number;
  cupsMl: number[];
  sections?: WaterSection[];
}

export interface WaterState {
  days: Record<string, number>;
  goal?: { value: number; base: number };
  last?: { day: string; ml: number };
}

function amount(n: unknown, min: number, max: number): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= min && n <= max;
}

export function waterPage(raw: string): WaterPage | null {
  try {
    const p = JSON.parse(raw);
    if (p?.version !== 1 || !amount(p.goalMl, 250, 10000) ||
        !Array.isArray(p.cupsMl) || !amount(p.cupsMl.length, 1, 3) ||
        !p.cupsMl.every((ml: unknown) => amount(ml, 1, 2000)) ||
        new Set(p.cupsMl).size !== p.cupsMl.length ||
        (p.sections !== undefined && (!Array.isArray(p.sections) || p.sections.length > 2 ||
          !p.sections.every((key: WaterSection) => defaultSections.includes(key)) ||
          new Set(p.sections).size !== p.sections.length)) ||
        Object.keys(p).some(k => !["version", "goalMl", "cupsMl", "sections"].includes(k))) return null;
    return p;
  } catch {
    return null;
  }
}

export function waterState(raw: string): WaterState | null {
  try {
    const s = JSON.parse(raw);
    if (!s || typeof s !== "object" || Array.isArray(s)) return null;
    if (!Object.keys(s).length) return { days: {} };
    if (!s.days || typeof s.days !== "object" || Array.isArray(s.days) ||
        !Object.entries(s.days).every(([day, ml]) => /^\d{4}-\d\d-\d\d$/.test(day) && amount(ml, 0, 999999))) return null;
    if (s.goal && (!amount(s.goal.value, 250, 10000) || !amount(s.goal.base, 250, 10000))) return null;
    if (s.last && (typeof s.last.day !== "string" || !amount(s.last.ml, 1, 2000) ||
        !(s.days[s.last.day] >= s.last.ml))) return null;
    return s;
  } catch {
    return null;
  }
}

export function localDay(now: Date): string {
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
}

export function waterGoal(page: WaterPage, state: WaterState) {
  return state.goal?.base === page.goalMl ? state.goal.value : page.goalMl;
}

export function changeWater(state: WaterState, day: string, ml: number | "undo"): WaterState {
  const previous = state.days[day] ?? 0;
  if (ml === "undo") {
    if (state.last?.day !== day) return state;
    return { ...state, days: { ...state.days, [day]: previous - state.last.ml }, last: undefined };
  }
  if (!amount(ml, 1, 2000) || previous + ml > 999999) throw new Error("超出单日记录范围");
  return { ...state, days: { ...state.days, [day]: previous + ml }, last: { day, ml } };
}

// Move by local calendar dates so a daylight saving change never drops a day.
export function waterWeek(days: WaterState["days"], today: string) {
  const [year, month, date] = today.split("-").map(Number);
  return Array.from({ length: 7 }, (_, index) => {
    const key = localDay(new Date(year, month - 1, date + index - 6, 12));
    return { label: index === 6 ? "今天" : key.slice(5).replace("-", "/"), value: days[key] ?? 0 };
  });
}
