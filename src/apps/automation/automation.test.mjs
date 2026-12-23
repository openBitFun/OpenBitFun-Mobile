import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { github } from './plugins/github.mjs';
import { queue } from './queue.mjs';
import { chatRuntime, host } from './server.mjs';
import { gmail } from './plugins/gmail.mjs';
import { accounts } from './oauth.mjs';

const privateKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
const fixture = { action: 'opened', installation: { id: 7 }, repository: { full_name: 'openBitFun/demo' }, pull_request: {
  number: 4, state: 'open', draft: false, title: 'Fix parser', body: 'Handle empty input', updated_at: '2026-12-17T00:00:00Z',
  head: { sha: '0123456789abcdef0123456789abcdef01234567', repo: { full_name: 'openBitFun/demo' } }, base: { sha: 'fedcba' }, changed_files: 1
}};
const githubEnv = () => {
  const file = join(mkdtempSync(join(tmpdir(), 'automation-')), 'app.pem');
  writeFileSync(file, privateKey);
  return { GITHUB_REPOSITORY: 'openBitFun/demo', GITHUB_INSTALLATION_ID: '7', GITHUB_APP_ID: '8',
    GITHUB_WEBHOOK_SECRET: 'secret', GITHUB_PRIVATE_KEY_FILE: file };
};

test('GitHub webhooks verify signatures and reject events outside the configured repository', () => {
  const plugin = github(githubEnv(), async () => 'review');
  const raw = Buffer.from(JSON.stringify(fixture));
  assert.throws(() => plugin.webhook({ 'x-hub-signature-256': 'sha256=bad', 'x-github-event': 'pull_request' }, raw), /签名无效/);
  const signature = 'sha256=' + createHmac('sha256', 'secret').update(raw).digest('hex');
  assert.equal(plugin.webhook({ 'x-hub-signature-256': signature, 'x-github-event': 'pull_request' }, raw).target,
    'openBitFun/demo #4 · 01234567');
  const other = Buffer.from(JSON.stringify({ ...fixture, repository: { full_name: 'attacker/repo' } }));
  assert.equal(plugin.webhook({ 'x-hub-signature-256': 'sha256=' + createHmac('sha256', 'secret').update(other).digest('hex'),
    'x-github-event': 'pull_request' }, other), undefined);
});

test('GitHub merged pull requests become monitoring items', () => {
  const plugin = github(githubEnv(), async () => 'review');
  const merged = { ...fixture, action: 'closed', pull_request: {
    ...fixture.pull_request, state: 'closed', merged: true, merged_at: '2026-12-18T08:00:00Z'
  }};
  const raw = Buffer.from(JSON.stringify(merged));
  const signature = 'sha256=' + createHmac('sha256', 'secret').update(raw).digest('hex');
  const input = plugin.webhook({ 'x-hub-signature-256': signature, 'x-github-event': 'pull_request' }, raw);
  assert.equal(input.kind, 'merge');
  assert.equal(input.mergedAt, '2026-12-18T08:00:00Z');
});

test('queued work survives login and draft publishing permission requests', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'automation-')), 'jobs.sqlite');
  let connected = false, writable = false;
  const plugin = {
    cursor: 'test', describe: () => ({ name: 'Test' }),
    prepare: async () => {
      if (!connected) throw Object.assign(new Error('请登录'), { status: 401 });
      return { body: 'review draft', author: 'bitfun-ai' };
    },
    prepareWrite: async () => {
      if (!writable) throw Object.assign(new Error('需要写权限'), { status: 403 });
      return async () => {};
    }
  };
  const jobs = queue(path, { test: plugin });
  const id = jobs.enqueue('test', { key: 'one', title: 'PR', target: 'test', url: 'https://example.test' });
  await jobs.runNext();
  assert.equal(jobs.snapshot().jobs[0].status, 'needs_permission');
  connected = true;
  let job = jobs.snapshot().jobs[0];
  await jobs.act(id, 'retry', job.revision);
  await jobs.runNext();
  job = jobs.snapshot().jobs[0];
  assert.equal(job.status, 'draft');
  await jobs.act(id, 'publish', job.revision);
  job = jobs.snapshot().jobs[0];
  assert.equal(job.status, 'needs_permission');
  assert.equal(job.body, 'review draft');
  writable = true;
  await jobs.act(id, 'retry', job.revision);
  job = jobs.snapshot().jobs[0];
  await jobs.act(id, 'publish', job.revision);
  assert.equal(jobs.snapshot().jobs[0].status, 'published');
  jobs.close();
});

test('host protects remote job reads with a bearer credential', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'automation-host-'));
  const app = host({ AUTOMATION_ADMIN_TOKEN: 'test-token-' + 'x'.repeat(32), AUTOMATION_DIR: dir });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + app.server.address().port;
  const denied = await fetch(origin + '/api/jobs');
  assert.equal(denied.status, 401);
  const accepted = await fetch(origin + '/api/jobs', { headers: { Authorization: 'Bearer ' + 'test-token-' + 'x'.repeat(32) } });
  assert.equal(accepted.status, 200);
  assert.deepEqual((await accepted.json()).jobs, []);
  await new Promise(resolve => app.server.close(resolve));
  app.jobs.close();
});

