import { fontScale, signal, View } from "nsh";
import { checklistItems, validateGenUIPayload, type GenUIActionItem, type GenUIBlock, type GenUITone } from "../domain/genui";
import { appState, changeMemory, memoryWrites, dispatch, genUiPreviews, hapticSelection, hapticSuccess, type GenUiPreviewState } from "../store";
import { navigation } from "../navigation";
import { Action, ControlIcon, Copy } from "../ui";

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
  interactive?: boolean;
}) {
  const failed = signal<string | null>(null);

  const validated = () => validateGenUIPayload(p.payloadJson, p.fallbackText);
  const checklistProgress = () => {
    const payload = validated();
    if (!payload.ok) return null;
    const items = checklistItems(payload.payload.blocks);
    if (!items.length) return null;
    const checked = items.filter(item => p.checklistState?.[item.id] ?? item.checked).length;
    return { checked, total: items.length };
  };

  function toggleChecklist(itemId: string, initial: boolean) {
    if (p.interactive === false) return;
    hapticSelection();
    const checked = p.checklistState?.[itemId] ?? initial;
    dispatch({ type: "set_genui_checklist_item", cardId: p.cardId, itemId, checked: !checked });
  }

  function recordId(action: GenUIActionItem) {
    return (action.intent === "save_memory" ? "mem-genui-" : "prop-genui-") + p.cardId + "-" + action.id;
  }

  function actionStatus(action: GenUIActionItem) {
    const state = appState();
    if (action.intent === "open_artifact") {
      return state.artifacts.some(a => a.id === action.payload.artifactId && a.conversationId === p.conversationId)
        ? "" : "交付物不可用";
    }
    const id = recordId(action);
    if (action.intent === "save_memory") {
      const saved = state.memories.some(m => m.id === id);
      if (memoryWrites()[id] === "pending") return saved ? "删除中…" : "保存中…";
      return saved ? "已加入记忆列表" : "";
    }
    const proposal = state.proposals.find(item => item.id === id && item.conversationId === p.conversationId);
    if (!proposal) return "";
    if (proposal.status === "dismissed") return "提案已暂缓";
    return proposal.taskId ? "已保存任务草稿" : "已生成提案";
  }

  async function runTypedIntent(action: GenUIActionItem) {
    if (actionStatus(action)) return;
    if (action.intent === "open_artifact") {
      hapticSelection();
      navigation.push({ name: "artifact", id: action.payload.artifactId });
      return;
    }
    if (action.intent === "save_memory") {
      const scopeRaw = action.payload.scope;
      const scope = (scopeRaw === "偏好" || scopeRaw === "工作" || scopeRaw === "边界" || scopeRaw === "备忘")
        ? scopeRaw
        : "偏好";
      const text = action.payload.text || action.label;
      await changeMemory({
        type: "add_memory",
        conversationId: p.conversationId,
        id: recordId(action),
        scope,
        text,
        source: "对话卡片",
      });
    } else if (action.intent === "propose_task") {
      dispatch({
        type: "propose_task",
        id: recordId(action),
        conversationId: p.conversationId,
        title: action.payload.title || action.label,
        objective: action.payload.objective || action.label,
        suggestedTarget: action.payload.target === "connected" ? "connected" : "mobile",
        now: Date.now(),
      });
    }
    if (!actionStatus(action)) {
      failed.set(action.id);
      return;
    }
    failed.set(null);
    hapticSuccess();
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
            return <View role="checkbox" testID={"check-" + p.cardId + "-" + item.id} focusable accessibilityLabel={item.label} accessibilityState={{ checked: isChecked() }}
              onPress={p.interactive === false ? undefined : () => toggleChecklist(item.id, item.checked)}
              class="min-h-12 flex-row items-center gap-2 rounded-xl px-2 active:bg-secondary">
              <View class="h-12 w-12 shrink-0 items-center justify-center">
                <View class={`h-6 w-6 items-center justify-center rounded-md border ${isChecked() ? "border-primary bg-primary" : "border-muted-foreground bg-background"}`}>
                  {isChecked() ? <ControlIcon name="check" size={18} inverted/> : null}
                </View>
              </View>
              <View class="min-w-0 flex-1 gap-0.5">
                <Copy size={15} bold={!isChecked()} muted={isChecked()}>{item.label}</Copy>
                {item.detail ? <Copy size={13} muted>{item.detail}</Copy> : null}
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
        return <View class="gap-2 pt-1">
          {block.actions.map(act =>
            <Action testID={"card-" + p.cardId + "-" + act.id}
              title={actionStatus(act) || (failed() === act.id ? "未能保存，点击重试" : act.label)}
              disabled={p.interactive === false || !!actionStatus(act)} variant={actionStatus(act) ? "quiet" : "secondary"}
              onPress={p.interactive === false ? () => {} : () => runTypedIntent(act)}/>
          )}
        </View>;
    }
  }

  const res = validated();
  if (!res.ok) {
    return <View class="w-full max-w-[356px] rounded-2xl border border-border bg-card p-4 gap-1.5">
      <Copy size={14}>{res.fallbackText}</Copy>
    </View>;
  }

  return <View class="w-full max-w-[356px] rounded-2xl border border-border bg-card p-4 gap-3">
    <View class={fontScale() > 1.2 ? "gap-1" : "flex-row items-start justify-between gap-3"}>
      <Copy bold size={16} class={fontScale() > 1.2 ? "" : "min-w-0 flex-1"}>{res.payload.title}</Copy>
      {checklistProgress() ? <Copy size={12} bold muted>{checklistProgress()!.checked}/{checklistProgress()!.total} 已核对</Copy> : null}
    </View>
    <View class="gap-2.5">{res.payload.blocks.map(renderBlock)}</View>
  </View>;
}

/** Ephemeral in-turn preview. It is removed when the tool completes or the turn stops. */
export function GenUIStreamingCard(p: { messageId: string }) {
  return <View>{() => {
    const previews = Object.values(genUiPreviews()).filter((item): item is GenUiPreviewState => item?.messageId === p.messageId);
    if (!previews.length) return null;
    return <View class="items-start w-full gap-1.5">
      {previews.map(preview => <View class="w-full gap-1.5">
        <View class="flex-row items-center gap-1.5 px-1">
          <View class="h-1.5 w-1.5 rounded-full bg-obf-link"/>
          <Copy size={11} muted>正在生成界面</Copy>
        </View>
        <GenUICard conversationId={preview.conversationId} cardId={"stream-" + preview.toolCallId}
          payloadJson={preview.payloadJson} fallbackText={preview.fallbackText} interactive={false}/>
      </View>)}
    </View>;
  }}</View>;
}
