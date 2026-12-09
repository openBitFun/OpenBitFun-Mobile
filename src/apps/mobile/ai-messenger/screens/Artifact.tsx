import { Image, Scroll, View } from "nsh";
import { appState } from "../store";
import { navigation, openConversation } from "../navigation";
import { ART } from "../assets";
import { PageHeader, Copy, Action } from "../components/Primitives";

export function ArtifactScreen(p: { id: string }) {
  const artifact = () => appState().artifacts.find(item => item.id === p.id);
  if (!artifact()) return <View class="flex-1 bg-background"><PageHeader title="交付物不可用" back={() => navigation.pop()}/></View>;
  const item = artifact()!;
  return <View class="flex-1 bg-background">
    <PageHeader title="交付物" back={() => navigation.pop()}/>
    <Scroll class="flex-1" contentClass="gap-4 pb-10">
      <Image src={ART.coverBrief} style={{ width: "100%", height: 180, objectFit: "cover" }}/>
      <View class="gap-4 px-5">
        <View class="gap-1">
          <View class="self-start rounded-full bg-accent px-2.5 py-1"><Copy size={11} bold class="text-accent-foreground">任务交付 · 修订版 {item.revision}</Copy></View>
          <Copy bold size={24}>{item.title}</Copy>
        </View>
        <View class="h-px bg-border"/>
        {item.body.split("\n\n").map(block => {
          const lines = block.split("\n");
          const heading = lines[0].startsWith("#") ? lines[0].replace(/^#+\s*/, "") : undefined;
          const body = heading ? lines.slice(1).join("\n") : block;
          return <View class="gap-2">
            {heading ? <Copy bold size={17}>{heading}</Copy> : null}
            <Copy>{body}</Copy>
          </View>;
        })}
        <View class="pt-2">
          <Action title="回到来源对话" primary onPress={() => openConversation(item.conversationId)}/>
        </View>
      </View>
    </Scroll>
  </View>;
}
