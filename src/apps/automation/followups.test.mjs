import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { github } from './plugins/github.mjs';
import { gmail } from './plugins/gmail.mjs';
import { queue } from './queue.mjs';
import { chatRuntime } from './server.mjs';
import { nextMorning } from './followups.mjs';
import { Problem } from './common.mjs';

const now = Date.parse('2026-12-18T08:20:00Z');
const owner = 'me@example.test';
const source = { kind: 'mail', owner, thread: 't1' };
const file = () => join(mkdtempSync(join(tmpdir(), 'follow-')), 'jobs.db');
function mailbox() {
  const account = { email: owner, refresh: 'test', compose: true };
  const state = { writes: [], account, messages: [], offline: false };
  state.add = (id, sent = true) => state.messages.push({
    id, internalDate: String(now + state.messages.length), threadId: 't1', labelIds: [sent ? 'SENT' : 'INBOX'],
    payload: { headers: [{ name: 'From', value: sent ? owner : 'support@example.test' },
      { name: 'To', value: sent ? 'Support <support@example.test>' : owner },
      { name: 'Message-Id', value: '<' + id + '@example.test>' }, { name: 'Subject', value: '安装失败' }] }
  });
  state.add('a');
  state.plugin = gmail({ GOOGLE_CLIENT_ID: 'fake', GOOGLE_CLIENT_SECRET: 'fake' }, { get: () => account }, async (url, init) => {
    if (url.endsWith('/token')) return { access_token: 'test', expires_in: 3600 };
    if (state.offline) throw new Problem('offline');
    if (url.endsWith('/drafts')) {
      state.writes.push(JSON.parse(init.body));
      if (state.timeout) throw new Error('timeout');
      return { id: 'saved', message: { threadId: 't1' } };
    }
    assert.ok(!init.method);
    if (url.includes('/messages?')) return { messages: [{ id: 'a' }] };
    assert.match(url, /format=metadata/);
    if (url.includes('/messages/a?')) return state.messages[0];
    assert.match(url, /threads\/t1\?/);
    return { id: 't1', messages: state.messages };
  });
  return state;
}
const latest = q => q.timeline().items.at(-1)?.update;

test('morning uses host calendar with weekday rollover and DST', () => {
  assert.equal(new Date(nextMorning(now, 'Asia/Shanghai', 8, 1)).toISOString(), '2026-12-21T00:00:00.000Z');
  assert.equal(new Date(nextMorning(Date.parse('2026-03-07T15:00Z'), 'America/New_York', 8)).toISOString(), '2026-03-08T12:00:00.000Z');
});

test('a thread survives restart, stays quiet, then reports a reply and cancels the conditional nudge', async () => {
  const m = mailbox();
  const path = file();
  let q = queue(path, { gmail: m.plugin });
  assert.equal((await m.plugin.sent())[0].thread, 't1');
  const { due } = await q.follows.schedule(source, { conditional: true, now });
  q.close();
  q = queue(path, { gmail: m.plugin });
  await q.follows.tick(now + 900000);
  assert.equal(latest(q), undefined);
  m.add('b', false);
  await q.follows.tick(now + 1800000);
  assert.match(latest(q).body, /support@example.test/);
  assert.equal(q.follows.active().length, 0);
  await q.follows.tick(due);
  assert.equal(q.timeline().items.length, 1);
  assert.equal(latest(q).draft, undefined);
  q.close();
});

test('failure is not silence, recovery prepares one local draft, Gmail save requires confirmation and an exact thread', async () => {
  const m = mailbox();
  const q = queue(':memory:', { gmail: m.plugin });
  const { due } = await q.follows.schedule(source, { now });
  m.offline = true;
  await q.follows.tick(due);
  await q.follows.tick(due + 900000);
  assert.equal(q.timeline().items.length, 1);
  assert.match(latest(q).body, /没能核对/);
  m.offline = false;
  await q.follows.tick(due + 1800000);
  const note = latest(q);
  assert.equal(note.draft.state, 'preview');
  assert.equal(m.writes.length, 0);
  m.account.compose = false;
  await assert.rejects(q.follows.saveDraft(note.id), { status: 403 });
  m.account.compose = true;
  await q.follows.saveDraft(note.id);
  assert.equal(latest(q).draft.state, 'saved');
  await assert.rejects(q.follows.saveDraft(note.id), { status: 409 });
  assert.equal(m.writes.length, 1);
  assert.equal(m.writes[0].message.threadId, 't1');
  assert.match(Buffer.from(m.writes[0].message.raw, 'base64url').toString(), /In-Reply-To: <a@example.test>/);
  q.close();
});

