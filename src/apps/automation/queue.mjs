import { briefing } from './briefing.mjs';
import { personal } from './personal.mjs';
import { followups } from './followups.mjs';
import { DatabaseSync } from 'node:sqlite';
import { digest, Problem } from './common.mjs';

// Single host process. A plugin contributes a source (webhook or poll),
// prepare(input) -> {body, author?, partial?}, and optionally publish(input, draft).
export function queue(path, plugins, notifyGithub, options) {
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY, plugin TEXT, input TEXT, status TEXT, draft TEXT,
      error TEXT, updated INTEGER
    );
    CREATE TABLE IF NOT EXISTS github_briefs (
      job TEXT PRIMARY KEY REFERENCES jobs(id), previous TEXT REFERENCES jobs(id),
      change TEXT NOT NULL, state TEXT NOT NULL, summary TEXT
    );
    CREATE TABLE IF NOT EXISTS personal_briefs (
      job TEXT PRIMARY KEY REFERENCES jobs(id), related TEXT
    );
    CREATE INDEX IF NOT EXISTS briefs_pending ON github_briefs(state);
    CREATE INDEX IF NOT EXISTS jobs_source ON jobs(plugin, json_extract(input,'$.url'));
    CREATE TABLE IF NOT EXISTS cursors (id TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS github_notifications (
      id TEXT PRIMARY KEY REFERENCES jobs(id), attempts INTEGER DEFAULT 0, due INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS github_outbox (
      id TEXT PRIMARY KEY, job TEXT REFERENCES jobs(id), event TEXT,
      attempts INTEGER DEFAULT 0, due INTEGER DEFAULT 0
    );
    BEGIN;
    INSERT OR IGNORE INTO github_outbox(id, job, attempts, due)
      SELECT id, id, attempts, due FROM github_notifications;
    DELETE FROM github_notifications WHERE id IN (SELECT id FROM github_outbox);
    COMMIT;
    CREATE TABLE IF NOT EXISTS digests (
      day TEXT PRIMARY KEY, body TEXT NOT NULL, mail_count INTEGER NOT NULL,
      github_count INTEGER NOT NULL, created INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS chat_turns (
      id TEXT PRIMARY KEY, message TEXT NOT NULL, model TEXT NOT NULL, created INTEGER NOT NULL,
      status TEXT NOT NULL, reply TEXT, finished INTEGER
    );
    CREATE INDEX IF NOT EXISTS chat_created ON chat_turns(created);
    UPDATE chat_turns SET status='interrupted' WHERE status='running';
    UPDATE jobs SET status='queued' WHERE status='running';
    UPDATE jobs SET status='uncertain', error='发布时服务中断，请在原帖核对' WHERE status='sending';
    UPDATE jobs SET status='merge_uncertain', error='合并时服务中断，请在 GitHub 核对' WHERE status='merging';
    UPDATE jobs SET draft=json_set(draft,'$.repair.stage','uncertain')
      WHERE json_extract(draft,'$.repair.stage')='opening';
  `);

  // Summaries are independent of work drafts. They never select an action,
  // obtain a GitHub credential, fetch files or approve a job.
  const follows = followups(db, plugins, options);
  const workspace = personal(db);
  const plan = briefing(db, options);
  // A read, retry or dismissal must not turn old mail into a new arrival.
  db.exec(`
    INSERT OR IGNORE INTO arrivals SELECT id,updated FROM jobs WHERE plugin='gmail';
    CREATE TRIGGER IF NOT EXISTS gmail_arrival AFTER INSERT ON jobs WHEN NEW.plugin='gmail'
    BEGIN INSERT OR IGNORE INTO arrivals VALUES(NEW.id, NEW.updated); END;
    CREATE INDEX IF NOT EXISTS arrivals_time ON arrivals(at);
  `);
  if (!db.prepare("PRAGMA table_info(digests)").all().some(row => row.name === 'details')) {
    db.exec('ALTER TABLE digests ADD COLUMN details TEXT');
  }
  const source = plugins.github;
  const scope = source?.manual && source.summarize && source.describe().scope;
  function scheduleBrief(row) {
    const input = JSON.parse(row.input);
    if (!scope || !['pr', 'issue'].includes(input.kind) ||
        !input.url?.startsWith('https://github.com/' + scope + '/')) return;
    const previous = db.prepare(`SELECT id, input FROM jobs WHERE plugin='github'
      AND json_extract(input,'$.url')=? AND json_extract(input,'$.kind')=? AND rowid<?
      ORDER BY rowid DESC LIMIT 1`).get(input.url, input.kind, row.rowid);
    const prior = previous && JSON.parse(previous.input);
    const change = input.event === 'reopened' ? 'reopened' : input.event === 'ready_for_review' ? 'ready' :
      input.event === 'synchronize' || (prior && input.head !== prior.head) ? 'commit' :
      prior || input.event === 'edited' ? 'edited' : 'received';
    db.prepare("INSERT OR IGNORE INTO github_briefs VALUES (?, ?, ?, 'pending', NULL)")
      .run(row.id, previous?.id ?? null, change);
  }

  // Include recent outstanding tasks when enabling summaries on an existing host.
  if (scope) {
    // Migrate only outstanding legacy briefs once. Never replay work or a push.
    if (source.related && !db.prepare("SELECT 1 FROM preferences WHERE name='personalBriefsV2'").get()) {
      db.exec(`BEGIN;
        UPDATE github_briefs SET state='pending' WHERE job IN
          (SELECT id FROM jobs WHERE plugin='github' AND status IN ('ready','draft','todo') ORDER BY rowid DESC LIMIT 30);
        INSERT INTO preferences VALUES ('personalBriefsV2',1);
        COMMIT;`);
    }
    for (const row of db.prepare(`SELECT rowid,id,input FROM jobs WHERE plugin='github'
      AND status IN ('ready','draft','todo') ORDER BY rowid DESC LIMIT 30`).all()) scheduleBrief(row);
  }

  let summarizing = false;
  async function summarizeNext() {
    if (!scope || summarizing) return;
    const row = db.prepare(`SELECT b.job, b.change, j.input, p.input AS previous
      FROM github_briefs b JOIN jobs j ON j.id=b.job LEFT JOIN jobs p ON p.id=b.previous
      WHERE b.state='pending' AND j.status IN ('ready','draft','todo')
      AND instr(json_extract(j.input,'$.url'),?)=1 ORDER BY b.rowid LIMIT 1`)
      .get('https://github.com/' + scope + '/');
    if (!row) return;
    summarizing = true;
    const describe = raw => {
      const input = JSON.parse(raw);
      return { title: input.title?.slice(0, 256), description: input.summary?.slice(0, 800) };
    };
    let summary = null;
    let related;
    try {
      const input = JSON.parse(row.input);
      if (input.kind === 'issue' && source.related) {
        try { related = await source.related(input); } catch { /* No verified link. */ }
      }
      const previous = row.previous ? describe(row.previous) : undefined;
      if (row.change === 'commit' && previous && JSON.stringify(previous) === JSON.stringify(describe(row.input))) {
        summary = '这个 PR 有了新提交，标题和已有的说明没有变化。';
      } else if (input.summary?.trim()) {
        const result = await source.summarize({ kind: input.kind, change: row.change, ...describe(row.input), previous,
          host: { number: input.number, related: related && { number: related.number, title: related.title, draft: related.draft } } });
        const text = result.trim();
        if (text && text.length <= 150 && !/NO_UPDATE|已(?:经)?(?:合入|合并|发布|发出)|请.*(?:密钥|口令|密码)|[?？<>\n\r]|https?:|请点击|请批准|请授权/.test(text)) summary = text;
      }
    } catch {
      // A provider failure must never escalate into a dispatch or hide the event.
    } finally {
      summarizing = false;
    }
    db.prepare('INSERT OR REPLACE INTO personal_briefs VALUES (?,?)').run(row.job, JSON.stringify(related ?? null));
    db.prepare('UPDATE github_briefs SET state=?,summary=? WHERE job=?')
      .run(summary ? 'complete' : 'fallback', summary, row.job);
  }

  const lookupBrief = db.prepare('SELECT change,state,summary,related FROM github_briefs LEFT JOIN personal_briefs USING(job) WHERE job=?');

  function enqueue(plugin, input) {
    const id = digest([plugin, input.key]);
    db.exec('BEGIN');
    try {
      const wait = plugin === 'github' && plugins.github?.manual && ['issue', 'pr'].includes(input.kind);
      const { changes, lastInsertRowid } = db.prepare("INSERT OR IGNORE INTO jobs VALUES (?, ?, ?, ?, NULL, NULL, ?)")
        .run(id, plugin, JSON.stringify(input), wait ? 'ready' : 'queued', Date.now());
      if (changes && wait) {
        scheduleBrief({ id, rowid: lastInsertRowid, input: JSON.stringify(input) });
        // An old approval must not launch work on a superseded version.
        if (input.url && input.sourceUpdated) {
          const newer = db.prepare(`SELECT 1 FROM jobs WHERE plugin='github' AND json_extract(input,'$.url')=?
            AND json_extract(input,'$.sourceUpdated')>? LIMIT 1`).get(input.url, input.sourceUpdated);
          if (newer) db.prepare("UPDATE jobs SET status='stale' WHERE id=?").run(id);
          else db.prepare(`UPDATE jobs SET status='stale' WHERE plugin='github' AND status='ready'
            AND json_extract(input,'$.url')=? AND id<>?`).run(input.url, id);
        }
      }
      if (changes && plugin === 'github' && notifyGithub && !(input.draftPr && follows.quiet())) {
        db.prepare('INSERT INTO github_outbox(id, job) VALUES (?, ?)').run(id, id);
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return id;
  }

  let delivering = false;
  async function deliver(now = Date.now()) {
    if (!notifyGithub || delivering) return;
    const row = db.prepare(`SELECT o.id, o.job, o.event, input, attempts FROM github_outbox o JOIN jobs ON jobs.id=o.job
      WHERE due <= ? ORDER BY due, o.rowid LIMIT 1`).get(now);
    if (!row) return;
    delivering = true;
    try {
      const { kind, title, target, url } = JSON.parse(row.input);
      await notifyGithub({ event: row.event || 'github_' + kind, id: row.id, title, target, url,
        ...(row.event ? { job: row.job } : {}) });
      db.prepare('DELETE FROM github_outbox WHERE id=?').run(row.id);
    } catch {
      const delay = Math.min(3600, 15 * 2 ** row.attempts);
      db.prepare('UPDATE github_outbox SET due=?, attempts=attempts+1 WHERE id=?')
        .run(now + delay * 1000, row.id);
    } finally {
      delivering = false;
    }
  }

  function notificationStatus() {
    return db.prepare('SELECT count(*) AS pending, count(*) FILTER (WHERE attempts>0) AS retrying FROM github_outbox').get();
  }

  function save(id, status, draft, error = null) {
    db.prepare('UPDATE jobs SET status=?, draft=?, error=?, updated=? WHERE id=?')
      .run(status, draft ? JSON.stringify(draft) : null, error, Date.now(), id);
  }

  const denied = error => [401, 403].includes(error.status);

  function view(row) {
    const { title, target, url, kind, local, summary, head, thread, draftPr } = JSON.parse(row.input);
    const draft = JSON.parse(row.draft);
    const github = row.plugin === 'github' ? plugins.github : undefined;
    const brief = scope && github && url?.startsWith('https://github.com/' + scope + '/') ? lookupBrief.get(row.id) : undefined;
    const quiet = kind === 'pr' && draftPr && row.status === 'ready' && follows.quiet();
    let related = brief?.related && JSON.parse(brief.related);
    if (related) {
      const latest = db.prepare(`SELECT input FROM jobs WHERE plugin='github' AND json_extract(input,'$.url')=?
        ORDER BY rowid DESC LIMIT 1`).get(related.url);
      const observed = latest && JSON.parse(latest.input);
      if (observed?.kind === 'merge') related = undefined;
      else if (observed && observed.head !== related.head) related = { ...related, draft: !!observed.draftPr, head: observed.head };
    }
    const options = github?.repair?.capabilities;
    const rule = github && workspace.rule({ url });
    const publicationHeld = !!rule?.blocked;
    const writer = github?.cliAuthor;
    const sameWriter = !github || (!github.readOnly && draft?.cliAuthor === writer);
    return {
      id: row.id, title, target, url, kind, thread, quiet: !!quiet, related: related || undefined, brief: brief && {
        change: brief.change, pending: brief.state === 'pending' && ['ready','draft','todo'].includes(row.status),
        summary: brief.summary || undefined, excerpt: brief.state === 'fallback' ? summary?.slice(0, 180) : undefined
      }, status: row.status, error: row.error,
      body: draft?.body ?? (row.status === 'ready' ? summary : undefined), author: draft?.author, updated: row.updated, head,
      cancellable: !!(github?.manual && draft?.dispatch && ['queued','running'].includes(row.status)),
      publicationHeld, readOnly: github?.readOnly, cliAuthor: writer, draftPr: draft?.draftPr ?? draftPr,
      canReReview: !!(github?.manual && github.canReview && !github.readOnly && kind === 'pr' &&
        row.status === 'todo' && !draft?.author),
      canMerge: !!(!publicationHeld && sameWriter && kind === 'pr' && github?.allowMerge &&
        draft?.mergeCandidate && ['draft', 'published'].includes(row.status)),
      repair: draft?.repair, local,
      repairOptions: kind === 'issue' && options && ['ready','draft','todo'].includes(row.status)
        ? { ...options, write: options.write && !github.readOnly && !publicationHeld } : undefined,
      revision: digest([row.id, row.status, row.draft, row.updated, writer, github?.readOnly, rule?.version,
        ...(brief && row.status === 'ready' ? [brief.state, brief.summary, related] : [])]),
      connect: row.status === 'needs_permission' && !github?.cli ? (draft?.author === 'bitfun-ai' ? 'bitfun' : row.plugin) : undefined
    };
  }

  async function publish(row, draft) {
    const input = JSON.parse(row.input);
    const rule = workspace.rule(input);
    if (rule?.blocked) {
      if (row.status === 'draft') throw new Problem('已暂停对外写入', 409);
      return save(row.id, 'draft', draft);
    }
    save(row.id, 'sending', draft);
    try {
      // All preflight failures are safe to retry. Once the write starts we
      // cannot tell whether a timeout means that a comment already exists.
      const write = await plugins[row.plugin].prepareWrite(input, draft);
      try { workspace.checkWrite(input, rule?.version); }
      catch (error) { return save(row.id, 'draft', draft, error.message); }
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

  const workers = new Map();
  const activeActions = new Set();
  async function act(id, action, revision, confirmedHead) {
    const row = db.prepare('SELECT * FROM jobs WHERE id=?').get(id);
    if (!row || revision !== view(row).revision) throw new Problem('任务已更新，请刷新', 409);
    if (activeActions.has(id)) throw new Problem('任务正在执行', 409);
    if (action === 'cancel' && view(row).cancellable) {
      workers.get(id)?.abort();
      return save(id, 'cancelled', JSON.parse(row.draft));
    }
    if (action === 'merge') {
      const job = view(row);
      if (!job.canMerge || !confirmedHead || confirmedHead !== job.head) throw new Problem('请重新确认要合并的版本', 409);
      activeActions.add(id);
      try {
        const input = JSON.parse(row.input);
        const version = workspace.rule(input)?.version;
        const merge = await plugins.github.prepareMerge(input);
        workspace.checkWrite(input, version);
        const draft = JSON.parse(row.draft);
        save(id, 'merging', draft);
        try { await merge(); }
        catch { return save(id, 'merge_uncertain', draft, '未确认合并结果，请到 GitHub 核对，不会自动重发'); }
        return save(id, 'merged', draft);
      } finally { activeActions.delete(id); }
    }
    if (action === 'dispatch' && (row.status === 'ready' || view(row).canReReview) && row.plugin === 'github') {
      const input = JSON.parse(row.input);
      if (view(row).brief?.pending) throw new Problem('正在整理原帖，请稍后确认', 409);
      if (input.kind === 'issue' && !plugins.github?.repair) throw new Problem('请先在主机配置修复范围和模型');
      if (!plugins.github?.canReview) throw new Problem('请先在主机配置审阅模型');
      return save(id, 'queued', { dispatch: input.kind });
    }
    if (['propose', 'open-pr', 'inspect'].includes(action)) {
      const options = view(row).repairOptions;
      if (!options) throw new Problem('当前任务未启用修复', 409);
      const repair = plugins.github.repair;
      const draft = JSON.parse(row.draft);
      const plan = draft?.repair;
      const input = JSON.parse(row.input);
      const update = value => save(id, row.status, { ...draft, repair: value });
      activeActions.add(id);
      try {
        if (action === 'propose' && row.status !== 'ready' && (!plan || plan.stage === 'proposed')) return update(await repair.propose(input));
        if (action === 'inspect' && ['opened', 'checked'].includes(plan?.stage)) return update(await repair.check(plan));
        if (action !== 'open-pr' || !options.write || plan?.stage !== 'proposed') throw new Problem('当前不能创建草稿 PR', 409);
        const version = workspace.rule(input)?.version;
        const write = await repair.prepareOpen(input, plan);
        workspace.checkWrite(input, version);
        update({ ...plan, stage: 'opening' });
        try { return update(await write()); }
        catch {
          update({ ...plan, stage: 'uncertain' });
          throw new Problem('未确认写入结果，请核对分支和 PR，不会自动重发');
        }
      } finally { activeActions.delete(id); }
    }
    if (action === 'publish' && row.status === 'draft') return publish(row, JSON.parse(row.draft));
    if (action === 'retry' && ['cancelled', 'failed', 'needs_permission'].includes(row.status)) {
      if (JSON.parse(row.draft)?.dispatch) return save(id, 'queued', JSON.parse(row.draft));
      if (row.draft) return save(id, 'draft', JSON.parse(row.draft));
      return save(id, 'queued');
    }
    if (action === 'dismiss' && ['ready', 'failed', 'draft', 'todo', 'uncertain', 'needs_permission'].includes(row.status)) {
      return save(id, 'done', JSON.parse(row.draft));
    }
    throw new Problem('当前状态不支持此操作', 409);
  }

  async function runNext() {
    const row = db.prepare("SELECT * FROM jobs WHERE status='queued' ORDER BY rowid LIMIT 1").get();
    if (!row) return;
    const intent = JSON.parse(row.draft);
    const controller = new AbortController();
    const { signal } = controller;
    workers.set(row.id, controller);
    save(row.id, 'running', intent);
    const plugin = plugins[row.plugin];
    function finish(status, draft, error) {
      if (!notifyGithub || !intent?.dispatch) return save(row.id, status, draft, error);
      const result = ['draft', 'todo'].includes(status) ? 'complete' : status;
      const event = 'github_' + (intent.dispatch === 'pr' ? 'review_' : 'repair_') + result;
      db.exec('BEGIN');
      try {
        save(row.id, status, draft, error);
        db.prepare('INSERT OR IGNORE INTO github_outbox(id, job, event) VALUES (?, ?, ?)')
          .run(digest([row.id, event, row.updated]), row.id, event);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
    try {
      const input = JSON.parse(row.input);
      const version = workspace.rule(input)?.version;
      const draft = intent?.dispatch === 'issue' ?
        { repair: await plugin.repair.propose(input, signal) } : await plugin.prepare(input, signal);
      if (signal.aborted) return;
      if (draft.autoPublish && version !== workspace.rule(input)?.version) return finish('draft', draft);
      if (!intent && draft.autoPublish) return publish(row, draft);
      finish(draft.author ? 'draft' : 'todo', draft);
    } catch (error) {
      if (signal.aborted) return;
      const status = denied(error) ? 'needs_permission' : error.status === 409 ? 'stale' : 'failed';
      finish(status, intent, error instanceof Problem ? error.message : '无法处理任务，请检查网络和插件配置');
    } finally {
      if (workers.get(row.id) === controller) workers.delete(row.id);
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
      status IN ('published', 'merged', 'done', 'stale'), updated DESC, rowid DESC LIMIT ? OFFSET ?`).all(limit, offset).map(view);
    return { jobs, plugins: Object.values(plugins).map(plugin => plugin.describe()) };
  }

  function itemsSince(since, until = Date.now()) {
    return db.prepare(`SELECT input FROM arrivals JOIN jobs ON jobs.id=arrivals.job
      WHERE arrivals.at >= ? AND arrivals.at < ? AND json_extract(input,'$.kind') IN ('merge','mail')
      ORDER BY arrivals.at DESC, jobs.rowid DESC`).all(since, until).map(row => ({ input: JSON.parse(row.input) }));
  }

  function digestFor(day) {
    const row = db.prepare(`SELECT day, body, mail_count AS mailCount, github_count AS githubCount, created, details
      FROM digests WHERE day=?`).get(day);
    if (!row) return null;
    const { details, ...digest } = row;
    return details ? { ...digest, ...JSON.parse(details) } : digest;
  }

  function latestDigest() {
    const last = db.prepare('SELECT day FROM digests ORDER BY day DESC LIMIT 1').get();
    return last ? digestFor(last.day) : null;
  }

  function saveDigest(day, body, mailCount, githubCount, created = Date.now(), details = null) {
    db.prepare('INSERT OR IGNORE INTO digests (day,body,mail_count,github_count,created,details) VALUES (?,?,?,?,?,?)')
      .run(day, body, mailCount, githubCount, created, details ? JSON.stringify(details) : null);
    return digestFor(day);
  }

  // One personal host owns one primary conversation. Job cards and digests
  // reference their authoritative rows, so refreshing never duplicates a card.
  function timeline(before = null) {
    const rows = db.prepare(`
      SELECT * FROM (
        SELECT 'turn:' || id AS key, created AS at FROM chat_turns
        UNION ALL SELECT 'receipt:' || seq, at FROM activity WHERE kind='github'
          AND event IN ('draft','todo','failed','proposed','published','merged','opened','merge_uncertain','uncertain','needs_permission')
          AND EXISTS (SELECT 1 FROM jobs j WHERE j.id=activity.job AND json_extract(j.input,'$.kind') IN ('pr','issue'))
        UNION ALL SELECT 'job:' || id, arrivals.at FROM jobs JOIN arrivals ON jobs.id=arrivals.job
          WHERE plugin='github' AND json_extract(input,'$.kind') IN ('pr','issue')
            AND NOT (status='ready' AND coalesce(json_extract(input,'$.draftPr'),0)=1
              AND EXISTS (SELECT 1 FROM preferences WHERE name='quietDrafts' AND value=1))
        UNION ALL SELECT 'update:' || id, at FROM updates
        UNION ALL SELECT 'digest:' || day, created FROM digests WHERE mail_count>0 OR github_count>0
      ) WHERE (at, key) < (?, ?) ORDER BY at DESC, key DESC LIMIT 21
    `).all(before?.at ?? Number.MAX_SAFE_INTEGER, before?.key ?? '');
    const next = rows.length > 20 ? rows[19] : null;
    const items = rows.slice(0, 20).reverse().map(({ key, at }) => {
      const [kind, id] = key.split(':');
      if (kind === 'receipt') {
        const row = db.prepare('SELECT subject,event,job FROM activity WHERE seq=?').get(id);
        const result = { draft: '审阅意见已拟好，还没发布。', todo: '处理完了，可以查看结果。', failed: '这次没能完成，请查看原因。',
          proposed: '修复方案已准备好，还没创建 PR。', published: '评论已发布。', merged: '已合入。', opened: '已创建草稿 PR。',
          merge_uncertain: '合入结果需要核对。', uncertain: '写入结果需要核对。', needs_permission: '需要检查授权。' };
        return { key, at, update: { id: key, at, mail: false, jobId: row.job, body: row.subject.split(' · ')[0] + ' ' + result[row.event] } };
      }
      if (kind === 'update') return { key, at, update: follows.view(id) };
      if (kind === 'job') return { key, at, job: view(db.prepare('SELECT * FROM jobs WHERE id=?').get(id)) };
      if (kind === 'digest') return { key, at, digest: digestFor(id) };
      return { key, at, turn: turn(id) };
    });
    return { items, next };
  }

  function turn(id) {
    const row = db.prepare('SELECT * FROM chat_turns WHERE id=?').get(id);
    if (row?.status === 'completed') {
      const focus = focusFor(id);
      if (focus?.reviewId) row.reviewId = focus.reviewId;
      if (focus?.kind === 'briefing') row.briefing = true;
    }
    return row;
  }

  function beginTurn(id, message, model, status = 'running') {
    db.prepare("INSERT INTO chat_turns(id,message,model,created,status) VALUES(?,?,?,?,?)")
      .run(id, message, model, Date.now(), status);
  }

  function defer(id) {
    db.prepare("UPDATE chat_turns SET status='queued' WHERE id=? AND status='running'").run(id);
  }

  function pending() {
    return db.prepare("SELECT * FROM chat_turns WHERE status='queued' ORDER BY rowid").all();
  }

  function claim(id) {
    return db.prepare("UPDATE chat_turns SET status='running' WHERE id=? AND status='queued'").run(id).changes;
  }

  function focusFor(id) {
    const row = db.prepare("SELECT source FROM focus WHERE turn=?").get(id);
    return row && JSON.parse(row.source);
  }

  function linkReview(id, pr) {
    const latest = reference(pr.input.number);
    if (latest?.job.id === pr.job.id && latest.job.status === 'draft' && latest.job.body) {
      db.prepare("UPDATE focus SET source=json_set(source,'$.reviewId',?) WHERE turn=?").run(pr.job.id, id);
    }
  }

  function previousFocus(id) {
    const row = db.prepare(`SELECT source FROM chat_turns t LEFT JOIN focus f ON f.turn=t.id
      WHERE t.rowid < (SELECT rowid FROM chat_turns WHERE id=?) ORDER BY t.rowid DESC LIMIT 1`).get(id);
    return row?.source && JSON.parse(row.source);
  }

  function finishTurn(id, status, reply = null) {
    db.prepare("UPDATE chat_turns SET status=?, reply=?, finished=? WHERE id=? AND status IN ('running','queued')")
      .run(status, reply, Date.now(), id);
    return turn(id);
  }

  function chatHistory(id = null) {
    const history = db.prepare(`SELECT message AS user, reply AS assistant FROM chat_turns
      WHERE status='completed' AND (? IS NULL OR rowid < (SELECT rowid FROM chat_turns WHERE id=?)) AND NOT EXISTS (SELECT 1 FROM focus f WHERE f.turn=chat_turns.id
        AND json_extract(f.source,'$.kind')='mail') ORDER BY created DESC, rowid DESC LIMIT 8`).all(id,id).reverse();
    while (history.length > 1 && JSON.stringify(history).length > 32000) history.shift();
    return history;
  }

  function resume(name) {
    db.prepare(`UPDATE jobs SET status=CASE WHEN draft IS NULL OR json_extract(draft,'$.dispatch') IS NOT NULL THEN 'queued' ELSE 'draft' END,
      updated=?, error=NULL WHERE status='needs_permission' AND plugin=? AND
      (CASE WHEN json_extract(draft,'$.author')='bitfun-ai' THEN 'bitfun' ELSE plugin END)=?`)
      .run(Date.now(), name === 'bitfun' ? 'github' : name, name);
  }

  function reference(number) {
    const repo = plugins.github?.describe?.().scope;
    const candidates = db.prepare(`SELECT * FROM jobs WHERE plugin='github' AND json_extract(input,'$.kind') IN ('pr','issue','merge')
      AND (json_extract(input,'$.number')=? OR json_extract(input,'$.target') LIKE ?)
      ORDER BY rowid DESC`).all(Number(number), '%#' + number + '%');
    for (const row of candidates) {
      const input = JSON.parse(row.input);
      if (repo && !input.url?.startsWith('https://github.com/' + repo + '/')) continue;
      if (Number(input.number ?? input.target?.match(/#(\d+)/)?.[1]) === Number(number) && row.status !== 'stale') {
        const job = view(row);
        return { input, job, context: { publicationHeld: job.publicationHeld, target: job.target, kind: job.kind, title: job.title.slice(0, 200),
          status: job.status, draftPr: job.draftPr, related: job.related?.number, change: job.brief?.change,
          original: input.summary?.slice(0, 800), summary: (job.repair?.report || job.body || job.brief?.summary || '').slice(0, 1500) } };
      }
    }
  }

  // The Issue is the source of this relationship. Only use its latest
  // verified link, never an arbitrary #number from an earlier description.
  function linkedIssues(pr) {
    if (!scope || pr.kind !== 'pr' || !pr.head || pr.url !== 'https://github.com/' + scope + '/pull/' + pr.number) return [];
    const candidates = db.prepare(`SELECT j.id, json_extract(j.input,'$.number') AS number
      FROM personal_briefs b JOIN jobs j ON j.id=b.job
      WHERE json_extract(b.related,'$.url')=? AND json_extract(j.input,'$.kind')='issue'
        AND j.status NOT IN ('stale','done') ORDER BY j.rowid DESC`).all(pr.url);
    const issues = [];
    for (const { id, number } of candidates) {
      if (!number) continue;
      const issue = reference(number);
      if (issue?.job.id === id && issue.job.related?.head === pr.head && issue.job.related.number === pr.number)
        issues.push(issue);
      if (issues.length === 2) break;
    }
    return issues;
  }

  async function checks(input) {
    if (!source?.checkRuns) return { text: '无法确认这个版本的 CI 结果。' };
    try { return { text: await source.checkRuns(input, { advice: true }), verified: true }; }
    catch { return { text: '未能核对 PR #' + input.number + ' 的当前检查结果，CI 状态还不能确认。' }; }
  }
  return { briefing: plan, personal: workspace, linkedIssues, linkReview, pending, defer, claim, focusFor, previousFocus, follows, reference, checks, summarizeNext, timeline, turn, beginTurn, finishTurn, chatHistory, resume, enqueue, act, runNext, poll, snapshot, itemsSince, digestFor, latestDigest, saveDigest,
    deliver, notificationStatus, close: () => db.close() };
}
