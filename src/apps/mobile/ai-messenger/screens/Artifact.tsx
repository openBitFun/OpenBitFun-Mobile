import { Scroll, View } from "nsh";
import { appState } from "../store";
import { navigation } from "../navigation";
import { PageHeader, Copy, Action } from "../components/Primitives";

export function ArtifactScreen(p: { id: string }) {
  const artifact = () => appState().artifacts.find(item => item.id === p.id);
  if (!artifact()) return <View class="flex-1 bg-background"><PageHeader title="交付物不可用" back={() => navigation.pop()}/></View>;
  const item = artifact()!;
  return <View class="flex-1 bg-background">
    <PageHeader title="交付物" back={() => navigation.pop()}/>
    <Scroll class="flex-1" contentClass="gap-4 px-5 py-5">
      <Copy muted size={12}>任务交付 · 修订版 {item.revision}</Copy>
      <Copy bold size={25}>{item.title}</Copy>
      <View class="h-px bg-border"/>
      {item.body.split("\n\n").map(block => {
        const lines = block.split("\n");
        const heading = lines[0].startsWith("#") ? lines[0].replace(/^#+\s*/, "") : undefined;
        const body = heading ? lines.slice(1).join("\n") : block;
        return <View class="gap-2">
          {heading ? <Copy bold size={18}>{heading}</Copy> : null}
          <Copy>{body}</Copy>
        </View>;
      })}
      <Action title="回到来源对话" onPress={() => navigation.push({ name: "conversation", id: item.conversationId })}/>
    </Scroll>
  </View>;
}
