import { effect, keyboardFrame, lifecycle, openUrl, safeArea, Scroll, signal, View } from "nsh";
import { Button, Sheet } from "nsh/base";
import { navigation } from "../navigation";
import { access, allowedLink, hostOrigin, labels, type Job, type Provider, type Snapshot } from "../domain/plugins";
import { appState, clearAutomationConnection, setAutomationConnection } from "../store";
import { Action, ControlIcon, Copy, Feedback, FormField, ListRow, PageHeader } from "../ui";

type ConnectorId = "github" | "gmail";
const connectorCatalog: {
  id: ConnectorId;
  name: string;
  subtitle: string;
  description: string;
  permissions: { title: string; detail: string; access: string }[];
}[] = [
  {
    id: "github", name: "GitHub",
    subtitle: "跟进合入、PR 与 issue",
    description: "连接 GitHub 后，毕方可以持续记录仓库里的 PR、issue 和已合入变更，在每日晨报里告诉你发生了什么。",
    permissions: [
      { title: "Pull Requests", detail: "读取变更与审查记录", access: "只读" },
      { title: "Issues", detail: "读取问题与讨论", access: "只读" },
      { title: "评论与 Review", detail: "按需申请写入权限", access: "需确认" }
    ]
  },
  {
    id: "gmail", name: "Gmail",
    subtitle: "整理收件箱的新邮件",
    description: "连接 Gmail 后，毕方会记录收件箱里新到的邮件头，并在晨报中列出发件人、主题和到达时间。",
    permissions: [
      { title: "收件箱", detail: "读取新邮件的发件人、主题和到达时间", access: "只读" },
      { title: "邮件搜索", detail: "按条件查找邮件头", access: "只读" }
    ]
  }
];

function connectorPlugin(data: Snapshot | null, id: ConnectorId) {
  return data?.plugins.find(item => item.name.toLowerCase() === id);
}

function providerLogo(id: ConnectorId, size = 36) {
  return <View class="rounded-xl bg-secondary items-center justify-center" style={{ width: size, height: size }}>
    <ControlIcon name={id} size={size * 0.62} tone="default"/>
  </View>;
}

