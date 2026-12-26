import { AlertDialog } from "nsh/base";
import { TrackingList } from "../components/Tracking";
import { BriefingRow } from "../components/BriefingRow";
import { computed, effect, Keyboard, keyboardFrame, openUrl, Scroll, signal, View } from "nsh";
import { hostSession, type ConnectorSession } from "../runtime/host";
import { navigation, openChat } from "../navigation";
import { access, allowedLink, hostOrigin, labels, serviceState, type Job, type PluginIntent, type Provider } from "../domain/plugins";
import { appState } from "../store";
import { ServiceIcon } from "../components/ServiceIcon";
import { Action, ControlIcon, Copy, Feedback, FormField, ListGroup, ListRow, Screen, TaskSheet } from "../ui";

const catalog = {
  github: { name: "GitHub", subtitle: "跟进 PR 与 Issue", description: "跟进指定仓库的动态，\n在晨报里查看新合入的变更。" },
  gmail: { name: "Gmail", subtitle: "整理收件箱的新邮件", description: "让毕方跟进你的新邮件，\n在晨报里整理发件人、主题和到达时间。" },
};

function HostSetup(p: { session: ConnectorSession; service?: PluginIntent; enterChat?: boolean; close: () => void }) {
  const { address, busy, data, warning, refresh, authorize, run } = p.session;
  const host = signal(address());
  const token = signal("");
  const service = p.service;
  const name = service ? catalog[service].name : "";
  const route = navigation.routes().at(-1);
  let cancelled = false;
  const current = () => !cancelled && navigation.routes().at(-1) === route;
  function close() {
    cancelled = true;
    token.set("");
    p.close();
  }
  function login() {
    Keyboard.dismiss();
    void run(async () => {
      const auth = { address: hostOrigin(host()), token: token().trim() };
      try {
        if (!await refresh(0, auth, current)) return;
      } finally {
        token.set("");
      }
      const enter = p.enterChat && p.session.remote();
      p.close();
      if (enter) { openChat(); return; }
      if (!service) return;
      const provider = serviceState(data(), service).connect;
      // A separate search or review grant must be explained before opening OAuth.
      if (provider === service) await authorize(provider, current);
    });
  }
  return <TaskSheet open title="设置自动化主机" close={close}>
    <View class="px-5 pt-4 gap-4" style={{ paddingBottom: keyboardFrame().height + 20 }}>
      <View class="flex-row items-center justify-between">
        <Copy bold size={20}>设置自动化主机</Copy>
        <Action title="取消" variant="quiet" onPress={close}/>
      </View>
      <Copy size={14} muted>{service ? "主机负责在后台检查动态。设置完成后会继续连接 " + name + "。" : "使用主机上的毕方对话、处理 GitHub 任务和生成晨报。"}</Copy>
      <FormField testID="plugin-host" label="主机地址" value={host()} placeholder="https://"
        onChange={value => { if (!busy()) { host.set(value); token.set(""); } }}/>
      <FormField testID="plugin-token" label="主机密钥" masked value={token()}
        onChange={value => { if (!busy()) token.set(value); }}/>
      {warning() ? <Feedback tone="warning" message={warning()}/> : null}
      <Action testID="plugin-login" variant="primary" title={service ? "继续连接 " + name : data() ? "保存并刷新" : "连接主机"}
        busy={busy()} disabled={!host().trim() || !token().trim()} onPress={login}/>
      <Copy size={13} muted>主对话将保存在这台主机上，持有主机密钥的人都可查看。手机仅在本次连接期间保留密钥。</Copy>
    </View>
  </TaskSheet>;
}

