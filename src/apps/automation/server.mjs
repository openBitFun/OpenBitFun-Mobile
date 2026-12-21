import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { queue } from './queue.mjs';
import { github } from './plugins/github.mjs';
import { gmail } from './plugins/gmail.mjs';
import { matches, Problem, required, reviewer } from './common.mjs';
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

const message = error => error instanceof Problem ? error.message : '连接失败，请检查网络或主机配置';

function localParts(now, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(now).filter(item => item.type !== 'literal').map(item => [item.type, item.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour), minute: Number(parts.minute) };
}

function digestBody(day, items) {
  const mail = items.filter(item => item.input.kind === 'mail');
  const github = items.filter(item => item.input.kind === 'merge');
  const lines = [`毕方每日晨报 · ${day}`, `过去 24 小时新增 ${mail.length} 封邮件，GitHub 合入 ${github.length} 个 PR。`];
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
  if (!mail.length && !github.length) lines.push('', '暂无新的 Gmail 邮件或 GitHub 合入。');
  return lines.join('\n');
}

export function host(env, send) {
  const admin = required(env, 'AUTOMATION_ADMIN_TOKEN');
  if (admin.length < 32) throw new Problem('请配置至少 32 位的随机主机密钥');
  const dir = env.AUTOMATION_DIR || join(homedir(), '.openbitfun', 'automation');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const store = accounts(env, join(dir, 'credentials'), send);
  const plugins = { gmail: gmail(env, store, send) };
  const unavailable = [];
  try {
    const review = (kind, data) => reviewer(env, send)(kind, data);
    plugins.github = github(env, review, send, store);
  } catch (error) {
    unavailable.push({ name: 'GitHub', scope: '未配置', detail: message(error) });
  }
  const jobs = queue(join(dir, 'jobs.sqlite'), plugins);
  const state = {};
  const syncing = new Set();
  const timeZone = env.AUTOMATION_TIMEZONE || 'Asia/Shanghai';
  const digestHour = Number.isInteger(Number(env.AUTOMATION_DAILY_DIGEST_HOUR))
    ? Number(env.AUTOMATION_DAILY_DIGEST_HOUR) : 8;
  const digestWindowHours = Math.max(1, Number(env.AUTOMATION_DIGEST_WINDOW_HOURS || 24));
  const notifyUrl = env.AUTOMATION_NOTIFY_URL?.trim();
  if (notifyUrl) {
    const parsed = new URL(notifyUrl);
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && parsed.hostname === '127.0.0.1')) {
      throw new Problem('晨报通知地址需要 HTTPS 或本机回环地址');
    }
  }
  async function sync(name) {
    if (syncing.has(name)) return;
    syncing.add(name);
    try {
      await jobs.poll(name);
      state[name] = { checked: Date.now() };
    } catch (error) {
      state[name] = { error: message(error) };
      if ([401, 403].includes(error.status)) {
        state[name].connect = plugins[name].describe().connect || name;
      }
    } finally {
      syncing.delete(name);
    }
  }

  function snapshot(offset) {
    const { jobs: rows } = jobs.snapshot(30, offset);
    const active = Object.entries(plugins).map(([name, plugin]) => ({ ...plugin.describe(), ...state[name] }));
    return { jobs: rows, plugins: [...active, ...unavailable], digest: jobs.latestDigest() };
  }

  async function generateDailyDigest(now = new Date()) {
    const local = localParts(now, timeZone);
    if (local.hour < digestHour) return null;
    if (syncing.size) return null;
    if (jobs.digestFor(local.day)) return jobs.digestFor(local.day);
    const items = jobs.itemsSince(Date.now() - digestWindowHours * 60 * 60 * 1000, Date.now())
      .filter(item => ['mail', 'merge'].includes(item.input.kind));
    const mailCount = items.filter(item => item.input.kind === 'mail').length;
    const githubCount = items.filter(item => item.input.kind === 'merge').length;
    const saved = jobs.saveDigest(local.day, digestBody(local.day, items), mailCount, githubCount);
    if (notifyUrl && saved) {
      try {
        await fetch(notifyUrl, {
          method: 'POST', signal: AbortSignal.timeout(15000),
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
      if (!matches(req.headers.authorization, 'Bearer ' + admin)) throw new Problem('请重新登录自动化主机', 401);
      const connect = path.match(/^\/api\/connect\/(gmail|search|bitfun|github)$/);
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
      const action = path.match(/^\/api\/jobs\/([a-f0-9]{64})\/(publish|retry|dismiss)$/);
      if (post && action) {
        const body = JSON.parse((await read(req)).toString());
        await jobs.act(action[1], action[2], body?.revision);
        return reply({ ok: true });
      }
      throw new Problem('找不到接口', 404);
    } catch (error) {
      if (error instanceof SyntaxError) return reply({ error: '响应或请求格式无效' }, 400);
      reply({ error: message(error) }, error instanceof Problem ? error.status : 500);
    }
  });

  function start() {
    const refresh = () => {
      for (const name of Object.keys(plugins)) void sync(name);
    };
    refresh();
    const timer = setInterval(refresh, 60000);
    const digestTimer = setInterval(() => { void generateDailyDigest(); }, 30000);
    void generateDailyDigest();
    let busy = false;
    const worker = setInterval(async () => {
      if (busy) return;
      busy = true;
      try { await jobs.runNext(); } finally { busy = false; }
    }, 500);
    server.once('close', () => { clearInterval(timer); clearInterval(digestTimer); clearInterval(worker); });
    server.listen(Number(env.AUTOMATION_PORT || 8787), env.AUTOMATION_HOST || '127.0.0.1', () => console.log('毕方自动化主机已启动'));
  }
  return { server, jobs, start, sync, generateDailyDigest };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.umask(0o077);
  host(process.env).start();
}
