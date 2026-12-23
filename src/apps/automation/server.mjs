import { chatRuntime } from './conversation.mjs';
export { chatRuntime };
import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { queue } from './queue.mjs';
import { github } from './plugins/github.mjs';
import { gmail } from './plugins/gmail.mjs';
import { matches, Problem, required, reviewer, sdkDraft } from './common.mjs';
import { accounts } from './oauth.mjs';

async function read(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    if ((size += chunk.length) > 2_000_000) throw new Problem('请求过大', 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const messageForError = error => error instanceof Problem ? error.message : '连接失败，请检查网络或主机配置';

function localParts(now, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(now).filter(item => item.type !== 'literal').map(item => [item.type, item.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour), minute: Number(parts.minute) };
}

function digestBody(day, items, hours, unavailable) {
  const mail = items.filter(item => item.input.kind === 'mail');
  const github = items.filter(item => item.input.kind === 'merge');
  const counts = [];
  if (mail.length || !unavailable.includes('Gmail')) counts.push('新增 ' + mail.length + ' 封邮件');
  if (github.length || !unavailable.includes('GitHub')) counts.push('GitHub 合入 ' + github.length + ' 个 PR');
  const lines = [`毕方每日晨报 · ${day}`];
  if (counts.length) lines.push((unavailable.length ? '已同步记录中，' : '') + '过去 ' + hours + ' 小时' + counts.join('，') + '。');
  if (mail.length) {
    lines.push('', '邮件');
    for (const item of mail.slice(0, 12)) {
      const title = String(item.input.title || '（无主题）').replace(/[\r\n]+/g, ' ').slice(0, 160);
      const from = String(item.input.target || '未知发件人').replace(/[\r\n]+/g, ' ').slice(0, 160);
      lines.push(`- ${title} · ${from}`);
    }
    if (mail.length > 12) lines.push(`- 还有 ${mail.length - 12} 封邮件，请打开 Gmail 查看`);
  }
  if (github.length) {
    lines.push('', 'GitHub 合入');
    for (const item of github.slice(0, 12)) {
      const title = String(item.input.title || '未命名 PR').replace(/[\r\n]+/g, ' ').slice(0, 180);
      const summary = String(item.input.summary || '').replace(/[\r\n]+/g, ' ').slice(0, 240);
      const stats = Number.isSafeInteger(item.input.changedFiles)
        ? ` · ${item.input.changedFiles} 个文件，+${item.input.additions || 0}/-${item.input.deletions || 0}` : '';
      lines.push(`- ${title} · ${item.input.target}${stats}${summary ? ` · ${summary}` : ''}`);
    }
    if (github.length > 12) lines.push(`- 还有 ${github.length - 12} 个 PR，请打开 GitHub 查看`);
  }
  if (unavailable.length) lines.push('', unavailable.join('、') + ' 未完成同步，无法核对全部动态。');
  return lines.join('\n');
}

function notificationUrl(value) {
  if (!value?.trim()) return;
  const url = new URL(value.trim());
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === '127.0.0.1')) {
    throw new Problem('通知地址需要 HTTPS 或本机回环地址');
  }
  return url;
}