test('host creates a persisted daily digest from mail and merged PR items', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'automation-digest-'));
  const app = host({ AUTOMATION_ADMIN_TOKEN: 'digest-token-' + 'x'.repeat(32), AUTOMATION_DIR: dir,
    AUTOMATION_DAILY_DIGEST_HOUR: '0', AUTOMATION_TIMEZONE: 'UTC' });
  app.jobs.enqueue('gmail', { key: ['mail', '1'], kind: 'mail', title: 'Build finished', target: 'ci@example.test', url: 'https://mail.google.com' });
  app.jobs.enqueue('github', { key: ['merge', '1'], kind: 'merge', title: 'Improve parser', target: 'openBitFun/demo #4', url: 'https://github.com/openBitFun/demo/pull/4' });
  const digest = await app.generateDailyDigest(new Date());
  assert.equal(digest.mailCount, 1);
  assert.equal(digest.githubCount, 1);
  assert.match(digest.body, /Build finished/);
  assert.match(digest.body, /Improve parser/);
  assert.equal(app.jobs.latestDigest().day, digest.day);
  app.jobs.close();
});

test('Gmail OAuth requires matching state and encrypts refresh credentials', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'automation-oauth-'));
  const path = join(dir, 'credentials');
  const env = { AUTOMATION_ADMIN_TOKEN: 'oauth-token-' + 'a'.repeat(32), AUTOMATION_ORIGIN: 'https://agent.example.test',
    GOOGLE_CLIENT_ID: 'google-client', GOOGLE_CLIENT_SECRET: 'google-secret' };
  const store = accounts(env, path, async (url, options) => {
    if (url.endsWith('/token')) return { refresh_token: 'never-store-this-plaintext', access_token: 'access',
      expires_in: 3600, scope: 'https://www.googleapis.com/auth/gmail.metadata' };
    return { emailAddress: 'owner@example.test' };
  });
  const authorization = new URL(store.start('gmail'));
  assert.match(authorization.searchParams.get('code_challenge'), /^[\w-]+$/);
  const callback = new URL('https://agent.example.test/oauth/gmail');
  callback.searchParams.set('state', authorization.searchParams.get('state'));
  callback.searchParams.set('code', 'one-time-code');
  assert.equal(await store.finish(callback), 'gmail');
  assert.equal(store.get('gmail').email, 'owner@example.test');
  assert.equal(readFileSync(path, 'utf8').includes('never-store-this-plaintext'), false);
  await assert.rejects(store.finish(callback), /无效|过期/);
});

