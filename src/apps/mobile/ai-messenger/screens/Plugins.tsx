import { effect, keyboardFrame, lifecycle, openUrl, Scroll, signal, View } from "nsh";
import { navigation } from "../navigation";
import { access, allowedLink, hostOrigin, labels, type Job, type Provider, type Snapshot } from "../domain/plugins";
import { clearAutomationConnection, setAutomationConnection } from "../store";
import { Action, Copy, Feedback, FormField, PageHeader } from "../ui";

export function PluginsScreen() {
  const address = signal("");
  const token = signal("");
  const busy = signal(false);
  const warning = signal("");
  const data = signal<Snapshot | null>(null);
  const confirm = signal("");
  const offset = signal(0);
  const returning = signal<"opening" | "away" | null>(null);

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

  return <View class="flex-1 bg-background" style={{ paddingBottom: keyboardFrame().height }}>
    <PageHeader title="插件与自动化" back={() => navigation.pop()}/>
    <Scroll class="flex-1" keyboardShouldPersistTaps="handled" contentClass="px-4 pt-2 pb-12 gap-4">
      {warning() ? <Feedback tone="warning" message={warning()}/> : null}
      {!data() ? <View class="gap-4">
        <View class="gap-1">
          <Copy bold size={20}>GitHub 和 Gmail</Copy>
          <Copy size={13} muted>当前优先通过已连接电脑处理，需要浏览器或仓库时由毕方下发任务，并在执行前请你确认。</Copy>
        </View>
        <View class="rounded-2xl border border-border bg-card p-4 gap-2.5">
          <Copy bold size={16}>先连接一台 OpenBitFun 电脑</Copy>
          <Copy size={13} muted>在电脑上登录 GitHub 或 Gmail 后，毕方可以查找对应会话并继续处理。云端自动化服务以后再接入。</Copy>
          <Action title="去连接电脑" variant="primary" onPress={() => navigation.push({ name: "settings_account" })}/>
        </View>
        <View class="rounded-2xl border border-border bg-card p-4 gap-2.5">
          <View class="flex-row items-center gap-3">
            <View class="h-10 w-10 rounded-xl bg-secondary items-center justify-center"><Copy bold size={16}>GH</Copy></View>
            <View class="min-w-0 flex-1 gap-0.5">
              <Copy bold size={16}>GitHub</Copy>
              <Copy size={12} muted>审视 PR / issue，发布前再次确认</Copy>
            </View>
          </View>
          <Action title="通过已连接电脑处理" onPress={() => navigation.push({ name: "settings_account" })}/>
        </View>
        <View class="rounded-2xl border border-border bg-card p-4 gap-2.5">
          <View class="flex-row items-center gap-3">
            <View class="h-10 w-10 rounded-xl bg-secondary items-center justify-center"><Copy bold size={16}>G</Copy></View>
            <View class="min-w-0 flex-1 gap-0.5">
              <Copy bold size={16}>Gmail</Copy>
              <Copy size={12} muted>读取收件箱邮件头，按需申请更深权限</Copy>
            </View>
          </View>
          <Action title="通过已连接电脑处理" onPress={() => navigation.push({ name: "settings_account" })}/>
        </View>
        <Copy bold size={17}>已有自动化服务？</Copy>
        <Copy size={13} muted>下面的主机入口保留给后续云端插件服务或开发环境。当前使用远控电脑时不需要填写。</Copy>
        <FormField testID="plugin-host" label="主机地址" value={address()} placeholder="https://"
          onChange={value => { if (!busy()) { address.set(value); token.set(""); } }}/>
        <FormField testID="plugin-token" label="主机密钥" masked value={token()}
          onChange={value => { if (!busy()) token.set(value); }}/>
        <Action testID="plugin-login" variant="primary" title="登录主机" busy={busy()}
          disabled={!address().trim() || !token().trim()} onPress={() => void run(() => refresh(0))}/>
        <Copy size={13} muted>连接主机后，上面的 GitHub 和 Gmail 按钮会变成真实登录入口。密钥仅在此页使用，离开页面后已启用的任务仍在主机运行。</Copy>
      </View> : <View class="gap-3">
        <View class="flex-row items-center gap-2">
          <Copy muted size={13} lines={1} class="flex-1">{address()}</Copy>
          <Action title="退出" variant="quiet" disabled={busy()} onPress={() => { data.set(null); token.set(""); clearAutomationConnection(); }}/>
          <Action testID="plugin-refresh" title="刷新" busy={busy()} onPress={() => void run(() => refresh())}/>
        </View>
        {data()?.plugins.map(plugin => <View class="gap-2 pb-4 border-b border-border">
          <Copy bold size={16}>{plugin.name}</Copy>
          <Copy size={14}>{plugin.scope}</Copy>
          <Copy size={13} muted>{plugin.detail}</Copy>
          {plugin.checked ? <Copy muted size={12}>{"上次检查 " + new Date(plugin.checked).toLocaleString()}</Copy> : null}
          {plugin.error ? <Feedback tone="warning" message={plugin.error}/> : null}
          {plugin.connect ? <Action title={access[plugin.connect]} disabled={busy()} onPress={() => connect(plugin.connect!)}/> : null}
        </View>)}
        {data()?.digest ? <View class="rounded-2xl border border-border bg-card p-4 gap-2">
          <View class="flex-row items-center justify-between gap-2">
            <Copy bold size={16}>每日晨报</Copy>
            <Copy size={12} muted>{data()!.digest!.day}</Copy>
          </View>
          <Copy size={14}>{data()!.digest!.body}</Copy>
          <Copy size={12} muted>自动化主机生成。进入本页时刷新，连接通知 webhook 后可转发到你的推送服务。</Copy>
        </View> : null}
        <Copy bold size={17}>任务记录</Copy>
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
          {["failed", "needs_permission"].includes(job.status) ?
            <Action title="继续原任务" disabled={busy()} onPress={() => act(job, "retry")}/> : null}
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
      </View>}
    </Scroll>
  </View>;
}