test('new reply, changed mailbox or lost write response cannot cause duplicate drafts', async () => {
  for (const scenario of ['reply', 'account', 'timeout']) {
    const m = mailbox();
    const q = queue(':memory:', { gmail: m.plugin });
    const { due } = await q.follows.schedule(source, { now });
    await q.follows.tick(due);
    if (scenario === 'reply') m.add('new', false);
    if (scenario === 'account') m.account.email = 'other@example.test';
    if (scenario === 'timeout') m.timeout = true;
    for (let i = 0; i < 2; i++) await assert.rejects(q.follows.saveDraft(latest(q).id));
    assert.equal(m.writes.length, scenario === 'timeout' ? 1 : 0);
    if (m.timeout) assert.equal(latest(q).draft.state, 'uncertain');
    q.close();
  }
});

test('related reference is checked against one open PR in the configured repository', async () => {
  const base = { full_name: 'o/r', permissions: { push: true } };
  const pr = { number: 19, state: 'open', draft: true, title: 'fix', head: { sha: 'v1' }, base: { repo: base } };
  const plugin = github({ GITHUB_CLI_WRITE_AS: 'me', GITHUB_REPOSITORY: 'o/r' }, undefined, async url => {
    if (url.endsWith('/user')) return { login: 'me' };
    if (url.endsWith('/repos/o/r')) return base;
    assert.match(url, /\/repos\/o\/r\/pulls\/19$/);
    return pr;
  }, null, async () => 'test');
  const input = { number: 20, kind: 'issue', summary: 'Related draft: #19.' };
  assert.equal((await plugin.related(input)).number, 19);
  assert.equal(await plugin.related({ ...input, summary: 'duplicate of #19' }), undefined);
  pr.state = 'closed';
  assert.equal(await plugin.related(input), undefined);
});

