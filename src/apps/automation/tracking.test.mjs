import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { github } from './plugins/github.mjs';
import { queue } from './queue.mjs';
import { chatRuntime, host } from './server.mjs';

const interval = 300_000;
const now = Date.parse('2026-12-21T02:00Z');
const scope = 'demo/mobile';
const input = { key: '19', number: 19, title: '修复离线草稿丢失', target: scope + ' #19 · a17bc803',
  kind: 'pr', head: 'a17bc803'.repeat(5), url: 'https://github.com/' + scope + '/pull/19' };
const updates = jobs => jobs.timeline().items.flatMap(i => i.update ? [i.update] : []);
function repo() {
  const repository = { full_name: scope, permissions: { push: true } };
  const pr = { state: 'open', number: 19, comments: 3, review_comments: 0, title: input.title,
    draft: false, head: { sha: input.head }, base: { repo: repository } };
  const checks = { total_count: 1, check_runs: [{ name: 'iOS 测试', status: 'in_progress', head_sha: input.head }] };
  const plugin = github({ GITHUB_CLI_WRITE_AS: 'demo', GITHUB_REPOSITORY: scope }, undefined, async (url, init) => {
    assert.equal(init.body, undefined);
    if (url.endsWith('/user')) return { login: 'demo' };
    if (url.endsWith('/repos/' + scope)) return repository;
    if (url.endsWith('/pulls/19')) return pr;
    assert.ok(url.endsWith('/commits/' + pr.head.sha + '/check-runs?per_page=100'));
    return checks;
  }, null, async () => 'test-only');
  return { plugin, checks, pr, run: checks.check_runs[0] };
}

test('tracking follows exact CI outcomes through a restart, stays quiet and retires on merge', async t => {
  const path = mkdtempSync(join(tmpdir(), 'bifang-progress-'));
  const { plugin, pr, run, checks } = repo();
  const open = () => queue(join(path, 'test.sqlite'), { github: plugin });
  let jobs = open();
  t.after(() => { jobs.close(); rmSync(path, { recursive: true, force: true }); });
  jobs.enqueue('github', input);
  jobs.personal.create('准备周五发版', ['核对 #19 的检查结果']);
  const chat = chatRuntime(async () => assert.fail('must not invoke model'), jobs, 'demo');
  const send = message => chat.send({ id: 'track-command-' + message.length, message });
  t.mock.method(Date, 'now', () => now);
  assert.match((await send('帮我盯着 #19')).reply, /我会跟进/);
  assert.match((await send('#19 有进展就告诉我')).reply, /已经在跟进/);
  assert.equal(jobs.follows.tracking.list().length, 1);
  const reminder = await jobs.follows.schedule(input, { now });
  await jobs.follows.tracking.tick(now + interval);
  assert.equal(updates(jobs).length, 0);
  run.status = 'completed';
  run.conclusion = 'failure';
  await jobs.follows.tracking.tick(now + interval * 2);
  assert.match(updates(jobs)[0].body, /a17bc803.*检查失败.*iOS 测试/);
  jobs.close();
  jobs = open();
  const tracker = jobs.follows.tracking;
  await tracker.tick(now + interval * 3);
  run.conclusion = null;
  run.status = 'in_progress';
  await tracker.tick(now + interval * 4);
  assert.equal(updates(jobs).length, 1);
  run.status = 'completed';
  run.conclusion = 'success';
  checks.total_count = 101;
  await tracker.tick(now + interval * 5);
  assert.equal(updates(jobs).length, 1);
  checks.total_count = 1;
  pr.comments++;
  await tracker.tick(now + interval * 6);
  assert.match(updates(jobs)[1].body, /新增 1 条评论.*已恢复通过/);
  assert.equal(updates(jobs)[1].url, input.url);
  pr.merged_at = new Date().toISOString();
  pr.state = 'closed';
  await tracker.tick(now + interval * 7);
  await tracker.tick(now + interval * 8);
  assert.equal(updates(jobs).length, 3);
  assert.match(updates(jobs).at(-1).body, /已合入/);
  assert.equal(tracker.list().length, 0);
  assert.equal(jobs.follows.active()[0].due, reminder.due);
  assert.equal(jobs.personal.goals()[0].steps[0].done, false);
  assert.equal(jobs.snapshot().jobs[0].status, 'ready');
});

