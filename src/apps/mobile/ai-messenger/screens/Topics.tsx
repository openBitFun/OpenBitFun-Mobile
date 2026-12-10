import { keyboardFrame, Scroll, signal, View } from "nsh";
import { Input } from "nsh/base";
import { activeConversationId, appState, authState, dispatch, hapticSelection, openDirectContact } from "../store";
import { navigation, openChat } from "../navigation";
import { latestMessages } from "../domain/model";
import { BifangAvatar } from "../components/BifangCompanion";
import { Copy, PageHeader, SectionTitle } from "../components/Primitives";

export function TopicsScreen() {
  const newTitle = signal("");
  const contactHandle = signal("");
  const contactBusy = signal(false);
  const contactNotice = signal<string | null>(null);
  const state = () => appState();

  async function addContact() {
    const handle = contactHandle().trim();
    if (!handle || contactBusy()) return;
    contactBusy.set(true);
    contactNotice.set(null);
    try {
      const thread = await openDirectContact(handle);
      hapticSelection();
      contactHandle.set("");
      openChat(thread.threadId);
    } catch (error) {
      contactNotice.set(String(error));
    } finally {
      contactBusy.set(false);
    }
  }

  const threads = () => {
    const all = state().conversations;
    return [...all.filter(c => c.kind === "primary"),
      ...all.filter(c => c.kind === "direct").sort((a, b) => (b.unreadCount > 0 ? 1 : 0) - (a.unreadCount > 0 ? 1 : 0)),
      ...all.filter(c => c.kind === "topic")];
  };

  function createTopic() {
    const title = newTitle().trim();
    if (!title) return;
    const id = "topic-" + Date.now();
    dispatch({ type: "create_topic", id, title, now: Date.now() });
    hapticSelection();
    newTitle.set("");
    openChat(id);
  }

  return <View class="flex-1 bg-background" style={{ paddingBottom: keyboardFrame().height }}>
    <PageHeader title="会话" back={() => navigation.pop()}/>
    <Scroll class="flex-1" keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentClass="gap-4 px-4 py-3 pb-8">
      <View class="rounded-3xl border border-border bg-card overflow-hidden">
        {threads().map((conv, idx) => {
          const msgs = latestMessages(state(), conv.id);
          const last = msgs[msgs.length - 1];
          const active = activeConversationId() === conv.id;
          return <View role="button" focusable testID={"thread-" + conv.id} accessibilityLabel={conv.title} onPress={() => { hapticSelection(); openChat(conv.id); }}
            class={`px-4 py-3.5 flex-row items-center gap-3 active:bg-muted ${idx === state().conversations.length - 1 ? "" : "border-b border-border"} ${active ? "bg-accent" : ""}`}>
            {conv.kind === "direct" ? <View class="h-11 w-11 items-center justify-center rounded-full bg-secondary">
              <Copy bold size={17}>{conv.title.startsWith("小") ? conv.title.slice(1, 2) : conv.title.slice(0, 1)}</Copy>
            </View> : <BifangAvatar size={44} mood="idle"/>}
            <View class="min-w-0 flex-1 gap-0.5">
              <View class="flex-row items-center gap-2">
                <Copy bold size={15} class={active ? "text-accent-foreground" : ""}>{conv.title}</Copy>
                {conv.unreadCount > 0 ? <Copy size={11} bold class="text-obf-link">{conv.unreadCount} 条未读</Copy> : null}
                <View class="rounded-full bg-background px-2 py-0.5">
                  <Copy size={10} muted>{conv.kind === "primary" ? "私人助理" : conv.kind === "direct" ? "站内联系人" : "私密专题"}</Copy>
                </View>
              </View>
              <Copy size={12} muted>{last?.text ?? (conv.kind === "direct" ? "你和" + conv.title + "的消息" : "和毕方聊聊这件事")}</Copy>
            </View>
            <Copy size={16} muted>›</Copy>
          </View>;
        })}
      </View>

      <View class="gap-2">
        <SectionTitle title="和毕方开个专题"/>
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
        <Copy size={12} muted>专题里的内容只有你和毕方可见。</Copy>
      </View>

      <View class="gap-2">
        <SectionTitle title="发起站内真人单聊" subtitle={authState().signedIn ? "输入对方的 OpenBitFun 账号名或邮箱，直接站内私聊" : "登录 OpenBitFun 账号后可添加真实联系人"}/>
        <View class="flex-row items-center gap-2">
          <View class="min-w-0 flex-1">
            <Input testID="im-contact-handle-input" value={contactHandle()} onChange={({ value }) => contactHandle.set(value)} onSubmit={() => void addContact()}
              placeholder="输入联系人账号（如 alice）…" class="min-h-11 rounded-2xl bg-secondary px-4 text-foreground"/>
          </View>
          <View role="button" focusable testID="im-contact-open-button" disabled={!contactHandle().trim() || contactBusy()} onPress={() => void addContact()}
            class="h-11 items-center justify-center rounded-2xl bg-primary px-4 disabled:opacity-40">
            <Copy size={13} bold class="text-primary-foreground">{contactBusy() ? "连接中…" : "发起"}</Copy>
          </View>
        </View>
        {contactNotice() ? <Copy size={12} class="text-obf-warning-ink">{contactNotice()}</Copy> : null}
      </View>
    </Scroll>
  </View>;
}