test('metadata-only inbox sync filters other labels and asks for search separately', async () => {
  const env = { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' };
  const store = { get: () => ({ email: 'owner@example.test', refresh: 'refresh' }) };
  const rows = [];
  const send = async url => {
    if (url.endsWith('/token')) return { access_token: 'test', expires_in: 3600 };
    if (url.endsWith('/profile')) return { historyId: '1' };
    if (url.includes('/messages?')) {
      assert.equal(new URL(url).searchParams.has('q'), false);
      return { messages: [{ id: '1' }] };
    }
    if (url.includes('/history?')) {
      assert.equal(new URL(url).searchParams.get('labelId'), 'INBOX');
      return { historyId: '2', history: [{ messagesAdded: [{ message: { id: '2' } }] }] };
    }
    assert.match(url, /format=metadata/);
    return { threadId: 't', internalDate: Date.now(), labelIds: [url.includes('/1?') ? 'INBOX' : 'SENT'] };
  };
  const plugin = gmail(env, store, send);
  const cursor = await plugin.poll(null, input => rows.push(input));
  await plugin.poll(cursor, input => rows.push(input));
  assert.equal(rows.length, 1);
  const search = gmail({ ...env, GMAIL_QUERY: 'is:unread' }, store, send);
  await assert.rejects(search.poll(), { status: 403 });
  assert.equal(search.describe().connect, 'search');
});

test('cancelled and wrong-account GitHub authorizations never install a writer', async () => {
  const env = { AUTOMATION_ADMIN_TOKEN: 'x'.repeat(32), AUTOMATION_ORIGIN: 'https://example.test',
    GITHUB_CLIENT_ID: 'id', GITHUB_CLIENT_SECRET: 'secret' };
  const store = accounts(env, join(mkdtempSync(join(tmpdir(), 'oauth-')), 'credentials'),
    async url => url.endsWith('/user') ? { login: 'other' } : { access_token: 'wrong' });
  const callback = () => new URL('https://example.test/oauth/github?state=' +
    new URL(store.start('bitfun')).searchParams.get('state'));
  await assert.rejects(store.finish(callback()), /取消/);
  const wrong = callback();
  wrong.searchParams.set('code', 'wrong-user');
  await assert.rejects(store.finish(wrong), /bitfun-ai/);
  assert.equal(store.get('bitfun'), undefined);
});

test('review waits for bitfun-ai login, survives a restart and posts once at the reviewed commit', async () => {
  let writer;
  const sent = [];
  const send = async (url, options) => {
    if (url.endsWith('/app')) return { slug: 'review-helper' };
    if (url.endsWith('/access_tokens')) {
      assert.deepEqual(JSON.parse(options.body).permissions, { issues: 'read', pull_requests: 'read' });
      return { token: 'read' };
    }
    if (url.endsWith('/user')) return { login: 'bitfun-ai' };
    if (url.endsWith('/pulls/4')) return fixture.pull_request;
    if (url.includes('/files?')) return [{ filename: 'parser.ts', patch: '+return 1' }];
    assert.ok(url.endsWith('/reviews'));
    assert.equal(options.headers.Authorization, 'Bearer approved');
    sent.push(JSON.parse(options.body));
  };
  const plugin = github({ ...githubEnv(), GITHUB_DISPATCH: 'automatic', GITHUB_AUTHOR: 'bitfun-ai' }, async () => 'review', send, { get: () => writer });
  const raw = Buffer.from(JSON.stringify(fixture));
  const input = plugin.webhook({ 'x-github-event': 'pull_request',
    'x-hub-signature-256': 'sha256=' + createHmac('sha256', 'secret').update(raw).digest('hex') }, raw);
  const db = join(mkdtempSync(join(tmpdir(), 'restart-')), 'queue.sqlite');
  let q = queue(db, { github: plugin });
  const id = q.enqueue('github', input);
  q.enqueue('github', input);
  await q.runNext();
  const draft = q.snapshot().jobs[0];
  await q.act(id, 'publish', draft.revision);
  assert.equal(q.snapshot().jobs[0].connect, 'bitfun');
  q.close();
  writer = { token: 'approved' };
  q = queue(db, { github: plugin });
  q.resume('bitfun');
  const ready = q.snapshot().jobs[0];
  assert.equal(ready.status, 'draft');
  assert.equal(ready.body, draft.body);
  assert.equal(sent.length, 0);
  await q.act(id, 'publish', ready.revision);
  await assert.rejects(q.act(id, 'publish', ready.revision), { status: 409 });
  assert.deepEqual(sent, [{ event: 'COMMENT', commit_id: fixture.pull_request.head.sha, body: draft.body }]);
  assert.equal(q.snapshot().jobs.length, 1);
  q.close();
});

test('GitHub App mode does not advertise personal OAuth until bitfun-ai is explicitly selected', () => {
  const normal = github({ ...githubEnv(), GITHUB_CLIENT_ID: 'oauth-client' }, async () => 'review', async () => ({}), { get: () => undefined });
  assert.equal(normal.describe().connect, undefined);
  const personal = github({ ...githubEnv(), GITHUB_AUTHOR: 'bitfun-ai', GITHUB_CLIENT_ID: 'oauth-client' },
    async () => 'review', async () => ({}), { get: () => undefined });
  assert.equal(personal.describe().connect, 'bitfun');
});

test('polling PRs, issues and merges queues metadata-only alerts once, even when review fails', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'automation-alerts-'));
  const { createServer } = await import('node:http');
  const alerts = [];
  const bridge = createServer(async (req, res) => {
    const data = [];
    for await (const chunk of req) data.push(chunk);
    alerts.push({ id: req.headers['idempotency-key'], auth: req.headers.authorization, body: JSON.parse(Buffer.concat(data)) });
    res.writeHead(alerts.length === 1 ? 503 : 204);
    res.end();
  });
  await new Promise(resolve => bridge.listen(0, '127.0.0.1', resolve));
  const config = {
    ...githubEnv(), GITHUB_DISPATCH: 'automatic', AUTOMATION_DIR: dir, AUTOMATION_ADMIN_TOKEN: 'x'.repeat(36),
    GITHUB_NOTIFY_URL: 'http://127.0.0.1:' + bridge.address().port,
    GITHUB_NOTIFY_BEARER: 'bridge-key', REVIEW_MODEL: 'test', REVIEW_API_KEY: 'test', REVIEW_URL: 'https://model.invalid'
  };
  const updated_at = new Date().toISOString();
  const pr = { ...fixture.pull_request, updated_at };
  const send = async url => {
    if (url.endsWith('/app')) return { slug: 'demo' };
    if (url.endsWith('/access_tokens')) return { token: 'installation-secret' };
    if (url.includes('/pulls?state=open')) return [pr];
    if (url.includes('/issues?state=open')) return [{ number: 8, title: 'Improve parsing', body: 'private', updated_at }];
    if (url.includes('/pulls?state=closed')) return [{ ...pr, number: 9, merged_at: updated_at }];
    if (url.endsWith('/pulls/4')) return pr;
    if (url.includes('/files?')) return [{ filename: 'x', patch: 'sensitive' }];
    if (String(url) === config.REVIEW_URL + '/') throw new Error('model unavailable');
    throw new Error('Unexpected provider operation');
  };
  let app = host(config, send);
  try {
    await app.sync('github');
    await app.sync('github');
    const jobs = app.jobs;
    assert.equal(jobs.snapshot().jobs.length, 3);
    await jobs.runNext();
    assert.equal(jobs.snapshot().jobs.find(item => item.kind === 'pr').status, 'failed');
    assert.match(jobs.snapshot().jobs.find(item => item.kind === 'pr').error, /模型调用失败/);
    const now = Date.now();
    await jobs.deliver(now);
    assert.deepEqual({ ...jobs.notificationStatus() }, { pending: 3, retrying: 1 });
    jobs.close();
    delete config.REVIEW_MODEL;
    app = host(config, send);
    await app.jobs.runNext();
    assert.equal(app.jobs.snapshot().jobs.find(item => item.kind === 'issue').status, 'todo');
    await app.jobs.deliver(now);
    await app.jobs.deliver(now);
    await app.jobs.deliver(now);
    assert.equal(alerts.length, 3);
    await app.jobs.deliver(now + 15000);
    assert.deepEqual(alerts.map(a => a.body.event), ['github_pr', 'github_issue', 'github_merge', 'github_pr']);
    assert.deepEqual(alerts[0], alerts[3]);
    for (const { body, id, auth } of alerts) {
      assert.deepEqual(Object.keys(body).sort(), ['event', 'id', 'target', 'title', 'url']);
      assert.equal(id, body.id);
      assert.equal(auth, 'Bearer bridge-key');
    }
    assert.equal(app.jobs.notificationStatus().pending, 0);
  } finally {
    app.jobs.close();
    bridge.close();
  }
});

