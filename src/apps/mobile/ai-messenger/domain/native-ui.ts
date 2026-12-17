export type NativeUiLook = "celadon" | "blueprint" | "aurora" | "paper";
export type NativeUiFieldKind = "text" | "number" | "select" | "boolean" | "date";
export type NativeUiAtom = string | number | boolean;

export interface NativeUiField {
  id: string;
  label: string;
  kind: NativeUiFieldKind;
  default: NativeUiAtom;
  options?: string[];
  min?: number;
  max?: number;
  unit?: string;
  required?: boolean;
}

export interface NativeUiCollection {
  id: string;
  label: string;
  fields: string[];
  dateField?: string;
  maxItems?: number;
  emptyText?: string;
}

export type NativeUiValue =
  | { kind: "field"; id: string }
  | { kind: "sum"; collection: string; field: string; period?: "today" | "week" | "month"; dateField?: string }
  | { kind: "count"; collection: string; period?: "today" | "week" | "month"; dateField?: string }
  | { kind: "literal"; value: NativeUiAtom };

export interface NativeUiColumn { field: string; label: string; kind?: "text" | "number" | "date"; unit?: string }
export interface NativeUiQuickAction { id: string; label: string; values: Record<string, NativeUiAtom> }

export type NativeUiSection =
  | { type: "overview"; id: string; label: string; collection: string; valueField: string; dateField: string; unit: string; goal: number; goalLabel: string }
  | { type: "cover"; id: string; eyebrow?: string; title: string; subtitle?: string; icon?: string; meta?: string }
  | { type: "ticket"; id: string; title: string; value: NativeUiValue; badge: string; subtitle?: string; footer?: string; unit?: string }
  | { type: "countdown"; id: string; title: string; dateField: string; detail?: string }
  | { type: "hero_metric"; id: string; label: string; value: NativeUiValue; unit?: string; detail?: string; tone?: "accent" | "success" | "warning" }
  | { type: "metric_grid"; id: string; columns?: 2 | 3; items: Array<{ label: string; value: NativeUiValue; unit?: string; detail?: string }> }
  | { type: "progress"; id: string; label: string; value: NativeUiValue; max: NativeUiValue; unit?: string; detail?: string; style?: "bar" | "ring" }
  | { type: "chart"; id: string; title: string; collection: string; dateField: string; valueField: string; unit?: string; color?: "accent" | "success" | "warning" }
  | { type: "entry_form"; id: string; title: string; collection: string; fields: string[]; submitLabel?: string }
  | { type: "quick_actions"; id: string; title?: string; collection: string; actions: NativeUiQuickAction[] }
  | { type: "record_list"; id: string; title: string; collection: string; columns: NativeUiColumn[]; limit?: number; filterField?: string }
  | { type: "checklist"; id: string; title: string; items: Array<{ id: string; label: string; detail?: string }> }
  | { type: "timeline"; id: string; title: string; collection: string; dateField: string; titleField: string; detailField?: string; limit?: number }
  | { type: "leaderboard"; id: string; title: string; collection: string; labelField: string; valueField: string; unit?: string; limit?: number }
  | { type: "filter_chips"; id: string; field: string; options: Array<{ label: string; value: string }> }
  | { type: "callout"; id: string; tone: "info" | "success" | "warning"; title?: string; text: string }
  | { type: "divider"; id: string };

export interface NativeUiPage {
  version: 1;
  look: NativeUiLook;
  subtitle?: string;
  fields: NativeUiField[];
  collections: NativeUiCollection[];
  sections: NativeUiSection[];
}

export interface NativeUiState {
  fields: Record<string, NativeUiAtom>;
  collections: Record<string, Array<Record<string, NativeUiAtom>>>;
  checks: Record<string, boolean>;
  filters: Record<string, string>;
}

