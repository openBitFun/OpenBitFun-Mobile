import { trackingGoal } from "../domain/personal";
import { activeTab } from "../store";
import { calendarDay, digestSummary } from "../domain/briefing";
import { Clipboard, Keyboard, openUrl, View } from "nsh";
import { AlertDialog, Button } from "nsh/base";
import type { FollowUpdate, TimelineItem } from "../domain/hostChat";
import { allowedLink, githubMessage } from "../domain/plugins";
import { navigation } from "../navigation";
import { hostSession as session } from "../runtime/host";
import { ControlIcon, Copy } from "../ui";

export function HostCard(p: { item: TimelineItem }) {
  if (p.item.update) return <FollowMessage update={p.item.update}/>;
  const digest = p.item.digest;
  if (digest) return <View class="px-1 py-1.5 items-start">
    <Copy size={17}>{"早上好。" + digestSummary(digest) + "。" +
      (digest.unavailable?.length ? digest.unavailable.join("、") + " 还没同步完。" : "")}</Copy>
    {digest.entries?.length ? <Copy size={15} muted lines={2} class="mt-2">{digest.entries[0].title}</Copy> : null}
    <Button testID="chat-digest" class="min-h-11 justify-center"
      onPress={() => navigation.push({ name: "digest", session, digest })}>
      <Copy size={15} class="text-obf-link">{"查看 " + calendarDay(digest.day) + "的晨报"}</Copy>
    </Button>
  </View>;
  const job = p.item.job!;
  const message = githubMessage(job);
  const current = () => session.job(job.id)?.revision === job.revision;
  function visit() {
    void session.run(async () => {
      const url = allowedLink(job.url);
      if (new URL(url).hostname !== "github.com" || !(await openUrl(url)).opened) throw new Error("无法打开 GitHub 原帖");
    });
  }
  function apply(action: "dispatch" | "dismiss") {
    if (!current()) return;
    void session.run(async () => {
      await session.api("jobs/" + job.id + "/" + action, { revision: job.revision });
      await session.refresh(0);
    });
  }
  function proceed() {
    if (!current()) return;
    if (message.dispatch) return apply("dispatch");
    if (job.status === "needs_permission") return navigation.push({ name: "automation_activity", session });
    const repair = job.repair && job.repairOptions;
    navigation.push({ name: repair ? "repair" : "code_task", id: job.id, session });
  }
  async function decline() {
    if (!message.decline || !current()) return;
    const result = await AlertDialog.show({
      title: "结束这项任务？",
      description: job.target.split(" · ")[0] + " 的任务会在毕方中结束。GitHub 上的内容不会改变。",
      actions: [{ id: "cancel", label: "取消", role: "cancel" }, { id: "dismiss", label: "结束任务", role: "destructive" }]
    });
    if (result.action === "dismiss") apply("dismiss");
  }

  return <View testID={"chat-job-" + job.id} class="px-1 py-1.5 items-start">
    <View class="w-full gap-2">
      {message.introduction ? <Copy size={16}>{message.introduction}</Copy> : null}
      {message.summary ? <Copy size={16}>{message.summary}</Copy> : null}
    </View>
    <Button testID={"chat-source-" + job.id} accessibilityLabel={"在 GitHub 打开 " + message.source}
      onPress={visit} class="min-h-11 max-w-full flex-row items-center gap-1.5 py-1 active:opacity-60">
      <ControlIcon name="link" tone="link" size={15}/>
      <Copy size={15} class="text-obf-link shrink min-w-0" lines={2}>{message.source}</Copy>
    </Button>
    {job.related ? <Button testID={"chat-related-" + job.id} class="min-h-11 justify-center active:opacity-60"
      onPress={() => void session.run(async () => {
        const url = allowedLink(job.related!.url);
        if (url !== job.url.split("/issues/")[0] + "/pull/" + job.related!.number || !(await openUrl(url)).opened)
          throw new Error("无法打开关联 PR");
      })}>
      <Copy size={15} class="text-obf-link">{"查看关联" + (job.related.draft ? "草稿 " : " ") + "PR #" + job.related.number}</Copy>
    </Button> : null}
    {message.text ? <Copy size={16}>{message.text}</Copy> : null}
    {message.action ? <View class="flex-row flex-wrap items-center gap-2.5 mt-2">
      <Button testID={"chat-action-" + job.id} disabled={session.busy()} onPress={proceed}
        class="min-h-11 justify-center active:opacity-70 disabled:opacity-50">
        <View class="min-h-9 justify-center rounded-[10px] bg-primary px-4 py-1.5">
          <Copy size={14} class="text-primary-foreground">{message.action}</Copy>
        </View>
      </Button>
      {message.decline ? <Button testID={"chat-decline-" + job.id} disabled={session.busy()} onPress={() => void decline()}
        class="min-h-11 justify-center active:opacity-60 disabled:opacity-50">
        <View class="min-h-9 justify-center rounded-[10px] bg-secondary ios:bg-grouped-fill px-4 py-1.5">
          <Copy size={14}>{message.decline}</Copy>
        </View>
      </Button> : null}
    </View> : null}
  </View>;
}