test('lost checks access, wrong SHA and quiet drafts cannot manufacture successful CI or suppress closure', async t => {
  const { plugin, pr, run } = repo();
  const jobs = queue(':memory:', { github: plugin });
  t.after(() => jobs.close());
  const tracker = jobs.follows.tracking;
  await assert.rejects(tracker.start({ ...input, url: 'https://github.com/other/repo/pull/19' }), { status: 409 });
  await tracker.start(input, now);
  run.status = 'completed';
  run.conclusion = 'success';
  run.head_sha = '0'.repeat(40);
  await tracker.tick(now + interval);
  assert.match(updates(jobs)[0].body, /查不到检查结果/);
  pr.draft = true;
  jobs.follows.setQuiet(true);
  pr.comments++;
  run.head_sha = input.head;
  await tracker.tick(now + interval * 2);
  assert.equal(updates(jobs).length, 1);
  pr.state = 'closed';
  await tracker.tick(now + interval * 3);
  assert.match(updates(jobs).at(-1).body, /已关闭/);
  assert.equal(tracker.list().length, 0);
});

test('authenticated HTTP start and stop are scoped, and cancelling drops in-flight reads', async t => {
  const path = mkdtempSync(join(tmpdir(), 'bifang-progress-'));
  const token = 'test'.repeat(10);
  let observe = async () => ({ state: 'open', comments: 0 });
  const app = host({ AUTOMATION_ADMIN_TOKEN: token, AUTOMATION_DIR: path }, undefined,
    () => ({ manual: true, describe: () => ({ scope, name: 'GitHub' }), observe: s => observe(s) }));
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  t.after(() => { app.server.close(); app.jobs.close(); rmSync(path, { recursive: true, force: true }); });
  const origin = 'http://127.0.0.1:' + app.server.address().port + '/api/';
  const request = (path, body, auth = true) => fetch(origin + path, { method: body ? 'POST' : 'GET',
    body: JSON.stringify(body), headers: auth ? { Authorization: 'Bearer ' + token } : {} });
  const issue = { ...input, kind: 'issue', target: 'demo/mobile #19', url: input.url.replace('/pull/', '/issues/') };
  app.jobs.enqueue('github', issue);
  const start = { action: 'start', number: 19, url: issue.url };
  assert.equal((await request('tracking', start, false)).status, 401);
  assert.equal((await request('tracking', { ...start, url: input.url })).status, 409);
  assert.equal((await request('tracking', { ...start, thread: 'abc' })).status, 400);
  assert.equal((await request('tracking', { action: 'start', owner: 'other', thread: 'abc' })).status, 409);
  const watch = await (await request('tracking', start)).json();
  assert.equal((await (await request('jobs')).json()).tracking[0].id, watch.id);
  let resolve;
  observe = () => new Promise(r => { resolve = r; });
  const running = app.jobs.follows.tracking.tick(watch.checked + interval);
  const stop = { action: 'stop', id: watch.id };
  assert.equal((await (await request('tracking', stop)).json()).stopped, true);
  resolve({ state: 'closed' });
  await running;
  assert.equal(updates(app.jobs).length, 0);
  observe = async () => ({ state: 'open', comments: 2 });
  const second = await (await request('tracking', start)).json();
  assert.notEqual(watch.id, second.id);
  assert.equal((await (await request('tracking', stop)).json()).stopped, false);
  assert.equal(app.jobs.follows.tracking.list().length, 1);
});