const KEY = /^[a-z][a-z0-9_]{0,31}$/;
const MAX_SOURCE_BYTES = 32 * 1024;
const MAX_COMPONENTS = 40;
const MAX_ROWS = 200;
const bytes = (value: string) => {
  let size = 0;
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff && value.charCodeAt(index + 1) >= 0xdc00 && value.charCodeAt(index + 1) <= 0xdfff) {
      index++;
      size += 4;
      continue;
    }
    size += code < 0x80 ? 1 : code < 0x800 ? 2 : 3;
    if (size > MAX_SOURCE_BYTES * 8) return size;
  }
  return size;
};
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const str = (value: unknown, limit = 120) => typeof value === "string" && value.trim().length > 0 && value.trim().length <= limit;
const safeKey = (value: unknown): value is string => typeof value === "string" && KEY.test(value) && !["__proto__", "constructor", "prototype"].includes(value);

function uniqueKeys(items: unknown[], key: string): boolean {
  const values = items.map(item => isObject(item) ? item[key] : undefined);
  return values.every(safeKey) && new Set(values).size === values.length;
}

function onlyKeys(value: Record<string, unknown>, allowed: string[]): boolean {
  return Object.keys(value).every(key => allowed.includes(key));
}

function validAtom(value: unknown): value is NativeUiAtom {
  return (typeof value === "string" && value.length <= 240) ||
    (typeof value === "boolean") ||
    (typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 1e12);
}

function oneOf(value: unknown, options: string[]): boolean {
  return typeof value === "string" && options.includes(value);
}

function validField(field: unknown): field is NativeUiField {
  if (!isObject(field) || !onlyKeys(field, ["id", "label", "kind", "default", "options", "min", "max", "unit", "required"]) ||
      !safeKey(field.id) || !str(field.label, 80)) return false;
  if (!oneOf(field.kind, ["text", "number", "select", "boolean", "date"]) || !validAtom(field.default)) return false;
  if ((field.kind !== "number" && (field.min !== undefined || field.max !== undefined)) ||
      (field.kind !== "select" && field.options !== undefined)) return false;
  if (field.kind === "number" && (typeof field.default !== "number" ||
      (field.min !== undefined && (typeof field.min !== "number" || field.default < field.min)) ||
      (field.max !== undefined && (typeof field.max !== "number" || field.default > field.max)))) return false;
  if (field.kind === "number" && typeof field.min === "number" && typeof field.max === "number" && field.min > field.max) return false;
  if (field.kind === "text" && typeof field.default !== "string") return false;
  if (field.kind === "boolean" && typeof field.default !== "boolean") return false;
  if (field.kind === "date" && !validDay(field.default)) return false;
  if (field.kind === "select" && (!Array.isArray(field.options) || !field.options.length ||
      new Set(field.options).size !== field.options.length || field.options.length > 12 || !field.options.every(v => str(v, 48)) || !field.options.includes(field.default))) return false;
  if (field.unit !== undefined && !str(field.unit, 16)) return false;
  if (field.required !== undefined && typeof field.required !== "boolean") return false;
  return true;
}

function validValue(value: unknown, fields: Map<string, NativeUiField>, collections: Map<string, Set<string>>, numeric = false): value is NativeUiValue {
  if (!isObject(value)) return false;
  if (value.kind === "field") return onlyKeys(value, ["kind", "id"]) && safeKey(value.id) && fields.has(value.id) && (!numeric || fields.get(value.id)?.kind === "number");
  if (value.kind === "literal") return onlyKeys(value, ["kind", "value"]) && validAtom(value.value) && (!numeric || typeof value.value === "number");
  if (!safeKey(value.collection)) return false;
  const ids = collections.get(value.collection);
  if (!ids || (value.period === undefined ? value.dateField !== undefined :
      !oneOf(value.period, ["today", "week", "month"]) || !safeKey(value.dateField) || !ids.has(value.dateField) || fields.get(value.dateField)?.kind !== "date")) return false;
  const keys = ["kind", "collection", "period", "dateField"];
  if (value.kind === "count") return onlyKeys(value, keys);
  return value.kind === "sum" && onlyKeys(value, [...keys, "field"]) && safeKey(value.field) && ids.has(value.field) && fields.get(value.field)?.kind === "number";
}