function FollowMessage(p: { update: FollowUpdate }) {
  const note = p.update;
  const draft = note.draft;
  const following = () => note.trackingId && session.latest()?.tracking?.some(item => item.id === note.trackingId);
  const goal = () => trackingGoal(session.latest(), note);
  async function inspect() {
    if (!draft) return;
    const canSave = draft.state === "preview";
    const authorized = session.latest()?.plugins.find(item => item.name === "Gmail")?.compose;
    const result = await AlertDialog.show({
      title: draft.subject,
      description: "收件人  " + draft.to + "\n\n" + draft.body + (canSave && !authorized ?
        "\n\nGoogle 的撰写权限也允许发送邮件。毕方只会在你确认后保存草稿。授权后请回来再次确认。" : ""),
      actions: [
        { id: "cancel", label: "关闭", role: "cancel" },
        { id: "copy", label: "复制正文" },
        ...(canSave ? [{ id: "save", label: authorized ? "保存到 Gmail 草稿箱" : "授权 Gmail 草稿" }] : [])
      ]
    });
    if (result.action === "copy") return Clipboard.writeText(draft.body);
    if (!canSave || result.action !== "save") return;
    if (!authorized) return session.authorize("compose");
    const updated = await session.api<FollowUpdate>("updates/" + note.id + "/draft", {});
    session.items.set(session.items().map(item => item.update?.id === note.id ? { ...item, update: updated } : item));
    await session.refresh(0);
  }
  return <View class="px-1 py-1.5 items-start gap-1" testID={"chat-follow-" + note.id}>
    <Copy size={16}>{note.body}</Copy>
    {note.jobId ? <Button class="min-h-11 justify-center" onPress={() => {
      const job = session.job(note.jobId!);
      if (job) navigation.push({ name: job.repair && job.repairOptions ? "repair" : "code_task", id: job.id, session });
      else navigation.push({ name: "automation_activity", session });
    }}><Copy size={15} class="text-obf-link">查看任务</Copy></Button> : null}
    {goal() ? <Button testID="tracking-goal" class="min-h-11 justify-center"
      onPress={() => { Keyboard.dismiss(); session.goalId.set(goal()?.id ?? null); activeTab.set("此刻"); }}>
      <Copy size={15} class="text-obf-link">{"核对目标 · " + goal()!.title}</Copy>
    </Button> : null}
    {note.url || following() ? <View class="w-full flex-row items-center flex-wrap gap-5">
      {note.url ? <Button class="min-h-11 justify-center" onPress={() => void session.run(async () => {
        if (!(await openUrl(allowedLink(note.url!))).opened) throw new Error("无法打开原文");
      })}><Copy size={15} class="text-obf-link">{note.mail ? "查看邮件往来" : "查看 GitHub 原帖"}</Copy></Button> : null}
      {following() ? <Button class="min-h-11 justify-center" disabled={session.busy()} testID={"chat-stop-" + note.id}
        onPress={() => void session.track({ action: "stop", id: note.trackingId! })}>
        <Copy muted size={14}>停止跟进</Copy>
      </Button> : null}
    </View> : null}
    {draft?.state === "saved" ? <Copy muted size={14}>已保存到 Gmail 草稿箱，尚未发送。</Copy> :
      draft?.state === "uncertain" ? <Copy muted size={14}>保存结果未确认，请到 Gmail 核对。</Copy> :
      draft?.state === "expired" ? <Copy muted size={14}>邮件状态已更新，旧草稿已过期。</Copy> : null}
    {draft && draft.state !== "expired" ? <Button testID={"follow-preview-" + note.id} disabled={session.busy()}
      class="min-h-11 justify-center" onPress={() => void session.run(inspect)}>
      <Copy size={15} bold>{draft.state === "saving" ? "正在保存…" : "查看追问草稿"}</Copy>
    </Button> : null}
  </View>;
}
