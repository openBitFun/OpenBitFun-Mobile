import { View } from "nsh";
import { Button } from "nsh/base";
import type { MiniAppCardRef } from "../domain/types";
import { navigation } from "../navigation";
import { hapticSelection, miniAppRecords, sendToBifang, toggleMiniAppSaved } from "../store";
import { ControlIcon, Copy } from "../ui";

export function MiniAppMessageCard(p: {
  conversationId: string;
  card: MiniAppCardRef;
}) {
  const record = () => miniAppRecords().find(item => item.id === p.card.appId);
  const isSaved = () => record()?.saved ?? false;
  const runnable = () => p.card.phase === "ready" || !!(record()?.source && record()!.source.trim().length > 0);
  const effectiveRevision = () => record()?.sourceRevision ?? p.card.revision;

  return <View testID={"miniapp-msg-card-" + p.card.appId}
    class="w-full max-w-[356px] rounded-2xl border border-border bg-card p-4 gap-3">
    <View class="flex-row items-start justify-between gap-2.5">
      <View class="flex-row items-center gap-2.5 min-w-0 flex-1">
        <View class={`h-10 w-10 shrink-0 rounded-2xl items-center justify-center ${
          p.card.phase === "failed" ? "bg-obf-warning" : "bg-accent"
        }`}>
          <ControlIcon
            name={p.card.phase === "failed" ? "alert" : "apps"}
            size={19}
            tone={p.card.phase === "failed" ? "warning" : "accent"}
          />
        </View>
        <View class="min-w-0 flex-1 gap-0.5">
          <Copy bold size={16} lines={1}>{record()?.title ?? p.card.title}</Copy>
          <Copy size={12} muted lines={1}>
            {p.card.phase === "checking"
              ? "正在校验布局与交互…"
              : p.card.phase === "repairing"
                ? `自动修正中 (${p.card.repairAttempt ?? 1}/3)…`
                : p.card.phase === "failed"
                  ? "制作未完成"
                  : `个人小应用 · 第 ${Math.max(1, effectiveRevision())} 版`}
          </Copy>
        </View>
      </View>
      {p.card.phase === "ready" ? <View class="rounded-full bg-accent px-2.5 py-0.5">
        <Copy size={11} bold class="text-accent-foreground">可运行</Copy>
      </View> : null}
    </View>

    {p.card.description ? <Copy size={13} muted lines={2}>{p.card.description}</Copy> : null}

    {p.card.phase === "checking" || p.card.phase === "repairing" ? <View class="rounded-xl bg-secondary px-3 py-2.5">
      <Copy size={12} muted>
        {p.card.phase === "checking"
          ? "正在沙箱中检查排版与组件兼容性，完成后可直接打开。"
          : p.card.detail || "检测到排版异常，毕方正在自动调整语句…"}
      </Copy>
    </View> : null}

    {p.card.phase === "failed" ? <View class="rounded-xl bg-obf-warning px-3 py-2.5 gap-2">
      <Copy size={12} class="text-obf-warning-ink">
        {p.card.detail || "界面校验未通过，可点击下方重试或补充说明你的需求。"}
      </Copy>
      <Button testID={"miniapp-card-retry-" + p.card.appId}
        onPress={() => {
          hapticSelection();
          void sendToBifang(
            p.conversationId,
            `刚才制作的小应用「${p.card.title}」未能通过校验，请重新生成一版更简洁可靠的交互界面。`,
          );
        }}
        class="min-h-9 self-start rounded-full bg-primary px-4 justify-center active:opacity-85">
        <Copy size={12} bold class="text-primary-foreground">重新制作</Copy>
      </Button>
    </View> : null}

    {runnable() ? <View class="flex-row items-center gap-2 pt-0.5">
      <Button testID={"miniapp-card-open-" + p.card.appId}
        onPress={() => {
          hapticSelection();
          navigation.push({ name: "miniapp_runner", id: p.card.appId, source: "chat" });
        }}
        class="flex-1 min-h-10 rounded-full bg-primary px-4 justify-center items-center active:opacity-85">
        <Copy size={13} bold class="text-primary-foreground">打开体验</Copy>
      </Button>
      <Button testID={"miniapp-card-save-" + p.card.appId}
        onPress={() => void toggleMiniAppSaved(p.card.appId)}
        class={`min-h-10 rounded-full px-4 justify-center items-center active:opacity-75 ${
          isSaved() ? "bg-accent" : "bg-secondary"
        }`}>
        <Copy size={13} bold class={isSaved() ? "text-accent-foreground" : "text-foreground"}>
          {isSaved() ? "已收藏 ✓" : "收藏"}
        </Copy>
      </Button>
    </View> : null}
  </View>;
}