function validateSection(section: unknown, fieldById: Map<string, NativeUiField>, collections: Map<string, Set<string>>): boolean {
  if (!isObject(section) || !safeKey(section.id) || typeof section.type !== "string") return false;
  const keys: Record<string, string[]> = {
    overview: ["id", "type", "label", "collection", "valueField", "dateField", "unit", "goal", "goalLabel"],
    cover: ["type", "id", "eyebrow", "title", "subtitle", "icon", "meta"], ticket: ["type", "id", "title", "value", "badge", "subtitle", "footer", "unit"],
    countdown: ["type", "id", "title", "dateField", "detail"], hero_metric: ["type", "id", "label", "value", "unit", "detail", "tone"],
    metric_grid: ["type", "id", "columns", "items"], progress: ["type", "id", "label", "value", "max", "unit", "detail", "style"],
    chart: ["type", "id", "title", "collection", "dateField", "valueField", "unit", "color"],
    entry_form: ["type", "id", "title", "collection", "fields", "submitLabel"], quick_actions: ["type", "id", "title", "collection", "actions"],
    record_list: ["type", "id", "title", "collection", "columns", "limit", "filterField"], checklist: ["type", "id", "title", "items"],
    timeline: ["type", "id", "title", "collection", "dateField", "titleField", "detailField", "limit"],
    leaderboard: ["type", "id", "title", "collection", "labelField", "valueField", "unit", "limit"],
    filter_chips: ["type", "id", "field", "options"], callout: ["type", "id", "tone", "title", "text"], divider: ["type", "id"],
  };
  if (!safeKey(section.type) || !keys[section.type] || !onlyKeys(section, keys[section.type]!)) return false;
  const ids = safeKey(section.collection) ? collections.get(section.collection) : undefined;
  const member = (id: unknown, kind?: NativeUiFieldKind) => safeKey(id) && ids?.has(id) === true && (!kind || fieldById.get(id)?.kind === kind);
  switch (section.type) {
    case "overview": return str(section.label, 64) && str(section.goalLabel, 32) && str(section.unit, 16) &&
      typeof section.goal === "number" && validAtom(section.goal) && section.goal > 0 && member(section.valueField, "number") && member(section.dateField, "date");
    case "cover": return str(section.title, 100) && (section.eyebrow === undefined || str(section.eyebrow, 40)) &&
      (section.subtitle === undefined || str(section.subtitle, 180)) && (section.icon === undefined || oneOf(section.icon, ["apps", "grid", "cards", "calendar", "clock", "palette", "check", "now", "memory"])) &&
      (section.meta === undefined || str(section.meta, 80));
    case "ticket": return str(section.title, 80) && validValue(section.value, fieldById, collections) && str(section.badge, 32) &&
      (section.unit === undefined || str(section.unit, 16)) &&
      (section.subtitle === undefined || str(section.subtitle, 100)) && (section.footer === undefined || str(section.footer, 100));
    case "countdown": return str(section.title, 80) && safeKey(section.dateField) && fieldById.get(section.dateField)?.kind === "date" &&
      (section.detail === undefined || str(section.detail, 120));
    case "hero_metric": return str(section.label, 64) && validValue(section.value, fieldById, collections) &&
      (section.unit === undefined || str(section.unit, 16)) && (section.detail === undefined || str(section.detail, 120)) &&
      (section.tone === undefined || oneOf(section.tone, ["accent", "success", "warning"]));
    case "metric_grid": return Array.isArray(section.items) && section.items.length > 0 && section.items.length <= 4 &&
      section.items.every(item => isObject(item) && onlyKeys(item, ["label", "value", "unit", "detail"]) && str(item.label, 48) && validValue(item.value, fieldById, collections) &&
        (item.unit === undefined || str(item.unit, 16)) && (item.detail === undefined || str(item.detail, 80))) &&
      (section.columns === undefined || section.columns === 2 || section.columns === 3);
    case "progress": return str(section.label, 64) && validValue(section.value, fieldById, collections, true) &&
      validValue(section.max, fieldById, collections, true) && (section.style === undefined || oneOf(section.style, ["bar", "ring"])) &&
      (section.unit === undefined || str(section.unit, 16)) && (section.detail === undefined || str(section.detail, 120));
    case "chart": return str(section.title, 80) && member(section.dateField, "date") &&
      member(section.valueField, "number") &&
      (section.unit === undefined || str(section.unit, 16)) && (section.color === undefined || oneOf(section.color, ["accent", "success", "warning"]));
    case "entry_form": return str(section.title, 80) && !!ids &&
      Array.isArray(section.fields) && section.fields.length > 0 && section.fields.length <= 6 &&
      new Set(section.fields).size === section.fields.length && section.fields.every(id => member(id)) &&
      (section.submitLabel === undefined || str(section.submitLabel, 32));
    case "quick_actions": return !!ids && Array.isArray(section.actions) &&
      section.actions.length > 0 && section.actions.length <= 4 && uniqueKeys(section.actions, "id") &&
      section.actions.every(action => isObject(action) && onlyKeys(action, ["id", "label", "values"]) && str(action.label, 32) && isObject(action.values) &&
        Object.entries(action.values).every(([id, value]) => {
          const field = fieldById.get(id);
          return member(id) && !!field && valueForField(field, value);
        })) &&
      (section.title === undefined || str(section.title, 80));
    case "record_list": return str(section.title, 80) && !!ids &&
      Array.isArray(section.columns) && section.columns.length > 0 && section.columns.length <= 4 &&
      section.columns.every(col => isObject(col) && onlyKeys(col, ["field", "label", "kind", "unit"]) && member(col.field) &&
        str(col.label, 32) && (col.unit === undefined || str(col.unit, 16)) && (col.kind === undefined || col.kind === "text" || (col.kind === "number" || col.kind === "date") && member(col.field, col.kind))) &&
      (section.filterField === undefined || (member(section.filterField, "select"))) &&
      (section.limit === undefined || (Number.isInteger(section.limit) && Number(section.limit) >= 1 && Number(section.limit) <= 50));
    case "checklist": return str(section.title, 80) && Array.isArray(section.items) && section.items.length > 0 &&
      section.items.length <= 20 && uniqueKeys(section.items, "id") &&
      section.items.every(item => isObject(item) && onlyKeys(item, ["id", "label", "detail"]) && str(item.label, 100) && (item.detail === undefined || str(item.detail, 140)));
    case "timeline": return str(section.title, 80) && member(section.dateField, "date") &&
      member(section.titleField) &&
      (section.detailField === undefined || member(section.detailField)) &&
      (section.limit === undefined || (Number.isInteger(section.limit) && Number(section.limit) >= 1 && Number(section.limit) <= 50));
    case "leaderboard": return str(section.title, 80) && member(section.labelField) &&
      member(section.valueField, "number") && (section.unit === undefined || str(section.unit, 16)) &&
      (section.limit === undefined || (Number.isInteger(section.limit) && Number(section.limit) >= 1 && Number(section.limit) <= 20));
    case "filter_chips": return safeKey(section.field) && fieldById.get(section.field)?.kind === "select" && Array.isArray(section.options) && section.options.length > 0 &&
      section.options.length <= 8 && section.options.every(item => isObject(item) && onlyKeys(item, ["label", "value"]) && str(item.label, 32) && typeof item.value === "string" && fieldById.get(section.field as string)?.options?.includes(item.value));
    case "callout": return oneOf(section.tone, ["info", "success", "warning"]) && str(section.text, 240) &&
      (section.title === undefined || str(section.title, 64));
    case "divider": return true;
    default: return false;
  }
}

