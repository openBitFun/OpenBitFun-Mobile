import { openUrl, signal, View } from "nsh";
import { Button } from "nsh/base";
import { allowedLink, type Job, type Tracking } from "../domain/plugins";
import type { ConnectorSession } from "../runtime/host";
import { Action, Copy, ListGroup, ListRow } from "../ui";

const checkLabel = {
  failed: "检查失败", passed: "检查通过", none: "暂无检查", partial: "检查不全",
  pending: "检查中", unknown: "检查不可用", other: "待核对"
};

export function trackingStatus(item: Tracking) {
  if (item.error) return "等待重试";
  if (item.kind === "mail") return "等回信";
  return item.ci ? checkLabel[item.ci] : "跟进中";
}

export function TrackingList(p: { session: ConnectorSession; items?: Tracking[] }) {
  const s = p.session;
  const list = () => p.items ?? s.data()?.tracking ?? [];
  const selected = signal("");
  return <ListGroup title="持续跟进" footer="每 5 分钟核对一次，有变化时在主对话告诉你。">
    {list().map((item, index) => <View>
      <ListRow title={item.title} testID={"tracking-" + item.id} subtitle={item.target || item.owner || "Gmail"}
        value={trackingStatus(item)} valueTone={item.error || item.ci === "failed" ? "warning" : "muted"}
        divider={index < list().length - 1} onPress={() => selected.set(selected() === item.id ? "" : item.id)}/>
      {selected() === item.id ? <View class="px-4 pt-1 pb-2">
        <Copy muted size={13}>{"上次核对 · " + new Date(item.checked).toLocaleString()}</Copy>
        {item.error ? <Copy size={13} muted>请检查连接器，主机会自动重试。</Copy> : null}
        <View class="flex-row items-center justify-between">
          <Button class="min-h-11 justify-center" onPress={() => void s.run(async () => {
            if (!(await openUrl(allowedLink(item.url))).opened) throw new Error("无法打开原文");
          })}><Copy size={15} class="text-obf-link">{item.kind === "mail" ? "查看邮件往来" : "查看原帖"}</Copy></Button>
          <Button class="min-h-11 justify-center" testID={"stop-tracking-" + item.id}
            disabled={s.busy()} onPress={() => void s.track({ action: "stop", id: item.id })}>
            <Copy size={15} muted>停止跟进</Copy>
          </Button>
        </View>
      </View> : null}
    </View>)}
  </ListGroup>;
}

export function TrackCode(p: { session: ConnectorSession; job: Job }) {
  const source = () => p.session.data()?.tracking?.find(w => w.url === p.job.url);
  const number = () => Number(p.job.url.match(/\/(?:issues|pull)\/(\d+)$/)?.[1]);
  return p.session.data()?.tracking && number() && !p.job.local && (p.job.kind === "pr" || p.job.kind === "issue") ?
    <Action variant="quiet" testID="track-code" disabled={p.session.busy()}
      title={source() ? trackingStatus(source()!) + " · 停止跟进" : "有新进展时告诉我"}
      onPress={() => void p.session.track(source() ? { action: "stop", id: source()!.id } :
        { action: "start", number: number(), url: p.job.url })}/> : null;
}
