import { mount, signal } from "nsh";
import { NativeUiApp } from "../components/NativeUiApp";
import { nativeUiLocalDay, shiftDay, type NativeUiPage, type NativeUiValue } from "../domain/native-ui";

const today = nativeUiLocalDay();
const total = (period: "today" | "week"): NativeUiValue =>
  ({ kind: "sum", collection: "reading", field: "minutes", dateField: "day", period });
const page: NativeUiPage = {
  version: 1, look: "celadon",
  fields: [
    { id: "day", label: "日期", kind: "date", default: today },
    { id: "book", label: "书名", kind: "text", default: "山茶文具店", required: true },
    { id: "minutes", label: "阅读时长", kind: "number", default: 15, min: 1, max: 1440, unit: "分钟", required: true },
  ],
  collections: [{ id: "reading", label: "阅读", fields: ["day", "book", "minutes"], dateField: "day" }],
  sections: [
    { type: "cover", id: "cover", eyebrow: "正在读", title: "山茶文具店", icon: "memory" },
    { type: "metric_grid", id: "summary", columns: 2, items: [
      { label: "今天", value: total("today"), unit: "分钟" }, { label: "近七天", value: total("week"), unit: "分钟" },
    ] },
    { type: "progress", id: "daily", label: "今日目标", value: total("today"), max: { kind: "literal", value: 45 }, unit: "分钟" },
    { type: "quick_actions", id: "read", collection: "reading", actions: [15, 30].map(minutes =>
      ({ id: "add" + minutes, label: "＋ " + minutes + " 分钟", values: { minutes, book: "山茶文具店" } })) },
    { type: "chart", id: "week", collection: "reading", title: "阅读时长", dateField: "day", valueField: "minutes", unit: "分钟", color: "success" },
    { type: "entry_form", id: "log", title: "记录阅读", collection: "reading", fields: ["book", "minutes"] },
    { type: "record_list", id: "history", title: "阅读记录", collection: "reading", columns: [
      { field: "book", label: "书名" }, { field: "day", label: "日期", kind: "date" },
      { field: "minutes", label: "时长", kind: "number", unit: "分钟" },
    ] },
  ],
};
function Reading() {
  const state = signal(JSON.stringify({ collections: { reading: [15, 30, 10, 40, 15, 20, 30].map((minutes, i) =>
    ({ minutes, day: shiftDay(today, -i), book: "山茶文具店" })) } }));
  return <NativeUiApp standalone title="阅读手记" source={JSON.stringify(page)} stateJson={state()} onSave={async value => state.set(value)}/>;
}
mount(Reading);