export function ConnectorDetail(p: { session: ConnectorSession; service: PluginIntent }) {
  const id = p.service;
  const item = catalog[id];
  const { data, busy, warning, run, refresh, authorize } = p.session;
  const hostOpen = signal(false);
  const state = () => serviceState(data(), id);
  const plugin = () => state().plugin;
  const google = id === "gmail";
  type Sent = { owner?: string; title: string; to: string; at: number; thread: string };
  const sent = signal<Sent[] | null>(null);
  function toggleSent() {
    if (sent()) return sent.set(null);
    void run(async () => sent.set(await p.session.api<Sent[]>("gmail/sent")));
  }
  function track(thread: string, stop: boolean) {
    void run(async () => {
      await p.session.api(stop ? "unfollow" : "follow", { thread, conditional: true });
      await refresh(0);
    });
  }
  async function selectMail(mail: Sent, once: boolean, trackingId?: string) {
    if (trackingId) return p.session.track({ action: "stop", id: trackingId });
    if (once || !data()?.tracking || !mail.owner) return track(mail.thread, once);
    const choice = await AlertDialog.show({
      title: mail.title, description: "持续跟进只在收到回信时提醒。选择明早提醒，届时还没收到回信会帮你拟一份追问。",
      actions: [{ id: "replies", label: "有回信时告诉我" }, { id: "once", label: "明早没回再提醒我" },
        { id: "cancel", label: "取消", role: "cancel" }]
    });
    if (choice.action === "once") track(mail.thread, false);
    if (choice.action === "replies") await p.session.track({ action: "start", thread: mail.thread, owner: mail.owner });
  }
  const scope = () => plugin()?.scope;
  const cta = () => {
    const provider = state().connect;
    if (!data()) return "连接 " + item.name;
    if (provider) return access[provider];
    return state().connected ? "刷新连接状态" : "重新检查";
  };
  function start() {
    if (!data()) { warning.set(""); hostOpen.set(true); return; }
    const provider = state().connect;
    const route = navigation.routes().at(-1);
    void run(async () => {
      if (provider) await authorize(provider, () => navigation.routes().at(-1) === route);
      else await refresh();
    });
  }

  return <Screen title="" back={() => navigation.pop()}>
    <Scroll class="flex-1" contentClass="grow px-5 pt-3 pb-4 gap-6">
      <View class="items-center gap-3">
        <ServiceIcon service={id} large/>
        <View class="gap-1 items-center">
          <Copy size={30} bold>{item.name}</Copy>
          <Copy size={15} muted>{state().label}</Copy>
        </View>
        <Copy size={15} muted class="text-center px-3 pt-2">{item.description}</Copy>
      </View>
      {google ? <ListGroup title="访问权限" footer="跟进时核对同一线程的收发记录。写入 Gmail 草稿需单独授权和确认，毕方不会发送邮件。">
        <ListRow icon="mail" title="收件箱" subtitle="发件人、主题和到达时间" value="只读"/>
        <ListRow icon="search" title="邮件搜索" subtitle="按条件查找邮件头" value="单独授权" divider={!!plugin()?.tracking}/>
        {plugin()?.tracking ? <ListRow icon="doc" title="保存草稿" subtitle="Google 撰写权限也允许发送邮件"
          value={plugin()?.compose ? "已授权" : "按需授权"} divider={false}/> : null}
      </ListGroup> : <ListGroup title="访问权限" footer={plugin()?.detail || "评论发布方式取决于主机设置。"}>
        <ListRow icon="link" title="Pull Requests" subtitle="跟进变更和合入记录" value="读取"/>
        <ListRow icon="doc" title="Issues" subtitle="跟进问题与讨论" value="读取"/>
        {!plugin()?.readOnly ? <ListRow icon="chat" title="评论与 Review" subtitle="发布评论或审查意见"
          value={plugin()?.cliAuthor ? "需确认" : "需写入权限"} divider={!!plugin()?.createDraft || !!plugin()?.allowMerge}/> : null}
        {plugin()?.createDraft ? <ListRow icon="doc" title="创建草稿 PR" subtitle="在新分支提交修复" value="需确认" divider={!!plugin()?.allowMerge}/> : null}
        {plugin()?.allowMerge ? <ListRow icon="link" title="合并到 main" subtitle="仅限通过检查和人工审批的提交" value="需确认" divider={false}/> : null}
      </ListGroup>}
      {!google && typeof data()?.quietDrafts === "boolean" ? <ListGroup title="主动提醒"
        footer="只记录时，草稿会保留在自动化里，转为待审阅后再提醒。">
        <ListRow title="草稿 PR" icon="bell" testID="quiet-drafts" value={data()?.quietDrafts ? "只记录" : "提醒我"}
          divider={false} onPress={() => void run(async () => {
            await p.session.api("preferences", { quietDrafts: !data()?.quietDrafts });
            await refresh(0);
          })}/>
      </ListGroup> : null}
      {google && state().connected && plugin()?.tracking ? <ListGroup title="等待回信"
        footer={data()?.tracking ? "选择一封发件，持续留意回信，或约定明早核对一次。" :
          "选择一封已发送邮件，明早还没收到回信时，会在主对话提醒你。"}>
        <ListRow title={sent() ? "收起最近发件" : "从最近发件中选择"} icon="mail" testID="show-sent"
          onPress={toggleSent} divider={!!sent()}/>
        {sent()?.length === 0 ? <ListRow title="没有最近发件" divider={false}/> : null}
        {sent()?.map((m, index) => {
          const watch = data()?.watches?.find(w => w.thread === m.thread);
          const ongoing = data()?.tracking?.find(w => w.thread === m.thread && w.owner === m.owner);
          return <ListRow title={m.title} subtitle={m.to + " · " + new Date(m.at).toLocaleDateString()}
            testID={"track-sent-" + index} value={ongoing ? "停止跟进" : watch ? "取消跟进" : "跟进"} valueTone="link"
            divider={index !== sent()!.length - 1} onPress={() => void selectMail(m, !!watch, ongoing?.id)}/>;
        })}
      </ListGroup> : null}
      {google && (state().connect === "search" || plugin()?.detail?.startsWith("收件箱搜索")) ?
        <Copy size={13} muted class="px-4">Google 的搜索权限允许读取完整邮件。毕方只获取邮件头。</Copy> : null}
      {scope() && scope() !== "未登录" && scope() !== "未配置" ? <ListGroup title="连接信息">
        <ListRow title={google ? "账号" : "仓库"} subtitle={scope()} divider={!!plugin()?.checked}/>
        {plugin()?.checked ? <ListRow title="最近检查" subtitle={new Date(plugin()!.checked!).toLocaleString()} divider={false}/> : null}
      </ListGroup> : null}
      {google && plugin()?.detail ? <Copy size={13} muted class="px-4">{plugin()?.detail}</Copy> : null}
      {plugin()?.error ? <Feedback tone="warning" message={plugin()!.error!}/> : null}
      {data() && !plugin() ? <Feedback tone="warning" message={"主机未提供 " + item.name + " 服务"}/> : null}
      {warning() && !hostOpen() ? <Feedback tone="warning" message={warning()}/> : null}
      <View class="grow justify-end gap-3 pt-3">
        {!data() ? <Copy size={14} muted class="text-center">首次连接需设置自动化主机，完成后会自动继续。</Copy> : null}
        <Action testID={`connector-connect-${id}`} variant={state().connected ? "secondary" : "primary"}
          busy={busy()} title={cta()} onPress={start}/>
        {state().connect || !data() ? <Copy size={13} muted class="text-center">{google ? "通过 Google 官方页面授权" : "由主机配置的 GitHub App 提供访问权限"}</Copy> : null}
        {state().connected && !plugin()?.readOnly && !plugin()?.cliAuthor ? <Action variant="quiet" disabled={busy()}
          title={google ? "在 Google 管理或撤销授权" : access.github}
          onPress={() => {
            const route = navigation.routes().at(-1);
            void run(async () => {
              if (!google) return authorize("github", () => navigation.routes().at(-1) === route);
              await p.session.manageGoogle();
            });
          }}/> : null}
      </View>
    </Scroll>
    {hostOpen() ? <HostSetup service={id} session={p.session} close={() => hostOpen.set(false)}/> : null}
  </Screen>;
}