test('unconfigured host reports disconnected providers and does not consume the morning slot', async () => {
  const config = { AUTOMATION_ADMIN_TOKEN: 'x'.repeat(36), AUTOMATION_DIR: mkdtempSync(join(tmpdir(), 'automation-status-')),
    AUTOMATION_DAILY_DIGEST_HOUR: '0', BIFANG_REVIEW_BIN: 'test' };
  assert.throws(() => host({ ...config, GITHUB_NOTIFY_URL: 'http://example.org/push' }), /HTTPS/);
  const app = host(config);
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  try {
    await app.sync('gmail');
    assert.equal(await app.generateDailyDigest(), null);
    const url = 'http://127.0.0.1:' + app.server.address().port + '/api/status';
    assert.equal((await fetch(url)).status, 401);
    const result = await (await fetch(url, { headers: { Authorization: 'Bearer ' + config.AUTOMATION_ADMIN_TOKEN } })).json();
    assert.equal(result.services.length, 2);
    assert.ok(result.services.every(item => !item.connected && !item.configured));
    assert.deepEqual(result.review, { engine: 'OpenBitFun SDK', configured: false });
    assert.equal(result.githubNotifications.enabled, false);
    assert.equal(result.digest.latest, null);
    assert.ok(!JSON.stringify(result).includes(config.AUTOMATION_ADMIN_TOKEN));
  } finally {
    app.server.close();
    app.jobs.close();
  }
});

function signedTask(plugin, item, event = 'pull_request') {
  const raw = Buffer.from(JSON.stringify({ ...fixture, [event === 'issues' ? 'issue' : event]: item }));
  return plugin.webhook({ 'x-github-event': event,
    'x-hub-signature-256': 'sha256=' + createHmac('sha256', 'secret').update(raw).digest('hex') }, raw);
}

test('late GitHub list results and duplicate events yield one manually dispatched read-only review', async () => {
  const now = Date.now(), pr = { ...fixture.pull_request, draft: true, updated_at: new Date(now - 90000).toISOString() };
  const app = github(githubEnv(), async () => 'review', async url => {
    if (url.endsWith('/app')) return { slug: 'bot' };
    if (url.endsWith('/access_tokens')) return { token: 'read' };
    return url.includes('/pulls?state=open') ? [pr] : [];
  });
  const db = join(mkdtempSync(join(tmpdir(), 'manual-')), 'jobs.sqlite');
  let calls = 0;
  const model = { ...app, readOnly: true, prepare: async () => { calls++; return { body: 'reviewed' }; } };
  let q = queue(db, { github: model });
  await app.poll({ since: new Date(now).toISOString() }, task => q.enqueue('github', task));
  assert.equal(q.snapshot().jobs.length, 1);
  const id = q.enqueue('github', signedTask(app, pr));
  assert.equal(q.snapshot().jobs.length, 1);
  const ready = q.snapshot().jobs[0];
  await q.runNext();
  assert.equal(ready.status, 'ready');
  assert.equal(calls, 0);
  await q.act(id, 'dispatch', ready.revision);
  await assert.rejects(q.act(id, 'dispatch', ready.revision), { status: 409 });
  q.close();
  q = queue(db, { github: model });
  await q.runNext();
  const job = q.snapshot().jobs[0];
  assert.equal(calls, 1);
  assert.equal(job.status, 'todo');
  assert.equal(job.body, 'reviewed');
  await assert.rejects(q.act(id, 'publish', job.revision), { status: 409 });
  q.close();
});

