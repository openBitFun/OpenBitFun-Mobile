import { computed, effect, Keyboard, keyboardFrame, safeArea, Scroll, signal, View } from "nsh";
import { Button, Input } from "nsh/base";
import { WeeklyBars } from "../ui/WeeklyBars";
import { defaultSections, waterWeek, changeWater, localDay, waterGoal, waterPage, waterState, type WaterState } from "../domain/water";
import { Copy } from "../ui/Copy";

export function NativeWaterTracker(p: {
  title: string;
  source: string;
  stateJson: string;
  onSave?: (json: string) => Promise<void>;
  onReady?: () => void;
}) {
  const page = computed(() => waterPage(p.source));
  const data = computed(() => waterState(p.stateJson));
  const day = signal(localDay(new Date()));
  const saving = signal(false);
  const editing = signal(false);
  const draft = signal("");
  const error = signal("");
  const total = () => data()?.days[day()] ?? 0;
  const goal = () => page() && data() ? waterGoal(page()!, data()!) : 2000;
  const progress = () => Math.min(1, total() / goal());
  const trend = computed(() => waterWeek(data()?.days ?? {}, day()));
  const weekTotal = () => trend().reduce((sum, row) => sum + row.value, 0);
  const busy = () => saving() || !p.onSave;
  let reported = false;

  effect(() => {
    if (!p.onSave) return;
    const timer = setInterval(() => day.set(localDay(new Date())), 15000);
    return () => clearInterval(timer);
  });

  async function persist(action: number | "undo" | "goal") {
    const state = data();
    const spec = page();
    if (!state || !spec || busy() || !p.onSave) return;
    const today = localDay(new Date());
    day.set(today);
    let next: WaterState;
    saving.set(true);
    error.set("");
    try {
      if (action === "goal") {
        const value = Number(draft());
        if (!/^\d+$/.test(draft()) || value < 250 || value > 10000) {
          error.set("请输入 250 到 10000 之间的整数");
          return;
        }
        next = { ...state, goal: { base: spec.goalMl, value } };
      } else {
        next = changeWater(state, today, action);
        if (next === state) return;
      }
      await p.onSave(JSON.stringify(next));
      if (action === "goal") {
        Keyboard.dismiss();
        editing.set(false);
      }
    } catch {
      error.set("未能保存，请核对当前记录后重试");
    } finally {
      saving.set(false);
    }
  }

  return <View class="flex-1 bg-background" style={{
    paddingTop: safeArea().top + 56, paddingBottom: Math.max(keyboardFrame().height, safeArea().bottom),
  }}>
    {page() && data() ? <Scroll testID="native-water-tracker" class="flex-1" keyboardShouldPersistTaps="handled"
      contentClass="px-5 pt-3 pb-8 gap-6">
      <View class="gap-1">
        <Copy size={13} muted>{day().replaceAll("-", " / ")}</Copy>
        <Copy size={27} bold lines={2}>{p.title}</Copy>
      </View>
      <View class="rounded-3xl bg-accent px-5 py-5 flex-row items-center gap-3">
        <View class="flex-1 min-w-0 gap-1">
          <Copy size={14} class="text-accent-foreground">今日已喝（毫升）</Copy>
          <Copy bold size={total() >= 10000 ? 27 : 40} class="text-accent-foreground">{String(total())}</Copy>
          <Copy size={14} class="text-accent-foreground">{total() >= goal() ? "今日已达标" : "还差 " + (goal() - total()) + " 毫升"}</Copy>
          <Button testID="water-edit" disabled={busy()} accessibilityLabel="修改每日目标"
            class="self-start min-h-11 justify-center active:opacity-60"
            onPress={() => { draft.set(String(goal())); editing.set(!editing()); error.set(""); }}>
            <Copy size={13} bold class="text-accent-foreground">{"目标 " + goal() + " ml  ›"}</Copy>
          </Button>
        </View>
        <View class="w-20 h-40 bg-card overflow-hidden rounded-b-3xl rounded-t-lg border border-border justify-end">
          <View class="bg-obf-brand-dot" style={{ height: (progress() * 100 + "%") as `${number}%` }}/>
          <View class="absolute inset-0 justify-between items-end py-3">
            {[0,1,2,3,4,5,6,7,8].map(i => <View class="bg-accent-foreground" style={{ height: 1, width: i % 2 ? 9 : 18 }}/>)}
          </View>
        </View>
      </View>
      {editing() ? <View class="gap-2">
        <Copy bold size={14}>每日目标（毫升）</Copy>
        <View class="flex-row gap-2">
          <Input testID="water-goal" value={draft()} keyboardType="number-pad"
            onChange={({ value }) => draft.set(value)} onSubmit={() => void persist("goal")}
            class="flex-1 min-h-12 rounded-xl bg-card px-3 text-foreground"/>
          <Button testID="water-save" disabled={busy()} onPress={() => void persist("goal")}
            class="min-h-12 rounded-xl bg-primary justify-center px-4 active:opacity-75">
            <Copy bold size={14} class="text-primary-foreground">保存目标</Copy>
          </Button>
        </View>
      </View> : null}
      {error() ? <Copy size={14} class="text-destructive">{error()}</Copy> : null}
      <View class="gap-3">
        <View class="flex-row items-center justify-between gap-1">
          <Copy bold size={17}>记一杯</Copy>
          {data()?.last?.day === day() ? <Button testID="water-undo" disabled={busy()} onPress={() => void persist("undo")}
            class="min-h-11 justify-center active:opacity-60">
            <Copy size={13} muted>撤销上一杯</Copy>
          </Button> : null}
        </View>
        <View class="flex-row gap-2" onLayout={e => {
          if (!reported && e.bounds.size.width > 0 && e.bounds.size.height > 0) {
            reported = true;
            p.onReady?.();
          }
        }}>
          {(page()?.cupsMl ?? []).map(ml => <Button testID={"water-add-" + ml} disabled={busy()}
            accessibilityLabel={"记录 " + ml + " 毫升"} onPress={() => void persist(ml)}
            class="min-h-20 flex-1 rounded-2xl border border-border bg-card items-center justify-center active:opacity-65">
            <Copy size={ml >= 1000 ? 16 : 20} bold>{"+" + ml}</Copy>
            <Copy size={12} muted>毫升</Copy>
          </Button>)}
        </View>
      </View>
      {(page()?.sections ?? defaultSections).map(section => section === "trend" ?
        <View testID="water-trend" class="gap-3 rounded-2xl bg-card px-4 py-4 border border-border">
          <View class="flex-row items-center justify-between gap-2">
            <Copy bold size={17}>饮水趋势</Copy>
            <Copy size={13} muted>最近 7 天</Copy>
          </View>
          <Copy size={14} muted>{"合计 " + weekTotal() + " 毫升"}</Copy>
          <WeeklyBars rows={trend()} minimumMax={goal()} unit="毫升"/>
        </View> :
        <View testID="water-history" class="gap-2">
          <Copy bold size={17}>最近记录</Copy>
          {Object.keys(data()?.days ?? {}).filter(k => data()!.days[k] > 0).sort().reverse().slice(0,7).map(k =>
            <View class="flex-row min-h-11 items-center justify-between border-b border-border">
              <Copy size={14} muted>{k === day() ? "今天" : k}</Copy>
              <Copy bold size={15}>{data()!.days[k] + " ml"}</Copy>
            </View>)}
          {!Object.values(data()?.days ?? {}).some(v => v > 0) ? <Copy size={14} muted>点上方杯量，记下今天的第一杯。</Copy> : null}
        </View>
      )}
    </Scroll> : <View class="px-5 py-6"><Copy>饮水记录无法读取，已保留原数据。</Copy></View>}
  </View>;
}
