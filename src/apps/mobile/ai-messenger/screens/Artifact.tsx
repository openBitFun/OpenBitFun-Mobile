import { Scroll, View } from "nsh";
import { appState } from "../store";
import { navigation, openChat } from "../navigation";
import { deliveryInfo, deliveryTime } from "../domain/delivery";
import { RichText } from "../components/RichText";
import { PageHeader, Copy, Action } from "../ui";

export function ArtifactScreen(p: { id: string }) {
  const item = () => appState().artifacts.find(a => a.id === p.id);
  const info = () => item() ? deliveryInfo(appState(), item()!) : undefined;
  function resume() {
    const source = info()?.source;
    if (source) openChat(source.id);
  }
  return <View class="flex-1 bg-background">
    <PageHeader title={info()?.kind ?? "交付物不可用"} back={() => navigation.pop()}
      action={info()?.source ? <Action testID="delivery-resume" title="继续对话" onPress={resume}/> : undefined}/>
    {item() ? <Scroll testID="delivery-body" class="flex-1" contentClass="px-4 pt-3 pb-16 gap-5">
      <View class="rounded-3xl border border-border bg-card p-5 gap-2.5">
        <View class="flex-row items-center justify-between gap-2">
          <View class="rounded-full bg-accent px-2.5 py-0.5">
            <Copy size={12} bold class="text-accent-foreground">
              {info()?.kind}{item()!.revision > 1 ? ` · 第 ${item()!.revision} 版` : ""}
            </Copy>
          </View>
          {item()!.createdAt ? <Copy size={12} muted>{deliveryTime(item()!.createdAt)}</Copy> : null}
        </View>
        <Copy bold size={22}>{item()!.title}</Copy>
        <Copy size={13} muted>{info()?.source ? `来自「${info()?.source?.title}」` : "原对话不可用"}</Copy>
      </View>
      <View class="px-1">
        {item()!.body.trim()
          ? <RichText text={item()!.body} skipLeadingTitle={item()!.title} bodySize={16}/>
          : <Copy muted>{info()?.summary || "这份交付暂时没有正文。"}</Copy>}
      </View>
    </Scroll> : null}
  </View>;
}
