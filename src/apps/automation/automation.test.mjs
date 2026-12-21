import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { github } from './plugins/github.mjs';
import { queue } from './queue.mjs';
import { host } from './server.mjs';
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
  const plugin = github({ ...githubEnv(), GITHUB_AUTHOR: 'bitfun-ai' }, async () => 'review', send, { get: () => writer });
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
