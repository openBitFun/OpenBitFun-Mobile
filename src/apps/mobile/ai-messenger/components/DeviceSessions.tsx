import { Keyboard, signal, View } from "nsh";
import { Button, Input } from "nsh/base";
import { accessState, appState, authState, chatDrafts, deviceListStatus } from "../store";
import { openChat } from "../navigation";
import { listComputerSessions } from "../runtime/bridge";
import { workReferences, type WorkReference } from "../domain/work-reference";
import { Copy } from "../ui";

export const sessionSource = { list: listComputerSessions };

export function DeviceSessions(p: { deviceId: string; onQuote?: () => void }) {
  const expanded = signal(false);
  const query = signal("");
  const visibleCount = signal(3);
  const composing = signal(false);
  const result = signal<{ device: string; account: string; access: ReturnType<typeof accessState>; rows?: WorkReference[]; failed?: boolean } | null>(null);
  const available = () => {
    const auth = authState();
    const device = appState().devices.find(d => d.id === p.deviceId);
    return !accessState(p.deviceId)?.saving && auth.signedIn && !auth.requiresDeviceAuthorization && auth.userId && device?.online &&
      !device.presenceUnknown && device.awarenessEnabled !== false && device.compatible !== false &&
      deviceListStatus() === "ready" ? device : null;
  };
  const current = () => available() && result()?.account === authState().userId &&
    result()?.device === p.deviceId && result()?.access === accessState(p.deviceId) ? result() : null;
  const busy = () => !!current() && !current()?.rows && !current()?.failed;
  const enabled = () => !!query().trim() && !busy() && !composing() && !!available();

  async function search(browse = false) {
    const account = authState().userId;
    const device = p.deviceId;
    const keyword = query();
    if (!account || !available() || composing() || busy() || (!browse && !enabled())) return;
    visibleCount.set(3);
    Keyboard.dismiss();
    const request = { account, device, access: accessState(device) };
    result.set(request);
    try {
      const rows = await sessionSource.list(device);
      if (current() === request) result.set({ ...request, rows: workReferences(rows, device, keyword, browse) });
    } catch {
      if (current() === request) result.set({ ...request, failed: true });
    }
  }

  function quote(row: WorkReference) {
    const device = available();
    if (!device || !current()?.rows?.includes(row)) return;
    const source = row.workspaceName ? device.name + " · " + row.workspaceName : device.name;
    const reference = "关于「" + source + "」的会话「" + row.title + "」，请帮我梳理下一步。";
    const original = chatDrafts().primary ?? "";
    if (!original.split("\n\n").includes(reference)) {
      chatDrafts.set({ ...chatDrafts(), primary: original ? original + "\n\n" + reference : reference });
    }
    Keyboard.dismiss();
    p.onQuote?.();
    openChat("primary");
  }

  return <View class="px-4">
    {available() ? <Button expanded={expanded()} onPress={() => {
      Keyboard.dismiss();
      result.set(null);
      query.set("");
      composing.set(false);
      expanded.set(!expanded());
    }} class="min-h-11 justify-center active:opacity-60">
      <Copy size={14} class="text-obf-link">{expanded() ? "收起查找" : "查找电脑上的工作"}</Copy>
    </Button> : null}
    {expanded() && available() ? <View class="pb-4 gap-3">
      <View class="flex-row items-center gap-2">
        <Input testID={"work-query-" + p.deviceId} value={query()} placeholder="标题或工作区关键词"
          onChange={({ value }) => { query.set(value); result.set(null); }}
          onCompositionChange={({ composing: active }) => composing.set(active)}
          onSubmit={() => void search()} class="flex-1 min-w-0 min-h-11 rounded-xl bg-secondary px-3 text-foreground"/>
        <Button disabled={busy() || composing()} onPress={() => void search(!query().trim())}
          class="min-h-11 min-w-11 justify-center items-center active:opacity-60 disabled:opacity-40">
          <Copy size={15} bold class="text-obf-link">{current()?.failed ? "重试" : query().trim() ? "查找" : "浏览"}</Copy>
        </Button>
      </View>
      {!current() ? <Copy size={13} muted>可按关键词查找，也可浏览这台电脑的会话标题。</Copy>
        : current()?.failed ? <Copy size={14} class="text-obf-warning-ink">未能读取标题，请确认电脑已连接后重试。</Copy>
        : busy() ? <Copy size={14} muted>正在查找…</Copy>
        : !current()?.rows?.length ? <Copy size={14} muted>没有找到相关工作，换个关键词试试。</Copy>
        : <View>
          <Copy size={13} muted>{"引用到主对话草稿，由你确认发送。"}</Copy>
          {current()?.rows?.slice(0, visibleCount()).map(row => <View class="flex-row items-center gap-3 pt-3">
            <View class="flex-1 min-w-0 gap-1">
              <Copy size={15} bold>{row.title}</Copy>
              {row.workspaceName ? <Copy size={13} muted>{row.workspaceName}</Copy> : null}
            </View>
            <Button testID={"session-draft-" + row.id} accessibilityLabel={"引用到主对话 " + row.title}
              onPress={() => quote(row)} class="min-h-11 min-w-11 items-center justify-center active:opacity-60">
              <Copy size={14} bold class="text-obf-link">引用</Copy>
            </Button>
          </View>)}
          {(current()?.rows?.length ?? 0) > visibleCount() ? <Button class="min-h-11 justify-center" onPress={() => visibleCount.set(visibleCount() + 6)}>
            <Copy size={14} class="text-obf-link">查看更多</Copy>
          </Button> : null}
        </View>}
    </View> : null}
  </View>;
}
