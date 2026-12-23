import { Problem } from './common.mjs';

// User decisions and receipts are owned by the host. No generated prose goes
// through these command handlers. Never retain model prompts in the activity log.
export function personal(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS activity (
      seq INTEGER PRIMARY KEY, at INTEGER NOT NULL, kind TEXT NOT NULL, subject TEXT NOT NULL,
      event TEXT NOT NULL, job TEXT, version TEXT
    );
    CREATE INDEX IF NOT EXISTS activity_event ON activity(kind,event,at);
    CREATE TABLE IF NOT EXISTS goals (
      id INTEGER PRIMARY KEY, title TEXT NOT NULL, steps TEXT NOT NULL,
      state TEXT NOT NULL, version INTEGER NOT NULL, updated INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS write_rules (
      url TEXT PRIMARY KEY, blocked INTEGER NOT NULL, version INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS arrivals (job TEXT PRIMARY KEY, at INTEGER NOT NULL);
    INSERT OR IGNORE INTO arrivals SELECT id,updated FROM jobs WHERE plugin='github';
    CREATE TRIGGER IF NOT EXISTS github_arrival AFTER INSERT ON jobs WHEN NEW.plugin='github'
    BEGIN
      INSERT OR IGNORE INTO arrivals VALUES(NEW.id, NEW.updated);
      INSERT INTO activity(at,kind,subject,event,job,version) VALUES(NEW.updated, 'github',
        coalesce(json_extract(NEW.input,'$.target'),'GitHub'), NEW.status, NEW.id, json_extract(NEW.input,'$.head'));
    END;
    CREATE TRIGGER IF NOT EXISTS job_progress AFTER UPDATE ON jobs WHEN NEW.plugin='github'
      AND (OLD.status<>NEW.status OR json_extract(OLD.draft,'$.repair.stage') IS NOT json_extract(NEW.draft,'$.repair.stage'))
    BEGIN
      INSERT INTO activity(at,kind,subject,event,job,version) VALUES(NEW.updated, 'github',
        coalesce(json_extract(NEW.input,'$.target'),'GitHub'),
        CASE WHEN NEW.status IN ('todo','draft') THEN coalesce(json_extract(NEW.draft,'$.repair.stage'),NEW.status) ELSE NEW.status END,NEW.id,json_extract(NEW.input,'$.head'));
    END;
    CREATE TRIGGER IF NOT EXISTS watch_started AFTER INSERT ON watches BEGIN
      INSERT INTO activity(at,kind,subject,event) VALUES(CAST(unixepoch('subsec')*1000 AS INTEGER),'watch',
        coalesce(json_extract(NEW.source,'$.target'),json_extract(NEW.source,'$.title'),'邮件'),'scheduled');
    END;
    CREATE TRIGGER IF NOT EXISTS follow_report AFTER INSERT ON updates BEGIN
      INSERT INTO activity(at,kind,subject,event) VALUES(NEW.at,'watch',
        coalesce(json_extract(NEW.facts,'$.target'),json_extract(NEW.facts,'$.title'),'邮件'),
        CASE WHEN NEW.draft IS NOT NULL THEN 'prepared' WHEN NEW.body LIKE '这次没能%' THEN 'failed' ELSE 'reported' END);
    END;
    CREATE TRIGGER IF NOT EXISTS draft_progress AFTER UPDATE OF state ON updates WHEN OLD.state IS NOT NEW.state BEGIN
      INSERT INTO activity(at,kind,subject,event) VALUES(CAST(unixepoch('subsec')*1000 AS INTEGER),'mail',
        coalesce(json_extract(NEW.facts,'$.title'),'邮件'),NEW.state);
    END;
    CREATE TRIGGER IF NOT EXISTS goal_created AFTER INSERT ON goals BEGIN
      INSERT INTO activity(at,kind,subject,event) VALUES(NEW.updated,'goal',NEW.title,'created');
    END;
    CREATE TRIGGER IF NOT EXISTS goal_updated AFTER UPDATE ON goals BEGIN
      INSERT INTO activity(at,kind,subject,event) VALUES(NEW.updated,'goal',NEW.title,
        CASE WHEN NEW.state=OLD.state THEN 'progress' ELSE NEW.state END);
    END;
  `);
  function record(kind, subject, event) {
    db.prepare('INSERT INTO activity(at,kind,subject,event) VALUES(?,?,?,?)').run(Date.now(), kind, subject, event);
  }
  function goal(row) {
    return { ...row, steps: JSON.parse(row.steps) };
  }
  function create(title, steps) {
    if (typeof title !== 'string' || !title.trim() || title.length > 160 || !Array.isArray(steps) || steps.length > 20 ||
      steps.some(s => typeof s !== 'string' || !s.trim() || s.length > 200)) throw new Problem('请填写目标和有效的步骤，最多 20 步', 400);
    const plan = steps.map(text => ({ text: text.trim(), done: false }));
    return goal(db.prepare("INSERT INTO goals(title,steps,state,version,updated) VALUES(?,?,'active',1,?) RETURNING *")
      .get(title.trim(), JSON.stringify(plan), Date.now()));
  }
  function change(id, version, action, index) {
    const row = db.prepare('SELECT * FROM goals WHERE id=?').get(id);
    if (!row || row.version !== version) throw new Problem('目标已更新，请刷新', 409);
    const { steps, state } = goal(row);
    let next = state;
    if (action === 'toggle' && state === 'active' && Number.isInteger(index) && steps[index]) {
      steps[index].done = !steps[index].done;
    } else if (action === 'pause' && state === 'active') next = 'paused';
    else if (action === 'resume' && state !== 'active') next = 'active';
    else if (action === 'complete' && state !== 'completed' && steps.every(step => step.done)) next = 'completed';
    else throw new Problem('无法应用这项目标变更', 409);
    return goal(db.prepare('UPDATE goals SET state=?,steps=?,version=version+1,updated=? WHERE id=? RETURNING *')
      .get(next, JSON.stringify(steps), Date.now(), id));
  }
  const rule = input => input?.url && db.prepare('SELECT blocked,version FROM write_rules WHERE url=?').get(input.url);
  function restrict(input, blocked) {
    if (!['issue','pr'].includes(input?.kind) || !input.number || !input.url || typeof blocked !== 'boolean') throw new Problem('请指定一个 Issue 或 PR', 400);
    db.prepare(`INSERT INTO write_rules VALUES(?,?,1) ON CONFLICT(url)
      DO UPDATE SET blocked=excluded.blocked, version=version+1`).run(input.url, +blocked);
    record('permission', (input.target || '#' + input.number).split(' · ')[0], blocked ? 'hold' : 'release');
  }
  function checkWrite(input, version) {
    const current = rule(input);
    if (current?.blocked || current?.version !== version) throw new Problem('已暂停对外写入或权限已变化，需重新确认', 409);
  }
  function activity(before = Number.MAX_SAFE_INTEGER) {
    return db.prepare('SELECT * FROM activity WHERE seq<? ORDER BY seq DESC LIMIT 30').all(before);
  }
  function goals() {
    return db.prepare("SELECT * FROM goals WHERE state<>'completed' ORDER BY updated DESC,id DESC").all().map(goal);
  }
  function snapshot() {
    const turns = db.prepare("SELECT id,status FROM chat_turns WHERE status IN ('queued','running') ORDER BY rowid").all();
    return { goals: goals(), activity: activity(), turns };
  }
  return { record, snapshot, goals, create, change, activity, rule, restrict, checkWrite };
}
