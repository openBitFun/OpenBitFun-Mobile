import { effect, lifecycle, platform, signal, View } from "nsh";
import { Button } from "nsh/base";
import { calendarPermission, upcomingCalendarEvents, type CalendarEvent } from "../runtime/bridge";
import { openChat } from "../navigation";
import { calendarRevision, chatDrafts, hapticSelection } from "../store";
import { ControlIcon, Copy } from "../ui";

export const calendarSource = {
  permission: () => calendarPermission(),
  upcoming: (startMs: number, endMs: number) => upcomingCalendarEvents(startMs, endMs),
};

function eventTime(ev: CalendarEvent) {
  const start = new Date(ev.startAt);
  const now = new Date();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const day = start.toDateString() === now.toDateString() ? "今天"
    : start.toDateString() === tomorrow.toDateString() ? "明天"
      : `${start.getMonth() + 1}月${start.getDate()}日`;
  if (ev.allDay) return `${day} · 全天`;
  const fmt = (d: Date) => [d.getHours(), d.getMinutes()].map(n => String(n).padStart(2, "0")).join(":");
  const end = new Date(ev.endAt);
  return `${day} ${fmt(start)}–${fmt(end)}`;
}

export function CalendarEvents(p: { onVisible: (visible: boolean) => void; onCount?: (count: number) => void; onPrepare?: () => void }) {
  if (platform.os !== "ios") return null;
  const items = signal<CalendarEvent[]>([]);

  effect(() => {
    calendarRevision();
    if (lifecycle() !== "active") return;
    // Strictly passive: never trigger an OS permission prompt on mount or foreground.
    if (calendarSource.permission() !== "authorized") {
      items.set([]);
      p.onVisible(false);
      p.onCount?.(0);
      return;
    }
    const now = Date.now();
    const endOfTomorrow = new Date();
    endOfTomorrow.setDate(endOfTomorrow.getDate() + 2);
    endOfTomorrow.setHours(0, 0, 0, 0);
    const events = calendarSource.upcoming(now, endOfTomorrow.getTime()).slice(0, 4);
    items.set(events);
    p.onVisible(events.length > 0);
    p.onCount?.(events.length);
  });

  function prepareEvent(ev: CalendarEvent) {
    hapticSelection();
    const prompt = `帮我准备日程「${ev.title}」（${eventTime(ev)}）的要点。`;
    const current = chatDrafts().primary ?? "";
    if (current !== prompt && !current.endsWith("\n\n" + prompt)) {
      chatDrafts.set({ ...chatDrafts(), primary: current ? current + "\n\n" + prompt : prompt });
    }
    p.onPrepare?.();
    openChat("primary");
  }

  return <View>{items().length ? <View class="px-4 gap-2">
    <View class="px-1 flex-row items-center gap-2">
      <ControlIcon name="calendar" size={16} tone="link"/>
      <Copy size={16} bold>近期日程</Copy>
    </View>
    <View class="rounded-2xl border border-border bg-card overflow-hidden">
      {items().map((ev, idx) => <Button testID={"calendar-event-" + ev.id}
        onPress={() => prepareEvent(ev)}
        class={`min-h-14 px-4 py-3 flex-row items-center gap-3 active:bg-secondary ${idx > 0 ? "border-t border-border" : ""}`}>
        <View class="min-w-0 flex-1 gap-0.5">
          <Copy size={15} bold lines={1}>{ev.title}</Copy>
          <Copy size={13} class="text-obf-link" lines={1}>{eventTime(ev)}{ev.location ? " · " + ev.location : ""}</Copy>
        </View>
        <ControlIcon name="chevron" size={16} tone="muted"/>
      </Button>)}
    </View>
  </View> : null}</View>;
}