export function nativeUiPage(raw: string): NativeUiPage | null {
  if (!raw || bytes(raw) > MAX_SOURCE_BYTES) return null;
  try {
    const page: unknown = JSON.parse(raw);
    if (!isObject(page) || page.version !== 1 || !oneOf(page.look, ["celadon", "blueprint", "aurora", "paper"]) ||
        (page.subtitle !== undefined && !str(page.subtitle, 180)) || !Array.isArray(page.fields) || page.fields.length > 12 ||
        !Array.isArray(page.collections) || page.collections.length > 4 || !Array.isArray(page.sections) ||
        page.sections.length < 1 || page.sections.length > MAX_COMPONENTS ||
        Object.keys(page).some(key => !["version", "look", "subtitle", "fields", "collections", "sections"].includes(key))) return null;
    const fieldsRaw = page.fields as unknown[];
    const collectionsRaw = page.collections as unknown[];
    const sectionsRaw = page.sections as unknown[];
    if (!fieldsRaw.every(validField) || !uniqueKeys(fieldsRaw, "id") || !uniqueKeys(collectionsRaw, "id") ||
        collectionsRaw.some(item => !isObject(item) || !onlyKeys(item, ["id", "label", "fields", "dateField", "maxItems", "emptyText"]) || !str(item.label, 64) ||
          !Array.isArray(item.fields) || item.fields.length < 1 || item.fields.length > 8 ||
          new Set(item.fields).size !== item.fields.length ||
          !item.fields.every((id: unknown) => fieldsRaw.some(field => isObject(field) && field.id === id)) ||
          (item.dateField !== undefined && !item.fields.includes(item.dateField)) ||
          (item.maxItems !== undefined && (!Number.isInteger(item.maxItems) || Number(item.maxItems) < 1 || Number(item.maxItems) > MAX_ROWS)) ||
          (item.emptyText !== undefined && !str(item.emptyText, 120)))) return null;
    const collections = new Map<string, Set<string>>(collectionsRaw.map(item => [
      (item as NativeUiCollection).id,
      new Set((item as NativeUiCollection).fields),
    ]));
    const fieldById = new Map(fieldsRaw.map(field => [(field as NativeUiField).id, field as NativeUiField]));
    if ((collectionsRaw as NativeUiCollection[]).some(c => c.dateField && fieldById.get(c.dateField)?.kind !== "date")) return null;
    if (!sectionsRaw.every(section => validateSection(section, fieldById, collections)) || !uniqueKeys(sectionsRaw, "id")) return null;
    const result = page as unknown as NativeUiPage;
    for (const section of result.sections) {
      if (section.type !== "quick_actions" && section.type !== "entry_form") continue;
      const spec = result.collections.find(item => item.id === section.collection)!;
      for (const id of spec.fields) {
        if (id === spec.dateField || !fieldById.get(id)?.required) continue;
        if (section.type === "entry_form" ? !section.fields.includes(id) :
            section.actions.some(action => action.values[id] === undefined || String(action.values[id]).trim() === "")) return null;
      }
    }
    return result;
  } catch {
    return null;
  }
}

