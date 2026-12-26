import { mergeTimeline, type HostTurn, type TimelineItem, type TimelinePage, type Cursor } from "../domain/hostChat";
import { effect, lifecycle, Notifications, openUrl, signal } from "nsh";
import { allowedLink, hostOrigin, taskNotice, type Job, type Provider, type Snapshot } from "../domain/plugins";

// Session credentials and chat continuation never enter the persisted phone archive.
type Credentials = { address: string; token: string };
export type ConnectorSession = ReturnType<typeof createSession>;

function createSession() {
  let credentials: Credentials = { address: "", token: "" };
  let generation = 0;
  const remote = signal(false);
  const goalId = signal<number | null>(null);
  const latest = signal<Snapshot | null>(null);
  const items = signal<TimelineItem[]>([]);
  const older = signal<Cursor | null>(null);
  const syncing = signal(false);
  let submissions = Promise.resolve();
  const chatError = signal("");
  const pending = () => items().flatMap(item => item.turn && ["queued", "running"].includes(item.turn.status) ? [item.turn.id] : []);
  const running = () => pending()[0];
  function resetChat() {
    submissions = Promise.resolve();
    goalId.set(null);
    items.set([]);
    older.set(null);
    chatError.set("");
    syncing.set(false);
  }
  function disconnect(expired = false) {
    generation++;
    resetChat();
    credentials = { address: expired ? credentials.address : "", token: "" };
    data.set(null);
    latest.set(null);
    offset.set(0);
    alerts.set(false);
    returning.set(null);
    warning.set(expired ? "登录失效，请重新输入主机密钥" : "");
    // Never silently route a remote turn through a phone model on auth failure.
    if (!expired) remote.set(false);
  }
  const busy = signal(false);
  const warning = signal("");
  const data = signal<Snapshot | null>(null);
  const offset = signal(0);
  const alerts = signal(false);
  const seen = new Map<string, string>();
  const returning = signal<"opening" | "away" | null>(null);

  async function run(work: () => Promise<unknown>, background = false) {
    if (busy()) return;
    busy.set(true);
    if (!background) warning.set("");
    try {
      await work();
    } catch (error) {
      if (!credentials.token && !background && warning()) return;
      returning.set(null);
      warning.set(error instanceof Error ? error.message : "连接失败，请重试");
    } finally {
      busy.set(false);
    }
  }

  async function api<T>(path: string, body?: object, auth = credentials): Promise<T> {
    const epoch = generation;
    const timeout = AbortSignal.timeout(path.endsWith("/propose") ? 210000 : path === "chat" ? 110000 : 30000);
    const res = await fetch(hostOrigin(auth.address) + "/api/" + path, {
      method: body ? "POST" : "GET", redirect: "error", signal: timeout,
      headers: { Authorization: "Bearer " + auth.token.trim(), "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined
    });
    if (epoch !== generation) throw new Error("主机连接已变更");
    if (res.status === 401) {
      if (auth === credentials) disconnect(true);
      throw new Error("登录失效，请重新输入主机密钥");
    }
    const result = await res.json() as T & { error?: string };
    if (epoch !== generation) throw new Error("主机连接已变更");
    if (!res.ok) throw new Error(result.error || "主机请求失败，请刷新");
    return result;
  }

  async function refresh(page = offset(), auth = credentials, current = () => true) {
    const result = await api<Snapshot>("jobs?offset=" + page, undefined, auth);
    if (!current()) return false;
    if (!Array.isArray(result.jobs) || !Array.isArray(result.plugins)) throw new Error("请核对自动化主机地址");
    const login = auth !== credentials;
    if (login) {
      generation++;
      resetChat();
      alerts.set(false);
      credentials = auth;
      remote.set(!!result.chat?.persistent && !!result.chat.model);
    }
    if (!page) {
      if (latest()?.quietDrafts !== result.quietDrafts && result.quietDrafts) {
        items.set(items().filter(row => !(row.job?.draftPr && row.job.status === "ready")));
      }
      latest.set(result);
    }
    offset.set(page);
    data.set(result);
    if (!page && remote()) await syncHistory();
    warning.set("");
    return true;
  }

  async function openExternal(url: string) {
    returning.set("opening");
    if (!(await openUrl(url)).opened) throw new Error("无法打开授权页面");
  }

  async function authorize(provider: Provider, current = () => true) {
    const result = await api<{ location: string }>("connect/" + provider, {});
    if (!current()) return;
    await openExternal(allowedLink(result.location, provider));
  }

  async function syncHistory(before?: Cursor) {
    if (syncing() || !latest()) return;
    const epoch = generation;
    syncing.set(true);
    try {
      const ids = latest()?.chat?.concurrent ? pending().slice(0, 32) : [];
      const query = before ? "?at=" + before.at + "&before=" + encodeURIComponent(before.key) :
        ids.length ? "?pending=" + ids.join(",") : "";
      const page = await api<TimelinePage>("chat" + query);
      if (generation !== epoch) return;
      if (!before && items().length && page.next && !page.items.some(row => items().some(old => old.key === row.key))) {
        // More than one page arrived while away. Re-page from the newest block.
        older.set(page.next);
        items.set(items().filter(row => row.turn && ["running", "unknown", "queued"].includes(row.turn.status)));
      }
      if (before || !items().length) older.set(page.next);
      items.set(mergeTimeline(items(), page.items));
      for (const turn of page.pending ?? []) upsert(turn);
      chatError.set("");
    } catch {
      if (generation === epoch) chatError.set("未能同步主对话，点此重试");
    } finally {
      if (generation === epoch) syncing.set(false);
    }
  }

  function upsert(turn: HostTurn) {
    items.set(mergeTimeline(items(), [{ key: "turn:" + turn.id, at: turn.created, turn }]));
  }

  async function chat(message: string, retryId?: string) {
    const model = latest()?.chat?.model;
    if (!remote() || !model) return;
    const concurrent = !!latest()?.chat?.concurrent;
    const id = retryId || Date.now().toString(36) + "-" + Math.random().toString(36).slice(2) + "-chat";
    const epoch = generation;
    const turn: HostTurn = { id, model, message, created: Date.now(), status: "queued" };
    upsert(turn);
    // Preserve the order of user instructions. An updated host acknowledges
    // acceptance immediately and generates responses independently.
    const accepted = submissions.then(async () => {
      if (epoch !== generation) return;
      try {
        const result = await api<HostTurn>("chat", { message, id, background: concurrent });
        if (epoch === generation) upsert(result);
      } catch {
        if (epoch !== generation) return;
        upsert({ ...turn, status: "unknown" });
        await syncHistory();
      }
    });
    submissions = accepted;
    await accepted;
    if (epoch === generation && concurrent && !busy()) void run(() => refresh(0), true);
  }

  async function cancel(id = running()) {
    if (!id) return;
    const epoch = generation;
    if (latest()?.chat?.concurrent) await submissions;
    if (generation !== epoch) return;
    try {
      await api("chat/cancel", { id });
    } catch (error) {
      if (generation === epoch) warning.set(error instanceof Error ? error.message : "未能停止，请刷新");
    }
    if (generation === epoch) await syncHistory();
  }

  function job(id: string) {
    return data()?.jobs.find(item => item.id === id) ?? items().find(item => item.job?.id === id)?.job;
  }

  function track(input: { action: "start"; thread: string; owner: string } |
    { action: "start"; number: number; url: string } | { action: "stop"; id: string }) {
    return run(async () => {
      await api("tracking", input);
      await refresh();
    });
  }

  function toggleAlerts() {
    if (alerts()) return alerts.set(false);
    void run(async () => {
      if (await Notifications.requestPermission() !== "granted") throw new Error("请在系统设置里允许毕方发送通知");
      alerts.set(true);
    });
  }

  function watch(openJob: (job: Job) => void, openTimeline: () => void) {
    effect(() => () => disconnect());
    effect(() => {
      if (returning() === "opening" && lifecycle() !== "active") returning.set("away");
      if (returning() === "away" && lifecycle() === "active" && !busy()) {
        returning.set(null);
        void run(() => refresh());
      }
    });

    effect(() => {
      if (!alerts()) return;
      const off = Notifications.on("press", ({ id }) => {
        if (items().some(row => row.key === id && (row.update || row.digest))) return openTimeline();
        const job = data()?.jobs.find(item => "github:" + item.id === id);
        if (job && ["pr", "issue"].includes(job.kind)) openJob(job);
      });
      return () => {
        off();
        for (const id of seen.keys()) void Notifications.close(id).catch(() => {});
        seen.clear();
      };
    });
    let enabledAt = 0;
    effect(() => {
      if (!alerts()) { enabledAt = 0; return; }
      if (!enabledAt) enabledAt = Date.now();
      for (const row of items()) {
        if (row.update?.jobId || (!row.update && !row.digest) || row.at < enabledAt || seen.has(row.key)) continue;
        seen.set(row.key, "new");
        void Notifications.show({ id: row.key, title: row.digest ? "毕方每日晨报" : "毕方有新进展",
          body: row.digest ? "晨报已整理好，打开主对话查看。" : "你在跟进的事情有了更新，打开主对话查看。" })
          .catch(() => seen.delete(row.key));
      }
    });
    effect(() => {
      if (!alerts() || offset()) return;
      const items = data()?.jobs ?? [];
      for (const job of items.slice().reverse()) {
        const notice = taskNotice(job);
        if (!notice || seen.get(notice.id) === job.status) continue;
        seen.set(notice.id, job.status);
        void Notifications.show(notice).catch(() => seen.delete(notice.id));
      }
    });
    effect(() => {
      const result = data();
      if (!result || lifecycle() !== "active") return;
      const processing = !!running() || result.jobs.some(item => item.brief?.pending || item.status === "queued" || item.status === "running");
      const timer = setInterval(() => {
        if (!busy()) void run(() => refresh(offset()), true);
      }, processing ? 2000 : alerts() ? 5000 : 15000);
      return () => clearInterval(timer);
    });

  }

  return { watch, track, goalId, disconnect, chat, remote, latest, job, items, older, syncing, syncHistory, chatError, running, cancel, busy, data, warning, run, refresh, authorize, alerts, toggleAlerts, manageGoogle: () => openExternal("https://myaccount.google.com/connections"), api, offset, address: () => credentials.address };
}

export const hostSession = createSession();
