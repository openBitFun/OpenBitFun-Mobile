import { Reminders } from "bifang-native";
import { effect, lifecycle, platform, signal, View } from "nsh";
import { Copy } from "../ui";

interface PendingReminder {
  id: string;
  text: string;
  dueAt: number;
}

export function LocalReminders(p: { onVisible: (visible: boolean) => void }) {
  if (platform.os !== "ios") return null;
  const items = signal<PendingReminder[]>([]);
  const notice = signal("");
  const revision = signal(0);

  effect(() => {
    revision();
    if (lifecycle() !== "active") return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function load() {
      try {
        const pending: PendingReminder[] = JSON.parse(await Reminders.pending());
        if (!active) return;
        items.set(pending);
        notice.set("");
        p.onVisible(pending.length > 0);
        if (pending.length) {
          const wait = Math.min(2147483647, Math.max(1000, pending[0].dueAt - Date.now() + 500));
          timer = setTimeout(load, wait);
        }
      } catch {
        if (active) notice.set("暂时无法读取本机提醒。");
      }
    }
    void load();
    return () => { active = false; clearTimeout(timer); };
  });

  function cancel(id: string) {
    try {
      Reminders.cancel(id);
      revision.set(revision() + 1);
    } catch {
      notice.set("取消失败，请重试。");
    }
  }

  return <View>{items().length || notice() ? <View class="px-5 py-4 gap-2">
    <Copy size={17} bold>接下来的提醒</Copy>
    {notice() ? <Copy size={13} muted>{notice()}</Copy> : null}
    {items().map(item => <View class="min-h-12 flex-row items-center gap-3 border-t border-border">
      <View class="flex-1 py-2 gap-1">
        <Copy size={14}>{item.text}</Copy>
        <Copy size={12} muted>{new Date(item.dueAt).toLocaleString()}</Copy>
      </View>
      <View role="button" focusable accessibilityLabel={"取消提醒：" + item.text}
        onPress={() => cancel(item.id)} class="min-h-11 min-w-11 justify-center items-center">
        <Copy size={13} muted>取消</Copy>
      </View>
    </View>)}
  </View> : null}</View>;
}
