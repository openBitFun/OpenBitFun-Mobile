import { fontScale, Keyboard, keyboardFrame, safeArea, Scroll, signal, View } from "nsh";
import { Button, Input } from "nsh/base";
import { activeConversationId, activeTab, activeTurnFor, chatDrafts, appState, authState, deleteTopic, dispatch, hapticSelection, miniAppCatalog, openDirectContact, renameTopic } from "../store";
import { navigation, openChat } from "../navigation";
import type { Conversation } from "../domain/types";
import { ControlIcon, Copy } from "../ui";

export function TopicsScreen(p: { close: () => void; revision: () => number }) {
  const creating = signal<"topic" | "direct" | null>(null);
  const newTitle = signal("");
  const managingTopicId = signal<string | null>(null);
  const confirmingDeleteId = signal<string | null>(null);
  const renameDraft = signal("");
  const contactHandle = signal("");
  let lookup = 0;
  const contactBusy = signal(false);
  const contactNotice = signal<string | null>(null);
  const state = () => appState();

  function select(id: string) {
    Keyboard.dismiss();
    p.close();
    openChat(id);
  }

  async function addContact() {
    const handle = contactHandle().trim();
    if (!handle || contactBusy()) return;
    const revision = p.revision();
    const request = ++lookup;
    const current = () => request === lookup && revision === p.revision() && creating() === "direct";
    contactBusy.set(true);
    contactNotice.set(null);
    try {
      const thread = await openDirectContact(handle);
      if (!current()) return;
      hapticSelection();
      contactHandle.set("");
      select(thread.threadId);
    } catch {
      if (current()) contactNotice.set("未能打开私聊，请核对账号或稍后重试。");
    } finally {
      if (request === lookup) contactBusy.set(false);
    }
  }

  function createTopic() {
    const title = newTitle().trim();
    if (!title) return;
    const id = "topic-" + Date.now();
    dispatch({ type: "create_topic", id, title, now: Date.now() });
    hapticSelection();
    newTitle.set("");
    select(id);
  }

  function startManageTopic(conv: Conversation) {
    hapticSelection();
    Keyboard.dismiss();
    confirmingDeleteId.set(null);
    if (managingTopicId() === conv.id) {
      managingTopicId.set(null);
      renameDraft.set("");
      return;
    }
    managingTopicId.set(conv.id);
    renameDraft.set(conv.title);
  }

  function saveTopicRename(conv: Conversation) {
    const trimmed = renameDraft().trim();
    if (!trimmed) return;
    renameTopic(conv.id, trimmed);
    hapticSelection();
    confirmingDeleteId.set(null);
    managingTopicId.set(null);
    renameDraft.set("");
  }

  function confirmDeleteTopic(conv: Conversation) {
    Keyboard.dismiss();
    deleteTopic(conv.id);
    hapticSelection();
    confirmingDeleteId.set(null);
    managingTopicId.set(null);
    renameDraft.set("");
  }

  function threadRow(conv: Conversation) {
    const active = activeTab() === "对话" && activeConversationId() === conv.id;
    const direct = conv.kind === "direct";
    const isTopic = conv.kind === "topic";
    const managing = () => isTopic && managingTopicId() === conv.id;
    const runningHere = () => !direct && !!activeTurnFor(conv.id);
    const hasDraft = () => !!chatDrafts()[conv.id]?.trim();
    const lastId = conv.messageIds.at(-1);
    const preview = direct && lastId ? state().messages.find(m => m.id === lastId && m.conversationId === conv.id)?.text : undefined;
    const label = conv.kind === "primary" ? "主对话" : conv.title;
    return <View class="gap-1.5">
      <View class="flex-row items-center gap-1">
        <Button testID={"thread-" + conv.id} selected={active}
          accessibilityLabel={label + (conv.unreadCount ? "，" + conv.unreadCount + " 条未读" : "") + (hasDraft() ? "，有草稿" : "")}
          onPress={() => { hapticSelection(); select(conv.id); }}
          class={`min-w-0 flex-1 min-h-12 px-3 py-2 flex-row items-center gap-3 rounded-2xl active:opacity-60 ${active ? "bg-card border border-border" : ""}`}>
          <View class="w-6 items-center justify-center">
            {direct ? <View class="rounded-full bg-card border border-border items-center justify-center" style={{ width: Math.max(28, 21 * fontScale()), height: Math.max(28, 21 * fontScale()) }}>
              <Copy bold size={13}>{Array.from(label)[0]}</Copy>
            </View> : <ControlIcon name={conv.kind === "primary" ? "chat" : "topic"} size={19} tone={active ? "link" : "default"}/>}
          </View>
          <View class="min-w-0 flex-1 gap-0.5">
            <View class="flex-row items-center gap-2">
              <View class="min-w-0 flex-1"><Copy lines={1} size={15} bold={active || !!conv.unreadCount}>{label}</Copy></View>
              {runningHere() ? <View class="h-2 w-2 rounded-full bg-obf-brand-dot"/> : null}
              {conv.unreadCount ? <View class="px-1.5 rounded-full bg-primary items-center justify-center" style={{ minWidth: Math.max(20, 18 * fontScale()), minHeight: Math.max(20, 18 * fontScale()) }}>
                <Copy size={11} bold class="text-primary-foreground">{conv.unreadCount > 99 ? "99+" : conv.unreadCount}</Copy>
              </View> : null}
            </View>
            {hasDraft() || preview ? <View class="flex-row items-center gap-2">
              {hasDraft() ? <Copy size={12} bold class="text-obf-link">草稿</Copy> : null}
              {preview ? <View class="min-w-0 flex-1"><Copy lines={1} muted size={12}>{preview}</Copy></View> : null}
            </View> : null}
          </View>
        </Button>
        {isTopic ? <Button testID={"topic-manage-" + conv.id} accessibilityLabel={"管理专题：" + label}
          expanded={managing()}
          onPress={() => startManageTopic(conv)}
          class={`h-11 w-10 items-center justify-center rounded-xl active:bg-card ${managing() ? "bg-card border border-border" : ""}`}>
          <ControlIcon name={managing() ? "close" : "edit"} size={15} tone={managing() ? "default" : "muted"}/>
        </Button> : null}
      </View>
      {managing() ? <View class="mx-2 mb-1.5 rounded-2xl border border-border bg-card p-3 gap-2.5">
        <View class="flex-row items-center gap-2">
          <Input testID={"topic-rename-input-" + conv.id} accessibilityLabel="专题重命名" value={renameDraft()}
            onChange={({ value }) => renameDraft.set(value)}
            onSubmit={() => saveTopicRename(conv)}
            placeholder="输入新的专题名称"
            class="min-w-0 flex-1 h-10 rounded-xl bg-background px-3 text-foreground"/>
          <Button testID={"topic-rename-save-" + conv.id}
            disabled={!renameDraft().trim() || renameDraft().trim() === conv.title}
            onPress={() => saveTopicRename(conv)}
            class="h-10 px-3 rounded-xl bg-primary justify-center disabled:opacity-40 active:opacity-80">
            <Copy size={13} bold class="text-primary-foreground">重命名</Copy>
          </Button>
        </View>
        {confirmingDeleteId() === conv.id ? <View class="gap-2 pt-0.5">
          <Copy size={12} muted>将清除此专题在本机的对话与草稿，不会删除你的全局记忆。</Copy>
          <View class="flex-row gap-2">
            <Button onPress={() => confirmingDeleteId.set(null)}
              class="flex-1 min-h-10 rounded-xl bg-secondary items-center justify-center active:opacity-70">
              <Copy size={13} bold>取消</Copy>
            </Button>
            <Button testID={"topic-delete-confirm-" + conv.id} onPress={() => confirmDeleteTopic(conv)}
              class="flex-1 min-h-10 rounded-xl bg-destructive items-center justify-center active:opacity-80">
              <Copy size={13} bold class="text-destructive-foreground">确认删除</Copy>
            </Button>
          </View>
        </View> : <Button testID={"topic-delete-" + conv.id} onPress={() => { hapticSelection(); confirmingDeleteId.set(conv.id); }}
          class="min-h-10 rounded-xl bg-secondary px-3 flex-row items-center justify-center gap-1.5 active:opacity-70">
          <ControlIcon name="trash" size={14} tone="danger"/>
          <Copy size={13} bold class="text-destructive">删除此专题</Copy>
        </Button>}
      </View> : null}
    </View>;
  }

  function conversationGroup(kind: "topic" | "direct") {
    const direct = kind === "direct";
    const items = state().conversations.filter(c => c.kind === kind);
    if (direct) items.sort((a, b) => Number(b.unreadCount > 0) - Number(a.unreadCount > 0));
    const adding = creating() === kind;
    const action = direct ? "发起私聊" : "新建专题";
    return <View class="mt-4">
      <Copy size={13} muted bold class="px-3">{direct ? "私聊" : "专题"}</Copy>
      {items.map(threadRow)}
      <Button accessibilityLabel={action} expanded={adding} onPress={() => {
        Keyboard.dismiss();
        contactNotice.set(null);
        lookup++;
        contactBusy.set(false);
        creating.set(adding ? null : kind);
      }} class="min-h-11 px-3 flex-row gap-3 items-center active:opacity-60">
        <View class="w-6 items-center"><ControlIcon name={adding ? "close" : "plus"} size={18}/></View>
        <Copy size={15}>{action}</Copy>
      </Button>
      {adding ? <View class="px-3 pb-2 gap-2">
        {direct && !authState().signedIn ? <Button
          onPress={() => { p.close(); navigation.push({ name: "settings_account" }); }}
          class="min-h-11 justify-center"><Copy class="text-obf-link">登录后添加联系人 ›</Copy></Button>
        : <View class="flex-row items-center gap-2">
          <Input testID={direct ? "im-contact-handle-input" : "topic-title"}
            value={direct ? contactHandle() : newTitle()}
            onChange={({ value }) => {
              if (!direct) return newTitle.set(value);
              if (value === contactHandle()) return;
              lookup++;
              contactNotice.set(null);
              contactBusy.set(false);
              contactHandle.set(value);
            }}
            onSubmit={() => direct ? void addContact() : createTopic()}
            placeholder={direct ? "账号或邮箱" : "专题名称"} class="min-w-0 flex-1 h-11 rounded-xl bg-background px-3 text-foreground"/>
          <Button testID={direct ? "im-contact-open-button" : "topic-create"}
            disabled={direct ? !contactHandle().trim() || contactBusy() : !newTitle().trim()}
            onPress={() => direct ? void addContact() : createTopic()}
            class="h-11 justify-center px-3 rounded-xl bg-primary disabled:opacity-40">
            <Copy size={14} bold class="text-primary-foreground">{direct ? contactBusy() ? "查找中" : contactNotice() ? "重试" : "发起" : "创建"}</Copy>
          </Button>
        </View>}
        {direct && contactNotice() ? <Copy size={14} class="text-obf-warning-ink">{contactNotice()}</Copy> : null}
      </View> : null}
    </View>;
  }

  return <View class="flex-1 bg-muted" style={{
    paddingTop: safeArea().top, paddingBottom: Math.max(keyboardFrame().height, safeArea().bottom),
  }}>
    <View class="min-h-14 px-5 flex-row items-center justify-between">
      <Copy size={25} bold>毕方</Copy>
      <Button accessibilityLabel="关闭会话列表" onPress={p.close} class="w-11 h-11 items-center justify-center active:opacity-60">
        <ControlIcon name="close" size={18}/>
      </Button>
    </View>
    <Scroll class="flex-1" keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentClass="px-3 pt-2 pb-4 gap-0.5">
      {state().conversations.filter(c => c.kind === "primary").map(threadRow)}
      <Button selected={activeTab() === "此刻"} onPress={() => { hapticSelection(); p.close(); activeTab.set("此刻"); }}
        class={`min-h-12 px-3 flex-row gap-3 items-center rounded-2xl active:opacity-60 ${activeTab() === "此刻" ? "bg-card border border-border" : ""}`}>
        <View class="w-6 items-center"><ControlIcon name="now" size={19} tone={activeTab() === "此刻" ? "link" : "default"}/></View>
        <Copy size={15} bold={activeTab() === "此刻"}>此刻</Copy>
      </Button>
      <Button testID="drawer-miniapps" onPress={() => { Keyboard.dismiss(); hapticSelection(); p.close(); navigation.push({ name: "miniapp_list" }); }}
        class="min-h-12 px-3 flex-row gap-3 items-center rounded-2xl active:opacity-60">
        <View class="w-6 items-center"><ControlIcon name="apps" size={19} tone="default"/></View>
        <View class="min-w-0 flex-1"><Copy size={15}>小应用</Copy></View>
        {miniAppCatalog().length ? <Copy size={12} muted>{miniAppCatalog().length}</Copy> : null}
      </Button>
      <View class="mx-3 mt-4 border-t border-border"/>
      {conversationGroup("direct")}
      {conversationGroup("topic")}
    </Scroll>
    <View class="border-t border-border px-3 py-1.5">
      <Button onPress={() => { Keyboard.dismiss(); p.close(); activeTab.set("我的"); }}
        class="min-h-12 px-3 flex-row items-center gap-3 rounded-2xl active:bg-card">
        <View class="w-6 items-center"><ControlIcon name="person" size={19} tone="muted"/></View>
        <Copy size={15}>我的设置</Copy>
      </Button>
    </View>
  </View>;
}
