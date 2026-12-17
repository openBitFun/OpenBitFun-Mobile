import { test } from "node:test";
import assert from "node:assert/strict";
import { applyNativeUiAction, nativeUiDefaults, nativeUiPage, nativeUiState, nativeUiValue, shiftDay, uiWeek } from "./native-ui.ts";

const pageJson = JSON.stringify({
  version: 1, look: "celadon", fields: [
    { id: "category", label: "分类", kind: "select", default: "餐饮", options: ["餐饮", "出行"] },
    { id: "amount", label: "金额", kind: "number", default: 0, min: 0, max: 100000 },
    { id: "note", label: "备注", kind: "text", default: "" },
    { id: "date", label: "日期", kind: "date", default: "2026-12-17" },
  ],
  collections: [{ id: "expenses", label: "支出", fields: ["category", "amount", "note", "date"], dateField: "date" }],
  sections: [
    { type: "cover", id: "cover", title: "本月支出", icon: "grid" },
    { type: "progress", id: "budget", label: "预算进度", value: { kind: "sum", collection: "expenses", field: "amount" }, max: { kind: "literal", value: 3000 }, style: "ring" },
    { type: "entry_form", id: "form", title: "记一笔", collection: "expenses", fields: ["category", "amount", "note"] },
    { type: "record_list", id: "history", title: "最近记录", collection: "expenses", columns: [{ field: "category", label: "分类" }, { field: "amount", label: "金额", kind: "number" }] },
    { type: "checklist", id: "checks", title: "月度目标", items: [{ id: "review", label: "复盘支出" }] },
  ],
});

test("native UI schema rejects unknown keys, unsafe icons and malformed values", () => {
  const page = nativeUiPage(pageJson)!;
  assert.ok(page);
  assert.equal(nativeUiPage(pageJson.replace('"icon":"grid"', '"icon":"not-a-real-icon"')), null);
  assert.equal(nativeUiPage(pageJson.replace('"version":1', '"version":1,"script":"alert(1)"')), null);
  const state = nativeUiDefaults(page);
  assert.equal(nativeUiState(page, JSON.stringify({ ...state, collections: { expenses: [{ category: "未知", amount: 4, date: "2026-02-31" }] } })), null);
});

test("native UI actions preserve decimal entries, aggregate values and checklist state", () => {
  const page = nativeUiPage(pageJson)!;
  const initial = nativeUiState(page, "{}")!;
  assert.ok(initial);
  const created = applyNativeUiAction(page, initial, { type: "add_record", collection: "expenses", values: { category: "餐饮", amount: 23.5, note: "午餐" } }, "2026-12-17");
  assert.equal(created.collections.expenses[0]?.date, "2026-12-17");
  assert.equal(nativeUiValue({ kind: "sum", collection: "expenses", field: "amount" }, created), 23.5);
  const checked = applyNativeUiAction(page, created, { type: "toggle_check", section: "checks", item: "review" }, "2026-12-17");
  assert.equal(checked.checks["checks:review"], true);
  assert.equal(nativeUiState(page, JSON.stringify(checked))?.collections.expenses.length, 1);
  assert.equal(applyNativeUiAction(page, checked, { type: "add_record", collection: "expenses", values: { category: "bogus", amount: 2 } }, "2026-12-17"), checked);
});

test("native UI preserves persisted rows when filtering and deletes the selected original row", () => {
  const page = nativeUiPage(pageJson)!;
  const start = nativeUiDefaults(page);
  const withRows = applyNativeUiAction(page, start, { type: "add_record", collection: "expenses", values: { category: "餐饮", amount: 23.5, note: "午餐" } }, "2026-12-17");
  const withSecond = applyNativeUiAction(page, withRows, { type: "add_record", collection: "expenses", values: { category: "出行", amount: 40, note: "地铁" } }, "2026-12-17");
  const reopened = nativeUiState(page, JSON.stringify(withSecond))!;
  const sourceRows = reopened.collections.expenses;
  const filtered = sourceRows.map((row, sourceIndex) => ({ row, sourceIndex })).filter(({ row }) => row.category === "餐饮");
  assert.equal(filtered[0]?.sourceIndex, 1);
  const deleteSelected = applyNativeUiAction(page, reopened, { type: "delete_record", collection: "expenses", index: filtered[0]!.sourceIndex }, "2026-12-17");
  assert.deepEqual(deleteSelected.collections.expenses.map(row => row.note), ["地铁"]);
});


