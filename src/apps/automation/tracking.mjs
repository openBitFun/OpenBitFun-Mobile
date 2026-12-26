import { randomUUID } from 'node:crypto';
import { digest, Problem } from './common.mjs';

const interval = 5 * 60_000;
const keyFor = source => digest(source.kind === 'mail'
  ? ['replies', source.owner, source.thread] : ['progress', source.url]);
const subject = s => s.kind === 'mail' ? '《' + s.title + '》' : s.target + '「' + s.title + '」';

function compare(s, prev, next) {
  const name = subject(s);
  if (s.kind === 'mail') {
    const seen = new Set(prev.ids);
    const added = next.incoming.filter(m => !seen.has(m.id) && m.at >= prev.since);
    if (!added.length) return;
    return name + (added.length > 1 ? '有 ' + added.length + ' 封新来信，最近一封来自' : '收到新回复，来自') +
      (added.at(-1).from || '未知发件人') + '。';
  }
  if (next.state !== 'open') return name + (next.state === 'merged' ? '已合入。' : '已关闭。') + '这条跟进就到这里。';
  const changes = [];
  const comments = ['comments', 'reviews'].reduce((n, k) =>
    n + (Number.isInteger(next[k]) && Number.isInteger(prev[k]) ? Math.max(0, next[k] - prev[k]) : 0), 0);
  if (comments) changes.push('新增 ' + comments + ' 条评论');
  if (next.head) {
    // The repository feed already delivers new commits and ready-for-review
    // events. Only surface check outcomes, not the intervening poll ticks.
    const changed = prev.head !== next.head || prev.outcome !== next.ci;
    const commit = next.head.slice(0, 8);
    if (changed && next.ci === 'failed') changes.push(commit + ' 的检查失败了' + (next.failure ? '（' + next.failure + '）' : ''));
    if (changed && next.ci === 'passed') changes.push(commit + ' 的检查' + (prev.outcome === 'failed' ? '已恢复通过' : '全部通过'));
    if (next.ci === 'unknown' && prev.ci !== 'unknown') changes.push('暂时查不到检查结果，仍会跟进评论和合入');
  }
  if (changes.length) return name + '有新进展。' + changes.join('，') + '。';
}

