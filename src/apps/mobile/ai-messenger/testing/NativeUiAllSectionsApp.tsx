import { mount } from "nsh";
import { NativeUiApp } from "../components/NativeUiApp";
import { nativeUiLocalDay, shiftDay, type NativeUiPage } from "../domain/native-ui";

const today = nativeUiLocalDay();
const page: NativeUiPage = {
  version: 1,
  look: "aurora",
  subtitle: "所有原生区块的渲染探针",
  fields: [
    { id: "day", label: "日期", kind: "date", default: today },
    { id: "name", label: "名称", kind: "text", default: "", required: true },
    { id: "category", label: "分类", kind: "select", default: "工作", options: ["工作", "生活"], required: true },
    { id: "amount", label: "数值", kind: "number", default: 1, min: 0, max: 100000, unit: "分", required: true },
  ],
  collections: [{ id: "records", label: "记录", fields: ["day", "name", "category", "amount"], dateField: "day", emptyText: "暂无记录" }],
  sections: [
    { type: "cover", id: "cover", eyebrow: "展示", title: "全类型原生页面", subtitle: "验证不同卡片在手机端都有对应渲染路径。", icon: "apps", meta: "16 种区块" },
    { type: "overview", id: "overview", label: "本月累计", collection: "records", dateField: "day", valueField: "amount", goalLabel: "本月目标", goal: 300, unit: "分" },
    { type: "ticket", id: "ticket", title: "今日主题", value: { kind: "field", id: "name" }, badge: "进行中", subtitle: "从字段读取主值", footer: "可用于轻量状态摘要" },
    { type: "countdown", id: "countdown", title: "距离下次复盘", dateField: "day", detail: "日期字段倒计时" },
    { type: "hero_metric", id: "hero", label: "累计数值", value: { kind: "sum", collection: "records", field: "amount" }, unit: "分", detail: "聚合记录中的数值", tone: "success" },
    { type: "metric_grid", id: "metrics", columns: 2, items: [
      { label: "记录数", value: { kind: "count", collection: "records" }, unit: "条" },
      { label: "最大值", value: { kind: "literal", value: 100 }, unit: "分", detail: "静态指标" },
    ] },
    { type: "progress", id: "progress", label: "目标进度", value: { kind: "sum", collection: "records", field: "amount" }, max: { kind: "literal", value: 300 }, unit: "分", style: "bar" },
    { type: "chart", id: "chart", title: "近七天趋势", collection: "records", dateField: "day", valueField: "amount", unit: "分", color: "accent" },
    { type: "entry_form", id: "form", title: "添加记录", collection: "records", fields: ["name", "category", "amount"], submitLabel: "保存记录" },
    { type: "quick_actions", id: "quick", title: "快捷记录", collection: "records", actions: [
      { id: "focus", label: "＋ 专注 25 分", values: { name: "专注", category: "工作", amount: 25 } },
    ] },
    { type: "filter_chips", id: "filters", field: "category", options: [{ label: "工作", value: "工作" }, { label: "生活", value: "生活" }] },
    { type: "record_list", id: "list", title: "记录列表", collection: "records", filterField: "category", columns: [
      { field: "name", label: "名称" }, { field: "category", label: "分类" }, { field: "amount", label: "数值", kind: "number", unit: "分" },
    ] },
    { type: "checklist", id: "checklist", title: "检查清单", items: [{ id: "one", label: "检查第一项", detail: "可切换状态" }] },
    { type: "timeline", id: "timeline", title: "时间线", collection: "records", dateField: "day", titleField: "name", detailField: "category" },
    { type: "leaderboard", id: "leaderboard", title: "排行榜", collection: "records", labelField: "name", valueField: "amount", unit: "分" },
    { type: "callout", id: "callout", tone: "info", title: "提示", text: "这是一个安全的原生信息提示区块。" },
    { type: "divider", id: "divider" },
  ],
};

const state = JSON.stringify({
  fields: { day: today, name: "", category: "工作", amount: 1 },
  collections: { records: [
    { day: today, name: "晨间复盘", category: "工作", amount: 30 },
    { day: shiftDay(today, -1), name: "散步", category: "生活", amount: 20 },
  ] },
  checks: {},
  filters: {},
});

mount(() => <NativeUiApp standalone title="原生区块探针" source={JSON.stringify(page)} stateJson={state} onSave={async () => {}}/>);
