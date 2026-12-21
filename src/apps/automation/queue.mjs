import { DatabaseSync } from 'node:sqlite';
import { digest, Problem } from './common.mjs';

// Single host process. A plugin contributes a source (webhook or poll),
// prepare(input) -> {body, author?, partial?}, and optionally publish(input, draft).
export function queue(path, plugins) {
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY, plugin TEXT, input TEXT, status TEXT, draft TEXT,
      error TEXT, updated INTEGER
    );
    CREATE TABLE IF NOT EXISTS cursors (id TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS digests (
      day TEXT PRIMARY KEY, body TEXT NOT NULL, mail_count INTEGER NOT NULL,
      github_count INTEGER NOT NULL, created INTEGER NOT NULL
    );
    UPDATE jobs SET status='queued' WHERE status='running';
    UPDATE jobs SET status='uncertain', error='发布时服务中断，请在原帖核对' WHERE status='sending';
  `);

  function enqueue(plugin, input) {
    const id = digest([plugin, input.key]);
    db.prepare("INSERT OR IGNORE INTO jobs VALUES (?, ?, ?, 'queued', NULL, NULL, ?)")
      .run(id, plugin, JSON.stringify(input), Date.now());
    return id;
  }

  function save(id, status, draft, error = null) {
    db.prepare('UPDATE jobs SET status=?, draft=?, error=?, updated=? WHERE id=?')
      .run(status, draft ? JSON.stringify(draft) : null, error, Date.now(), id);
  }

  const denied = error => [401, 403].includes(error.status);

  function view(row) {
    const { title, target, url, kind } = JSON.parse(row.input);
    const draft = JSON.parse(row.draft);
    return {
      id: row.id, title, target, url, kind, status: row.status, error: row.error,
      body: draft?.body, author: draft?.author, updated: row.updated,
      revision: digest([row.id, row.status, row.draft, row.updated]),
      connect: row.status === 'needs_permission' ? (draft?.author === 'bitfun-ai' ? 'bitfun' : row.plugin) : undefined
    };
  }

  async function publish(row, draft) {
    save(row.id, 'sending', draft);
    try {
      // All preflight failures are safe to retry. Once the write starts we
      // cannot tell whether a timeout means that a comment already exists.
      const write = await plugins[row.plugin].prepareWrite(JSON.parse(row.input), draft);
      try {
        await write();
      } catch (error) {
        if (denied(error)) throw error;
        save(row.id, 'uncertain', draft, '未收到发布回执，请到原帖核对，系统不会自动重发');
        return;
      }
      save(row.id, 'published', draft);
    } catch (error) {
      save(row.id, denied(error) ? 'needs_permission' : error.status === 409 ? 'stale' : 'draft', draft,
        error instanceof Problem ? error.message : '发布前检查失败，请核对授权后重试');
    }
  }

  async function act(id, action, revision) {
    const row = db.prepare('SELECT * FROM jobs WHERE id=?').get(id);
    if (!row || revision !== view(row).revision) throw new Problem('任务已更新，请刷新', 409);
    if (action === 'publish' && row.status === 'draft') return publish(row, JSON.parse(row.draft));
    if (action === 'retry' && ['failed', 'needs_permission'].includes(row.status)) {
      if (row.draft) return save(id, 'draft', JSON.parse(row.draft));
      return save(id, 'queued');
    }
    if (action === 'dismiss' && ['failed', 'draft', 'todo', 'uncertain', 'needs_permission'].includes(row.status)) {
      return save(id, 'done', JSON.parse(row.draft));
    }
    throw new Problem('当前状态不支持此操作', 409);
  }

  async function runNext() {
    const row = db.prepare("SELECT * FROM jobs WHERE status='queued' ORDER BY rowid LIMIT 1").get();
    if (!row) return;
    save(row.id, 'running');
    const plugin = plugins[row.plugin];
    try {
      const draft = await plugin.prepare(JSON.parse(row.input));
      if (draft.autoPublish) return publish(row, draft);
      save(row.id, draft.author ? 'draft' : 'todo', draft);
    } catch (error) {
      const status = denied(error) ? 'needs_permission' : error.status === 409 ? 'stale' : 'failed';
      save(row.id, status, null, error instanceof Problem ? error.message : '无法处理任务，请检查网络和插件配置');
    }
  }

  async function poll(name) {
    const plugin = plugins[name];
    const cursor = plugin.cursor;
    const previous = db.prepare('SELECT value FROM cursors WHERE id=?').get(cursor);
    const next = await plugin.poll(previous && JSON.parse(previous.value), input => enqueue(name, input));
    // Advance only after all items are durable. A repeated page is harmless.
    if (next) db.prepare('INSERT OR REPLACE INTO cursors VALUES (?, ?)').run(cursor, JSON.stringify(next));
  }

  function snapshot(limit = 30, offset = 0) {
    const jobs = db.prepare(`SELECT * FROM jobs ORDER BY
      status IN ('published', 'done', 'stale'), updated DESC, rowid DESC LIMIT ? OFFSET ?`).all(limit, offset).map(view);
    return { jobs, plugins: Object.values(plugins).map(plugin => plugin.describe()) };
  }

  function itemsSince(since, until = Date.now()) {
    return db.prepare(`SELECT plugin, input, draft, status, updated FROM jobs
      WHERE updated >= ? AND updated < ? ORDER BY updated ASC`).all(since, until).map(row => ({
      plugin: row.plugin, input: JSON.parse(row.input), draft: row.draft ? JSON.parse(row.draft) : undefined,
      status: row.status, updated: row.updated
    }));
  }

  function digestFor(day) {
    return db.prepare('SELECT day, body, mail_count AS mailCount, github_count AS githubCount, created FROM digests WHERE day=?').get(day) || null;
  }

  function latestDigest() {
    return db.prepare('SELECT day, body, mail_count AS mailCount, github_count AS githubCount, created FROM digests ORDER BY day DESC LIMIT 1').get() || null;
  }

  function saveDigest(day, body, mailCount, githubCount) {
    db.prepare('INSERT OR IGNORE INTO digests VALUES (?, ?, ?, ?, ?)')
      .run(day, body, mailCount, githubCount, Date.now());
    return digestFor(day);
  }

  function resume(name) {
    db.prepare(`UPDATE jobs SET status=CASE WHEN draft IS NULL THEN 'queued' ELSE 'draft' END,
      updated=?, error=NULL WHERE status='needs_permission' AND plugin=? AND
      (CASE WHEN json_extract(draft,'$.author')='bitfun-ai' THEN 'bitfun' ELSE plugin END)=?`)
      .run(Date.now(), name === 'bitfun' ? 'github' : name, name);
  }

  return { resume, enqueue, act, runNext, poll, snapshot, itemsSince, digestFor, latestDigest, saveDigest, close: () => db.close() };
}
