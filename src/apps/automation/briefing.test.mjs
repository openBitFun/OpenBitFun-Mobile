import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { host, chatRuntime } from './server.mjs';
import { briefingCommand } from './briefing.mjs';

function setup(t, options = {}) {
  const env = { AUTOMATION_ADMIN_TOKEN: 'test'.repeat(10), AUTOMATION_TIMEZONE: 'Asia/Shanghai',
    AUTOMATION_DIR: mkdtempSync(join(tmpdir(), 'briefing-')), ...options };
  const github = () => ({ cursor: 'github', describe: () => ({ name: 'GitHub', scope: 'demo/mobile' }),
    poll: async () => undefined });
  const start = () => host(env, undefined, github);
  let app = start();
  t.after(() => {
    app.server.close();
    app.jobs.close();
    rmSync(env.AUTOMATION_DIR, { recursive: true, force: true });
  });
  return { app, env, restart() { app.jobs.close(); return app = start(); } };
}

const mail = { kind: 'mail', key: 'm', title: 'New mail', target: 'demo', url: 'https://mail.google.com/mail/u/?authuser=demo#all/ab' };
const merge = { kind: 'merge', key: 'p', title: 'Merged', target: 'demo/mobile #4', url: 'https://github.com/demo/mobile/pull/4' };

test('explicit chat commands persist, respect a pause, and never run through the model', async t => {
  const { app, restart } = setup(t, { AUTOMATION_DAILY_DIGEST_HOUR: '7' });
  const plan = app.jobs.briefing;
  assert.equal(plan.status().time, '07:00');
  const chat = chatRuntime(async () => assert.fail('unexpected model call'), app.jobs, 'demo');
  const input = { id: 'briefing-turn-001', message: '工作日早上八点半，只看 GitHub 晨报' };
  assert.equal((await chat.send(input)).briefing, true);
  assert.match(app.jobs.turn(input.id).reply, /周一至周五 08:30.*GitHub/);
  assert.match((await chat.send({ id: 'briefing-turn-002', message: '暂停晨报' })).reply, /已暂停/);
  await chat.send(input);
  assert.equal(plan.status().version, 2);
  assert.equal(plan.status().nextDay, null);
  assert.match(briefingCommand('晨报只看 Gmail', plan), /暂停/);
  assert.match(briefingCommand('把晨报改到工作日早上九点零五分', plan), /暂停/);
  assert.equal(plan.status().time, '09:05');
  assert.match(briefingCommand('恢复晨报', plan), /09:05.*Gmail/);
  assert.match(briefingCommand('每天早上8点给我发晨报', plan), /每天 08:00/);
  assert.match(briefingCommand('工作日早上8:30给我发 GitHub 和 Gmail 晨报', plan), /08:30.*GitHub.*Gmail/);
  const saved = plan.status();
  for (const text of ['查看晨报设置', 'GitHub 晨报', '给我发一份 GitHub 晨报', '每天晨报', '把这句话翻译成英文：暂停晨报', '「暂停晨报」',
    '如果关闭晨报会怎样？', '晨报改到 26:15', '晨报改到早上十八点', '暂停晨报？', '工作日八点只看 Gmail 晨报并合并 #4']) {
    briefingCommand(text, plan);
    assert.equal(plan.status().version, saved.version, text);
  }
  assert.equal(app.jobs.personal.snapshot().activity.length, saved.version);
  assert.deepEqual(restart().jobs.briefing.status(), saved);
});

test('weekdays use local minutes, include weekend arrivals once and omit unselected sources', async t => {
  const { app } = setup(t);
  const plan = app.jobs.briefing;
  const fri = new Date('2026-12-18T01:00Z');
  const schedule = plan.save({ ...plan.status(fri), days: 'weekdays', time: '08:30', source: 'github' }, fri);
  assert.equal(schedule.nextDay, '2026-12-21');
  t.mock.method(Date, 'now', () => Date.parse('2026-12-19T04:00Z'));
  app.jobs.enqueue('gmail', mail);
  app.jobs.enqueue('github', merge);
  await app.sync('github');
  assert.equal(await app.generateDailyDigest(new Date('2026-12-20T01:00Z')), null);
  assert.equal(await app.generateDailyDigest(new Date('2026-12-21T00:29Z')), null);
  const monday = new Date('2026-12-21T00:30Z');
  const report = await app.generateDailyDigest(monday);
  assert.equal(report.day, '2026-12-21');
  assert.deepEqual(report.entries.map(e => e.url), [merge.url]);
  assert.deepEqual(report.unavailable, []);
  assert.doesNotMatch(report.body, /邮件|Gmail/);
  assert.equal(plan.status(monday).nextDay, '2026-12-22');
  assert.deepEqual(await app.generateDailyDigest(monday), report);
  assert.equal(app.jobs.timeline().items.filter(i => i.digest).length, 1);
  const next = plan.save({ ...schedule, time: '10:00' }, monday);
  assert.equal(next.nextDay, '2026-12-22');
  plan.save({ ...next, enabled: false }, monday);
  assert.equal(await app.generateDailyDigest(new Date('2026-12-22T03:00Z')), null);
});