export function nativeUiDefaults(page: NativeUiPage): NativeUiState {
  return {
    fields: Object.fromEntries(page.fields.map(field => [field.id, field.default])),
    collections: Object.fromEntries(page.collections.map(collection => [collection.id, []])),
    checks: Object.fromEntries(page.sections.flatMap(section =>
      section.type === "checklist" ? section.items.map(item => [section.id + ":" + item.id, false]) : [])),
    filters: {},
  };
}

export function nativeUiState(page: NativeUiPage, raw: string): NativeUiState | null {
  if (typeof raw !== "string" || bytes(raw) > MAX_SOURCE_BYTES * 8) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isObject(parsed) || !isObject(parsed.fields ?? {}) || !isObject(parsed.collections ?? {}) || !isObject(parsed.checks ?? {}) || !isObject(parsed.filters ?? {}) ||
        Object.keys(parsed).some(key => !["fields", "collections", "checks", "filters"].includes(key))) return null;
    const defaults = nativeUiDefaults(page);
    const persistedFields = (parsed.fields ?? {}) as Record<string, unknown>;
    const persistedCollections = (parsed.collections ?? {}) as Record<string, unknown>;
    const persistedChecks = (parsed.checks ?? {}) as Record<string, unknown>;
    const persistedFilters = (parsed.filters ?? {}) as Record<string, unknown>;
    const fields = { ...defaults.fields, ...persistedFields } as Record<string, NativeUiAtom>;
    for (const field of page.fields) {
      const value = fields[field.id];
      if (!valueForField(field, value)) return null;
    }
    // A rollback may leave fields and rows from a newer page. Keep bounded, inert data for future revisions.
    if (!Object.entries(persistedFields).every(([id, value]) => safeKey(id) && validAtom(value))) return null;
    const collections: NativeUiState["collections"] = {};
    for (const spec of page.collections) {
      const rows = persistedCollections[spec.id] ?? [];
      if (!Array.isArray(rows) || rows.length > (spec.maxItems ?? 200)) return null;
      const allowed = new Set(spec.fields);
      if (!rows.every(row => isObject(row) && Object.keys(row).every(safeKey) &&
          spec.fields.every(id => !page.fields.find(field => field.id === id)?.required || Object.hasOwn(row, id)) &&
          Object.entries(row).every(([key, value]) => {
            const field = page.fields.find(item => item.id === key);
            return allowed.has(key) ? !!field && valueForField(field, value) : validAtom(value);
          }) && (spec.dateField === undefined || validDay(row[spec.dateField])))) return null;
      collections[spec.id] = rows as Array<Record<string, NativeUiAtom>>;
    }
    for (const [id, rows] of Object.entries(persistedCollections)) {
      if (!safeKey(id) || !Array.isArray(rows) || rows.length > MAX_ROWS) return null;
      if (collections[id]) continue;
      if (!rows.every(row => isObject(row) && Object.entries(row).every(([key, value]) => safeKey(key) && validAtom(value)))) return null;
      collections[id] = rows;
    }
    if (!Object.entries(persistedChecks).every(([id, v]) => id.split(":").length === 2 && id.split(":").every(safeKey) && typeof v === "boolean")) return null;
    const filters = { ...defaults.filters, ...persistedFilters } as Record<string, string>;
    for (const [id, value] of Object.entries(persistedFilters)) {
      if (!safeKey(id) || typeof value !== "string" || value.length > 48) return null;
      const section = page.sections.find(item => item.id === id);
      if (section?.type !== "filter_chips" || !section.options.some(option => option.value === value)) delete filters[id];
    }
    return { fields, collections, checks: { ...defaults.checks, ...persistedChecks } as Record<string, boolean>, filters };
  } catch {
    return null;
  }
}