export function host(env, send, githubSource) {
  if (env.REVIEW_SYSTEMD_CREDENTIAL === 'true') {
    const file = join(required(env, 'CREDENTIALS_DIRECTORY'), 'review.key');
    env = { ...env, REVIEW_API_KEY: readFileSync(file, 'utf8').trim() };
  }
  const admin = required(env, 'AUTOMATION_ADMIN_TOKEN');
  if (admin.length < 32) throw new Problem('请配置至少 32 位的随机主机密钥');
  const dir = env.AUTOMATION_DIR || join(homedir(), '.openbitfun', 'automation');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const store = accounts(env, join(dir, 'credentials'), send);
  const plugins = { gmail: gmail(env, store, send) };
  const unavailable = [];
  const hasModel = Boolean(env.REVIEW_MODEL && env.REVIEW_API_KEY && env.REVIEW_URL);
  try {
    const review = hasModel ? (kind, data, signal) => reviewer(env, send)(kind, data, signal) : undefined;
    plugins.github = githubSource ? githubSource(review) : github(env, review, send, store);
  } catch (error) {
    unavailable.push({ name: 'GitHub', scope: '未配置', detail: messageForError(error) });
  }
  const githubNotify = notificationUrl(env.GITHUB_NOTIFY_URL);
  const notifyUrl = notificationUrl(env.AUTOMATION_NOTIFY_URL);
  const timeZone = env.AUTOMATION_TIMEZONE || 'Asia/Shanghai';
  const hour = Number(env.AUTOMATION_DAILY_DIGEST_HOUR ?? 8);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) throw new Problem('晨报时间配置无效');
  const jobs = queue(join(dir, 'jobs.sqlite'), plugins, githubNotify && (async event => {
    const response = await fetch(githubNotify, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': event.id,
        ...(env.GITHUB_NOTIFY_BEARER ? { Authorization: 'Bearer ' + env.GITHUB_NOTIFY_BEARER } : {}) },
      body: JSON.stringify(event)
    });
    await response.body?.cancel();
    if (!response.ok) throw new Problem('GitHub 通知投递失败');
  }), { timeZone, hour });
  const state = {};
  const syncing = new Set();
  const digestHour = hour;
  const digestWindowHours = Math.max(1, Number(env.AUTOMATION_DIGEST_WINDOW_HOURS || 24));
  localParts(new Date(), timeZone);
  if (digestHour < 0 || digestHour > 23 || !Number.isFinite(digestWindowHours)) throw new Problem('晨报时间配置无效');
  async function sync(name) {
    if (syncing.has(name)) return;
    syncing.add(name);
    try {
      await jobs.poll(name);
      state[name] = { checked: Date.now() };
    } catch (error) {
      state[name] = { error: messageForError(error) };
      if ([401, 403].includes(error.status) && !plugins[name].cli) {
        state[name].connect = plugins[name].describe().connect || name;
      }
    } finally {
      syncing.delete(name);
    }
  }

  function services() {
    const active = Object.entries(plugins).map(([name, plugin]) => ({ ...plugin.describe(), ...state[name] }));
    return [...active, ...unavailable];
  }

  const chat = hasModel && env.BIFANG_REVIEW_BIN
    ? chatRuntime((...args) => sdkDraft(env, ...args), jobs, env.REVIEW_MODEL)
    : undefined;
  function snapshot(offset) {
    return { personal: jobs.personal.snapshot(), quietDrafts: jobs.follows.quiet(), watches: jobs.follows.active(), chat: chat ? { model: env.REVIEW_MODEL, persistent: true, concurrent: true } : undefined, jobs: jobs.snapshot(30, offset).jobs, plugins: services(), digest: jobs.latestDigest() };
  }

  async function generateDailyDigest(now = new Date()) {
    const local = localParts(now, timeZone);
    if (local.hour < digestHour) return null;
    if (syncing.size) return null;
    if (jobs.digestFor(local.day)) return jobs.digestFor(local.day);
    const items = jobs.itemsSince(now.getTime() - digestWindowHours * 60 * 60 * 1000, now.getTime() + 1)
      .filter(item => ['mail', 'merge'].includes(item.input.kind));
    if (!items.length && !Object.values(state).some(provider => provider.checked)) return null;
    const mailCount = items.filter(item => item.input.kind === 'mail').length;
    const githubCount = items.filter(item => item.input.kind === 'merge').length;
    const unavailable = services().filter(p => p.error || !p.checked).map(p => p.name);
    // Keep the daily checkpoint even when it is quiet. Otherwise a later
    // arrival could trigger a surprise "morning" push in the afternoon.
    const body = digestBody(local.day, items, digestWindowHours, unavailable);
    const saved = jobs.saveDigest(local.day, body, mailCount, githubCount);
    if (notifyUrl && saved && (mailCount || githubCount)) {
      try {
        await fetch(notifyUrl, {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
          headers: { 'Content-Type': 'application/json', ...(env.AUTOMATION_NOTIFY_BEARER ? { Authorization: 'Bearer ' + env.AUTOMATION_NOTIFY_BEARER } : {}) },
          body: JSON.stringify({ event: 'daily_digest', title: '毕方每日晨报', ...saved })
        });
      } catch {
        // The digest remains available through /api/jobs even when the optional notifier is offline.
      }
    }
    return saved;
  }

  const server = createServer(async (req, res) => {
    const reply = (body, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
      res.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      const path = url.pathname;
      const post = req.method === 'POST';
      if (post && path === '/webhooks/github') {
        if (!plugins.github) throw new Problem('GitHub 尚未配置', 503);
        const input = plugins.github.webhook(req.headers, await read(req));
        if (input) jobs.enqueue('github', input);
        return reply({ accepted: !!input }, 202);
      }
      if (req.method === 'GET' && ['/oauth/gmail', '/oauth/github'].includes(path)) {
        const provider = await store.finish(url);
        jobs.resume(provider);
        if (provider === 'gmail') {
          delete state.gmail;
          void sync('gmail');
        }
        return reply({ message: '已连接，可以返回毕方继续原任务' });
      }
      if (!matches(req.headers.authorization, 'Bearer ' + admin)) return reply({ error: '请重新登录自动化主机' }, 401);
      if (req.method === 'GET' && path === '/api/chat') {
        const ids = url.searchParams.get('pending')?.split(',') ?? [];
        if (ids.length > 32 || ids.some(id => !/^[a-zA-Z0-9_-]{12,80}$/.test(id))) throw new Problem('无效的消息编号', 400);
        const key = url.searchParams.get('before');
        const at = Number(url.searchParams.get('at'));
        if (key && (!Number.isSafeInteger(at) || key.length > 100)) throw new Problem('无效的历史位置', 400);
        const page = jobs.timeline(key ? { key, at } : null);
        if (ids.length) page.pending = ids.map(jobs.turn).filter(Boolean);
        return reply(page);
      }
      if (post && (path === '/api/chat' || path === '/api/chat/cancel')) {
        if (!chat) throw new Problem('主机尚未配置对话模型', 503);
        const input = JSON.parse((await read(req)).toString());
        if (path === '/api/chat/cancel') {
          chat.cancel(input?.id);
          return reply({ ok: true });
        }
        if (input?.background === true) return reply(chat.accept(input), 202);
        return reply(await chat.send(input));
      }
      if (req.method === 'GET' && path === '/api/status') {
        return reply({
          services: services().map(({ name, scope, checked, error, connect }) => ({
            name, checked, connect, connected: Boolean(checked && !error && !connect),
            configured: name === 'Gmail' ? Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.AUTOMATION_ORIGIN) : scope !== '未配置'
          })),
          review: { engine: env.BIFANG_REVIEW_BIN ? 'OpenBitFun SDK' : 'HTTP', configured: hasModel },
          githubNotifications: { enabled: Boolean(githubNotify), ...jobs.notificationStatus() },
          digest: { timeZone, hour: digestHour, latest: jobs.latestDigest()?.day || null, notifications: Boolean(notifyUrl) }
        });
      }
      if (req.method === 'GET' && path === '/api/activity') {
        const before = Number(url.searchParams.get('before') ?? Number.MAX_SAFE_INTEGER);
        if (!Number.isSafeInteger(before) || before < 1) throw new Problem('无效的活动位置', 400);
        return reply(jobs.personal.activity(before));
      }
      const goal = path.match(/^\/api\/goals(?:\/(\d+))?$/);
      if (post && goal) {
        const body = JSON.parse((await read(req)).toString());
        return reply(goal[1] ? jobs.personal.change(Number(goal[1]), body?.version, body?.action, body?.index)
          : jobs.personal.create(body?.title, body?.steps ?? []));
      }
      if (post && path === '/api/preferences') {
        const input = JSON.parse((await read(req)).toString());
        if (typeof input?.quietDrafts !== 'boolean') throw new Problem('请指定草稿提醒偏好', 400);
        jobs.follows.setQuiet(input.quietDrafts);
        return reply({ quietDrafts: jobs.follows.quiet() });
      }
      if (req.method === 'GET' && path === '/api/gmail/sent') return reply(await plugins.gmail.sent());
      if (post && (path === '/api/follow' || path === '/api/unfollow')) {
        const input = JSON.parse((await read(req)).toString());
        if (input?.thread ? typeof input.thread !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(input.thread)
          : !Number.isSafeInteger(input?.number) || input.number < 1) throw new Problem('请指定有效的跟进事项', 400);
        const source = input?.thread ? { kind: 'mail', thread: input.thread, owner: plugins.gmail.describe().scope }
          : jobs.reference(input?.number)?.input;
        if (!source || !['issue','pr','mail'].includes(source.kind)) throw new Problem('请重新选择跟进事项', 409);
        if (path === '/api/unfollow') return reply({ cancelled: jobs.follows.cancel(source) });
        const result = await jobs.follows.schedule(source, { conditional: source.kind === 'mail' && input.conditional === true });
        jobs.follows.announce(result);
        return reply({ due: result.due, reply: result.reply });
      }
      const saveDraft = path.match(/^\/api\/updates\/([a-f0-9]{64})\/draft$/);
      if (post && saveDraft) {
        await jobs.follows.saveDraft(saveDraft[1]);
        return reply(jobs.follows.view(saveDraft[1]));
      }
      const connect = path.match(/^\/api\/connect\/(gmail|search|compose|bitfun|github)$/);
      if (post && connect) {
        const name = connect[1];
        if (name === 'github' && !plugins.github) throw new Problem('请先在主机配置 GitHub App', 503);
        return reply({ location: name === 'github' ? await plugins.github.connect() : store.start(name) });
      }
      if (req.method === 'GET' && path === '/api/jobs') {
        const offset = Number(url.searchParams.get('offset'));
        return reply(snapshot(Number.isSafeInteger(offset) && offset >= 0 ? offset : 0));
      }
      if (req.method === 'GET' && path === '/api/digest') return reply(jobs.latestDigest() || { day: null, body: '', mailCount: 0, githubCount: 0 });
      const action = path.match(/^\/api\/jobs\/([a-f0-9]{64})\/(publish|retry|dismiss|dispatch|cancel|propose|open-pr|inspect|merge)$/);
      if (post && action) {
        const body = JSON.parse((await read(req)).toString());
        await jobs.act(action[1], action[2], body?.revision, body?.head);
        return reply({ ok: true });
      }
      throw new Problem('找不到接口', 404);
    } catch (error) {
      if (error instanceof SyntaxError) return reply({ error: '响应或请求格式无效' }, 400);
      // A provider login failure must not erase a valid mobile host session.
      reply({ error: messageForError(error) }, error instanceof Problem ? (error.status === 401 ? 403 : error.status) : 500);
    }
  });

  function start() {
    const refresh = () => {
      for (const name of Object.keys(plugins)) void sync(name);
    };
    refresh();
    const timer = setInterval(refresh, 60000);
    const followTimer = setInterval(() => { void jobs.follows.tick(); }, 5000);
    const digestTimer = setInterval(() => { void generateDailyDigest(); }, 30000);
    void generateDailyDigest();
    let busy = 0;
    const notifier = githubNotify && setInterval(() => { void jobs.deliver(); }, 1000);
    const summaries = plugins.github?.summarize && setInterval(() => { void jobs.summarizeNext(); }, 2000);
    const worker = setInterval(async () => {
      if (busy >= 2) return;
      busy++;
      try { await jobs.runNext(); } finally { busy--; }
    }, 500);
    server.once('close', () => { clearInterval(timer); clearInterval(followTimer); clearInterval(digestTimer); clearInterval(worker); clearInterval(summaries); clearInterval(notifier); });
    server.listen(Number(env.AUTOMATION_PORT || 8787), env.AUTOMATION_HOST || '127.0.0.1', () => console.log('毕方自动化主机已启动'));
  }
  return { server, jobs, start, sync, generateDailyDigest };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.umask(0o077);
  host(process.env).start();
}
