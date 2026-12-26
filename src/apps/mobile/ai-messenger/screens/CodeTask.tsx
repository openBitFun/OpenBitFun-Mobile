import { TrackCode } from "../components/Tracking";
import { issuesFor } from "../domain/personal";
import { Clipboard, openUrl, Scroll, signal, View } from "nsh";
import { allowedLink, labels } from "../domain/plugins";
import { navigation } from "../navigation";
import { ServiceIcon } from "../components/ServiceIcon";
import { Action, Copy, Feedback, ListGroup, ListRow, Screen, TaskSheet } from "../ui";
import type { ConnectorSession } from "../runtime/host";

export function CodeTask(p: { session: ConnectorSession; id: string }) {
  const { run, api, warning, busy, refresh } = p.session;
  const job = () => p.session.job(p.id);
  const linked = () => job() ? issuesFor(job()!, p.session.latest()?.jobs ?? []) : [];
  const number = () => Number(job()?.target.match(/#(\d+)/)?.[1]);
  const watch = () => p.session.data()?.watches?.find(w => w.number === number());
  const pr = () => job()?.kind === "pr";
  const pending = () => ["running", "queued"].includes(job()?.status || "");
  const complete = () => ["draft", "published", "todo", "merged"].includes(job()?.status || "");
  const confirm = signal<{ action: "merge" | "publish"; revision: string } | null>(null);
  const copied = signal("");
  const merging = () => confirm()?.action === "merge";
  function act(action: "cancel" | "dispatch" | "publish" | "merge" | "retry") {
    const current = job();
    if (!current || busy()) return;
    if ((action === "merge" || action === "publish") &&
        (confirm()?.revision !== current.revision || confirm()?.action !== action)) return;
    confirm.set(null);
    void run(async () => {
      await api("jobs/" + current.id + "/" + action, { revision: current.revision, head: action === "merge" ? current.head : undefined });
      await refresh();
    });
  }
  return <Screen title={pr() ? "代码审阅" : "问题修复"} back={() => navigation.pop()}>
    <Scroll class="flex-1" contentClass="grow px-5 pt-3 pb-6 gap-5">
      {!job() ? <Copy muted>请重新连接主机并打开任务记录。</Copy> : <>
        <View class="flex-row gap-3 items-center">
          <ServiceIcon service="github"/>
          <View class="flex-1 gap-0.5">
            <Copy bold size={16}>{job()!.target.split(" · ")[0]}</Copy>
            <Copy muted size={13}>{pr() ? "Pull Request  ·  " + job()!.head?.slice(0, 8) : "Issue"}</Copy>
          </View>
        </View>
        <Copy bold size={21}>{job()!.title}</Copy>
        <ListGroup>
          <ListRow title="任务状态" icon={complete() ? "check" : "clock"} iconTone={complete() ? "link" : "muted"}
            valueTone="link" value={job()!.status === "ready" ? (pr() ? "待审阅" : "待修复") :
              pending() ? (job()!.status === "queued" ? "已派发" : pr() ? "审阅中" : "修复中") :
              job()!.status === "draft" || job()!.status === "todo" ? (pr() ? "审阅完成" : "已生成建议") : labels[job()!.status]} divider={false}/>
        </ListGroup>
        {linked().length ? <ListGroup title="关联问题">
          {linked().map((issue, index) => <ListRow testID={"related-issue-" + issue.id}
            title={issue.title} subtitle={issue.target.split(" · ")[0]}
            value={issue.repair ? "查看修复方案" : "查看问题"} divider={index < linked().length - 1}
            onPress={() => navigation.push({ name: issue.repair && issue.repairOptions ? "repair" : "code_task",
              id: issue.id, session: p.session })}/>)}
        </ListGroup> : null}
        {job()!.publicationHeld ? <Copy muted size={14}>{"已暂停对外写入。在主对话中说「恢复发布 #" + number() + "」可解除暂停，之后仍需确认。"}</Copy> : null}
        {pending() ? <Copy muted>任务已交给主机。可以离开本页，稍后在任务记录查看结果。</Copy> : null}
        {job()!.status === "ready" && job()!.brief?.pending ? <Copy muted>正在整理原帖…</Copy> : job()!.status === "ready" ? <>
          {job()!.brief?.summary ? <Copy>{job()!.brief!.summary}</Copy> : null}
          <Action testID="dispatch-task" variant="primary" title={pr() ? "开始审阅" : "开始修复"} busy={busy()}
            disabled={!pr() && !job()!.repairOptions} onPress={() => act("dispatch")}/>
          <Copy muted size={13}>{pr() ? "主机会读取变更并调用模型。发布意见需要你确认。" :
            job()!.repairOptions ? "主机会读取 " + job()!.repairOptions!.path + " 生成修改，提交前需要你确认。" : "主机暂未配置修复范围。"}</Copy>
        </> : null}
        {job()!.body ? <View class="gap-2 px-1">
          <Copy size={13} muted>{complete() ? "审阅结果" : pr() ? "变更说明" : "问题描述"}</Copy>
          <Copy size={15}>{job()!.body}</Copy>
        </View> : null}
        {job()!.error || warning() ? <Feedback tone="warning" message={warning() || job()!.error!}/> : null}
        <View class="grow gap-2 justify-end">
          {job()!.repair ? <Action variant="primary" title="查看修复结果" onPress={() => navigation.push({ name: "repair", id: p.id, session: p.session })}/> : null}
          {job()!.canReReview ? <Action testID="rerun-review" variant="primary" title="重新审阅" busy={busy()} onPress={() => act("dispatch")}/> : null}
          {job()!.status === "draft" && job()!.author && !job()!.readOnly && !job()!.publicationHeld ? <>
            <Copy muted size={13}>{"发布账号 · " + job()!.author + (job()!.draftPr ? "    草稿 PR 暂不能合并" : "")}</Copy>
            <Action variant="primary" title="发布审阅意见" onPress={() => confirm.set({ action: "publish", revision: job()!.revision })}/>
          </> : null}
          {job()!.cancellable ? <Action testID="cancel-work" title={pr() ? "停止审阅" : "停止修复"} busy={busy()} onPress={() => act("cancel")}/> : null}
          {job()!.status === "failed" || job()!.status === "cancelled" ? <Action title="重试" busy={busy()} onPress={() => act("retry")}/> : null}
          {pr() && complete() && job()!.body ? <Action title={copied() === job()!.revision ? "已复制" : "复制审阅意见"}
            onPress={() => void run(async () => {
              const item = job()!;
              await Clipboard.writeText(item.body!);
              copied.set(item.revision);
            })}/> : null}
          {job()!.canMerge ? <Action testID="merge-task" title="合并到 main" onPress={() => confirm.set({ action: "merge", revision: job()!.revision })}/> : null}
          <TrackCode session={p.session} job={job()!}/>
          {p.session.data()?.watches && number() && !job()!.local ? <Action variant="quiet" disabled={busy()}
            title={watch() ? "取消提醒 · " + new Date(watch()!.due).toLocaleString() : "明早再提醒我"}
            onPress={() => void run(async () => {
              await api(watch() ? "unfollow" : "follow", { number: number() });
              await refresh();
            })}/> : null}
          {job()!.readOnly && complete() && pr() ? <Copy muted size={13}>当前连接为只读。发布意见和合并请在 GitHub 操作。</Copy> : null}
          <Action title={pr() ? "在 GitHub 查看 PR" : "在 GitHub 查看 Issue"} variant="secondary"
            onPress={() => void run(() => openUrl(allowedLink(job()!.url)))}/>
        </View>
      </>}
    </Scroll>
    {confirm() && confirm()?.revision === job()?.revision ? <TaskSheet open title={merging() ? "确认合并" : "发布审阅意见"} close={() => confirm.set(null)}>
      <View class="px-5 pt-6 pb-10 gap-4">
        {merging() ? <>
          <Copy bold size={20}>确认合并到 main？</Copy>
          <Copy>{job()!.target}</Copy>
          <Copy>{job()!.title}</Copy>
          <Copy muted>{"主机将检查分支保护、人工批准和当前提交的检查结果。通过后，" +
            (job()!.cliAuthor ? "@" + job()!.cliAuthor : "GitHub App") + " 会立即写入主干。"}</Copy>
          <Action title="确认合并到 main" testID="confirm-merge" variant="primary" onPress={() => act("merge")}/>
        </> : <>
        <Copy bold size={20}>确认发布审阅意见？</Copy>
        <Copy>{job()!.target + "  ·  " + job()!.author}</Copy>
        <Copy>{job()!.body}</Copy>
        <Action title="确认发布评论" variant="primary" onPress={() => act("publish")}/>
        </>}
        <Action title="取消" onPress={() => confirm.set(null)}/>
      </View>
    </TaskSheet> : null}
  </Screen>;
}