test('HTTP preview is authenticated, read-only and does not consume mail or send a notification', async t => {
  const { app, env } = setup(t, { AUTOMATION_NOTIFY_URL: 'http://127.0.0.1/notify', AUTOMATION_DAILY_DIGEST_HOUR: '0' });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + app.server.address().port + '/api/';
  const api = (path, body) => fetch(origin + path, { headers: { Authorization: 'Bearer ' + env.AUTOMATION_ADMIN_TOKEN },
    method: body ? 'POST' : 'GET', body: body && JSON.stringify(body) });
  assert.equal((await fetch(origin + 'briefing/preview')).status, 401);
  const { briefing } = await (await api('jobs?offset=0')).json();
  for (const change of [{ time: '8:99' }, { source: 'constructor' }, { days: 'weekly' }, { enabled: 1 }]) {
    assert.equal((await api('briefing', { ...briefing, ...change })).status, 400);
  }
  const saved = await (await api('briefing', { ...briefing, source: 'gmail' })).json();
  assert.equal(saved.version, 1);
  assert.equal((await api('briefing', briefing)).status, 409);
  assert.equal((await (await api('status')).json()).digest.source, 'gmail');
  const notifications = [];
  const original = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (url, options) => {
    if (String(url) !== env.AUTOMATION_NOTIFY_URL) return original(url, options);
    notifications.push(JSON.parse(options.body));
    return Promise.resolve(new Response());
  });
  app.jobs.enqueue('gmail', mail);
  app.jobs.enqueue('github', merge);
  const preview = await (await api('briefing/preview')).json();
  assert.deepEqual(preview.entries.map(e => e.url), [mail.url]);
  assert.deepEqual(preview.unavailable, ['Gmail']);
  assert.equal(app.jobs.latestDigest(), null);
  assert.equal(notifications.length, 0);
  const tomorrow = new Date(saved.nextDay + 'T00:00:00+08:00');
  const result = await app.generateDailyDigest(tomorrow);
  assert.equal(result.mailCount, 1);
  await app.generateDailyDigest(tomorrow);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].entries, undefined);
  assert.equal((await (await api('briefing/preview')).json()).mailCount, 0);
  assert.deepEqual((await (await api('digest')).json()).entries, preview.entries);
});

test('a quiet day checkpoints the next interval, including late polling and state changes', async t => {
  const { app } = setup(t);
  const first = new Date('2026-12-21T00:00:02Z');
  await app.sync('github');
  const quiet = await app.generateDailyDigest(first);
  assert.equal(quiet.githubCount, 0);
  assert.deepEqual(quiet.unavailable, ['Gmail']);
  assert.equal(app.jobs.timeline().items.length, 0);
  t.mock.method(Date, 'now', () => first.getTime() + 5000);
  app.jobs.enqueue('gmail', mail);
  assert.equal((await app.generateDailyDigest(new Date(first.getTime() + 60000))).mailCount, 0);
  const second = await app.generateDailyDigest(new Date('2026-12-22T00:00:22Z'));
  assert.equal(second.mailCount, 1);
  await app.jobs.runNext();
  const row = app.jobs.snapshot().jobs.find(job => job.kind === 'mail');
  t.mock.method(Date, 'now', () => Date.parse('2026-12-22T00:01Z'));
  await app.jobs.act(row.id, 'dismiss', row.revision);
  assert.equal((await app.generateDailyDigest(new Date('2026-12-23T00:00Z'))).mailCount, 0);
});

test('upgrading a host keeps old text-only reports and backfills arrivals', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'briefing-migrate-'));
  const db = new DatabaseSync(join(dir, 'jobs.sqlite'));
  db.exec(`
    CREATE TABLE digests(day TEXT PRIMARY KEY, body TEXT NOT NULL, mail_count INTEGER NOT NULL,
      github_count INTEGER NOT NULL, created INTEGER NOT NULL);
    CREATE TABLE jobs(id TEXT PRIMARY KEY, plugin TEXT, input TEXT, status TEXT, draft TEXT, error TEXT, updated INTEGER);
  `);
  const last = Date.parse('2026-12-21T00:00Z');
  db.prepare('INSERT INTO digests VALUES (?,?,?,?,?)').run('2026-12-21', 'previous report', 0, 1, last);
  db.prepare("INSERT INTO jobs VALUES ('old','gmail',?,'queued',NULL,NULL,?)").run(JSON.stringify(mail), last + 60_000);
  db.close();
  const app = host({ AUTOMATION_ADMIN_TOKEN: 'test'.repeat(10), AUTOMATION_DIR: dir });
  t.after(() => { app.jobs.close(); rmSync(dir, { recursive: true, force: true }); });
  const result = await app.generateDailyDigest(new Date('2026-12-22T00:00Z'));
  assert.equal(result.mailCount, 1);
  const timeline = app.jobs.timeline().items.filter(i => i.digest);
  assert.equal(timeline[0].digest.body, 'previous report');
  assert.equal(timeline[0].digest.entries, undefined);
  assert.equal(timeline[1].digest.entries[0].url, mail.url);
});
