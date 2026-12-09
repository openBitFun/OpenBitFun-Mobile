import { Scroll, signal, View } from "nsh";
import { Input } from "nsh/base";
import { activeConversationId, appState, dispatch, hapticSelection } from "../store";
import { navigation, openChat } from "../navigation";
import { latestMessages } from "../domain/model";
import { BifangAvatar } from "../components/BifangCompanion";
import { Copy, PageHeader, SectionTitle } from "../components/Primitives";

export function TopicsScreen() {
  const newTitle = signal("");
  const state = () => appState();

  function createTopic() {
    const title = newTitle().trim();
    if (!title) return;
    const id = "topic-" + Date.now();
    dispatch({ type: "create_topic", id, title, now: Date.now() });
    hapticSelection();
    newTitle.set("");
    openChat(id);
  }

  return <View class="flex-1 bg-background">
    <PageHeader title="对话与专题" subtitle="依然是你的同一只毕方" back={() => navigation.pop()}/>
    <Scroll class="flex-1" keyboardDismissMode="interactive" contentClass="gap-4 px-4 py-3 pb-8">
      <View class="rounded-3xl border border-border bg-card overflow-hidden">
        {state().conversations.map((conv, idx) => {
          const msgs = latestMessages(state(), conv.id);
          const last = msgs[msgs.length - 1];
          const active = activeConversationId() === conv.id;
          return <View role="button" focusable onPress={() => { hapticSelection(); openChat(conv.id); }}
            class={`px-4 py-3.5 flex-row items-center gap-3 active:bg-muted ${idx === state().conversations.length - 1 ? "" : "border-b border-border"} ${active ? "bg-accent" : ""}`}>
            <BifangAvatar size={44} mood="idle"/>
            <View class="min-w-0 flex-1 gap-0.5">
              <View class="flex-row items-center gap-2">
                <Copy bold size={15} class={active ? "text-accent-foreground" : ""}>{conv.title}</Copy>
                <View class="rounded-full bg-background px-2 py-0.5">
                  <Copy size={10} muted>{conv.kind === "primary" ? "主对话" : "专题"}</Copy>
                </View>
              </View>
              <Copy size={12} muted>{last?.text ?? "点击开始这个专题"}</Copy>
            </View>
            <Copy size={16} muted>›</Copy>
          </View>;
        })}
      </View>

      <View class="gap-2">
        <SectionTitle title="新建专题"/>
        <View class="flex-row items-center gap-2">
          <View class="min-w-0 flex-1">
            <Input value={newTitle()} onChange={({ value }) => newTitle.set(value)} onSubmit={createTopic}
              placeholder="例如：下周发版准备 / 读书笔记" class="min-h-11 rounded-2xl bg-secondary px-4 text-foreground"/>
          </View>
          <View role="button" focusable disabled={!newTitle().trim()} onPress={createTopic}
            class="h-11 items-center justify-center rounded-2xl bg-primary px-4 disabled:opacity-40">
            <Copy size={13} bold class="text-primary-foreground">创建</Copy>
          </View>
        </View>
        <Copy size={12} muted>专题仅按事情隔离上下文；未来接入外部 IM 联系人或团队群聊时也将自然收纳在这里。</Copy>
      </View>
    </Scroll>
  </View>;
}