test('Issue dispatch limits editing, checks main again and only opens one explicitly approved draft', async () => {
  const path = 'src/day.ts', head = 'd'.repeat(40), blob = 'b'.repeat(40), base = 'a'.repeat(40);
  let tip = base, branch, writes = 0, line = 2, after = 'return floor(days);';
  const issue = { number: 7, title: 'Wrong week', body: 'Round down', state: 'open' };
  const text = '  return ceil(days);\n';
  const config = { ...githubEnv(), GITHUB_REPAIR_FILE: path, GITHUB_REPAIR_LINE: '1', GITHUB_REPAIR_PR: 'true' };
  assert.throws(() => github({ ...config, GITHUB_REPAIR_LINE: 'oops' }, () => {}), /行号/);
  const plugin = github(config, async (kind, data) => {
    if (kind === 'audit') {
      assert.deepEqual(data, { requirements: 'Round down\nWrong week', before: text.trimEnd(), after: '  return floor(days);' });
      return 'check rounding';
    }
    assert.equal(kind, 'repair');
    assert.deepEqual(data.source, [{ line: 1, before: '  return ceil(days);' }]);
    return JSON.stringify({ line, after });
  }, async (url, options) => {
    if (url.endsWith('/app')) return { slug: 'bot' };
    if (url.endsWith('/access_tokens')) return { token: 'test' };
    if (url.endsWith('/issues/7')) return issue;
    if (url.endsWith('/git/ref/heads/main')) return { object: { sha: tip } };
    if (url.endsWith('/contents/' + path + '?ref=' + base)) return { type: 'file', encoding: 'base64', sha: blob,
      content: Buffer.from(text).toString('base64'), path, size: text.length };
    if (branch && url.endsWith('/git/ref/heads/' + branch)) return { object: { sha: head } };
    if (url.endsWith('/pulls/8')) return { state: 'open', head: { sha: head, ref: branch },
      base: { sha: base, ref: 'main' }, changed_files: 1 };
    if (url.endsWith('/pulls/8/files')) return [{ filename: path, patch: '-  return ceil(days);\n+  return floor(days);' }];
    if (url.includes('/check-runs?')) return { total_count: 1, check_runs: [{ name: 'unit', head_sha: head, conclusion: 'success' }] };
    const body = JSON.parse(options.body);
    writes++;
    if (url.endsWith('/git/refs')) {
      assert.match(body.ref, /^refs\/heads\/wgq\/issue-7-/);
      branch = body.ref.slice('refs/heads/'.length);
      return {};
    }
    if (url.endsWith('/contents/' + path)) {
      assert.equal(options.method, 'PUT');
      assert.equal(body.branch, branch);
      assert.equal(Buffer.from(body.content, 'base64').toString(), '  return floor(days);\n');
      return { commit: { sha: head } };
    }
    assert.ok(url.endsWith('/pulls'));
    assert.equal(body.draft, true);
    assert.equal(body.head, branch);
    return { number: 8, head: { sha: head }, base: { sha: base } };
  });
  const q = queue(':memory:', { github: plugin });
  const id = q.enqueue('github', signedTask(plugin, issue, 'issues'));
  const job = () => q.snapshot().jobs[0];
  const act = action => q.act(id, action, job().revision);
  await assert.rejects(act('propose'), { status: 409 });
  await act('dispatch');
  await q.runNext();
  assert.equal(job().status, 'failed');
  line = 1;
  after = '1   return floor(days);';
  await act('retry');
  await q.runNext();
  assert.equal(job().status, 'failed');
  assert.equal(writes, 0);
  after = 'return floor(days);';
  await act('retry');
  await q.runNext();
  assert.equal(job().repair.stage, 'proposed');
  tip = head;
  await assert.rejects(act('open-pr'), { status: 409 });
  assert.equal(writes, 0);
  tip = base;
  await act('open-pr');
  assert.equal(job().repair.number, 8);
  await assert.rejects(act('open-pr'), { status: 409 });
  await act('inspect');
  assert.equal(job().repair.green, true);
  assert.equal(writes, 3);
  await act('dismiss');
  await assert.rejects(act('open-pr'), { status: 409 });
  q.close();
});