export function PluginsScreen(p: { setupHost?: boolean }) {
  const session = hostSession;
  const { data, warning } = session;
  const hostOpen = signal(!!p.setupHost);
  const online = () => appState().devices.filter(device => device.online && !device.presenceUnknown && device.awarenessEnabled !== false).length;
  return <Screen large title="连接器" back={() => navigation.pop()}>
    <Scroll class="flex-1" contentClass="px-5 pt-1 pb-10 gap-7">
      <Copy size={15} muted>管理毕方可以访问的外部服务。</Copy>
      {warning() && !hostOpen() ? <Feedback tone="warning" message={warning()}/> : null}
      <ListGroup title="外部服务">
        {(["github", "gmail"] as const).map(id => <ListRow testID={`connector-${id}`}
          title={catalog[id].name} subtitle={catalog[id].subtitle} leading={<ServiceIcon service={id}/>}
          value={serviceState(data(), id).label} divider={id !== "gmail"}
          onPress={() => navigation.push({ name: "connector_detail", service: id, session })}/>)}
      </ListGroup>
      <ListGroup title="运行环境" footer="电脑处理即时任务。主机负责远端对话、监控和晨报。">
        <ListRow title="已连接电脑" icon="laptop" value={online() ? online() + " 台在线" : "未连接"}
          onPress={() => navigation.push({ name: "settings_account" })}/>
        <ListRow testID="connector-host-settings" title="自动化主机" icon="server"
          value={data() ? "已连接" : session.remote() ? "需重新连接" : "未配置"} divider={!!data() || session.remote()}
          onPress={() => { warning.set(""); hostOpen.set(true); }}/>
        {data() || session.remote() ? <ListRow title="断开主机" testID="disconnect-host" icon="link"
          subtitle="停止同步，主对话恢复使用本机配置" divider={false} onPress={() => session.disconnect()}/> : null}
      </ListGroup>
      {session.remote() && data()?.chat?.model ? <ListGroup title="主对话" footer="主对话保存在这台主机上。本机原有聊天记录不会上传。">
        <ListRow title="远端毕方" subtitle={data()?.chat?.model} icon="chat" value="进入对话"
          testID="host-open-chat" divider={false} onPress={() => openChat()}/>
      </ListGroup> : null}

      {data() ? <ListGroup title="自动化" footer="本次连接期间，通知会显示仓库名和任务标题。">
        <ListRow testID="connector-activity" title={data()?.briefing ? "晨报与任务记录" : "每日晨报与任务记录"} icon="bell"
          value={data()?.jobs.length ? data()!.jobs.length + " 项" : data()?.digest?.day}
          onPress={() => navigation.push({ name: "automation_activity", session })}/>
        <ListRow title={data()?.tracking ? "任务与跟进通知" : "GitHub 任务通知"} icon="link" value={session.alerts() ? "已开启" : "开启"}
          testID="github-alerts" divider={false} onPress={session.toggleAlerts}/>
      </ListGroup> : null}
    </Scroll>
    {hostOpen() ? <HostSetup session={session} enterChat={p.setupHost} close={() => hostOpen.set(false)}/> : null}
  </Screen>;
}

