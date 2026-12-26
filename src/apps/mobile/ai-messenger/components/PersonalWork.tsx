import { TrackingList, trackingStatus } from "./Tracking";
import { BriefingRow } from "./BriefingRow";
import { computed, signal, View } from "nsh";
import { Button } from "nsh/base";
import { labels, type Goal, type Job } from "../domain/plugins";
import { eventLabel, issuesFor, personalWork } from "../domain/personal";
import { hostSession as session } from "../runtime/host";
import { navigation, openChat } from "../navigation";
import { Action, Copy, Feedback, FormField, ListGroup, ListRow } from "../ui";

function dateLabel(at: number) {
  const date = new Date(at);
  const clock = [date.getHours(), date.getMinutes()].map(value => String(value).padStart(2, "0")).join(":");
  return (date.getMonth() + 1) + "月" + date.getDate() + "日 " + clock;
}

function visit(job: Job) {
  if (job.status === "needs_permission") return navigation.push({ name: "automation_activity", session });
  navigation.push({ name: job.repair && job.repairOptions ? "repair" : "code_task", id: job.id, session });
}

function workRow(job: Job, divider: boolean) {
  const issues = issuesFor(job, session.latest()?.jobs ?? []);
  const target = job.target.split(" · ")[0];
  const tracking = session.latest()?.tracking?.find(w => w.url === job.url);
  const refs = issues.map(issue => issue.target.split(" · ")[0].split(" ").at(-1)).join("、");
  return <ListRow testID={"now-job-" + job.id} title={issues.length === 1 ? issues[0].title : job.title}
    subtitle={(issues.length ? target.replace(/ #/, " · PR #") + " · Issue " + refs : target) +
      (tracking ? " · " + trackingStatus(tracking) : "")}
    value={job.publicationHeld ? "暂停写入" : job.brief?.pending ? "整理中" :
      job.canMerge && job.status === "published" ? "可核对合入" : labels[job.status]}
    divider={divider} onPress={() => visit(job)}/>;
}

function Jobs(p: { title: string; jobs: Job[] }) {
  const expanded = signal(false);
  return <ListGroup title={p.title}>
    {p.jobs.slice(0, expanded() ? undefined : 3).map((job, index) =>
      workRow(job, index < p.jobs.length - 1))}
    {!expanded() && p.jobs.length > 3 ? <ListRow title={"查看全部 " + p.jobs.length + " 项"}
      onPress={() => expanded.set(true)} divider={false}/> : null}
  </ListGroup>;
}

function GoalRow(p: { goal: Goal; expanded: boolean; toggle: () => void }) {
  function change(action: string, index?: number) {
    const { id, version } = p.goal;
    void session.run(async () => {
      await session.api("goals/" + id, { action, index, version });
      await session.refresh(0);
    });
  }
  const paused = () => p.goal.state === "paused";
  const next = () => p.goal.steps.find(step => !step.done);
  return <View>
    <ListRow testID={"goal-" + p.goal.id} title={p.goal.title}
      subtitle={paused() ? "已暂停" : p.expanded ? undefined : next()?.text || (p.goal.steps.length ? "步骤已完成" : undefined)}
      value={p.goal.steps.length ? p.goal.steps.filter(step => step.done).length + "/" + p.goal.steps.length : undefined}
      onPress={p.toggle}/>
    {p.expanded ? <View class="px-4 py-1">
      {p.goal.steps.map((step, index) =>
        <Button testID={"step-" + p.goal.id + "-" + index} disabled={session.busy() || paused()}
          onPress={() => change("toggle", index)} class="flex-row items-center min-h-11 gap-3">
          <Copy size={15} muted={step.done} class="flex-1">{step.text}</Copy>
          <Copy size={14} muted={step.done} class={step.done ? "" : "text-obf-link"}>{step.done ? "已完成" : "标为完成"}</Copy>
        </Button>)}
      <View class="flex-row items-center justify-between">
        <Action variant="quiet" title={paused() ? "继续目标" : "暂停目标"} disabled={session.busy()}
          onPress={() => change(paused() ? "resume" : "pause")}/>
        <Action variant="quiet" title="完成目标" disabled={session.busy() || !!next()} onPress={() => change("complete")}/>
      </View>
    </View> : null}
  </View>;
}

export function PersonalWork() {
  const data = () => session.latest();
  const work = () => personalWork(data());
  const goals = () => data()?.personal?.goals ?? [];
  const relatedId = session.goalId();
  const expanded = signal<number | null>(relatedId);
  const goalRow = (goal: Goal) => <GoalRow goal={goal} expanded={expanded() === goal.id}
    toggle={() => expanded.set(expanded() === goal.id ? null : goal.id)}/>;
  const related = () => goals().find(g => g.id === relatedId);
  const tracking = computed(() => {
    const { running, decisions } = work();
    const visible = new Set([...running, ...decisions].map(job => job.url));
    return data()?.tracking?.filter(item => !visible.has(item.url)) ?? [];
  });
  const hasTracking = computed(() => tracking().length > 0);
  const watches = () => data()?.watches ?? [];
  const log = () => data()?.personal?.activity ?? [];
  const create = signal(false);
  const title = signal("");
  const steps = signal("");
  const more = signal(false);
  function save() {
    const plan = steps().split(/[;；]/).map(s => s.trim()).filter(Boolean);
    void session.run(async () => {
      await session.api("goals", { title: title(), steps: plan });
      title.set("");
      steps.set("");
      create.set(false);
      await session.refresh(0);
    });
  }
  return <View class="px-4 gap-6">
    {session.warning() ? <Feedback message={session.warning()} tone="warning"/> : null}
    {data()?.personal?.turns.length ? <ListGroup>
      <ListRow title="正在回复" value={data()!.personal!.turns.length + " 条"} onPress={() => openChat("primary")} divider={false}/>
    </ListGroup> : null}
    {related() ? <ListGroup title="相关目标">{goalRow(related()!)}</ListGroup> : null}
    {work().running.length ? <Jobs title="正在处理" jobs={work().running}/> : null}
    {work().decisions.length ? <Jobs title="等你决定" jobs={work().decisions}/> : null}
    {hasTracking() ? <TrackingList session={session} items={tracking()}/> : null}
    {data()?.briefing ? <BriefingRow session={session} plan={data()!.briefing!}/> : null}
    <ListGroup title="我的目标">
      {goals().filter(g => g.id !== relatedId).map(goalRow)}
      {create() ? <View class="px-4 py-3 gap-3">
        <FormField label="目标" testID="goal-title" value={title()} onChange={v => title.set(v)} placeholder="准备发布新版本"/>
        <FormField label="步骤 · 用分号分隔" testID="goal-steps" value={steps()} onChange={v => steps.set(v)}
          placeholder="审阅 #19；整理说明"/>
        <View class="flex-row gap-3">
          <Action grow variant="quiet" title="取消" onPress={() => create.set(false)}/>
          <Action grow title="保存目标" disabled={!title().trim() || session.busy()} onPress={save}/>
        </View>
      </View> : <ListRow title="添加目标" testID="new-goal" onPress={() => create.set(true)} divider={false}/>}
    </ListGroup>
    {watches().length ? <ListGroup title={data()?.tracking ? "定时提醒" : "正在跟进"}>
      {watches().map((w, i) => <ListRow title={w.title || w.target || "邮件往来"}
        subtitle={"约定提醒  " + dateLabel(w.due)} divider={i < watches().length - 1}
        onPress={() => navigation.push({ name: "automation_activity", session })}/>)}
    </ListGroup> : null}
    {log().length ? <ListGroup title="最近活动">
      {log().slice(0, more() ? undefined : 4).map((row, i) =>
        <ListRow title={row.subject.split(" · ")[0]} subtitle={dateLabel(row.at) +
          (row.version ? " · " + row.version.slice(0, 7) : "")} value={eventLabel(row)} divider={i < log().length - 1}
          onPress={row.job && session.job(row.job) ? () => {
            const current = session.job(row.job!);
            if (current) visit(current);
          } : undefined}/>)}
      {!more() && log().length > 4 ? <ListRow title="更多活动" divider={false} onPress={() => more.set(true)}/> : null}
    </ListGroup> : null}
  </View>;
}