test('merge requires opt-in, a full review, exact SHA, branch protection, independent approval and green checks', async () => {
  const pr = { ...fixture.pull_request, user: { login: 'alice' }, base: { ref: 'main', sha: 'b'.repeat(40) },
    mergeable: true, mergeable_state: 'clean' };
  let protect = false, approve = false, green = false, writes = 0, timeout = false;
  const send = async (url, options) => {
    if (url.endsWith('/app')) return { slug: 'demo' };
    if (url.endsWith('/access_tokens')) return { token: 'test' };
    if (url.endsWith('/pulls/4')) return pr;
    if (url.includes('/files?')) return [{ filename: 'p.ts', patch: '+return 1' }];
    if (url.endsWith('/branches/main')) return { protected: protect, commit: pr.base };
    if (url.includes('/reviews?')) return [{ user: { type: 'User', login: approve ? 'bob' : 'alice' },
      state: 'APPROVED', commit_id: pr.head.sha, author_association: 'MEMBER' }];
    if (url.includes('/check-runs?')) return { total_count: 1, check_runs: [{ head_sha: pr.head.sha, status: 'completed',
      conclusion: green ? 'success' : 'failure' }] };
    assert.ok(url.endsWith('/pulls/4/merge'));
    assert.equal(options.method, 'PUT');
    assert.deepEqual(JSON.parse(options.body), { sha: fixture.pull_request.head.sha, merge_method: 'merge' });
    writes++;
    if (timeout) throw new Error('timeout');
    return { merged: true, sha: 'c'.repeat(40) };
  };
  const off = github(githubEnv(), async () => 'review', send);
  await assert.rejects(off.prepareMerge(signedTask(off, pr)), { status: 403 });
  const plugin = github({ ...githubEnv(), GITHUB_ALLOW_MERGE: 'true' }, async () => 'review', send);
  const input = signedTask(plugin, pr);
  pr.draft = true;
  assert.equal((await plugin.prepare(input)).mergeCandidate, false);
  pr.draft = false;
  pr.changed_files = 2;
  assert.equal((await plugin.prepare(input)).mergeCandidate, false);
  pr.changed_files = 1;
  for (const uncertain of [false, true]) {
    timeout = uncertain;
    const q = queue(':memory:', { github: plugin });
    const id = q.enqueue('github', input);
    const job = () => q.snapshot().jobs[0];
    await q.act(id, 'dispatch', job().revision);
    await q.runNext();
    const merge = () => q.act(id, 'merge', job().revision, job().head);
    assert.equal(job().canMerge, true);
    await assert.rejects(q.act(id, 'merge', job().revision, 'wrong'), { status: 409 });
    protect = false;
    await assert.rejects(merge(), /保护/);
    protect = true;
    approve = false;
    await assert.rejects(merge(), /人工审批/);
    approve = true;
    green = false;
    await assert.rejects(merge(), /检查/);
    green = true;
    pr.head = { ...pr.head, sha: 'e'.repeat(40) };
    await assert.rejects(merge(), { status: 409 });
    pr.head = fixture.pull_request.head;
    await merge();
    assert.equal(job().status, uncertain ? 'merge_uncertain' : 'merged');
    await assert.rejects(merge(), { status: 409 });
    q.close();
  }
  assert.equal(writes, 2);
});

test('result bridge delivers a distinct persistent event without the model response', async () => {
  const db = join(mkdtempSync(join(tmpdir(), 'notices-')), 'jobs.sqlite');
  const events = [];
  const start = () => queue(db, { github: { manual: true, canReview: true, describe: () => ({}),
    prepare: async () => ({ body: 'private draft', author: 'bot' }) } }, async event => events.push(event));
  let q = start();
  const id = q.enqueue('github', { key: 'one', kind: 'pr', title: 'demo', target: 'a/b #1' });
  await q.act(id, 'dispatch', q.snapshot().jobs[0].revision);
  await q.runNext();
  q.close();
  q = start();
  await q.deliver();
  await q.deliver();
  assert.deepEqual(events.map(e => e.event), ['github_pr', 'github_review_complete']);
  assert.notEqual(events[0].id, events[1].id);
  assert.equal(events[1].job, id);
  assert.equal(JSON.stringify(events).includes('private draft'), false);
  assert.equal(q.notificationStatus().pending, 0);
  q.close();
});

test('local writer binds the gh identity, migrates a read-only result by manual review and confirms the exact comment', async () => {
  const env = { GITHUB_REPOSITORY: 'openBitFun/demo', GITHUB_CLI_WRITE_AS: 'alice', GITHUB_ALLOW_MERGE: 'true',
    GITHUB_REPAIR_FILE: 'src/a.ts', GITHUB_REPAIR_PR: 'true' };
  for (const conflict of [{ GITHUB_CLI_READ_ONLY: 'true' }, { GITHUB_DISPATCH: 'automatic' }, { AUTOMATION_HOST: '0.0.0.0' }]) {
    assert.throws(() => github({ ...env, ...conflict }), /本机写入/);
  }
  const pr = { ...fixture.pull_request, draft: true, updated_at: new Date().toISOString() };
  let login = 'alice', push = true, calls = 0;
  const writes = [];
  const plugin = github(env, async () => { calls++; return 'check bounds'; }, async (url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer local-test');
    const path = new URL(url).pathname;
    if (path === '/user') return { login };
    if (path === '/repos/openBitFun/demo') return { full_name: env.GITHUB_REPOSITORY, permissions: { push } };
    if (options.method) {
      writes.push([options.method, path, JSON.parse(options.body)]);
      return {};
    }
    if (path.endsWith('/pulls/4/files')) return [{ filename: 'a.ts', patch: '+ fix()' }];
    if (path.endsWith('/pulls/4')) return pr;
    if (url.includes('pulls?state=open')) return [pr];
    return [];
  }, undefined, async name => { assert.equal(name, 'alice'); return 'local-test'; });
  const inputs = [];
  assert.equal(plugin.describe().readOnly, true);
  await plugin.poll(null, item => inputs.push(item));
  assert.equal(plugin.describe().createDraft, true);
  assert.equal(plugin.describe().allowMerge, true);
  assert.equal(plugin.describe().readOnly, false);
  const input = inputs[0];
  const db = join(mkdtempSync(join(tmpdir(), 'writer-')), 'jobs.sqlite');
  let q = queue(db, { github: { readOnly: true, prepare: () => ({ body: 'private' }), describe: () => ({}) } });
  const id = q.enqueue('github', input);
  await q.runNext();
  q.close();
  q = queue(db, { github: plugin });
  const job = () => q.snapshot().jobs[0];
  assert.equal(job().canReReview, true);
  await assert.rejects(q.act(id, 'publish', job().revision), { status: 409 });
  await q.act(id, 'dispatch', job().revision);
  await q.runNext();
  assert.equal(calls, 1);
  const draft = job();
  assert.equal(draft.status, 'draft');
  assert.equal(draft.author, 'alice');
  assert.equal(draft.draftPr, true);
  assert.equal(draft.canMerge, false);
  assert.equal(writes.length, 0);
  await q.act(id, 'publish', draft.revision);
  assert.deepEqual(writes, [['POST', '/repos/openBitFun/demo/pulls/4/reviews',
    { event: 'COMMENT', commit_id: pr.head.sha, body: draft.body }]]);
  await assert.rejects(q.act(id, 'publish', draft.revision), { status: 409 });
  q.close();
  login = 'mallory';
  await assert.rejects(plugin.prepareWrite(input, { ...draft, cliAuthor: 'alice' }), { status: 403 });
  assert.equal(plugin.describe().readOnly, true);
  login = 'alice';
  push = false;
  await assert.rejects(plugin.poll(null, () => {}), { status: 403 });
  assert.equal(writes.length, 1);
  assert.equal(plugin.describe().allowMerge, false);
});

