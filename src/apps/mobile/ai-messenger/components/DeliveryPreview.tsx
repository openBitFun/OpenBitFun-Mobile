import { View } from "nsh";
import { deliveryInfo, deliveryTime } from "../domain/delivery";
import type { Artifact, State } from "../domain/types";
import { navigation } from "../navigation";
import { Copy } from "../ui";

export function DeliveryPreview(p: { state: State; item: Artifact; inChat?: boolean }) {
  const info = () => deliveryInfo(p.state, p.item);
  return <View role="button" focusable accessibilityLabel={"阅读" + p.item.title}
    testID={(p.inChat ? "chat-delivery-" : "now-delivery-") + p.item.id}
    onPress={() => navigation.push({ name: "artifact", id: p.item.id })}
    class={p.inChat ? "w-full max-w-[356px] rounded-2xl border border-border bg-card p-4 gap-1.5 active:opacity-70"
      : "px-5 py-4 gap-1.5 border-b border-border active:bg-secondary"}>
    <View class="flex-row items-center gap-2">
      <Copy size={13} bold class="text-obf-link">{info().kind}{p.item.revision > 1 ? ` · 第 ${p.item.revision} 版` : ""}</Copy>
      <View class="min-w-0 flex-1">
        {!p.inChat && info().source ? <Copy size={12} muted lines={1}>{info().source?.title}</Copy> : null}
      </View>
      {p.inChat ? <Copy size={17} muted>›</Copy> : <Copy size={12} muted>{deliveryTime(p.item.createdAt)}</Copy>}
    </View>
    <Copy size={17} bold lines={2}>{p.item.title}</Copy>
    {info().summary ? <Copy size={14} muted lines={2}>{info().summary}</Copy> : null}
  </View>;
}
