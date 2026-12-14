import { signal, View } from "nsh";
import { Button } from "nsh/base";
import { appState, authState, chatDrafts, deviceListStatus } from "../store";
import { openChat } from "../navigation";
import { listComputerSessions } from "../runtime/bridge";
import type { RemoteSession } from "../domain/types";
import { Copy } from "../ui";

export const sessionSource = { list: listComputerSessions };

export function DeviceSessions(p: { deviceId: string; allowQuote?: boolean }) {
  const selection = signal<{ account: string; device: string; rows?: RemoteSession[]; failed?: boolean } | null>(null);
  const available = () => {
    const auth = authState();
    const device = appState().devices.find(d => d.id === p.deviceId);
    return auth.signedIn && !auth.requiresDeviceAuthorization && auth.userId && device?.online &&
      !device.presenceUnknown && device.awarenessEnabled !== false && device.compatible !== false &&
      deviceListStatus() === "ready" ? device : null;
  };
  const selected = () => available() && selection()?.account === authState().userId &&
    selection()?.device === p.deviceId ? selection() : null;
  let request = 0;
  async function showSessions() {
    const account = authState().userId;
    const device = p.deviceId;
    const current = ++request;
    if (!account || !available() || selected() && !selected()?.failed) {
      selection.set(null);
      return;
    }
    selection.set({ account, device });
    try {
      const rows = await sessionSource.list(device);
      if (current === request && selected()) {
        selection.set({ account, device, rows: rows.filter(row => row.deviceId === device && row.title.trim()).map(row => ({
          ...row, workspaceName: row.workspaceName.split(/[\\/]/).filter(Boolean).at(-1) ?? "",
        })) });
      }
    } catch {
      if (current === request && selected()) selection.set({ account, device, failed: true });
    }
  }

  function quote(row: RemoteSession) {
    const device = available();
    if (!device || !p.allowQuote || !selected()?.rows?.includes(row)) return;
    const workspace = row.workspaceName;
    const source = workspace ? device.name + " · " + workspace : device.name;
    const reference = "关于「" + source + "」的会话「" + row.title + "」，请帮我梳理下一步。";
    const original = chatDrafts().primary ?? "";
    if (original !== reference && !original.includes("\n\n" + reference)) {
      chatDrafts.set({ ...chatDrafts(), primary: original ? original + "\n\n" + reference : reference });
    }
    openChat("primary");
  }

  function sessionRow(row: RemoteSession) {
    const workspace = row.workspaceName;
    return <View class="flex-row items-center gap-3 py-3.5 border-t border-border">
      <View class="flex-1 min-w-0 gap-1">
        <Copy size={15} bold>{row.title}</Copy>
        {workspace ? <Copy size={13} muted>{workspace}</Copy> : null}
      </View>
      {p.allowQuote ? <Button testID={"session-draft-" + row.id}
        accessibilityLabel={"引用到主对话 " + row.title} onPress={() => quote(row)}
        class="min-h-11 min-w-11 items-center justify-center active:opacity-60">
        <Copy size={14} bold class="text-obf-link">引用</Copy>
      </Button> : null}
    </View>;
  }

  return <View class={p.allowQuote ? "px-5" : ""}>
    {!available() ? <View class="pb-3"><Copy size={13} muted>{appState().devices.find(d => d.id === p.deviceId)?.compatible === false
      ? "请更新电脑端后查看会话。" : "电脑状态确认后可查看会话。"}</Copy></View> : <View>
      <Button expanded={!!selected() && !selected()?.failed} onPress={() => void showSessions()}
        class="min-h-11 justify-center active:opacity-60">
        <Copy size={14} bold>{selected()?.failed ? "重试读取会话" : selected() ? "收起会话" : "查看会话"}</Copy>
      </Button>
      {selected() ? <View class="pb-3">
        {selected()?.failed ? <Copy size={14} class="text-obf-warning-ink">未能读取会话，请确认电脑已连接后重试。</Copy>
          : !selected()?.rows ? <Copy size={14} muted>正在读取会话标题…</Copy>
          : !selected()?.rows?.length ? <Copy size={14} muted>电脑上暂无会话</Copy>
          : <View>
            {p.allowQuote ? <View class="pb-3"><Copy size={13} muted>将电脑名、工作区和标题引用到主对话草稿。</Copy></View> : null}
            {selected()?.rows?.map(sessionRow)}
          </View>}
      </View> : null}
    </View>}
  </View>;
}
