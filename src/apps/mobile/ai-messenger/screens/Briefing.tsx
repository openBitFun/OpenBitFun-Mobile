import { Keyboard, openUrl, Scroll, signal, View } from "nsh";
import { Button, Input } from "nsh/base";
import { calendarDay, clockTime, days, digestLink, digestSummary, nextCheck, sources,
  type BriefingPlan, type DailyDigest, type DigestEntry } from "../domain/briefing";
import { serviceState } from "../domain/plugins";
import { navigation } from "../navigation";
import type { ConnectorSession } from "../runtime/host";
import { Action, ControlIcon, Copy, Feedback, ListGroup, ListRow, Screen } from "../ui";

type SessionProps = { session: ConnectorSession };

function Choices<T extends string>(p: { title: string; options: Record<T, string>; selected: T; choose: (value: T) => void }) {
  const keys = Object.keys(p.options) as T[];
  return <ListGroup title={p.title}>
    {keys.map((key, index) => <Button testID={"briefing-" + key} selected={key === p.selected}
      onPress={() => { Keyboard.dismiss(); p.choose(key); }} class="min-h-[50px] flex-row items-center px-4 gap-2">
      <Copy size={17} class="flex-1">{p.options[key]}</Copy>
      {key === p.selected ? <ControlIcon name="check" tone="link" size={20}/> : null}
      {index === keys.length - 1 ? null : <View class="absolute bottom-0 left-4 right-0 bg-border ios:bg-separator" style={{ height: 0.5 }}/>}
    </Button>)}
  </ListGroup>;
}

export function Briefing(p: SessionProps) {
  const s = p.session;
  const current = () => s.latest()?.briefing;
  const latest = () => s.latest()?.digest;
  const zone = () => current()?.timeZone === "Asia/Shanghai" ? "北京时间" : current()?.timeZone;
  const unavailable = () => (["github", "gmail"] as const).filter(id => {
    const service = serviceState(s.latest(), id);
    return (current()?.source === "both" || current()?.source === id) &&
      (!service.plugin?.checked || !!service.plugin.error);
  });
  const draft = signal<BriefingPlan | null>(null);
  const stale = () => draft() && draft()!.version !== current()?.version;
  const input = signal("");
  const time = () => clockTime(input());
  const route = navigation.routes().at(-1);
  function change(selection: Partial<Pick<BriefingPlan, "days" | "source">>) {
    input.set(time() ?? input());
    draft.set({ ...draft()!, ...selection });
  }
  function save(plan: BriefingPlan) {
    Keyboard.dismiss();
    void s.run(async () => {
      try {
        const { enabled, days, time, source, version } = plan;
        const saved = await s.api<BriefingPlan>("briefing", { enabled, days, time, source, version });
        draft.set(null);
        if (s.latest()) s.latest.set({ ...s.latest()!, briefing: saved });
        if (s.data()) s.data.set({ ...s.data()!, briefing: saved });
      } catch (error) {
        await s.refresh(0);
        throw error;
      }
    });
  }
  function preview() {
    void s.run(async () => {
      const digest = await s.api<DailyDigest>("briefing/preview");
      if (navigation.routes().at(-1) === route) navigation.push({ name: "digest", session: s, digest, preview: true });
    });
  }
  return <Screen title="晨报" keyboard back={() => navigation.pop()}>
    <Scroll class="flex-1" keyboardShouldPersistTaps="handled" contentClass="px-5 pt-4 pb-10 gap-6">
      {s.warning() ? <Feedback tone="warning" message={s.warning()}/> : null}
      {draft() ? <View class="gap-5">
        <ListGroup footer={time() ? "主机时区 · " + zone() : "请填写 24 小时制时间，如 08:30。"}>
          <View class="min-h-[54px] flex-row items-center px-4 gap-2">
            <Copy size={17} class="flex-1">整理时间</Copy>
            <Input testID="briefing-time" accessibilityLabel="整理时间" value={input()}
              onChange={({ value }) => input.set(value)} keyboardType="numbers-and-punctuation"
              onSubmit={() => { input.set(time() ?? input()); Keyboard.dismiss(); }}
              class="w-24 min-h-11 text-right text-[17px] text-obf-link"/>
          </View>
        </ListGroup>
        <Choices title="重复" options={days} selected={draft()!.days} choose={days => change({ days })}/>
        <Choices title="来源" options={sources} selected={draft()!.source} choose={source => change({ source })}/>
        {stale() ? <Copy muted>设置已在别处更新。请取消后重新编辑。</Copy> : null}
        <View class="flex-row gap-3">
          <Action grow variant="quiet" title="取消" disabled={s.busy()} onPress={() => { Keyboard.dismiss(); draft.set(null); }}/>
          <Action grow variant="primary" testID="briefing-save" title="保存" disabled={!!stale() || !time() || s.busy()}
            onPress={() => save({ ...draft()!, time: time()! })}/>
        </View>
      </View> : !current() ? <Copy muted>请重新连接自动化主机。</Copy> : <View class="gap-6">
        <ListGroup title="安排" footer={"主机时区 · " + zone() + "。有新动态才发到主对话。"}>
          <ListRow title="下次整理" value={nextCheck(current()!)}/>
          <ListRow title={days[current()!.days] + " " + current()!.time} subtitle={sources[current()!.source]}
            value="编辑" testID="briefing-edit" divider={false} onPress={() => { input.set(current()!.time); draft.set(current()!); }}/>
        </ListGroup>
        {unavailable().length ? <ListGroup title="尚未同步" footer="打开连接器检查授权和同步状态。">
          {unavailable().map((id, index) => <ListRow title={id === "github" ? "GitHub" : "Gmail"}
            value={serviceState(s.latest(), id).label} divider={index < unavailable().length - 1}
            onPress={() => navigation.push({ name: "connector_detail", service: id, session: s })}/>)}
        </ListGroup> : null}
        <ListGroup title="内容" footer="只看已同步的新动态，不影响下次晨报。">
          {latest() ? <ListRow testID="briefing-last" title={calendarDay(latest()!.day) + "晨报"} subtitle={digestSummary(latest()!)}
            onPress={() => navigation.push({ name: "digest", session: s, digest: latest()! })}/> : null}
          <ListRow testID="briefing-preview" title="现在预览" divider={false} onPress={preview}/>
        </ListGroup>
        <ListGroup footer="暂停后保留设置，连接器仍会同步。">
          <Button testID="briefing-toggle" disabled={s.busy()} class="min-h-[52px] justify-center px-4 disabled:opacity-40"
            onPress={() => save({ ...current()!, enabled: !current()!.enabled })}>
            <Copy size={17} class="text-obf-link">{current()!.enabled ? "暂停晨报" : "恢复晨报"}</Copy>
          </Button>
        </ListGroup>
      </View>}
    </Scroll>
  </Screen>;
}