test('chat resolves follow-ups after restart, runs a requested check once, and honors quiet draft preferences', async () => {
  const path = file();
  const plugin = { describe: () => ({ scope: 'o/r' }), manual: true, check: async () => '仍开放。' };
  let q = queue(path, { github: plugin });
  const payloads = [];
  const chat = () => chatRuntime(async (_, data) => { payloads.push(data); return 'ok'; }, q, 'test');
  const send = (message, n) => chat().send({ message, id: 'test-message-' + n });
  const input = { number: 19, key: 'one', kind: 'pr', target: 'o/r #19 · abc', title: 'fix', url: 'https://github.com/o/r/pull/19' };
  q.enqueue('github', input);
  await send('#19 现在怎么样', 1);
  await send('草稿 PR 只记录', 2);
  q.close();
  q = queue(path, { github: plugin });
  q.enqueue('github', { ...input, key: 'two', number: 21, target: 'o/r #21', url: 'https://github.com/o/r/pull/21', draftPr: true });
  assert.equal(q.timeline().items.filter(item => item.job).length, 1);
  await send('那它测过了吗', 3);
  assert.equal(payloads.at(-1).github[0].target, input.target);
  const receipt = await send('周一早上提醒我', 4);
  assert.match(receipt.reply, /#19/);
  const [{ due }] = q.follows.active();
  await q.follows.tick(due);
  await q.follows.tick(due + 10000);
  assert.match(latest(q).body, /仍开放/);
  assert.equal(q.timeline().items.filter(i => i.update).length, 1);
  assert.equal(q.follows.active().length, 0);
  q.close();
});

test('personal summary keeps reviewed facts, related PR reference and draft authorisation separate', async () => {
  const plugin = { describe: () => ({ scope: 'o/r' }), manual: true,
    related: async () => ({ number: 19, title: 'fix', url: 'https://github.com/o/r/pull/19', head: 'abc', draft: true }),
    summarize: async input => input.kind === 'issue' ? '原帖提到 #' + input.host.related.number : '修复日期。' };
  const q = queue(':memory:', { github: plugin });
  q.enqueue('github', { key: 19, number: 19, kind: 'pr', title: 'date fix', target: 'o/r #19 · abc',
    head: 'abc', draftPr: true, url: 'https://github.com/o/r/pull/19', summary: '12 tests passed' });
  q.enqueue('github', { key: 20, number: 20, kind: 'issue', title: 'dates', target: 'o/r #20',
    url: 'https://github.com/o/r/issues/20', summary: 'Related draft: #19.' });
  await q.summarizeNext();
  await q.summarizeNext();
  assert.equal(q.snapshot().jobs[0].brief.summary, '原帖提到 #19');
  assert.ok(q.snapshot().jobs.every(j => j.status === 'ready'));
  let data;
  const chat = chatRuntime(async (_, d) => { data = d; return 'ok'; }, q, 'test');
  await chat.send({ id: 'followup-context', message: '#20 测过了吗' });
  assert.equal(data.github.length, 2);
  assert.equal(data.github[1].original, '12 tests passed');
  q.close();
});

test('conditional reminder uses the selected thread and keeps its receipt out of model history', async () => {
  const m = mailbox();
  const q = queue(':memory:', { gmail: m.plugin });
  q.follows.announce(await q.follows.schedule(source));
  const chat = chatRuntime(async () => { throw new Error('mail sent to model'); }, q, 'test');
  const receipt = await chat.send({ id: 'followup-on-monday', message: '周一早上没回再提醒我' });
  assert.match(receipt.reply, /如果还没回/);
  assert.equal(q.follows.active().length, 1);
  m.add('b', false);
  const status = await chat.send({ id: 'check-mail-again', message: '对方回了吗？' });
  assert.match(status.reply, /support@example.test/);
  assert.deepEqual(q.chatHistory(), []);
  q.close();
});

test('compose is a separate opt-in and missing scope cannot upgrade the existing read grant', async () => {
  const { accounts } = await import('./oauth.mjs');
  const scope = 'https://www.googleapis.com/auth/gmail.';
  let granted = scope + 'metadata';
  const store = accounts({ AUTOMATION_ORIGIN: 'https://host.example.test', AUTOMATION_ADMIN_TOKEN: 'x'.repeat(32),
    GOOGLE_CLIENT_ID: 'demo', GOOGLE_CLIENT_SECRET: 'fixture' }, file(), async url => url.endsWith('/token')
    ? { access_token: 'demo', refresh_token: 'demo', scope: granted }
    : { emailAddress: owner });
  const authorize = async provider => {
    const auth = new URL(store.start(provider));
    assert.equal(auth.searchParams.get('scope').includes('compose'), provider === 'compose');
    const callback = new URL(auth.searchParams.get('redirect_uri'));
    callback.searchParams.set('code', 'test');
    callback.searchParams.set('state', auth.searchParams.get('state'));
    await store.finish(callback);
  };
  await authorize('gmail');
  await assert.rejects(authorize('compose'), { status: 403 });
  assert.equal(store.get('gmail').compose, false);
  granted += ' ' + scope + 'compose';
  await authorize('compose');
  assert.equal(store.get('gmail').compose, true);
});

test('authenticated reminder routes record notices and an explicit cancellation stops the watch', async t => {
  const { host } = await import('./server.mjs');
  const token = 'y'.repeat(32);
  const app = host({ AUTOMATION_ADMIN_TOKEN: token, AUTOMATION_DIR: mkdtempSync(join(tmpdir(), 'host-watch-')) },
    undefined, () => ({ manual: true, describe: () => ({ scope: 'o/r' }), check: async () => '仍开放。' }));
  app.jobs.enqueue('github', { key: 1, number: 17, title: 'dates', kind: 'issue', target: 'o/r #17', url: 'https://github.com/o/r/issues/17' });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  t.after(() => { app.server.close(); app.jobs.close(); });
  const request = (path, body, auth = true) => fetch('http://127.0.0.1:' + app.server.address().port + '/api/' + path, {
    method: body ? 'POST' : 'GET', body: JSON.stringify(body), headers: auth ? { Authorization: 'Bearer ' + token } : {}
  });
  assert.equal((await request('follow', { number: 17 }, false)).status, 401);
  assert.equal((await request('follow', {})).status, 400);
  assert.equal((await request('follow', { number: 17 })).status, 200);
  assert.equal((await (await request('jobs')).json()).watches[0].number, 17);
  const timeline = await (await request('chat')).json();
  assert.match(timeline.items.find(item => item.update).update.body, /#17/);
  assert.equal((await (await request('unfollow', { number: 17 })).json()).cancelled, true);
  assert.equal((await (await request('jobs')).json()).watches.length, 0);
});

test('reported local tests do not establish CI status and checks are pinned to the current SHA', async () => {
  const head = 'a'.repeat(40);
  const pr = { number: 19, title: 'dates', state: 'open', updated_at: new Date().toISOString(),
    head: { sha: head }, base: { sha: 'b'.repeat(40) }, body: 'tested locally' };
  let returned = [];
  const plugin = github({ GITHUB_CLI_WRITE_AS: 'me', GITHUB_REPOSITORY: 'o/r' }, undefined, async url => {
    if (url.endsWith('/user')) return { login: 'me' };
    if (url.endsWith('/repos/o/r')) return { full_name: 'o/r', permissions: { push: true } };
    if (url.endsWith('/pulls/19')) return pr;
    if (url.includes('/pulls?state=open')) return [pr];
    if (url.includes('/check-runs?')) {
      assert.ok(url.includes('/commits/' + head + '/'));
      return { total_count: returned.length, check_runs: returned };
    }
    return [];
  }, null, async () => 'test');
  const q = queue(':memory:', { github: plugin });
  await q.poll('github');
  const chat = chatRuntime(async () => '作者说本地测过。CI 没跑。', q, 'test');
  const turn = await chat.send({ id: 'check-real-evidence', message: '那它测过了吗？' });
  assert.match(turn.reply, /本地测过。\nPR #19.*无法确认/);
  assert.doesNotMatch(turn.reply, /CI 没跑/);
  returned = [{ head_sha: head, status: 'completed', conclusion: 'success' }];
  assert.match(await plugin.checkRuns(q.reference(19).input), /1 项通过/);
  returned.push({ head_sha: head, status: 'completed', conclusion: 'skipped' });
  assert.match(await plugin.checkRuns(q.reference(19).input), /1 项通过，1 项跳过/);
  pr.draft = true;
  const follow = await chat.send({ id: 'check-draft-evidence', message: '那它测过了吗？' });
  assert.match(follow.reply, /1 项跳过。\n这还是草稿.*跳过的检查/);
  returned.push({ head_sha: head, status: 'completed', conclusion: 'failure' });
  const offline = chatRuntime(async () => { throw new Error('provider unavailable'); }, q, 'test');
  const failed = await offline.send({ id: 'check-no-model-live', message: '那它测过了吗？' });
  assert.match(failed.reply, /1 项失败.*\n.*先看失败/);
  assert.doesNotMatch(failed.reply, /本地测过/);
  pr.head.sha = 'c'.repeat(40);
  await assert.rejects(plugin.checkRuns(q.reference(19).input), { status: 409 });
  q.close();
});

test('continuous mail only reports new incoming mail, even when the owner replied between checks', async t => {
  const m = mailbox();
  m.add('old', false);
  m.add('followup');
  const q = queue(':memory:', { gmail: m.plugin });
  t.after(() => q.close());
  const tracker = q.follows.tracking;
  const { id } = await tracker.start(source, now);
  await assert.rejects(q.follows.schedule(source, { now }), { status: 409 });
  m.add('sent');
  await tracker.tick(now + 300000);
  assert.equal(latest(q), undefined);
  m.add('reply', false);
  m.add('answered');
  await tracker.tick(now + 600000);
  assert.equal(latest(q).trackingId, id);
  assert.match(latest(q).body, /新回复.*support@example.test/);
  assert.equal(latest(q).draft, undefined);
  m.add('spam', false);
  m.messages.at(-1).labelIds = ['SPAM'];
  await tracker.tick(now + 900000);
  assert.equal(q.timeline().items.length, 1);
  m.account.email = 'different@example.test';
  await tracker.tick(now + 1200000);
  await tracker.tick(now + 2100000);
  assert.equal(q.timeline().items.length, 2);
  assert.equal(tracker.list()[0].error, true);
  m.account.email = owner;
  await tracker.tick(now + 3000000);
  assert.equal(q.timeline().items.length, 2);
  assert.equal(tracker.list()[0].error, false);
  assert.equal(tracker.stop(id), true);
  m.add('another', false);
  await tracker.tick(now + 3600000);
  assert.equal(q.timeline().items.length, 2);
  assert.equal(m.writes.length, 0);
});

test('exact sent subject commands are private, reject ambiguity and stop without writing to Gmail', async t => {
  const m = mailbox();
  m.add('prior-reply', false);
  m.messages.at(-1).payload.headers.find(h => h.name === 'Subject').value = 'Re: 安装失败';
  const q = queue(':memory:', { gmail: m.plugin });
  t.after(() => q.close());
  const chat = chatRuntime(async () => assert.fail('unexpected model call'), q, 'sample');
  const send = (n, message) => chat.send({ id: 'tracking-mail-' + n, message });
  assert.match((await send(1, '帮我盯着邮件《安装失败》')).reply, /新回信/);
  assert.equal(q.follows.tracking.list().length, 1);
  assert.match((await send(2, '停止跟进邮件《安装失败》')).reply, /已停止/);
  const [item] = await m.plugin.sent();
  m.plugin.sent = async () => [item, { ...item, thread: 'other' }];
  assert.match((await send(3, '持续跟进邮件《安装失败》')).reply, /唯一/);
  assert.deepEqual(q.chatHistory(), []);
  assert.equal(q.follows.tracking.list().length, 0);
  assert.equal(m.writes.length, 0);
});
