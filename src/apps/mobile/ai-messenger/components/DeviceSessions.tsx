import { signal, View } from "nsh";
import { authState } from "../store";
import { listComputerSessions } from "../runtime/bridge";
import type { RemoteSession } from "../domain/types";
import { Copy } from "./Primitives";

export function DeviceSessions(p: { deviceId: string }) {
  const selection = signal<{ account: string; device: string; rows?: RemoteSession[]; error?: string } | null>(null);
  let request = 0;
  async function showSessions() {
    const account = authState().userId;
    const device = p.deviceId;
    const current = ++request;
    if (!account || selection()?.device === device && !selection()?.error) {
      selection.set(null);
      return;
    }
    selection.set({ account, device });
    try {
      const rows = await listComputerSessions(device);
      if (current === request && authState().userId === account) selection.set({ account, device, rows });
    } catch (error) {
      if (current === request && authState().userId === account) selection.set({ account, device, error: String(error) });
    }
  }
  const selected = () => selection()?.account === authState().userId && selection()?.device === p.deviceId ? selection() : null;
  return <View>
              <View role="button" focusable onPress={() => void showSessions()}
                class="min-h-11 justify-center px-4 active:bg-secondary"><Copy size={13} bold>
                {selected()?.error ? "重试读取会话" : selected() ? "收起会话" : "查看会话"}
              </Copy></View>
              {selected() ? <View class="px-4 pb-3 gap-2">
                {selected()?.error ? <Copy size={13} muted>{selected()?.error}</Copy> :
                 !selected()?.rows ? <Copy size={13} muted>正在读取会话标题…</Copy> :
                 !selected()?.rows?.length ? <Copy size={13} muted>电脑上暂无会话</Copy> :
                 selected()?.rows?.map(sess => <View class="gap-0.5">
                   <Copy size={14}>{sess.title}</Copy><Copy size={12} muted>{sess.workspaceName}</Copy>
                 </View>)}
              </View> : null}
  </View>;
}