function Entries(p: { entries: DigestEntry[]; count: number; title: string; visit: (url: string) => void }) {
  return <ListGroup title={p.title + " · " + p.count}
    footer={p.count > p.entries.length ? "仅列出最近 " + p.entries.length + " 条" : undefined}>
    {p.entries.map((item, index) => {
      const url = digestLink(item);
      const at = item.at ? new Date(item.at) : null;
      const clock = at && Number.isFinite(at.getTime()) ? (at.getMonth() + 1) + "/" + at.getDate() + " " +
        [at.getHours(), at.getMinutes()].map(n => String(n).padStart(2, "0")).join(":") : "";
      return <ListRow title={item.title} subtitle={[[item.target, clock].filter(Boolean).join(" · "), item.summary].filter(Boolean).join("\n")}
        divider={index < p.entries.length - 1} onPress={url ? () => p.visit(url) : undefined}/>;
    })}
  </ListGroup>;
}

export function Digest(p: SessionProps & { digest: DailyDigest; preview?: boolean }) {
  const d = p.digest;
  const visit = (url: string) => void p.session.run(async () => {
    if (!(await openUrl(url)).opened) throw new Error("无法打开原文");
  });
  return <Screen title={p.preview ? "晨报预览" : d.day + " 晨报"} back={() => navigation.pop()}>
    <Scroll class="flex-1" contentClass="px-5 pt-5 pb-10 gap-6">
      {p.session.warning() ? <Feedback tone="warning" message={p.session.warning()}/> : null}
      {d.entries ? <View class="gap-5">
        <Copy size={18} class="px-1">{digestSummary(d) + "。"}</Copy>
        {d.unavailable?.length ? <Copy muted size={14}>{d.unavailable.join("、") + " 尚未完成同步，内容可能不全。"}</Copy> : null}
        {d.githubCount ? <Entries title="GitHub 合入" count={d.githubCount} entries={d.entries.filter(e => e.kind === "merge")} visit={visit}/> : null}
        {d.mailCount ? <Entries title="Gmail 新邮件" count={d.mailCount} entries={d.entries.filter(e => e.kind === "mail")} visit={visit}/> : null}
      </View> : <Copy size={16}>{d.body}</Copy>}
      {p.preview ? <Copy muted size={13} class="px-4">仅供预览，未发送通知。</Copy> : null}
    </Scroll>
  </Screen>;
}
