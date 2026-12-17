import { effect, mount, signal, Storage } from "nsh";
import { NativeUiApp } from "../components/NativeUiApp";
import { nativeUiLocalDay, shiftDay, type NativeUiPage } from "../domain/native-ui";

const showcase = false;
const key = showcase ? "native-ui-ledger-fixture" : "native-ui-ledger-v1";
const today = nativeUiLocalDay();
const sample = [
  ["午餐", "餐饮", 36.5, 0], ["地铁", "出行", 4, 0], ["鲜花", "日用", 29, 1],
  ["晚餐", "餐饮", 118, 2], ["咖啡", "餐饮", 22, 3], ["高铁", "出行", 188, 4],
  ["水果", "餐饮", 48.5, 5], ["超市", "日用", 86, 6],
].map(([note, category, amount, ago]) => ({ category, amount, note, date: shiftDay(today, -Number(ago)) }));

const page: NativeUiPage = {
  version: 1, look: "paper",
  fields: [
    { id: "category", label: "分类", kind: "select", default: "餐饮", options: ["餐饮", "出行", "日用"], required: true },
    { id: "amount", label: "金额", kind: "number", default: 1, min: 0.01, max: 100000, unit: "元", required: true },
    { id: "note", label: "备注", kind: "text", default: "", required: false },
    { id: "date", label: "日期", kind: "date", default: today },
  ],
  collections: [{ id: "expenses", label: "支出", fields: ["category", "amount", "note", "date"], dateField: "date" }],
  sections: [
    { type: "overview", id: "summary", label: "本月支出", collection: "expenses", dateField: "date", valueField: "amount", goalLabel: "月预算", goal: 1500, unit: "元" },
    { type: "entry_form", id: "form", title: "记一笔", collection: "expenses", fields: ["amount", "category", "note"], submitLabel: "保存支出" },
    { type: "quick_actions", id: "quick_add", collection: "expenses", actions: [
      { id: "metro", label: "＋ 地铁 4 元", values: { category: "出行", amount: 4, note: "地铁" } },
      { id: "coffee", label: "＋ 咖啡 18 元", values: { category: "餐饮", amount: 18, note: "咖啡" } },
    ] },
    { type: "record_list", id: "history", title: "最近记录", collection: "expenses", filterField: "category", limit: 4,
      columns: [{ field: "note", label: "备注" }, { field: "category", label: "分类" }, { field: "date", label: "日期", kind: "date" }, { field: "amount", label: "金额", kind: "number", unit: "元" }] },
    { type: "chart", id: "trend", color: "accent", title: "近七天", collection: "expenses", dateField: "date", valueField: "amount", unit: "元" },
  ],
};

function NativeUiPreview() {
  const state = signal<string | null>(null);
  effect(() => { void Storage.getItem(key).then(value => state.set(value || (showcase ? JSON.stringify({ collections: { expenses: sample } }) : "{}"))); });
  return <>{state() !== null ? <NativeUiApp standalone title="日常账本" source={JSON.stringify(page)} stateJson={state()!}
    onSave={async value => { await Storage.setItem(key, value); state.set(value); }}/> : null}</>;
}

mount(NativeUiPreview);
