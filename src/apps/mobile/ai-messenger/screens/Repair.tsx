import { TrackCode } from "../components/Tracking";
import { openUrl, Scroll, signal, View } from "nsh";
import { navigation } from "../navigation";
import { allowedLink, type Repair } from "../domain/plugins";
import { Action, ControlIcon, Copy, Feedback, ListGroup, ListRow, Screen, TaskSheet } from "../ui";
import type { ConnectorSession } from "../runtime/host";

function Changes(p: { plan: Repair }) {
  const expanded = signal(false);
  return <View class="gap-5">
    <ListGroup title={p.plan.path.split("/").at(-1) + "  ·  第 " + p.plan.line + " 行"}>
      {([false, true] as const).map(add => <View class="flex-row gap-2 px-4 py-3 items-start">
        <Copy bold class={add ? "text-obf-link" : "text-obf-danger"}>{add ? "+" : "−"}</Copy>
        <View class="min-w-0 flex-1">
          <Copy size={15} class={add ? "text-obf-link" : "text-obf-danger"}>{(add ? p.plan.after : p.plan.before).trim()}</Copy>
        </View>
      </View>)}
      {p.plan.testFile ? <ListRow icon="doc" title="回归测试" subtitle={p.plan.testFile.split("/").at(-1)}
        value={expanded() ? "收起" : "展开"} divider={false} onPress={() => expanded.set(!expanded())}/> : null}
      {expanded() ? <View class="px-4 pb-4"><Copy size={13}>{p.plan.testDiff}</Copy></View> : null}
    </ListGroup>
    {p.plan.tests || p.plan.checks ? <ListGroup title="验证结果">
      {p.plan.tests ? <ListRow icon={p.plan.blocked ? "alert" : "check"} iconTone={p.plan.blocked ? "warning" : "link"}
        title="本地测试" subtitle={"修改前有 " + p.plan.tests.previousFailures + " 项失败"}
        value={p.plan.tests.passed + " / " + p.plan.tests.total + " 通过"} divider={!!p.plan.checks}/> : null}
      {p.plan.checks ? (p.plan.checks.length ? p.plan.checks.map(check =>
        <ListRow title={check.name} value={check.result === "success" ? "通过" : check.result === "pending" ? "进行中" : check.result}/>)
        : <ListRow title="GitHub 检查" value="暂无结果" divider={false}/>) : null}
    </ListGroup> : null}
    <View class="gap-2 px-1">
      <Copy size={13} muted>{p.plan.tests ? "模型复核" : "模型复核 · 未运行测试"}</Copy>
      <Copy size={15}>{p.plan.report}</Copy>
    </View>
  </View>;
}

export function RepairScreen(p: { session: ConnectorSession; id: string }) {
  const { api, run, refresh, busy, warning } = p.session;
  const job = () => p.session.job(p.id);
  const plan = () => job()?.repair;
  const confirm = signal("");
  const working = signal("");
  function act(action: "propose" | "open-pr" | "inspect") {
    const item = job();
    if (!item || busy()) return;
    if (action === "open-pr" && confirm() !== item.revision) return;
    confirm.set("");
    void run(async () => {
      working.set(action);
      try {
        await api("jobs/" + item.id + "/" + action, { revision: item.revision });
        await refresh();
      } finally { working.set(""); }
    });
  }
  function visit() {
    const current = plan();
    if (current?.number) void run(() => openUrl(allowedLink("https://github.com/" + current.repo + "/pull/" + current.number)));
  }
  return <Screen title="修复建议" back={() => navigation.pop()}>
    <Scroll class="flex-1" contentClass="grow px-5 pt-2 pb-6 gap-5">
      {!job()?.repairOptions ? <Copy muted>请返回任务记录，刷新后重试。</Copy> : <>
        <View class="gap-2">
          <View class="flex-row items-center gap-2">
            <ControlIcon name="link" size={16} tone="muted"/>
            <Copy size={14} muted>{job()!.target}</Copy>
          </View>
          <Copy size={22} bold>{job()!.title}</Copy>
          {plan()?.number ? <Copy bold size={16} class="text-obf-link">{"已创建草稿 PR #" + plan()!.number + "  ·  " + plan()!.head?.slice(0, 7)}</Copy> : null}
        </View>
        {plan() ? <Changes plan={plan()!}/> : <>
          <Copy>{job()!.body}</Copy>
          <ListGroup title="允许读取的文件">
            <ListRow icon="doc" title={job()!.repairOptions!.path.split("/").at(-1) || ""} subtitle={job()!.repairOptions!.path} divider={false}/>
          </ListGroup>
          <View class="flex-row gap-2 px-1">
            <ControlIcon name="shield" tone="muted" size={18}/>
            <View class="flex-1"><Copy muted size={14}>主机会将问题和指定源码交给模型分析。你确认之前，毕方不会向仓库写入任何内容。</Copy></View>
          </View>
        </>}
        {warning() ? <Feedback tone="warning" message={warning()}/> : null}
        <TrackCode session={p.session} job={job()!}/>
        <View class="grow justify-end gap-2">
          {!plan() ? <Action testID="propose" variant="primary" title={working() ? "正在生成修改并复核…" : "生成修复建议"} busy={busy()} onPress={() => act("propose")}/>
            : plan()!.stage === "proposed" ? <>
              {plan()!.blocked ? <Feedback tone="warning" message="本地测试失败，已阻止创建 PR。"/>
                : job()!.repairOptions!.write ? <Action variant="primary" testID="open-pr" title="创建草稿 PR" busy={busy()} onPress={() => confirm.set(job()!.revision)}/>
                : <Copy muted>{job()!.publicationHeld ? "已暂停对外写入，不能创建草稿 PR。" : "当前主机仅允许预览。"}</Copy>}
              <Action variant="quiet" title="重新生成" disabled={busy()} onPress={() => act("propose")}/>
            </> : plan()!.number ? <>
              <Action variant="primary" title="在 GitHub 查看" onPress={visit}/>
              <Action variant="quiet" title="刷新 GitHub 检查" busy={busy()} onPress={() => act("inspect")}/>
            </> : <Feedback tone="warning" message={"请在 GitHub 核对分支 " + plan()!.branch + "，不会自动重发。"}/>}
          {warning() ? <Action title="刷新任务" disabled={busy()} onPress={() => void run(() => refresh())}/> : null}
        </View>
      </>}
    </Scroll>
    {confirm() && confirm() === job()?.revision && plan() ? <TaskSheet open title="创建草稿 PR" close={() => confirm.set("")}>
      <View class="px-5 pt-6 pb-10 gap-4">
        <Copy bold size={21}>确认创建草稿 PR？</Copy>
        <Copy>{plan()!.repo + "  ·  main"}</Copy>
        {job()?.cliAuthor ? <Copy>{"提交账号 · @" + job()!.cliAuthor}</Copy> : null}
        <Copy muted size={14}>{"将新建分支 " + plan()!.branch + " 并提交下列文件。不会合入主干。仓库公开时，提交内容也会公开。"}</Copy>
        <Copy size={14}>{[plan()!.path, plan()!.testFile].filter(Boolean).join("\n")}</Copy>
        <Action variant="primary" testID="confirm-pr" title="确认提交并创建草稿" onPress={() => act("open-pr")}/>
        <Action variant="quiet" title="取消" onPress={() => confirm.set("")}/>
      </View>
    </TaskSheet> : null}
  </Screen>;
}