export function AutomationActivity(p: { session: ConnectorSession }) {
  const { data, busy, warning, run, api, refresh, authorize, offset } = p.session;
  effect(() => () => {
    if (offset()) {
      offset.set(0);
      data.set(p.session.latest());
    }
  });
  const connected = computed(() => !!data());
  const hasTracking = computed(() => !!data()?.tracking?.length);
  const confirm = signal<Job | null>(null);
  const hostOpen = signal(false);
  function connect(provider: Provider) {
    const route = navigation.routes().at(-1);
    void run(() => authorize(provider, () => navigation.routes().at(-1) === route));
  }
  function act(job: Job, action: string) {
    void run(async () => {
      await api("jobs/" + job.id + "/" + action, { revision: job.revision });
      await refresh();
    });
  }

  return <Screen large title="自动化" back={() => navigation.pop()}>
    <Scroll class="flex-1" contentClass="px-5 pt-2 pb-10 gap-5">
      {warning() && !hostOpen() ? <Feedback tone="warning" message={warning()}/> : null}
      {!connected() ? <Action title="重新连接主机" onPress={() => hostOpen.set(true)}/> : <View class="gap-3">
        {data()?.briefing ? <BriefingRow session={p.session} plan={data()!.briefing!}/> : data()?.digest ? <View class="rounded-[14px] bg-card ios:bg-grouped-row p-4 gap-2">
          <View class="flex-row items-center justify-between gap-2">
            <View class="flex-row items-center gap-2"><ControlIcon name="bell" size={17} tone="muted"/><Copy bold size={16}>每日晨报</Copy></View>
            <Copy size={12} muted>{data()!.digest!.day}</Copy>
          </View>
          <Copy size={14}>{data()!.digest!.body}</Copy>
          <Copy size={12} muted>由主机生成。推送需在主机上另行配置。</Copy>
        </View> : null}

        {hasTracking() ? <TrackingList session={p.session}/> : null}
        {data()?.watches?.length ? <ListGroup title={data()?.tracking ? "定时提醒" : "正在跟进"}>
          {data()?.watches?.map((w, i) => <ListRow title={w.title || w.target || "Gmail 邮件"}
            subtitle={new Date(w.due).toLocaleString()} value="取消提醒" divider={i !== data()!.watches!.length - 1}
            onPress={() => void run(async () => {
              await api("unfollow", { thread: w.thread, number: w.number });
              await refresh();
            })}/>)}
        </ListGroup> : null}
        <View class="flex-row items-center justify-between px-1">
          <Copy size={13} muted>最近活动</Copy>
          <Action testID="plugin-refresh" variant="quiet" title="刷新" busy={busy()} onPress={() => void run(() => refresh())}/>
        </View>
        {!data()?.jobs.length ? <Copy muted size={14}>暂无任务</Copy> : null}
        {data()?.jobs.length ? <ListGroup>
          {data()?.jobs.map((job, index) => <View class={`gap-2 mx-4 py-4 ${index ? "border-t border-border ios:border-separator" : ""}`}>
            <Copy bold size={13} class="text-obf-link">{job.local ? "本地提报" : labels[job.status]}</Copy>
            <Copy bold size={16}>{job.title}</Copy>
            <Copy size={13} muted>{job.target}</Copy>
            {job.body ? <Copy size={14}>{job.body}</Copy> : null}
            {job.status === "ready" || job.kind === "pr" && job.head ? <Action title={job.status === "ready" ? "查看任务" : "审阅详情"}
              variant="primary" onPress={() => navigation.push({ name: "code_task", id: job.id, session: p.session })}/> : null}
            {job.repairOptions && job.status !== "ready" ? <Action testID="review-repair" title={job.repair?.number ? "查看草稿 PR" : job.repair ? "查看修改" : "修复建议"}
              variant="primary" onPress={() => navigation.push({ name: "repair", id: job.id, session: p.session })}/> : null}
            {job.thread && !data()?.watches?.some(w => w.thread === job.thread) ? <Action title="明早核对这条往来"
              disabled={busy()} onPress={() => void run(async () => {
                await api("follow", { thread: job.thread });
                await refresh();
              })}/> : null}
            {job.error ? <Feedback tone="warning" message={job.error}/> : null}
            {job.connect ? <Action title={access[job.connect]} disabled={busy()} onPress={() => connect(job.connect!)}/> : null}
            {job.publicationHeld ? <Copy muted size={13}>已暂停对外写入</Copy> : null}
            {job.status === "draft" && !job.readOnly && !job.publicationHeld ? <View class="gap-2">
              <Copy muted size={13}>{"发布账号 · " + job.author}</Copy>
              {confirm() === job ? <View class="flex-row gap-2">
                <Action title="取消" disabled={busy()} onPress={() => confirm.set(null)}/>
                <Action grow title="确认发布评论" variant="primary" disabled={busy()} onPress={() => act(job, "publish")}/>
              </View> : <Action title="发布到 GitHub" disabled={busy()} onPress={() => confirm.set(job)}/>}
            </View> : null}
            {["failed", "needs_permission"].includes(job.status) ? <Action title="继续原任务" disabled={busy()} onPress={() => act(job, "retry")}/> : null}
            <View class="flex-row gap-2">
              <Action title={job.local ? "查看仓库" : job.kind === "mail" ? "查看邮件" : "查看原帖"} grow disabled={busy()}
                onPress={() => void run(async () => { if (!(await openUrl(allowedLink(job.url))).opened) throw new Error("无法打开原文"); })}/>
              {["failed", "needs_permission", "draft", "todo", "uncertain"].includes(job.status) ?
                <Action title={job.status === "todo" ? "完成" : "关闭任务"} variant="quiet" disabled={busy()} onPress={() => act(job, "dismiss")}/> : null}
            </View>
          </View>)}
        </ListGroup> : null}
        {offset() || data()?.jobs.length === 30 ? <View class="flex-row gap-2">
          <Action grow title="上一页" disabled={busy() || !offset()} onPress={() => void run(() => refresh(offset() - 30))}/>
          <Action grow title="下一页" disabled={busy() || data()?.jobs.length !== 30} onPress={() => void run(() => refresh(offset() + 30))}/>
        </View> : null}
      </View>}
    </Scroll>
    {hostOpen() ? <HostSetup session={p.session} close={() => hostOpen.set(false)}/> : null}
  </Screen>;
}