test('systemd writer never uses gh, stays scoped to one repository and fails closed without a credential', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'systemd-writer-'));
  const env = { CREDENTIALS_DIRECTORY: dir, GITHUB_REPOSITORY: 'openBitFun/demo', GITHUB_SERVICE_WRITE_AS: 'alice',
    GITHUB_ALLOW_MERGE: 'true', GITHUB_REPAIR_FILE: 'src/day.ts', GITHUB_REPAIR_PR: 'true' };
  assert.throws(() => github({ ...env, GITHUB_CLI_WRITE_AS: 'alice' }), /systemd/);
  assert.throws(() => github({ ...env, CREDENTIALS_DIRECTORY: '' }), /systemd/);
  const sent = [];
  const plugin = github(env, async () => 'review', async (url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer fixture-token');
    const path = new URL(url).pathname;
    sent.push(path);
    if (path === '/user') return { login: 'alice' };
    if (path === '/repos/openBitFun/demo') return { full_name: 'openBitFun/demo', permissions: { push: true } };
    assert.ok(path.startsWith('/repos/openBitFun/demo/'));
    return [];
  }, undefined, async () => { throw new Error('unexpected gh call'); });
  await assert.rejects(plugin.poll(null, () => {}), { status: 403 });
  assert.equal(sent.length, 0);
  assert.equal(plugin.describe().readOnly, true);
  writeFileSync(join(dir, 'github.token'), 'fixture-token\n', { mode: 0o600 });
  await plugin.poll(null, () => {});
  assert.equal(plugin.describe().readOnly, false);
  assert.equal(plugin.describe().allowMerge, true);
  assert.equal(plugin.describe().createDraft, true);
  assert.equal(JSON.stringify(plugin.describe()).includes('fixture-token'), false);
  writeFileSync(join(dir, 'github.token'), '');
  await assert.rejects(plugin.poll(null, () => {}), { status: 403 });
  assert.equal(plugin.describe().allowMerge, false);
});

test('primary conversation survives restart, deduplicates and resumes with bounded history', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'chat-')), 'test.db');
  let jobs = queue(path, {});
  jobs.enqueue('github', { key: 'pr', kind: 'pr', target: 'o/r #19 · abc', title: 'parser', summary: 'draft', author: 'private' });
  jobs.enqueue('gmail', { key: 'mail', kind: 'mail', target: '#19', title: 'private' });
  const payloads = [];
  const create = () => chatRuntime(async (_, data) => {
    payloads.push(data);
    if (data.message === 'fail') throw new Error('provider private details');
    return 'ok';
  }, jobs, 'demo-model');
  let chat = create();
  const call = (message, n) => chat.send({ message, id: 'demo-message-' + n, history: ['injected'] });
  await call('PR #19', 1);
  await call('PR #19', 1);
  assert.equal(payloads.length, 1);
  assert.equal(payloads[0].github.length, 1);
  assert.doesNotMatch(JSON.stringify(payloads[0]), /private|injected/);
  await assert.rejects(call('changed', 1), { status: 409 });
  assert.equal((await call('fail', 2)).status, 'failed');
  jobs.beginTurn('restart-test', 'interrupted', 'demo');
  jobs.close();
  jobs = queue(path, {});
  chat = create();
  assert.equal(jobs.turn('restart-test').status, 'interrupted');
  await call('more', 3);
  assert.deepEqual(JSON.parse(JSON.stringify(payloads.at(-1).history)), [{ user: 'PR #19', assistant: 'ok' }]);
  assert.equal(payloads.at(-1).github, undefined);
  for (let i = 4; i <= 24; i++) await call('next', i);
  assert.equal(payloads.at(-1).history.length, 8);
  const page = jobs.timeline();
  assert.equal(page.items.length, 20);
  const all = [...page.items, ...jobs.timeline(page.next).items];
  assert.equal(new Set(all.map(item => item.key)).size, 26);
  assert.equal(all.filter(item => item.job).length, 1);
  assert.doesNotMatch(JSON.stringify(all), /private/);
  await assert.rejects(call(' ', 42), { status: 400 });
  await assert.rejects(call('x'.repeat(16001), 42), { status: 400 });
  jobs.close();
});