// Continuous tracking has its own identity and lifecycle. Closing a PR ends
// tracking, but cannot cancel an explicitly scheduled morning reminder.
export function tracking(db, plugins, report) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS tracking (
      id TEXT PRIMARY KEY, target TEXT UNIQUE, source TEXT NOT NULL, baseline TEXT NOT NULL,
      checked INTEGER NOT NULL, next INTEGER NOT NULL, error INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS tracking_next ON tracking(next);
  `);
  const busy = new Set();
  const summary = row => {
    const s = JSON.parse(row.source);
    const baseline = JSON.parse(row.baseline);
    return { id: row.id, kind: s.kind, title: s.title, target: s.target, url: s.url, number: s.number,
      thread: s.thread, owner: s.owner, checked: row.checked, error: !!row.error, ci: baseline.ci };
  };
  const list = () => db.prepare('SELECT * FROM tracking ORDER BY rowid DESC').all().map(summary);
  const find = source => db.prepare('SELECT * FROM tracking WHERE target=?').get(keyFor(source));
  const current = id => db.prepare('SELECT * FROM tracking WHERE id=?').get(id);
  const activity = (s, event, now) => db.prepare("INSERT INTO activity(at,kind,subject,event) VALUES(?,'watch',?,?)")
    .run(now, s.target || s.title, event);
  function stop(id) {
    const row = db.prepare('DELETE FROM tracking WHERE id=? RETURNING source').get(id);
    if (row) activity(JSON.parse(row.source), 'stopped', Date.now());
    return !!row;
  }
  async function read(s) {
    if (s.kind === 'mail') return plugins.gmail.thread(s.thread, s.owner, { includeIncoming: true });
    if (!plugins.github?.observe || !['issue','pr'].includes(s.kind) || !s.url?.startsWith('https://github.com/' + plugins.github.describe().scope + '/')) {
      throw new Problem('无法核对仓库，请重新选择原帖', 409);
    }
    return plugins.github.observe(s);
  }
  function baseline(s, facts, previous, now) {
    if (s.kind !== 'mail') return { ...facts, outcome: ['passed','failed'].includes(facts.ci) ?
      facts.ci : previous?.head === facts.head ? previous?.outcome : undefined };
    return { since: previous?.since ?? now, ids: [...new Set([...(previous?.ids ?? []), ...facts.incoming.map(m => m.id)])] };
  }
  async function start(source, now = Date.now()) {
    const key = keyFor(source);
    if (busy.has(key)) throw new Problem('正在核对这件事，请稍后再试', 409);
    const existing = find(source);
    if (existing) return { ...summary(existing), reply: '已经在跟进了。有新进展我会告诉你。' };
    busy.add(key);
    try {
      const facts = await read(source);
      const mail = source.kind === 'mail';
      if (mail && !facts.sentBefore) throw new Problem('请选择一条有发件记录的往来', 409);
      if (!mail && facts.state !== 'open') throw new Problem('原帖已关闭或合入，无需持续跟进', 409);
      // Keep the sent subject even if a reply already added a "Re:" prefix.
      const s = { ...source, title: String(facts.sentTitle || facts.title || source.title || '无标题').replace(/[\r\n]/g, ' ').slice(0, 180),
        url: facts.url || source.url,
        target: mail ? undefined : source.target.split(' · ')[0] };
      const id = randomUUID();
      db.prepare('INSERT INTO tracking VALUES (?,?,?,?,?,?,0)').run(id, key, JSON.stringify(s),
        JSON.stringify(baseline(s, facts, null, now)), now, now + interval);
      activity(s, 'tracking', now);
      const quiet = facts.draft && db.prepare("SELECT value FROM preferences WHERE name='quietDrafts'").get()?.value;
      const detail = quiet ? '草稿期间只记录，转为待审阅后再提醒。' :
        s.kind === 'issue' ? '有新评论或关闭时告诉你。' :
        (facts.ci === 'unknown' ? '暂时查不到检查结果。' : facts.ci === 'failed' ? '当前有检查失败。' : '') +
        '检查有结果、有人评论，或 PR 合入、关闭时，我再告诉你。';
      return { ...summary(current(id)), reply: mail ? '我会留意这条往来。有新回信就告诉你，不会代发邮件。' :
        '我会跟进 #' + s.number + '。' + detail };
    } finally { busy.delete(key); }
  }
  async function tick(now = Date.now()) {
    const row = db.prepare('SELECT * FROM tracking WHERE next<=? ORDER BY next LIMIT 10').all(now)
      .find(w => !busy.has(w.target));
    if (!row) return;
    busy.add(row.target);
    const s = JSON.parse(row.source);
    const prev = JSON.parse(row.baseline);
    try {
      let next;
      try { next = await read(s); }
      catch (error) {
        if (!current(row.id)) return;
        if (!row.error) report(row.id, now, '这次没能核对' + subject(s) +
          ([401,403].includes(error.status) ? '，请检查连接器授权。' : '，我会稍后重试。'), { ...s, trackingId: row.id });
        db.prepare('UPDATE tracking SET next=?,error=1 WHERE id=?').run(now + 3 * interval, row.id);
        return;
      }
      // A cancelled watch must never publish a late response, even when
      // another watch for the same item has already been started.
      if (!current(row.id)) return;
      const quiet = next.draft && db.prepare("SELECT value FROM preferences WHERE name='quietDrafts'").get()?.value;
      const text = quiet ? undefined : compare(s, prev, next);
      const ended = s.kind !== 'mail' && next.state !== 'open';
      db.exec('BEGIN');
      try {
        if (text) report(row.id, now, text, { ...s, trackingId: row.id, ended });
        if (ended) db.prepare('DELETE FROM tracking WHERE id=?').run(row.id);
        else db.prepare('UPDATE tracking SET baseline=?,checked=?,next=?,error=0 WHERE id=?')
          .run(JSON.stringify(baseline(s, next, prev, now)), now, now + interval, row.id);
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    } finally { busy.delete(row.target); }
  }
  return { start, list, find, stop, tick };
}
