import { effect, keyboardFrame, lifecycle, openUrl, safeArea, Scroll, signal, View } from "nsh";
import { Button, Input, Sheet } from "nsh/base";
import { navigation } from "../navigation";
import { access, allowedLink, hostOrigin, labels, type Job, type Provider, type Snapshot } from "../domain/plugins";
import { clearAutomationConnection, setAutomationConnection } from "../store";
import { Action, ControlIcon, Copy, Feedback, FormField, PageHeader, SegmentedControl } from "../ui";

type ConnectorId = "github" | "gmail";
type ConnectorTab = "全部" | "已连接";

const connectorTabs = ["全部", "已连接"] as const;
const connectorCatalog: {
  id: ConnectorId;
  name: string;
  mark: string;
  category: string;
  subtitle: string;
  description: string;
  capabilities: string[];
}[] = [
  {
    id: "github", name: "GitHub", mark: "GH", category: "效率提升",
    subtitle: "跟进合入、PR 与 issue",
    description: "连接 GitHub 后，毕方可以持续记录仓库里的 PR、issue 和已合入变更，在每日晨报里告诉你发生了什么。",
    capabilities: ["监听已合入 PR", "读取 PR / issue", "发布前确认评论"]
  },
  {
    id: "gmail", name: "Gmail", mark: "G", category: "效率提升",
    subtitle: "整理收件箱的新邮件",
    description: "连接 Gmail 后，毕方会记录收件箱里新到的邮件头，并在晨报中列出发件人、主题和到达时间。",
    capabilities: ["监听收件箱", "显示发件人和主题", "按条件搜索"]
  }
];

function connectorPlugin(data: Snapshot | null, id: ConnectorId) {
  return data?.plugins.find(item => item.name.toLowerCase() === id);
}

function brandClass(id: ConnectorId) {
  return id === "github" ? "bg-foreground" : "bg-secondary";
}

