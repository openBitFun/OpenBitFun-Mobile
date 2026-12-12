import { signal, View } from "nsh";
import { validateGenUIPayload, type GenUIActionItem, type GenUIBlock, type GenUITone } from "../domain/genui";
import { dispatch, hapticSelection, hapticSuccess } from "../store";
import { navigation } from "../navigation";
import { Copy } from "../ui";

function toneContainer(tone: GenUITone): string {
  if (tone === "accent") return "bg-accent";
  if (tone === "warning") return "bg-obf-warning";
  return "bg-secondary";
}

function toneText(tone: GenUITone): string {
  if (tone === "accent") return "text-accent-foreground";
  if (tone === "warning") return "text-obf-warning-ink";
  return "text-foreground";
}

export function GenUICard(p: {
  conversationId: string;
  cardId: string;
  payloadJson: string;
  fallbackText: string;
  checklistState?: Record<string, boolean>;
}) {
  const handledActions = signal<Record<string, boolean>>({});

  const validated = () => validateGenUIPayload(p.payloadJson, p.fallbackText);
  const checklistProgress = () => {
    const payload = validated();
    if (!payload.ok) return null;
    const items = payload.payload.blocks.flatMap(block => block.type === "checklist" ? block.items : []);
    if (!items.length) return null;
    const checked = items.filter(item => p.checklistState?.[item.id] ?? item.checked).length;
    return { checked, total: items.length };
  };

  function toggleChecklist(itemId: string, initial: boolean) {
    hapticSelection();
    const checked = p.checklistState?.[itemId] ?? initial;
    dispatch({ type: "set_genui_checklist_item", cardId: p.cardId, itemId, checked: !checked });
  }

  function runTypedIntent(action: GenUIActionItem) {
    if (handledActions()[action.id]) return;
    hapticSuccess();
    handledActions.set({ ...handledActions(), [action.id]: true });
    if (action.intent === "save_memory") {
      const scopeRaw = action.payload.scope;
      const scope = (scopeRaw === "偏好" || scopeRaw === "工作" || scopeRaw === "边界" || scopeRaw === "备忘")
        ? scopeRaw
        : "偏好";
      const text = action.payload.text || action.label;
      dispatch({
        type: "add_memory",
        conversationId: p.conversationId,
        id: "mem-genui-" + p.cardId + "-" + action.id,
        scope,
        text,
        source: "结构化卡片 · 刚刚",
      });
    } else if (action.intent === "propose_task") {
      dispatch({
        type: "propose_task",
        id: "prop-genui-" + p.cardId + "-" + action.id,
        conversationId: p.conversationId,
        title: action.payload.title || action.label,
        objective: action.payload.objective || action.label,
        suggestedTarget: action.payload.target === "connected" ? "connected" : "mobile",
        now: Date.now(),
      });
    } else if (action.intent === "open_artifact" && action.payload.artifactId) {
      navigation.push({ name: "artifact", id: action.payload.artifactId });
    }
  }

  function renderBlock(block: GenUIBlock): any {
    switch (block.type) {
      case "section":
        return <View class="gap-2 pt-1">
          <View class="gap-0.5">
            <Copy bold size={14}>{block.title}</Copy>
            {block.subtitle ? <Copy size={12} muted>{block.subtitle}</Copy> : null}
          </View>
          <View class="gap-2">{block.children.map(renderBlock)}</View>
        </View>;
      case "metric_row":
        return <View class="flex-row flex-wrap gap-2">
          {block.items.map(item =>
            <View class={`flex-1 min-w-[96px] rounded-2xl px-3 py-2.5 gap-0.5 ${toneContainer(item.tone)}`}>
              <Copy size={11} muted>{item.label}</Copy>
              <Copy bold size={16} class={toneText(item.tone)}>{item.value}</Copy>
            </View>)}
        </View>;
      case "checklist":
        return <View class="gap-1.5">
          {block.items.map(item => {
            const isChecked = () => p.checklistState?.[item.id] ?? item.checked;
            return <View role="checkbox" testID={"check-" + p.cardId + "-" + item.id} focusable accessibilityState={{ checked: isChecked() }}
              onPress={() => toggleChecklist(item.id, item.checked)}
              class="min-h-12 flex-row items-center gap-2 rounded-xl px-2 active:bg-secondary">
              <View class="h-12 w-12 shrink-0 items-center justify-center">
                <View class={`h-6 w-6 items-center justify-center rounded-md border ${isChecked() ? "border-primary bg-primary" : "border-muted-foreground bg-background"}`}>
                  {isChecked() ? <Copy size={17} bold class="text-primary-foreground">✓</Copy> : null}
                </View>
              </View>
              <View class="min-w-0 flex-1 gap-0.5">
                <Copy size={13} bold={!isChecked()} muted={isChecked()}>{item.label}</Copy>
                {item.detail ? <Copy size={11} muted>{item.detail}</Copy> : null}
              </View>
            </View>;
          })}
        </View>;
      case "key_value":
        return <View class="rounded-2xl bg-secondary px-3 py-2 gap-1.5">
          {block.rows.map(row =>
            <View class="flex-row items-start justify-between gap-3">
              <Copy size={12} muted>{row.key}</Copy>
              <Copy size={12} bold class="flex-1 text-right">{row.value}</Copy>
            </View>)}
        </View>;
      case "callout":
        return <View class={`rounded-2xl px-3 py-2.5 ${toneContainer(block.tone)}`}>
          <Copy size={12} class={toneText(block.tone)}>{block.text}</Copy>
        </View>;
      case "action_bar":
        return <View class="flex-row flex-wrap gap-2 pt-1">
          {block.actions.map(act => {
            const done = () => !!handledActions()[act.id];
            return <View role="button" focusable disabled={done()} onPress={() => runTypedIntent(act)}
              class={`min-h-9 items-center justify-center rounded-2xl px-3 py-1.5 ${done() ? "bg-secondary opacity-60" : "bg-primary"}`}>
              <Copy size={12} bold class={done() ? "text-muted-foreground" : "text-primary-foreground"}>
                {done() ? "已执行" : act.label}
              </Copy>
            </View>;
          })}
        </View>;
    }
  }

  const res = validated();
  if (!res.ok) {
    return <View class="w-full max-w-[356px] rounded-3xl border border-border bg-card p-4 gap-1.5">
      <Copy size={14}>{res.fallbackText}</Copy>
    </View>;
  }

  return <View class="w-full max-w-[356px] rounded-3xl border border-border bg-card p-4 gap-3"
    style={{ boxShadow: [{ x: 0, y: 6, blur: 18, color: "rgba(23, 23, 23, 0.06)" }] }}>
    <View class="flex-row items-start justify-between gap-3">
      <Copy bold size={16} class="min-w-0 flex-1">{res.payload.title}</Copy>
      {checklistProgress() ? <Copy size={12} bold muted>{checklistProgress()!.checked}/{checklistProgress()!.total} 已核对</Copy> : null}
    </View>
    <View class="gap-2.5">{res.payload.blocks.map(renderBlock)}</View>
  </View>;
}