export function shiftDay(day: string, offset: number): string {
  const date = new Date(day + "T12:00:00");
  date.setDate(date.getDate() + offset);
  return nativeUiLocalDay(date);
}

export function uiWeek(rows: NativeUiState["collections"][string], dateField: string, valueField: string, today: string) {
  return Array.from({ length: 7 }, (_, i) => {
    const date = shiftDay(today, i - 6);
    const value = rows.reduce((total, row) => total + (row[dateField] === date ? Number(row[valueField] ?? 0) : 0), 0);
    return { label: i === 6 ? "今天" : date.slice(5).replace("-", "/"), value };
  });
}

export function nativeUiValue(value: NativeUiValue, state: NativeUiState, today = nativeUiLocalDay()): NativeUiAtom {
  if (value.kind === "literal") return value.value;
  if (value.kind === "field") return state.fields[value.id] ?? "";
  const from = value.period === "today" ? today : value.period === "week" ? shiftDay(today, -6) : today.slice(0, 8) + "01";
  const rows = (state.collections[value.collection] ?? []).filter(row => {
    if (!value.period || !value.dateField) return true;
    const date = row[value.dateField];
    return typeof date === "string" && date >= from && date <= today;
  });
  return value.kind === "count" ? rows.length : rows.reduce((sum, row) => sum + (typeof row[value.field] === "number" ? row[value.field] as number : 0), 0);
}

