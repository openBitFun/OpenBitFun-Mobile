import { computed, keyboardFrame, List, safeArea, View, type ListRef } from "nsh";
import { Button } from "nsh/base";
import { pendingApprovals } from "../domain/attention";
import { latestMessages } from "../domain/model";
import { ApprovalCard } from "./ApprovalCard";
import { RichText } from "./RichText";
import {
  activeConversationId,
  activeTurnFor,
  appState,
  cancelBifangTurn,
  chatDrafts,
  chatReady,
  hapticSelection,
  sendToBifang,
} from "../store";
import { Copy, MessageComposer } from "../ui";

const QUICK_PROMPTS = [
  "看看电脑最近工作",
  "帮我梳理今天的重点",
  "30 分钟后提醒我复核",
] as const;

export function PhoneAssistantTab(p: {
  clock: number;
  onOpenModelSetup: () => void;
}) {
  let listRef: ListRef | undefined;
  const state = () => appState();
  const conversation = () =>
    state().conversations.find(c => c.id === activeConversationId()) ?? state().conversations[0];
  const threadId = computed(() => conversation().id);
  const messages = computed(() => latestMessages(state(), threadId()));
  const approvals = computed(() => pendingApprovals(state(), Math.max(Date.now(), p.clock)));
  const draft = () => chatDrafts()[threadId()] ?? "";
  const streaming = () => activeTurnFor(threadId()) !== null;
  const ready = () => chatReady(threadId());
  const kbH = () => keyboardFrame().height;

  function setDraft(val: string) {
    chatDrafts.set({ ...chatDrafts(), [threadId()]: val });
  }

  function submit(overrideText?: string) {
    const text = (overrideText ?? draft()).trim();
    if (!text) return;
    if (!ready()) {
      p.onOpenModelSetup();
      return;
    }
    hapticSelection();
    if (!overrideText) setDraft("");
    void sendToBifang(threadId(), text);
    requestAnimationFrame(() => listRef?.scrollToEnd({ animated: true }));
  }

  return <View testID="phone-assistant-tab" class="flex-1 bg-background">
    {/* Compact conversation switcher */}
    <View class="px-4 py-2 border-b border-border/40 flex-row items-center gap-2">
      <View class="flex-row items-center gap-1.5 flex-1 min-w-0">
        {state().conversations.slice(0, 3).map(conv => {
          const active = () => activeConversationId() === conv.id;
          return <Button
            onPress={() => { hapticSelection(); activeConversationId.set(conv.id); }}
            class={`rounded-full px-3 py-1 border active:opacity-75 ${
              active() ? "bg-card border-primary" : "bg-secondary/60 border-transparent"
            }`}>
            <Copy size={11} bold={active()} muted={!active()} lines={1}>
              {conv.kind === "primary" ? "毕方" : conv.title}
            </Copy>
          </Button>;
        })}
      </View>
      <View class={`rounded-full px-2 py-0.5 ${ready() ? "bg-obf-success/15" : "bg-obf-warning"}`}>
        <Copy size={10} bold class={ready() ? "text-obf-success" : "text-obf-warning-ink"}>
          {ready() ? "在线" : "未接模型"}
        </Copy>
      </View>
    </View>

    {approvals().length > 0 ? (
      <View class="px-4 pt-2 gap-2">
        {approvals().slice(0, 2).map(a => (
          <ApprovalCard request={a.liveApproval} clock={p.clock}/>
        ))}
      </View>
    ) : null}

    <List
      ref={node => { listRef = node; }}
      class="flex-1 bg-secondary/30"
      contentClass="px-4 py-3 gap-2.5"
      each={messages()}
      keyExtractor={m => m.id}
      estimatedItemSize={72}
      initialScrollAtEnd
      maintainVisibleContentPosition={{ autoscrollToBottomThreshold: 60 }}
      header={() => messages().length === 0 ? (
        <View class="py-10 px-4 items-center gap-4">
          <View class="items-center gap-1.5">
            <Copy size={16} bold>你好，我是毕方</Copy>
            <Copy size={12} muted class="text-center">
              在小屋里我替你盯工作台，出门后跟着你溜达。有事随时在手机里找我～
            </Copy>
          </View>
          <View class="flex-row flex-wrap justify-center gap-2">
            {QUICK_PROMPTS.map(q => (
              <Button
                onPress={() => submit(q)}
                class="rounded-full bg-card border border-border/70 px-3.5 py-2 active:opacity-75">
                <Copy size={12}>{q}</Copy>
              </Button>
            ))}
          </View>
          {!ready() ? (
            <Button
              onPress={p.onOpenModelSetup}
              class="rounded-full bg-primary px-4 py-2 active:opacity-80">
              <Copy size={12} bold class="text-primary-foreground">连接 AI 模型</Copy>
            </Button>
          ) : null}
        </View>
      ) : null}>
      {item => {
        const m = item();
        const mine = m.authorId === "user";
        return <View class={`flex-row ${mine ? "justify-end" : "justify-start"}`}>
          <View
            class={`rounded-2xl px-3.5 py-2.5 max-w-[82%] ${
              mine ? "bg-primary" : "bg-card border border-border/60"
            }`}>
            {mine ? (
              <Copy size={14} class="text-primary-foreground">{m.text}</Copy>
            ) : (
              <RichText text={m.text || (m.error ? `出错了：${m.error}` : "正在思考…")}/>
            )}
          </View>
        </View>;
      }}
    </List>

    <View
      class="px-3 pt-2 border-t border-border/40 bg-background"
      style={{ paddingBottom: kbH() > 0 ? kbH() + 6 : Math.max(8, safeArea().bottom + 2) }}>
      <MessageComposer
        value={draft()}
        onChange={setDraft}
        recipient="毕方"
        sending={streaming()}
        onSend={() => submit()}
        onStop={streaming() ? () => cancelBifangTurn(threadId()) : undefined}
      />
    </View>
  </View>;
}
