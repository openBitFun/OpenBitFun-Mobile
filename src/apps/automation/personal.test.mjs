import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { queue } from './queue.mjs';
import { chatRuntime, host } from './server.mjs';

const dir = () => mkdtempSync(join(tmpdir(), 'bifang-personal-'));
const tick = () => new Promise(resolve => setImmediate(resolve));
const pr = (number = 19) => ({ kind: 'pr', number, key: 'v1-' + number, title: 'Dates', head: 'abc',
  url: 'https://github.com/demo/app/pull/' + number, target: 'demo/app #' + number + ' · abc' });
const plugin = { manual: true, canReview: true, allowMerge: true, describe: () => ({ scope: 'demo/app' }),
  prepare: async () => ({ body: 'review', author: 'bot', mergeCandidate: true }) };
const turn = (n, message) => ({ id: 'personal-test-' + n, message });

test('concurrent acceptance, independent cancellation and late completions preserve other turns', async () => {
  const jobs = queue(':memory:', {});
  const calls = [];
  const chat = chatRuntime((_, data) => new Promise(resolve => calls.push({ data, resolve })), jobs, 'model');
  for (let i = 0; i < 4; i++) assert.equal(chat.accept(turn(i, 'test ' + i)).status, i < 2 ? 'running' : 'queued');
  chat.cancel(turn(0).id);
  chat.cancel(turn(3).id);
  assert.equal(calls.length, 2);
  calls[1].resolve('done');
  await tick();
  assert.equal(calls[2].data.message, 'test 2');
  assert.equal(calls[2].data.history.length, 1);
  calls[0].resolve('late');
  calls[2].resolve('ok');
  await tick();
  assert.equal(jobs.turn(turn(0).id).reply, null);
  assert.deepEqual([0,1,2,3].map(n => jobs.turn(turn(n).id).status), ['cancelled','completed','completed','cancelled']);
  assert.equal(jobs.personal.snapshot().turns.length, 0);
  jobs.close();
});

test('restart resumes queued text only, never plays a command from the generation queue', async () => {
  const path = join(dir(), 'jobs.db');
  let jobs = queue(path, { github: plugin });
  jobs.enqueue('github', pr());
  jobs.beginTurn(turn(1).id, 'question', 'demo');
  jobs.beginTurn(turn(2).id, '审一下 #19', 'demo', 'queued');
  jobs.close();
  jobs = queue(path, { github: plugin });
  chatRuntime(async () => 'answer', jobs, 'demo');
  await tick();
  assert.equal(jobs.turn(turn(1).id).status, 'interrupted');
  assert.equal(jobs.turn(turn(2).id).reply, 'answer');
  assert.equal(jobs.reference(19).job.status, 'ready');
  jobs.close();
});