test("native UI filters keep form defaults intact and aggregate by calendar month", () => {
  const page = nativeUiPage(JSON.stringify({version:1,look:"paper",fields:[{id:"date",label:"日期",kind:"date",default:"2026-12-17"},{id:"amount",label:"金额",kind:"number",default:1,min:0,required:true},{id:"category",label:"分类",kind:"select",default:"餐饮",options:["餐饮","出行"]}],collections:[{id:"expenses",label:"支出",fields:["date","amount","category"],dateField:"date"}],sections:[{type:"filter_chips",id:"kind_filter",field:"category",options:[{label:"餐饮",value:"餐饮"},{label:"出行",value:"出行"}]}]}))!;
  const initial = nativeUiDefaults(page);
  const filtered = applyNativeUiAction(page, initial, {type:"set_filter",section:"kind_filter",value:"出行"}, "2026-12-17");
  assert.equal(filtered.fields.category,"餐饮");
  assert.equal(nativeUiState(page,JSON.stringify(filtered))?.filters.kind_filter,"出行");
  assert.equal(shiftDay("2024-03-01",-1),"2024-02-29");
  const rows = [{date:"2026-12-01",amount:4},{date:"2026-11-30",amount:8},{date:"2026-12-31",amount:9}];
  assert.equal(nativeUiValue({kind:"sum",collection:"expenses",field:"amount",period:"month",dateField:"date"},{...filtered,collections:{expenses:rows}},"2026-12-17"),4);
  assert.equal(uiWeek(rows,"date","amount","2026-12-17").length,7);
});

test("schema rejects coerced enums, broken references and nested extra options", () => {
  const page = JSON.parse(pageJson);
  const badSection = (changes: object) => nativeUiPage(JSON.stringify({
    ...page, sections: [{ ...page.sections[1], ...changes }],
  }));
  assert.equal(nativeUiPage(JSON.stringify({ ...page, look: ["paper"] })), null);
  assert.equal(badSection({ value: { kind: "sum", collection: "expenses", field: "note" } }), null);
  assert.equal(badSection({ value: { kind: "literal", value: 2, script: true } }), null);
  assert.equal(badSection({ max: { kind: "field", id: "category" } }), null);
  assert.equal(badSection({ value: { kind: "count", collection: "expenses", period: "month", dateField: "note" } }), null);
});

test("rollback keeps newer inert values and accounts for UTF-8 limits", () => {
  const page = nativeUiPage(pageJson)!;
  const later = {
    fields: { destination: "西湖" },
    collections: { trips: [{ stop: "杭州" }], expenses: [{ date: "2026-12-17", memo: "保留" }] },
    checks: { "trip:hotel": true },
  };
  const restored = nativeUiState(page, JSON.stringify(later))!;
  const changed = applyNativeUiAction(page, restored, { type: "toggle_check", section: "checks", item: "review" }, "2026-12-17");
  assert.equal(changed.fields.destination, "西湖");
  assert.deepEqual(changed.collections, later.collections);
  assert.equal(changed.checks["trip:hotel"], true);
  assert.equal(nativeUiState(page, '{"fields":{"constructor":1}}'), null);
  assert.equal(nativeUiState(page, "{}" + " ".repeat(256 * 1024)), null);
  const unicode = pageJson.replace("本月支出", "🍵");
  const atLimit = unicode + " ".repeat(32 * 1024 - Buffer.byteLength(unicode));
  assert.ok(nativeUiPage(atLimit));
  assert.equal(nativeUiPage(atLimit + " "), null);
});

test("editing an older row preserves date, checks numeric bounds and refuses a missing row", () => {
  const page = nativeUiPage(pageJson)!;
  const original = applyNativeUiAction(page, nativeUiDefaults(page), {
    type: "add_record", collection: "expenses", values: { amount: 3.5, note: "咖啡" },
  }, "2026-12-16");
  const edit = (amount: number, index = 0) => applyNativeUiAction(page, original, {
    type: "edit_record", collection: "expenses", values: { amount }, index,
  }, "2026-12-17");
  assert.deepEqual(edit(18).collections.expenses, [{ date: "2026-12-16", amount: 18, note: "咖啡" }]);
  assert.equal(edit(-1), original);
  assert.equal(edit(4, 1), original);
});
