import { Reminders } from "bifang-native";
import { effect, lifecycle, platform, signal, View } from "nsh";
import { reminderRevision } from "../store";
import { Copy } from "../ui";

export const reminderSource = {
  pending: () => Reminders.pending(),
  cancel: (id: string) => Reminders.cancel(id),
};

interface PendingReminder {
  id: string;
  text: string;
  dueAt: number;
}

function reminderTime(dueAt: number) {
  const due = new Date(dueAt);
  const now = new Date();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const day = due.toDateString() === now.toDateString() ? "今天" :
    due.toDateString() === tomorrow.toDateString() ? "明天" :
      (due.getFullYear() === now.getFullYear() ? "" : due.getFullYear() + "年") +
        (due.getMonth() + 1) + "月" + due.getDate() + "日";
  return day + " " + [due.getHours(), due.getMinutes()].map(n => String(n).padStart(2, "0")).join(":");
}

export function LocalReminders(p: { onVisible: (visible: boolean) => void }) {
  if (platform.os !== "ios") return null;
  const items = signal<PendingReminder[]>([]);
  const notice = signal("");
  const readFailed = signal(false);

  effect(() => {
    reminderRevision();
    if (lifecycle() !== "active") return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function load() {
      p.onVisible(true);
      try {
        const pending: PendingReminder[] = JSON.parse(await reminderSource.pending());
        if (!active) return;
        readFailed.set(false);
        items.set(pending);
        notice.set("");
        p.onVisible(pending.length > 0);
        if (pending.length) {
          const wait = Math.min(2147483647, Math.max(1000, pending[0].dueAt - Date.now() + 500));
          timer = setTimeout(load, wait);
        }
      } catch {
        if (!active) return;
        items.set([]);
        readFailed.set(true);
        notice.set("暂时无法读取本机提醒。");
      }
    }
    void load();
    return () => { active = false; clearTimeout(timer); };
  });

  function cancel(id: string) {
    try {
      reminderSource.cancel(id);
      reminderRevision.set(reminderRevision() + 1);
    } catch {
      notice.set("取消失败，请重试。");
    }
  }

  return <View>{items().length || notice() ? <View class="px-5 py-4 gap-2">
    <Copy size={17} bold>接下来的提醒</Copy>
    {notice() ? <Copy size={13} muted>{notice()}</Copy> : null}
    {readFailed() ? <View role="button" focusable testID="retry-reminders"
      onPress={() => reminderRevision.set(reminderRevision() + 1)} class="min-h-11 justify-center">
      <Copy size={14} class="text-obf-link">重新读取</Copy>
    </View> : null}
    {items().map(item => <View class="min-h-12 flex-row items-center gap-3">
      <View class="flex-1 py-2 gap-1">
        <Copy size={16}>{item.text}</Copy>
        <Copy size={13} muted>{reminderTime(item.dueAt)}</Copy>
      </View>
      <View role="button" focusable testID={"cancel-reminder-" + item.id} accessibilityLabel={"取消提醒：" + item.text}
        onPress={() => cancel(item.id)} class="min-h-11 min-w-11 justify-center items-center">
        <Copy size={14} muted>取消</Copy>
      </View>
    </View>)}
  </View> : null}</View>;
}
