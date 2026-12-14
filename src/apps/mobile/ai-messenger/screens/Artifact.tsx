import { Scroll, View } from "nsh";
import { appState } from "../store";
import { navigation, openChat } from "../navigation";
import { deliveryBlocks, deliveryInfo } from "../domain/delivery";
import { PageHeader, Copy, Action } from "../ui";

export function ArtifactScreen(p: { id: string }) {
  const item = () => appState().artifacts.find(a => a.id === p.id);
  const info = () => item() ? deliveryInfo(appState(), item()!) : undefined;
  const blocks = () => item() ? deliveryBlocks(item()!) : [];
  function resume() {
    const source = info()?.source;
    if (source) openChat(source.id);
  }
  return <View class="flex-1 bg-background">
    <PageHeader title={info()?.kind ?? "交付物不可用"} back={() => navigation.pop()}
      action={info()?.source ? <Action testID="delivery-resume" title="继续对话" onPress={resume}/> : undefined}/>
    {item() ? <Scroll testID="delivery-body" class="flex-1" contentClass="px-5 pt-3 pb-16 gap-4">
      <View class="gap-2">
        <Copy bold size={23}>{item()!.title}</Copy>
        <Copy size={13} muted>{info()?.source ? `来自「${info()?.source?.title}」` : "原对话不可用"}{item()!.revision > 1 ? ` · 第 ${item()!.revision} 版` : ""}</Copy>
      </View>
      <View class="h-px bg-border"/>
      {blocks().length ? blocks().map(block => block.heading
        ? <View class="pt-2"><Copy bold size={18}>{block.text}</Copy></View>
        : <Copy size={16}>{block.text}</Copy>) : <Copy muted>{info()?.summary || "这份交付暂时没有正文。"}</Copy>}
    </Scroll> : null}
  </View>;
}
