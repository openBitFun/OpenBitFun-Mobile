import { tracking } from './tracking.mjs';
import { digest, Problem } from './common.mjs';

// A weekday refers to the next occurrence in the host's local calendar.
// Resolve the UTC offset at the target, not today (a DST change can intervene).
export function nextMorning(now, zone, hour, weekday) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  function local(ms) {
    const p = Object.fromEntries(fmt.formatToParts(ms).map(x => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  }
  const today = new Date(local(now));
  const delta = weekday === undefined ? 1 : (weekday - today.getUTCDay() + 7) % 7;
  let target = today.setUTCHours(hour, 0, 0, 0) + delta * 86400000;
  if (target <= local(now)) target += 7 * 86400000;
  let time = target;
  for (let i = 0; i < 3; i++) time += target - local(time);
  return time;
}

export function followups(db, plugins, { timeZone = 'Asia/Shanghai', hour = 8 } = {}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS watches (
      id TEXT PRIMARY KEY, source TEXT NOT NULL, due INTEGER NOT NULL, next INTEGER NOT NULL,
      version TEXT, error INTEGER DEFAULT 0, conditional INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS updates (
      id TEXT PRIMARY KEY, watch TEXT NOT NULL, at INTEGER NOT NULL, body TEXT NOT NULL,
      url TEXT, facts TEXT, draft TEXT, state TEXT, receipt TEXT
    );
    CREATE INDEX IF NOT EXISTS updates_watch ON updates(watch,at);
    UPDATE updates SET state='uncertain' WHERE state='saving';
    CREATE TABLE IF NOT EXISTS preferences (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS focus (turn TEXT PRIMARY KEY, source TEXT NOT NULL);
  `);
  const active = new Set();
  const format = ms => new Intl.DateTimeFormat('zh-CN', { timeZone, month: 'numeric', day: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms);
  const watchId = s => digest(s.kind === 'mail' ? ['gmail', s.owner, s.thread] : ['github', s.url]);
  const sourceOf = s => s.kind === 'mail' ? { kind: 'mail', owner: s.owner, thread: s.thread } :
    { kind: s.kind, number: s.number, title: s.title, revision: s.revision, url: s.url, target: s.target };
  const lookup = id => db.prepare('SELECT rowid,* FROM updates WHERE id=?').get(id);
  function view(id) {
    const row = lookup(id);
    const facts = JSON.parse(row.facts);
    const watching = db.prepare('SELECT due FROM watches WHERE id=?').get(row.watch);
    const latest = !db.prepare('SELECT 1 FROM updates WHERE watch=? AND rowid>?').get(row.watch, row.rowid);
    return { id, at: row.at, body: row.body, url: row.url, title: facts?.title,
      trackingId: facts?.trackingId, ended: facts?.ended,
      number: facts?.trackingId ? facts.number : undefined,
      due: latest ? watching?.due : undefined, mail: !!facts?.thread,
      draft: row.draft ? { body: row.draft, to: facts.reply.to, state: row.state, subject: facts.reply.subject } : undefined };
  }
  function record(id, now, body, facts, draft) {
    const key = digest([id, now, body]);
    if (facts?.version && facts.thread) db.prepare("UPDATE updates SET state='expired' WHERE watch=? AND state='preview' AND json_extract(facts,'$.version')<>?").run(id, facts.version);
    db.prepare('INSERT OR IGNORE INTO updates VALUES (?,?,?,?,?,?,?,?,NULL)')
      .run(key, id, now, body, facts?.url ?? null, JSON.stringify(facts ?? null), draft ?? null, draft ? 'preview' : null);
    return key;
  }
  function cancel(s) {
    const id = watchId(s);
    if (active.has(id)) throw new Problem('正在核对，请稍后重试', 409);
    const removed = db.prepare('DELETE FROM watches WHERE id=? RETURNING source').get(id);
    if (removed) {
      const source = JSON.parse(removed.source);
      db.prepare("INSERT INTO activity(at,kind,subject,event) VALUES(?,'watch',?,'cancelled')")
        .run(Date.now(), source.target || source.title || '邮件');
    }
    return !!removed;
  }
  function mailText(f, now) {
    const subject = '《' + f.title + '》';
    if (!f.outgoing) return subject + '最近一封是' + format(f.at) + '来自' + (f.party || '未知发件人') + '的邮件。';
    return subject + '你已在' + format(f.at) + '发出。截至' + format(now) + '，这条往来里没看到后续来信。';
  }
  const draftFor = f => f.reply ? '你好，想跟进一下' + format(f.at) + '发给你的邮件《' + f.title +
    '》。请问有新进展吗？如果需要我补充材料，随时告诉我。谢谢！' : undefined;
  async function schedule(source, { weekday, conditional = false, now = Date.now() } = {}) {
    const s = sourceOf(source);
    const id = watchId(s);
    const due = nextMorning(now, timeZone, hour, weekday);
    if (active.has(id)) throw new Problem('正在核对，请稍后重试', 409);
    active.add(id);
    try {
      let facts;
      if (s.kind === 'mail') {
        facts = await plugins.gmail.thread(s.thread, s.owner);
        if (tracker.find(s)) throw new Problem('已在持续跟进，切换为单次提醒前请先停止跟进。', 409);
        if (conditional && !facts.outgoing) throw new Problem('最近一封是来信，没有待追问的发件。', 409);
      } else if (!plugins.github?.check || !s.number || !s.url?.startsWith('https://github.com/' + plugins.github.describe().scope + '/')) {
        throw new Problem('无法定位原帖，请重新选择', 409);
      }
      if (facts) Object.assign(s, { title: facts.title, url: facts.url, party: facts.party });
      db.prepare('INSERT OR REPLACE INTO watches VALUES (?,?,?,?,?,0,?)')
        .run(id, JSON.stringify(s), due, facts ? Math.min(due, now + 900000) : due, facts?.version ?? null, +conditional);
      const reply = (facts ? mailText(facts, now) : s.target.split(' · ')[0] + ' ') +
        (conditional ? '如果还没回，我会在' : '我会在') + format(due) + '再核对一次。';
      return { reply, due, id, source: s };
    } finally { active.delete(id); }
  }
  async function tick(now = Date.now()) {
    const w = db.prepare('SELECT * FROM watches WHERE next<=? ORDER BY next LIMIT 10').all(now).find(row => !active.has(row.id));
    if (!w) return;
    active.add(w.id);
    const source = JSON.parse(w.source);
    try {
      if (source.kind === 'mail') {
        const f = await plugins.gmail.thread(source.thread, source.owner);
        const changed = w.version !== f.version;
        const due = now >= w.due;
        const replied = changed && !f.outgoing;
        const previous = db.prepare('SELECT facts FROM updates WHERE watch=? AND draft IS NOT NULL ORDER BY rowid DESC LIMIT 1').get(w.id);
        const prepared = previous && JSON.parse(previous.facts)?.version === f.version;
        const draft = due && f.outgoing && !prepared ? draftFor(f) : undefined;
        if (changed || due || w.error) {
          const text = mailText(f, now) + (draft ? '我拟了一封追问邮件，保存在毕方里，还没发送。' : '');
          record(w.id, now, text, f, draft);
        } else {
          db.prepare("INSERT INTO activity(at,kind,subject,event) VALUES(?,'watch',?,'unchanged')").run(now, f.title || '邮件');
        }
        if (!due && !(replied && w.conditional)) {
          db.prepare('UPDATE watches SET version=?,next=?,error=0 WHERE id=?')
            .run(f.version, Math.min(now + 900000, w.due), w.id);
          return;
        }
      } else {
        const state = await plugins.github.check(source);
        record(w.id, now, source.target.split(' · ')[0] + '「' + source.title + '」' + state, source);
      }
      db.prepare('DELETE FROM watches WHERE id=?').run(w.id);
    } catch (error) {
      if (!w.error) record(w.id, now, '这次没能核对' + (source.kind === 'mail' ? '邮件往来' : source.target) +
        '。' + ([401,403].includes(error.status) ? '请检查连接器授权。' : '我会稍后重试。'), source);
      db.prepare('UPDATE watches SET next=?,error=1 WHERE id=?').run(now + 900000, w.id);
    } finally { active.delete(w.id); }
  }
  async function saveDraft(id) {
    const row = lookup(id);
    if (!row?.draft || row.state !== 'preview' || active.has(row.watch)) throw new Problem('草稿状态已变化，请刷新', 409);
    active.add(row.watch);
    try {
      let write;
      try { write = await plugins.gmail.prepareDraft(JSON.parse(row.facts), row.draft); }
      catch (error) {
        if (error.status === 409) db.prepare("UPDATE updates SET state='expired' WHERE id=?").run(id);
        throw error;
      }
      db.prepare("UPDATE updates SET state='saving' WHERE id=?").run(id);
      try {
        const receipt = await write();
        db.prepare("UPDATE updates SET state='saved',receipt=? WHERE id=?").run(receipt, id);
      } catch {
        db.prepare("UPDATE updates SET state='uncertain' WHERE id=?").run(id);
        throw new Problem('保存结果未确认，请在 Gmail 草稿箱核对，不会自动重试', 409);
      }
    } finally { active.delete(row.watch); }
  }
  const tracker = tracking(db, plugins, record);
  return { schedule, cancel, tick, view, saveDraft, sourceOf,
    tracking: { ...tracker, async start(source, now) {
      if (source.kind !== 'mail') return tracker.start(sourceOf(source), now);
      const key = watchId(source);
      if (active.has(key) || db.prepare('SELECT 1 FROM watches WHERE id=?').get(key)) {
        throw new Problem('正在核对或已有单次提醒，请先在「此刻」确认。', 409);
      }
      active.add(key);
      try { return await tracker.start(sourceOf(source), now); }
      finally { active.delete(key); }
    } },
    async sentByTitle(title) {
      const matches = (await plugins.gmail.sent()).filter(item => item.title === title);
      if (matches.length !== 1) throw new Problem('最近发件里没能唯一确定这封邮件，请在 Gmail 连接器里选择。', 409);
      const { owner, thread } = matches[0];
      return { kind: 'mail', owner, thread };
    },
    quiet: () => !!db.prepare("SELECT value FROM preferences WHERE name='quietDrafts'").get()?.value,
    setQuiet: on => db.prepare("INSERT OR REPLACE INTO preferences VALUES ('quietDrafts',?)").run(+on),
    async mailStatus(source) {
      return mailText(await plugins.gmail.thread(source.thread, source.owner), Date.now());
    },
    announce: result => record(result.id, Date.now(), result.reply, result.source),
    active: () => db.prepare('SELECT source,due FROM watches ORDER BY due').all().map(w => {
      const s = JSON.parse(w.source);
      return { ...s, due: w.due };
    }),
    remember: (turn, s) => db.prepare('INSERT OR REPLACE INTO focus VALUES (?,?)').run(turn, JSON.stringify(sourceOf(s))),
    recent: () => {
      const row = db.prepare(`SELECT source FROM (
        SELECT source, t.created AS at FROM focus f JOIN chat_turns t ON t.id=f.turn WHERE t.status IN ('completed','running','queued')
        UNION ALL SELECT facts, at FROM updates
        UNION ALL SELECT input,updated FROM jobs WHERE plugin='github' AND json_extract(input,'$.kind') IN ('pr','issue')
          AND NOT (status='ready' AND coalesce(json_extract(input,'$.draftPr'),0)=1 AND
            EXISTS (SELECT 1 FROM preferences WHERE name='quietDrafts' AND value=1))
      ) ORDER BY at DESC LIMIT 1`).get();
      return row?.source && JSON.parse(row.source);
    }
  };
}
