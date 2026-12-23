import { View } from "nsh";
import { deliveryInfo, deliveryTime } from "../domain/delivery";
import type { Artifact, State } from "../domain/types";
import { navigation } from "../navigation";
import { ControlIcon, Copy } from "../ui";

export function DeliveryPreview(p: { state: State; item: Artifact; inChat?: boolean; divider?: boolean }) {
  const info = () => deliveryInfo(p.state, p.item);
  return <View role="button" focusable accessibilityLabel={"阅读" + p.item.title}
    testID={(p.inChat ? "chat-delivery-" : "now-delivery-") + p.item.id}
    onPress={() => navigation.push({ name: "artifact", id: p.item.id })}
    class={`${p.inChat ? "w-full max-w-[356px] rounded-[14px] bg-card" : "w-full"} p-4 gap-2 active:bg-secondary`}>
    <View class="flex-row items-center gap-2">
      <View>
        <Copy size={13} muted>{info().kind}{p.item.revision > 1 ? ` · 第 ${p.item.revision} 版` : ""}</Copy>
      </View>
      <View class="min-w-0 flex-1">
        {!p.inChat && info().source ? <Copy size={12} muted lines={1}>{info().source?.title}</Copy> : null}
      </View>
      {p.inChat ? <ControlIcon name="chevron" size={16} tone="muted"/> : <Copy size={12} muted>{deliveryTime(p.item.createdAt)}</Copy>}
    </View>
    <Copy size={17} bold lines={2}>{p.item.title}</Copy>
    {info().summary ? <Copy size={14} muted lines={2}>{info().summary}</Copy> : null}
    {p.divider ? <View class="absolute bottom-0 left-4 right-0 bg-separator" style={{ height: 0.5 }}/> : null}
  </View>;
}