export function PluginsScreen() {
  const address = signal("");
  const token = signal("");
  const busy = signal(false);
  const warning = signal("");
  const data = signal<Snapshot | null>(null);
  const confirm = signal("");
  const offset = signal(0);
  const returning = signal<"opening" | "away" | null>(null);
  const selectedConnector = signal<ConnectorId | null>(null);
  const hostOpen = signal(false);

  async function run(work: () => Promise<void>) {
    if (busy()) return;
    busy.set(true);
    warning.set("");
    try {
      await work();
    } catch (error) {
      warning.set(error instanceof Error ? error.message : "连接失败，请重试");
    } finally {
      busy.set(false);
    }
  }

  async function api<T>(path: string, body?: object): Promise<T> {
    const res = await fetch(hostOrigin(address()) + "/api/" + path, {
      method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(30000),
      headers: { Authorization: "Bearer " + token().trim(), "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined
    });
    if (res.status === 401) {
      data.set(null);
      token.set("");
      clearAutomationConnection();
      throw new Error("登录失效，请重新输入主机密钥");
    }
    const result = await res.json() as T & { error?: string };
    if (!res.ok) throw new Error(result.error || "主机请求失败，请刷新");
    return result;
  }

  async function refresh(page = offset()) {
    const result = await api<Snapshot>("jobs?offset=" + page);
    if (!Array.isArray(result.jobs) || !Array.isArray(result.plugins)) throw new Error("请核对自动化主机地址");
    const connected = (name: string) => {
      const plugin = result.plugins.find(item => item.name.toLowerCase() === name.toLowerCase());
      return !!plugin && !!plugin.checked && !plugin.error && !plugin.connect;
    };
    setAutomationConnection({ host: true, github: connected("GitHub"), gmail: connected("Gmail") });
    offset.set(page);
    confirm.set("");
    data.set(result);
  }

  function connect(provider: Provider) {
    void run(async () => {
      const result = await api<{ location: string }>("connect/" + provider, {});
      returning.set("opening");
      if (!(await openUrl(allowedLink(result.location, provider))).opened) {
        returning.set(null);
        throw new Error("无法打开授权页面");
      }
    });
  }

  async function loginHost() {
    await run(async () => {
      await refresh(0);
      hostOpen.set(false);
      selectedConnector.set(null);
    });
  }

  function connectorStatus(id: ConnectorId) {
    const plugin = connectorPlugin(data(), id);
    if (!data()) return "available" as const;
    if (plugin?.error) return "error" as const;
    if (plugin?.connect) return "permission" as const;
    return plugin?.checked ? "connected" as const : "available" as const;
  }

  function openConnector(id: ConnectorId) {
    selectedConnector.set(id);
  }

  function startConnector(id: ConnectorId) {
    const plugin = connectorPlugin(data(), id);
    if (!data()) {
      selectedConnector.set(null);
      hostOpen.set(true);
      return;
    }
    if (plugin?.connect) {
      connect(plugin.connect);
      return;
    }
    selectedConnector.set(null);
  }

  effect(() => {
    if (returning() === "opening" && lifecycle() !== "active") returning.set("away");
    if (returning() === "away" && lifecycle() === "active" && !busy()) {
      returning.set(null);
      void run(() => refresh());
    }
  });

  effect(() => {
    if (!data() || lifecycle() !== "active") return;
    const timer = setInterval(() => {
      if (!busy()) void run(() => refresh(offset()));
    }, 60000);
    return () => clearInterval(timer);
  });

  function act(job: Job, action: string) {
    void run(async () => {
      await api("jobs/" + job.id + "/" + action, { revision: job.revision });
      await refresh();
    });
  }

  const selected = () => connectorCatalog.find(item => item.id === selectedConnector());

  return <View class="flex-1 bg-background" style={{ paddingBottom: keyboardFrame().height }}>
    <PageHeader title="连接器" back={() => navigation.pop()}/>
    <Scroll class="flex-1" keyboardShouldPersistTaps="handled" contentClass="px-4 pt-1 pb-12 gap-6">
      {warning() ? <Feedback tone="warning" message={warning()}/> : null}

      <Copy size={14} muted>管理毕方可以访问的外部服务。</Copy>

      <View class="gap-2">
        <Copy size={13} muted class="px-1">外部服务</Copy>
        <View class="rounded-2xl border border-border bg-card overflow-hidden">
          {connectorCatalog.map((item, index) => {
            const status = connectorStatus(item.id);
            return <ListRow testID={`connector-${item.id}`} title={item.name} subtitle={item.subtitle}
              leading={providerLogo(item.id)} value={status === "connected" ? "已连接" : status === "error" ? "异常" : "未连接"}
              valueTone={status === "connected" ? "link" : status === "error" ? "warning" : "muted"}
              divider={index < connectorCatalog.length - 1} onPress={() => openConnector(item.id)}/>;
          })}
        </View>
      </View>

      <View class="gap-2">
        <Copy size={13} muted class="px-1">执行环境</Copy>
        <View class="rounded-2xl border border-border bg-card overflow-hidden">
          <ListRow title="已连接电脑" subtitle="处理即时任务" icon="laptop"
            value={appState().devices.some(device => device.online && !device.presenceUnknown) ? "已连接" : "未连接"}
            valueTone={appState().devices.some(device => device.online && !device.presenceUnknown) ? "link" : "muted"}
            onPress={() => navigation.push({ name: "settings_account" })}/>
          <ListRow testID="connector-host-settings" title="自动化主机" subtitle="运行后台任务" icon="server"
            value={data() ? "已连接" : "未配置"} valueTone={data() ? "link" : "muted"} divider={false}
            onPress={() => hostOpen.set(true)}/>
        </View>
        <Copy size={13} muted>后台任务需要可用的自动化主机。即时任务可通过已连接的电脑处理。</Copy>
      </View>

      <View class="gap-3">
        <Copy size={13} muted class="px-1">自动化</Copy>
        {data()?.digest ? <View class="rounded-2xl border border-border bg-card p-4 gap-2">
          <View class="flex-row items-center justify-between gap-2">
            <View class="flex-row items-center gap-2"><ControlIcon name="bell" size={17} tone="muted"/><Copy bold size={16}>每日晨报</Copy></View>
            <Copy size={12} muted>{data()!.digest!.day}</Copy>
          </View>
          <Copy size={14}>{data()!.digest!.body}</Copy>
          <Copy size={12} muted>自动化主机生成。连接通知 webhook 后，可以转发到你的推送服务。</Copy>
        </View> : <Copy size={13} muted>连接自动化主机后，这里会显示每日晨报和后台任务记录。</Copy>}

      {data() ? <View class="gap-3">
        <View class="flex-row items-center justify-between px-1">
          <Copy bold size={17}>最近活动</Copy>
          <Action testID="plugin-refresh" title="刷新" busy={busy()} onPress={() => void run(() => refresh())}/>
        </View>
        {!data()?.jobs.length ? <Copy muted size={14}>暂无任务</Copy> : null}
        {data()?.jobs.map(job => <View class="gap-2 rounded-2xl p-4 bg-card border border-border">
          <Copy bold size={13} class="text-obf-link">{labels[job.status]}</Copy>
          <Copy bold size={16}>{job.title}</Copy>
          <Copy size={13} muted>{job.target}</Copy>
          {job.body ? <Copy size={14}>{job.body}</Copy> : null}
          {job.error ? <Feedback tone="warning" message={job.error}/> : null}
          {job.connect ? <Action title={access[job.connect]} disabled={busy()} onPress={() => connect(job.connect!)}/> : null}
          {job.status === "draft" ? <View class="gap-2">
            <Copy muted size={13}>{"发布账号 · " + job.author}</Copy>
            {confirm() === job.revision ? <View class="flex-row gap-2">
              <Action title="取消" disabled={busy()} onPress={() => confirm.set("")}/>
              <Action grow title="确认发布评论" variant="primary" disabled={busy()} onPress={() => act(job, "publish")}/>
            </View> : <Action title="发布到 GitHub" disabled={busy()} onPress={() => confirm.set(job.revision)}/>}
          </View> : null}
          {["failed", "needs_permission"].includes(job.status) ? <Action title="继续原任务" disabled={busy()} onPress={() => act(job, "retry")}/> : null}
          <View class="flex-row gap-2">
            <Action title={job.kind === "mail" ? "查看邮件" : "查看原帖"} grow disabled={busy()}
              onPress={() => void run(async () => { if (!(await openUrl(allowedLink(job.url))).opened) throw new Error("无法打开原文"); })}/>
            {["failed", "needs_permission", "draft", "todo", "uncertain"].includes(job.status) ?
              <Action title={job.status === "todo" ? "完成" : "关闭任务"} variant="quiet" disabled={busy()} onPress={() => act(job, "dismiss")}/> : null}
          </View>
        </View>)}
        {offset() || data()?.jobs.length === 30 ? <View class="flex-row gap-2">
          <Action grow title="上一页" disabled={busy() || !offset()} onPress={() => void run(() => refresh(offset() - 30))}/>
          <Action grow title="下一页" disabled={busy() || data()?.jobs.length !== 30} onPress={() => void run(() => refresh(offset() + 30))}/>
        </View> : null}
      </View> : null}
      </View>
    </Scroll>

    <Sheet open={!!selectedConnector()} side="bottom" closeOnSwipe accessibilityLabel="连接器详情"
      onOpenChange={event => { if (!event.open) selectedConnector.set(null); }} popupClass="bg-card rounded-t-3xl border-t border-border">
      {selected() ? <View class="px-5 pt-4 gap-4" style={{ paddingBottom: Math.max(20, safeArea().bottom + 12) }}>
        <View class="flex-row items-start gap-3">
          {providerLogo(selected()!.id, 48)}
          <View class="min-w-0 flex-1 gap-1">
            <Copy bold size={20}>{selected()!.name}</Copy>
            <Copy size={13} muted>{connectorStatus(selected()!.id) === "connected" ? "已连接" : "未连接"}</Copy>
          </View>
          <Button accessibilityLabel="关闭详情" onPress={() => selectedConnector.set(null)} class="h-10 w-10 rounded-full bg-secondary items-center justify-center active:opacity-70">
            <ControlIcon name="close" size={16}/>
          </Button>
        </View>
        <Copy size={14} muted>{selected()!.description}</Copy>
        <View class="border-t border-border pt-3 gap-1">
          <Copy bold size={15}>访问权限</Copy>
          {selected()!.permissions.map(permission => <View class="flex-row items-center gap-3 py-2">
            <ControlIcon name={permission.title === "Pull Requests" ? "link" : permission.title === "Issues" ? "alert" : permission.title === "评论与 Review" ? "chat" : "mail"} size={19} tone="muted"/>
            <View class="min-w-0 flex-1 gap-0.5"><Copy size={14} bold>{permission.title}</Copy><Copy size={12} muted>{permission.detail}</Copy></View>
            <Copy size={12} muted>{permission.access}</Copy>
          </View>)}
        </View>
        {selected()!.id === "github" ? <View class="border-t border-border pt-3 flex-row items-center gap-2"><ControlIcon name="shield" size={17} tone="muted"/><Copy size={13} muted>发布评论前，毕方会请求你的确认。</Copy></View> : null}
        {connectorPlugin(data(), selected()!.id)?.detail ? <Copy size={12} muted>{connectorPlugin(data(), selected()!.id)!.detail}</Copy> : null}
        {connectorStatus(selected()!.id) === "error" ? <Feedback tone="warning" message={connectorPlugin(data(), selected()!.id)?.error || "连接器暂不可用"}/> : null}
        <Action testID={`connector-connect-${selected()!.id}`} variant={connectorStatus(selected()!.id) === "connected" ? "secondary" : "primary"}
          disabled={connectorStatus(selected()!.id) === "connected" || busy()}
          busy={busy()} title={connectorStatus(selected()!.id) === "connected" ? "已连接" : connectorStatus(selected()!.id) === "permission" ? access[connectorPlugin(data(), selected()!.id)!.connect!] : data() ? "连接" : "先连接自动化主机"}
          onPress={() => startConnector(selected()!.id)}/>
        <Copy size={12} muted class="text-center">通过 {selected()!.name} 官方页面授权</Copy>
      </View> : null}
    </Sheet>

    <Sheet open={hostOpen()} side="bottom" closeOnSwipe accessibilityLabel="连接自动化主机"
      onOpenChange={event => { if (!event.open) hostOpen.set(false); }} popupClass="bg-card rounded-t-3xl border-t border-border">
      <View class="px-5 pt-4 gap-4" style={{ paddingBottom: Math.max(20, safeArea().bottom + 12) }}>
        <View class="flex-row items-start gap-3">
          <View class="h-11 w-11 rounded-2xl bg-secondary items-center justify-center"><ControlIcon name="laptop" size={19} tone="link"/></View>
          <View class="min-w-0 flex-1 gap-1">
            <Copy bold size={19}>连接自动化主机</Copy>
            <Copy size={13} muted>主机负责轮询 Gmail、接收 GitHub webhook，并在早上生成晨报。</Copy>
          </View>
          <Button accessibilityLabel="关闭主机设置" onPress={() => hostOpen.set(false)} class="h-10 w-10 rounded-full bg-secondary items-center justify-center active:opacity-70"><ControlIcon name="close" size={16}/></Button>
        </View>
        <FormField testID="plugin-host" label="主机地址" value={address()} placeholder="https://"
          onChange={value => { if (!busy()) { address.set(value); token.set(""); } }}/>
        <FormField testID="plugin-token" label="主机密钥" masked value={token()}
          onChange={value => { if (!busy()) token.set(value); }}/>
        <Action testID="plugin-login" variant="primary" title={data() ? "保存并刷新" : "连接主机"} busy={busy()}
          disabled={!address().trim() || !token().trim()} onPress={() => void loginHost()}/>
        <Copy size={12} muted>密钥只在本页内存中使用。主机需要配置 HTTPS、Gmail/GitHub 凭据和每日晨报时间。</Copy>
      </View>
    </Sheet>
  </View>;
}