export type NativeUiAction =
  | { type: "set_field"; field: string; value: NativeUiAtom }
  | { type: "set_filter"; section: string; value: string }
  | { type: "add_record"; collection: string; values: Record<string, NativeUiAtom> }
  | { type: "edit_record"; collection: string; index: number; values: Record<string, NativeUiAtom> }
  | { type: "delete_record"; collection: string; index: number }
  | { type: "quick_action"; section: string; action: string }
  | { type: "toggle_check"; section: string; item: string };

function valueForField(field: NativeUiField, value: unknown): value is NativeUiAtom {
  if (!validAtom(value)) return false;
  if (field.kind === "text") return typeof value === "string";
  if (field.kind === "boolean") return typeof value === "boolean";
  if (field.kind === "date") return validDay(value);
  if (field.kind === "select") return typeof value === "string" && !!field.options?.includes(value);
  return typeof value === "number" && (field.min === undefined || value >= field.min) &&
    (field.max === undefined || value <= field.max);
}

export function validDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day, 12);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

export function nativeUiLocalDay(date = new Date()): string {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

export function applyNativeUiAction(page: NativeUiPage, state: NativeUiState, action: NativeUiAction, day: string): NativeUiState {
  if (!validDay(day)) return state;
  if (action.type === "set_filter") {
    const section = page.sections.find(s => s.type === "filter_chips" && s.id === action.section);
    if (section?.type !== "filter_chips" || (action.value !== "" && !section.options.some(option => option.value === action.value))) return state;
    return { ...state, filters: { ...state.filters, [section.id]: action.value } };
  }
  if (action.type === "set_field") {
    const spec = page.fields.find(field => field.id === action.field);
    if (!spec || !valueForField(spec, action.value)) return state;
    return { ...state, fields: { ...state.fields, [spec.id]: action.value } };
  }
  if (action.type === "add_record" || action.type === "edit_record") {
    const spec = page.collections.find(collection => collection.id === action.collection);
    const previous = state.collections[action.collection];
    if (!spec || !previous || (action.type === "edit_record" ?
        !Number.isInteger(action.index) || !previous[action.index] : previous.length >= (spec.maxItems ?? MAX_ROWS)) ||
        Object.keys(action.values).some(key => !spec.fields.includes(key))) return state;
    const row: Record<string, NativeUiAtom> = {};
    for (const id of spec.fields) {
      const field = page.fields.find(item => item.id === id);
      if (!field) return state;
      const input = action.values[id] ?? (action.type === "edit_record" ? previous[action.index]?.[id] : undefined);
      const value = id === spec.dateField ? (input ?? day) : input;
      if (field.required && (value === undefined || typeof value === "string" && !value.trim())) return state;
      if (value === undefined) continue;
      if (!valueForField(field, value)) return state;
      row[id] = value;
    }
    if (spec.dateField && !validDay(row[spec.dateField])) return state;
    return { ...state, collections: { ...state.collections, [spec.id]: action.type === "edit_record" ? previous.map((old, i) => i === action.index ? { ...old, ...row } : old) : [row, ...previous] } };
  }
  if (action.type === "delete_record") {
    const rows = state.collections[action.collection];
    const spec = page.collections.find(collection => collection.id === action.collection);
    if (!rows || !spec || !Number.isInteger(action.index) || action.index < 0 || action.index >= rows.length) return state;
    return { ...state, collections: { ...state.collections, [action.collection]: rows.filter((_row, index) => index !== action.index) } };
  }
  if (action.type === "quick_action") {
    const section = page.sections.find(item => item.id === action.section);
    if (section?.type !== "quick_actions") return state;
    const item = section.actions.find(candidate => candidate.id === action.action);
    return item ? applyNativeUiAction(page, state, { type: "add_record", collection: section.collection, values: item.values }, day) : state;
  }
  const section = page.sections.find(item => item.id === action.section);
  if (section?.type !== "checklist" || !section.items.some(item => item.id === action.item)) return state;
  const key = section.id + ":" + action.item;
  return { ...state, checks: { ...state.checks, [key]: !state.checks[key] } };
}