test('only explicit cancellation interrupts an accepted turn', async () => {
  const jobs = queue(':memory:', {});
  const chat = chatRuntime((_, data, signal) => new Promise((_, reject) =>
    signal.addEventListener('abort', () => reject(new Error('cancelled')))), jobs, 'test');
  const id = 'demo-message-1';
  const work = chat.send({ message: 'hello', id });
  const second = chat.send({ message: 'hello', id: id + '2' });
  assert.equal(jobs.turn(id + '2').status, 'running');
  chat.cancel(id);
  assert.equal((await work).status, 'cancelled');
  assert.equal(jobs.turn(id + '2').status, 'running');
  chat.cancel(id + '2');
  assert.equal((await second).status, 'cancelled');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(jobs.chatHistory(), []);
  jobs.close();
});

test('chat endpoint requires a host credential and configured SDK', async t => {
  const token = 'x'.repeat(32);
  const app = host({ AUTOMATION_ADMIN_TOKEN: token, AUTOMATION_DIR: mkdtempSync(join(tmpdir(), 'chat-')) });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  t.after(() => { app.server.close(); app.jobs.close(); });
  const url = 'http://127.0.0.1:' + app.server.address().port + '/api/chat';
  assert.equal((await fetch(url, { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: '{}' })).status, 503);
});

test('event summary persists before approval, never dispatches and uses only the matching previous snapshot', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'brief-')), 'jobs.sqlite');
  const calls = [];
  let work = 0;
  const plugin = {
    manual: true, canReview: true, describe: () => ({ scope: 'demo/app' }),
    summarize: async data => { calls.push(data); return '日期显示会多算一周。'; },
    prepare: async () => { work++; return { body: 'actual review' }; }
  };
  const input = { key: 'a', title: 'Dates', summary: 'Rounds up', url: 'https://github.com/demo/app/pull/19',
    kind: 'pr', head: '123', sourceUpdated: '2026-01-01T00:00:00Z', token: 'private', files: ['secret'] };
  let q = queue(path, { github: plugin });
  const id = q.enqueue('github', input);
  q.enqueue('github', input);
  const job = key => q.snapshot().jobs.find(item => item.id === key);
  const pending = job(id);
  assert.equal(pending.brief.pending, true);
  await assert.rejects(q.act(id, 'dispatch', pending.revision), { status: 409 });
  await Promise.all([q.summarizeNext(), q.summarizeNext()]);
  await q.runNext();
  assert.equal(work, 0);
  assert.equal(calls.length, 1);
  assert.doesNotMatch(JSON.stringify(calls), /private|secret/);
  assert.equal(job(id).brief.summary, '日期显示会多算一周。');
  await assert.rejects(q.act(id, 'dispatch', pending.revision), { status: 409 });
  q.close();
  q = queue(path, { github: plugin });
  await q.summarizeNext();
  assert.equal(calls.length, 1);
  const prior = job(id);
  const next = q.enqueue('github', { ...input, key: 'b', summary: 'Rounds down', sourceUpdated: '2026-01-02T00:00:00Z' });
  await q.summarizeNext();
  assert.equal(job(id).status, 'stale');
  await assert.rejects(q.act(id, 'dispatch', prior.revision), { status: 409 });
  assert.equal(calls[1].previous.description, 'Rounds up');
  assert.equal(job(next).brief.change, 'edited');
  const latest = q.enqueue('github', { ...input, key: 'c', head: '234', summary: 'Rounds down', sourceUpdated: '2026-01-03T00:00:00Z' });
  await q.summarizeNext();
  assert.equal(job(latest).brief.change, 'commit');
  assert.match(job(latest).brief.summary, /新提交/);
  assert.equal(work, 0);
  await q.act(latest, 'dispatch', job(latest).revision);
  await q.runNext();
  assert.equal(work, 1);
  assert.equal(job(latest).body, 'actual review');
  q.close();
});

test('failed summary preserves the original Issue text without approving a repair or exposing secrets', async () => {
  const q = queue(':memory:', { github: { manual: true, canReview: true, describe: () => ({ scope: 'demo/app' }),
    summarize: async () => { throw new Error('private provider error'); } } });
  const id = q.enqueue('github', { key: 'issue', kind: 'issue', url: 'https://github.com/demo/app/issues/20',
    title: 'Fix parser', summary: 'Empty input crashes.' });
  await q.summarizeNext();
  const job = q.timeline().items[0].job;
  assert.equal(job.status, 'ready');
  assert.equal(job.brief.pending, false);
  assert.equal(job.brief.excerpt, 'Empty input crashes.');
  assert.doesNotMatch(JSON.stringify(job), /private provider error/);
  await q.act(id, 'dismiss', job.revision);
  assert.equal(q.snapshot().jobs[0].status, 'done');
  q.close();
});
