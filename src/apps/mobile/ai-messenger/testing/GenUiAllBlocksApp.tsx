import { mount } from "nsh";
import { GenUICard } from "../components/GenUICard";

const payload = JSON.stringify({
  schemaVersion: 1,
  minRendererVersion: 1,
  title: "全类型 GenUI 探针",
  fallbackText: "GenUI 降级摘要",
  blocks: [
    { type: "metric_row", items: [{ label: "完成", value: "3/4", tone: "accent" }, { label: "风险", value: "1", tone: "warning" }] },
    { type: "checklist", items: [{ id: "check", label: "核对清单", checked: false, detail: "可交互清单" }] },
    { type: "key_value", rows: [{ key: "负责人", value: "毕方" }, { key: "状态", value: "进行中" }] },
    { type: "callout", tone: "accent", text: "这是安全的提示区块。" },
    { type: "section", title: "下一步", subtitle: "嵌套区块", children: [{ type: "callout", tone: "warning", text: "注意截止时间。" }] },
    { type: "action_bar", actions: [{ id: "save", label: "保存提案", intent: "propose_task", payload: { title: "后续核对", objective: "完成剩余检查" } }] },
  ],
});

mount(() => <ViewWrapper/>);

function ViewWrapper() {
  return <GenUICard conversationId="primary" cardId="genui-all-blocks" payloadJson={payload} fallbackText="GenUI 降级摘要" interactive={false}/>;
}