test('in-flight user focus wins over unrelated events, review runs but all writes stay held across revisions', async () => {
  const path = join(dir(), 'jobs.db');
  let jobs = queue(path, { github: plugin });
  const id = jobs.enqueue('github', pr());
  const arrival = jobs.timeline().items[0].at;
  const chat = chatRuntime(async () => '恢复发布 #19', jobs, 'demo');
  const request = chat.send(turn(1, '审一下 #19'));
  jobs.enqueue('github', pr(20));
  assert.match((await chat.send(turn(2, '先别发布'))).reply, /#19 已暂停/);
  assert.match((await request).reply, /已安排审阅/);
  await jobs.runNext();
  const { job } = jobs.reference(19);
  assert.equal(job.status, 'draft');
  assert.equal(job.canMerge, false);
  assert.equal(jobs.reference(20).job.publicationHeld, false);
  await assert.rejects(jobs.act(id, 'publish', job.revision), { status: 409 });
  await assert.rejects(jobs.act(id, 'merge', job.revision, job.head), { status: 409 });
  await chat.send(turn(3, '还有什么？'));
  await tick();
  assert.equal(jobs.reference(19).job.publicationHeld, true);
  const items = jobs.timeline().items;
  assert.equal(items.find(i => i.job?.id === id).at, arrival);
  assert.equal(items.filter(i => i.update?.jobId === id).length, 1);
  jobs.close();
  jobs = queue(path, { github: plugin });
  jobs.enqueue('github', { ...pr(), head: 'def', key: 'v2' });
  assert.equal(jobs.reference(19).job.publicationHeld, true);
  const after = chatRuntime(async () => 'ok', jobs, 'demo');
  assert.match((await after.send(turn(4, '恢复发布'))).reply, /没有变更/);
  assert.match((await after.send(turn(5, '恢复发布 #19'))).reply, /没有发布/);
  assert.equal(jobs.reference(19).job.publicationHeld, false);
  await assert.rejects(jobs.act(id, 'publish', job.revision), { status: 409 });
  jobs.close();
});

test('hold and release during preflight invalidate publication, merge and PR creation', async () => {
  for (const action of ['publish', 'merge', 'open-pr']) {
    let unblock;
    let writes = 0;
    const prepare = () => new Promise(resolve => { unblock = () => resolve(() => { writes++; }); });
    const jobs = queue(':memory:', { github: { ...plugin, prepareWrite: prepare, prepareMerge: prepare,
      repair: { capabilities: { write: true }, propose: async () => ({ stage: 'proposed' }), prepareOpen: prepare } } });
    const input = action === 'open-pr' ? { ...pr(), kind: 'issue', url: 'https://github.com/demo/app/issues/19' } : pr();
    const id = jobs.enqueue('github', input);
    const read = () => jobs.reference(19).job;
    await jobs.act(id, 'dispatch', read().revision);
    await jobs.runNext();
    const work = jobs.act(id, action, read().revision, 'abc');
    jobs.personal.restrict(input, true);
    assert.ok(!read().repairOptions?.write);
    jobs.personal.restrict(input, false);
    unblock();
    if (action === 'publish') await work;
    else await assert.rejects(work, { status: 409 });
    assert.equal(writes, 0);
    assert.equal(read().status, action === 'open-pr' ? 'todo' : 'draft');
    jobs.close();
  }
});

test('goals have versioned steps, survive restart and only inform related conversations', async () => {
  const path = join(dir(), 'jobs.db');
  let jobs = queue(path, { github: plugin });
  jobs.enqueue('github', pr());
  const input = turn(1, '目标：发版；审阅 #19；整理说明');
  const first = chatRuntime(async () => 'ok', jobs, 'demo');
  await first.send(input);
  await first.send(input);
  const [goal] = jobs.personal.goals();
  jobs.personal.change(goal.id, 1, 'toggle', 0);
  assert.throws(() => jobs.personal.change(goal.id, 1, 'pause'), { status: 409 });
  jobs.close();
  jobs = queue(path, { github: plugin });
  const calls = [];
  const chat = chatRuntime(async (_, data) => { calls.push(data); return 'ok'; }, jobs, 'demo');
  await chat.send(turn(2, '看看 #19'));
  await chat.send(turn(3, '天气'));
  await tick();
  assert.deepEqual(calls[0].goals, [{ title: '发版', next: '整理说明' }]);
  assert.deepEqual(calls[1].goals, []);
  assert.equal(jobs.personal.goals().length, 1);
  jobs.personal.change(goal.id, 2, 'pause');
  assert.throws(() => jobs.personal.change(goal.id, 3, 'toggle', 1));
  jobs.personal.change(goal.id, 3, 'resume');
  jobs.personal.change(goal.id, 4, 'toggle', 1);
  jobs.personal.change(goal.id, 5, 'complete');
  assert.deepEqual(jobs.personal.goals(), []);
  assert.equal(jobs.personal.activity()[0].event, 'completed');
  jobs.close();
});

test('host authenticates goals, activity, immediate submissions and off-page status', async t => {
  const token = 'a'.repeat(32);
  const app = host({ AUTOMATION_ADMIN_TOKEN: token, AUTOMATION_DIR: dir(), REVIEW_MODEL: 'demo',
    REVIEW_API_KEY: 'fixture', REVIEW_URL: 'https://example.test', BIFANG_REVIEW_BIN: 'unused' });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  t.after(() => { app.server.close(); app.jobs.close(); });
  const request = (path, body, auth = true) => fetch('http://127.0.0.1:' + app.server.address().port + '/api/' + path, {
    method: body ? 'POST' : 'GET', body: JSON.stringify(body), headers: auth ? { Authorization: 'Bearer ' + token } : {}
  });
  assert.equal((await request('goals', { title: 'test' }, false)).status, 401);
  assert.equal((await request('activity', undefined, false)).status, 401);
  assert.equal((await request('goals', { title: 'test', steps: [1] })).status, 400);
  const goal = await (await request('goals', { title: 'test' })).json();
  assert.equal((await request('goals/' + goal.id, { version: 1, action: 'pause' })).status, 200);
  const input = turn(1, '我的目标');
  assert.equal((await request('chat', { ...input, background: true })).status, 202);
  const reply = await (await request('chat?pending=' + input.id)).json();
  assert.match(reply.pending[0].reply, /已暂停/);
  const snapshot = await (await request('jobs')).json();
  assert.equal(snapshot.chat.concurrent, true);
  const page = await (await request('activity?before=' + snapshot.personal.activity[0].seq)).json();
  assert.equal(page.length, 1);
});

test('stopping one dispatched review discards its late result while a second review finishes', async () => {
  const pending = new Map();
  const jobs = queue(':memory:', { github: { ...plugin, prepare: (input, signal) =>
    new Promise(resolve => pending.set(input.number, { resolve, signal })) } });
  for (const n of [19,20,21]) {
    const id = jobs.enqueue('github', pr(n));
    await jobs.act(id, 'dispatch', jobs.reference(n).job.revision);
  }
  const work = Promise.all([jobs.runNext(), jobs.runNext()]);
  for (const n of [19,21]) {
    const { job } = jobs.reference(n);
    assert.equal(job.cancellable, true);
    await jobs.act(job.id, 'cancel', job.revision);
  }
  assert.equal(pending.get(19).signal.aborted, true);
  for (const { resolve } of pending.values()) resolve({ author: 'test', body: 'result' });
  await work;
  assert.deepEqual([19,20,21].map(n => jobs.reference(n).job.status), ['cancelled','draft','cancelled']);
  assert.equal(jobs.reference(19).job.body, undefined);
  jobs.close();
});

test('named email follow-up runs alongside a held review and never sends the private receipt to the model', async () => {
  const jobs = queue(':memory:', { github: plugin, gmail: { thread: async (thread, owner) =>
    ({ title: '排期', party: '支持组', outgoing: false, at: Date.now(), version: 'v1', owner, thread }) } });
  jobs.enqueue('github', pr());
  await jobs.follows.schedule({ kind: 'mail', thread: 't1', owner: 'me' });
  const calls = [];
  const chat = chatRuntime(async (_, data) => { calls.push(data); return 'ok'; }, jobs, 'demo');
  const results = await Promise.all(['审一下 #19', '先别发布', '再看看支持组回信'].map((message, i) => chat.send(turn(i, message))));
  assert.match(results[2].reply, /支持组/);
  assert.equal(calls.length, 0);
  assert.equal(jobs.reference(19).job.publicationHeld, true);
  assert.doesNotMatch(JSON.stringify(jobs.chatHistory()), /支持组|排期/);
  await jobs.follows.schedule({ kind: 'mail', thread: 't2', owner: 'me' });
  assert.match((await chat.send(turn(4, '再看看支持组回信'))).reply, /唯一确定/);
  jobs.close();
});

test('a concise PR answer uses the current verified Issue link, without carrying a stale reference after an edit', async () => {
  const jobs = queue(':memory:', { github: { ...plugin, summarize: async () => '日期修正',
    related: async issue => issue.summary.includes('draft') ? { number: 19, url: pr().url, title: 'dates', head: 'abc', draft: true } : undefined } });
  const issue = { ...pr(20), kind: 'issue', url: 'https://github.com/demo/app/issues/20', summary: 'Related draft: #19' };
  jobs.enqueue('github', { ...pr(), summary: 'recent workspaces', draftPr: true });
  jobs.enqueue('github', issue);
  await jobs.summarizeNext();
  await jobs.summarizeNext();
  const calls = [];
  const chat = chatRuntime(async (_, data) => {
    calls.push(data);
    if (data.message === '#19 改了啥？') return '这是一个包含很多术语的长回答'.repeat(8);
    return '8 天前改为显示“1 周前”。另外，作者跑了测试。';
  }, jobs, 'demo');
  const answer = await chat.send(turn(1, 'PR #19 改了什么？'));
  assert.match(answer.reply, /1 周前.*#20/);
  assert.doesNotMatch(answer.reply, /测试/);
  assert.equal(calls[0].github[1].kind, 'issue');
  assert.equal(calls[0].github[0].summary, undefined);
  assert.match((await chat.send(turn(4, '#19 改了啥？'))).reply, /^日期修正。.*#20/);
  assert.match((await chat.send(turn(2, '详细解释 #19 的改动'))).reply, /测试/);
  jobs.enqueue('github', { ...issue, key: 'revised', summary: 'no longer linked' });
  await jobs.summarizeNext();
  assert.doesNotMatch((await chat.send(turn(3, '#19 做了啥？'))).reply, /#20/);
  assert.equal(calls.at(-1).github.length, 1);
  assert.equal(jobs.reference(19).job.status, 'ready');
  jobs.close();
});

test('an empty morning remains in the archive, never sends or occupies a chat page, and does not imply Gmail synced', async t => {
  let deliveries = 0;
  t.mock.method(globalThis, 'fetch', async () => { deliveries++; return new Response(''); });
  const app = host({ AUTOMATION_DIR: dir(), AUTOMATION_ADMIN_TOKEN: 's'.repeat(32),
    AUTOMATION_NOTIFY_URL: 'https://example.test/notify', AUTOMATION_DAILY_DIGEST_HOUR: '0' }, undefined,
    () => ({ ...plugin, cursor: 'test', poll: async () => [] }));
  await app.sync('github');
  const today = await app.generateDailyDigest();
  assert.match(today.body, /Gmail 未完成同步/);
  assert.doesNotMatch(today.body, /0 封邮件/);
  assert.equal(app.jobs.latestDigest().day, today.day);
  assert.deepEqual(await app.generateDailyDigest(), today);
  assert.equal(app.jobs.timeline().items.length, 0);
  assert.equal(deliveries, 0);
  app.jobs.saveDigest('2025-01-01', '有邮件', 1, 0);
  app.jobs.saveDigest('2025-01-02', '有合入', 0, 1);
  assert.equal(app.jobs.timeline().items.length, 2);
  app.jobs.close();
});

test('the host links a CI reply to its own pending review, never a newer job chosen by the model', async () => {
  const jobs = queue(':memory:', { github: { ...plugin, checkRuns: async () => '检查已完成。' } });
  const id = jobs.enqueue('github', pr());
  await jobs.act(id, 'dispatch', jobs.reference(19).job.revision);
  await jobs.runNext();
  const chat = chatRuntime(async () => '作者说本地跑过测试。', jobs, 'demo');
  const reply = await chat.send(turn(1, '#19 测过了吗？'));
  assert.equal(reply.reviewId, id);
  assert.equal(jobs.turn(reply.id).reviewId, id);
  assert.equal((await chat.send(turn(2, '那它改了什么？'))).reviewId, undefined);
  assert.equal(jobs.reference(19).job.status, 'draft');
  jobs.close();
});