function brandTextClass(id: ConnectorId) {
  return id === "github" ? "text-background" : "text-foreground";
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
  const search = signal("");
  const tab = signal<ConnectorTab>("全部");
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

  const visibleConnectors = () => connectorCatalog.filter(item => {
    const value = search().trim().toLowerCase();
    const matchesSearch = !value || [item.name, item.subtitle, item.description].join(" ").toLowerCase().includes(value);
    const matchesTab = tab() === "全部" || connectorStatus(item.id) === "connected";
    return matchesSearch && matchesTab;
  });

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
    <PageHeader title="连接器" subtitle="把外部服务接进毕方" back={() => navigation.pop()}/>
    <Scroll class="flex-1" keyboardShouldPersistTaps="handled" contentClass="px-4 pt-2 pb-12 gap-4">
      {warning() ? <Feedback tone="warning" message={warning()}/> : null}

      <View class="gap-3">
        <View class="gap-1">
          <Copy bold size={22}>连接器</Copy>
          <Copy size={13} muted>连接你每天使用的服务，让毕方帮你留意重要变化。</Copy>
        </View>
        <View class="h-12 rounded-2xl border border-border bg-card px-3.5 flex-row items-center gap-2">
          <ControlIcon name="search" size={17} tone="muted"/>
          <Input testID="connector-search" accessibilityLabel="搜索连接器" value={search()} placeholder="搜索连接器"
            onChange={({ value }) => search.set(value)} class="flex-1 text-foreground"/>
        </View>
        <SegmentedControl options={connectorTabs} value={tab()} onChange={next => tab.set(next)}/>
      </View>

      <View class="gap-2">
        <View class="flex-row items-center justify-between px-1">
          <Copy bold size={14}>效率提升</Copy>
          <Copy size={12} muted>{visibleConnectors().length + " 个连接器"}</Copy>
        </View>
        {!visibleConnectors().length ? <View class="rounded-2xl border border-border bg-card p-5 items-center gap-1.5">
          <ControlIcon name="search" size={22} tone="muted"/>
          <Copy bold size={15}>没有匹配的连接器</Copy>
          <Copy size={13} muted>换个关键词，或切回“全部”。</Copy>
        </View> : visibleConnectors().map(item => {
          const status = connectorStatus(item.id);
          return <View testID={`connector-${item.id}`} role="button" focusable onPress={() => openConnector(item.id)}
            class="rounded-3xl border border-border bg-card p-4 gap-3 active:bg-secondary">
            <View class="flex-row items-center gap-3">
              <View class={`h-12 w-12 rounded-2xl items-center justify-center ${brandClass(item.id)}`}>
                <Copy bold size={15} class={brandTextClass(item.id)}>{item.mark}</Copy>
              </View>
              <View class="min-w-0 flex-1 gap-0.5">
                <View class="flex-row items-center gap-2">
                  <Copy bold size={16}>{item.name}</Copy>
                  {status === "connected" ? <View class="rounded-full bg-accent px-2 py-0.5"><Copy size={11} bold class="text-accent-foreground">已连接</Copy></View> : null}
                </View>
                <Copy size={13} muted lines={1}>{item.subtitle}</Copy>
              </View>
              <ControlIcon name="chevron" size={17} tone="muted"/>
            </View>
            <View class="flex-row flex-wrap gap-1.5">
              {item.capabilities.slice(0, 2).map(capability => <View class="rounded-full bg-secondary px-2.5 py-1">
                <Copy size={11} muted>{capability}</Copy>
              </View>)}
            </View>
          </View>;
        })}
      </View>

      <View class="rounded-3xl border border-border bg-card p-4 gap-3">
        <View class="flex-row items-center gap-3">
          <View class="h-10 w-10 rounded-2xl bg-secondary items-center justify-center"><ControlIcon name="laptop" size={19} tone="link"/></View>
          <View class="min-w-0 flex-1 gap-0.5">
            <Copy bold size={16}>自动化主机</Copy>
            <Copy size={13} muted lines={2}>{data() ? "已连接，后台监控和每日晨报正在运行" : "连接后启用后台监控和每日晨报"}</Copy>
          </View>
          {data() ? <View class="rounded-full bg-accent px-2 py-0.5"><Copy size={11} bold class="text-accent-foreground">在线</Copy></View> : null}
        </View>
        <Action testID="connector-host-settings" title={data() ? "更换主机" : "连接自动化主机"}
          variant={data() ? "secondary" : "primary"} onPress={() => hostOpen.set(true)}/>
      </View>

      {data()?.digest ? <View class="rounded-3xl border border-border bg-card p-4 gap-2">
        <View class="flex-row items-center justify-between gap-2">
          <View class="flex-row items-center gap-2"><ControlIcon name="bell" size={17} tone="link"/><Copy bold size={16}>每日晨报</Copy></View>
          <Copy size={12} muted>{data()!.digest!.day}</Copy>
        </View>
        <Copy size={14}>{data()!.digest!.body}</Copy>
        <Copy size={12} muted>自动化主机生成。连接通知 webhook 后，可以转发到你的推送服务。</Copy>
      </View> : null}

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
    </Scroll>

    <Sheet open={!!selectedConnector()} side="bottom" closeOnSwipe accessibilityLabel="连接器详情"
      onOpenChange={event => { if (!event.open) selectedConnector.set(null); }} popupClass="bg-card rounded-t-3xl border-t border-border">
      {selected() ? <View class="px-5 pt-4 gap-4" style={{ paddingBottom: Math.max(20, safeArea().bottom + 12) }}>
        <View class="flex-row items-start gap-3">
          <View class={`h-14 w-14 rounded-2xl items-center justify-center ${brandClass(selected()!.id)}`}>
            <Copy bold size={17} class={brandTextClass(selected()!.id)}>{selected()!.mark}</Copy>
          </View>
          <View class="min-w-0 flex-1 gap-1">
            <Copy bold size={20}>{selected()!.name}</Copy>
            <Copy size={13} muted>{selected()!.subtitle}</Copy>
          </View>
          <Button accessibilityLabel="关闭详情" onPress={() => selectedConnector.set(null)} class="h-10 w-10 rounded-full bg-secondary items-center justify-center active:opacity-70">
            <ControlIcon name="close" size={16}/>
          </Button>
        </View>
        <Copy size={14}>{selected()!.description}</Copy>
        <View class="rounded-2xl bg-secondary p-3.5 gap-2">
          <Copy bold size={13}>连接后可以</Copy>
          {selected()!.capabilities.map(capability => <View class="flex-row items-center gap-2"><ControlIcon name="check" size={15} tone="link"/><Copy size={13}>{capability}</Copy></View>)}
        </View>
        {connectorPlugin(data(), selected()!.id)?.detail ? <Copy size={12} muted>{connectorPlugin(data(), selected()!.id)!.detail}</Copy> : null}
        {connectorStatus(selected()!.id) === "error" ? <Feedback tone="warning" message={connectorPlugin(data(), selected()!.id)?.error || "连接器暂不可用"}/> : null}
        <Action testID={`connector-connect-${selected()!.id}`} variant={connectorStatus(selected()!.id) === "connected" ? "secondary" : "primary"}
          disabled={connectorStatus(selected()!.id) === "connected" || busy()}
          busy={busy()} title={connectorStatus(selected()!.id) === "connected" ? "已连接" : connectorStatus(selected()!.id) === "permission" ? access[connectorPlugin(data(), selected()!.id)!.connect!] : data() ? "连接" : "先连接自动化主机"}
          onPress={() => startConnector(selected()!.id)}/>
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
