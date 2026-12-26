import { createHmac, createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { digest, matches, Problem, request, required } from '../common.mjs';
import { repairs } from '../repair.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const api = 'https://api.github.com';
const version = item => digest([item.title, item.body ?? '', item.head?.sha, item.base?.sha]);
const stale = () => new Problem('原帖已关闭、转为草稿或内容已变更，请核对最新版本', 409);

async function localCredential(login) {
  const { stdout } = await promisify(execFile)('gh', ['auth', 'token', '--hostname', 'github.com', '--user', login],
    { timeout: 10000, maxBuffer: 16384 });
  return stdout.trim();
}

export function github(env, review, send = request, accounts, credential = localCredential) {
  const repo = required(env, 'GITHUB_REPOSITORY');
  let installation = env.GITHUB_INSTALLATION_ID;
  const appId = env.GITHUB_APP_ID;
  const secret = env.GITHUB_WEBHOOK_SECRET;
  const readOnly = env.GITHUB_CLI_READ_ONLY === 'true';
  const serviceLogin = env.GITHUB_SERVICE_WRITE_AS?.trim();
  if (serviceLogin && (env.GITHUB_CLI_WRITE_AS || !env.CREDENTIALS_DIRECTORY)) {
    throw new Problem('服务端写入需要独立的 systemd 凭据，不能同时使用本机 gh 登录');
  }
  const login = serviceLogin || env.GITHUB_CLI_WRITE_AS?.trim();
  const identity = serviceLogin ? 'GitHub 服务账号' : 'GitHub CLI';
  const cli = readOnly || !!login;
  const manual = env.GITHUB_DISPATCH !== 'automatic';
  if (login && (readOnly || !manual || !/^[A-Za-z0-9-]{1,39}$/.test(login) ||
      (env.AUTOMATION_HOST || '127.0.0.1') !== '127.0.0.1')) {
    throw new Problem('本机写入需要指定 GitHub 账号、关闭只读模式、手动派发并仅监听 127.0.0.1');
  }
  let verified = false;
  const writable = () => !readOnly && (!login || verified);
  const key = cli ? null : createPrivateKey(readFileSync(required(env, 'GITHUB_PRIVATE_KEY_FILE')));
  const usePersonal = () => env.GITHUB_AUTHOR === 'bitfun-ai' || !!accounts?.get('bitfun');
  const automatic = !manual && !cli && env.GITHUB_AUTO_REVIEW === 'true';
  const allowMerge = manual && !readOnly && env.GITHUB_ALLOW_MERGE === 'true';
  if (!/^[\w-]+\/[\w.-]+$/.test(repo) || /\/\.{1,2}$/.test(repo) ||
      (!cli && ((installation && !/^\d+$/.test(installation)) || !/^\d+$/.test(appId)))) {
    throw new Problem('请核对 GitHub 仓库、安装 ID 和应用 ID');
  }

  function webhook(headers, raw) {
    if (!secret) throw new Problem('需要连接 GitHub 并配置 webhook 后才能接收事件', 401, { code: 'permission_required' });
    const signature = 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex');
    if (!matches(headers['x-hub-signature-256'], signature)) throw new Problem('签名无效', 401);
    const event = headers['x-github-event'];
    const pr = event === 'pull_request';
    if (!pr && event !== 'issues') return;
    const payload = JSON.parse(raw.toString());
    const item = pr ? payload.pull_request : payload.issue;
    const merged = pr && payload.action === 'closed' && item?.merged === true;
    const actions = pr ? ['opened', 'reopened', 'synchronize', 'ready_for_review', 'edited'] : ['opened', 'reopened', 'edited'];
    if ((installation && String(payload.installation?.id) !== installation) || payload.repository?.full_name !== repo ||
        (!merged && !actions.includes(payload.action)) || (!merged && item?.state !== 'open') || (item.draft && !manual) || item.pull_request ||
        !Number.isSafeInteger(item.number) || (pr && !item.head?.sha)) return;
    return task(item, pr, merged ? 'merge' : undefined, payload.action);
  }

  function task(item, pr, kindOverride, event) {
    const kind = kindOverride || (pr ? 'pr' : 'issue');
    const url = `https://github.com/${repo}/${pr ? 'pull' : 'issues'}/${item.number}`;
    const revision = version(item);
    return {
      key: item.draft ? [url, revision, kind, 'draft'] : [url, revision, kind],
      kind, url, event, draftPr: !!item.draft, sourceUpdated: item.updated_at, number: item.number, revision, title: item.title, head: item.head?.sha,
      summary: item.body?.slice(0, 800), mergedAt: item.merged_at || undefined,
      changedFiles: item.changed_files, additions: item.additions, deletions: item.deletions,
      target: `${repo} #${item.number}${pr ? ' · ' + item.head.sha.slice(0, 8) : ''}`
    };
  }

  function call(token, path, body, method = 'POST') {
    if (readOnly) {
      if (body || !path.startsWith('/repos/' + repo + '/')) throw new Problem('本机 GitHub 连接仅允许读取', 403);
      return promisify(execFile)('gh', ['api', '--hostname', 'github.com', path], {
        timeout: 30000, maxBuffer: 8_000_000
      }).then(({ stdout }) => JSON.parse(stdout)).catch(() => { throw new Problem('读取 GitHub 失败，请检查 gh 登录和仓库权限'); });
    }
    if (login) {
      const root = '/repos/' + repo;
      const endpoint = new URL(api + path).pathname;
      if (!endpoint.startsWith(root + '/') && (body || ![root, '/user'].includes(endpoint))) {
        throw new Problem('超出已授权的仓库范围', 403);
      }
    }
    return send(api + path, {
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
      ...(body ? { method, body: JSON.stringify(body) } : {})
    });
  }

  function appToken() {
    const now = Math.floor(Date.now() / 1000);
    const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
    const claims = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + encode({ iat: now - 60, exp: now + 540, iss: appId });
    return claims + '.' + sign('RSA-SHA256', Buffer.from(claims), key).toString('base64url');
  }

  async function connect() {
    if (cli) throw new Problem('请在主机上管理 GitHub 凭据');
    const app = await call(appToken(), '/app');
    return installation ? 'https://github.com/settings/installations/' + installation :
      'https://github.com/apps/' + app.slug + '/installations/new';
  }

  async function auth(writeKind) {
    if (readOnly) return { token: null };
    if (login) {
      // Pin the token to the configured account. Changing the active gh user
      // cannot change the author between preflight and the actual request.
      let token;
      try {
        token = serviceLogin ? readFileSync(join(env.CREDENTIALS_DIRECTORY, 'github.token'), 'utf8').trim() :
          await credential(login);
        if (!token) throw new Error();
      } catch {
        verified = false;
        throw new Problem('请在主机上检查' + identity + '凭据', 403);
      }
      if (!verified || writeKind === false || ['write', 'pr', 'issue', 'bitfun-ai'].includes(writeKind)) {
        try {
          const [user, repository] = await Promise.all([call(token, '/user'), call(token, '/repos/' + repo)]);
          if (user.login !== login || repository.full_name !== repo || !repository.permissions?.push ||
              repository.archived || repository.disabled) throw new Problem('请核对 GitHub 账号和仓库写入权限', 403);
          verified = true;
        } catch (error) {
          verified = false;
          throw error;
        }
      }
      return { token, author: login };
    }
    const jwt = appToken();
    if (!installation) {
      try {
        const found = await call(jwt, '/repos/' + repo + '/installation');
        installation = String(found.id);
      } catch (error) {
        if (error.providerStatus === 404) throw new Problem('请先将 GitHub App 安装到 ' + repo, 401);
        throw error;
      }
    }
    const isPersonal = writeKind === 'bitfun-ai';
    const author = isPersonal ? 'bitfun-ai' : (await call(jwt, '/app')).slug + '[bot]';
    const permissions = writeKind === 'read' ? { contents: 'read', pull_requests: 'read' }
      : writeKind === 'checks' ? { checks: 'read' }
      : writeKind === 'write' ? { contents: 'write', pull_requests: 'write' }
      : ['pr', 'issue'].includes(writeKind)
      ? { [writeKind === 'pr' ? 'pull_requests' : 'issues']: 'write' }
      : { issues: 'read', pull_requests: 'read' };
    const { token } = await call(jwt, '/app/installations/' + installation + '/access_tokens', {
      repositories: [repo.split('/')[1]], permissions
    });
    return { token, author };
  }

  async function current(input, token) {
    const type = ['pr', 'merge'].includes(input.kind) ? 'pulls' : 'issues';
    const path = `/repos/${repo}/${type}/${input.number}`;
    const item = await call(token, path);
    const validState = input.kind === 'merge'
      ? item.state === 'closed' && (item.merged === true || !!item.merged_at)
      : item.state === 'open';
    if (!input.url.startsWith('https://github.com/' + repo + '/') || !validState || (item.draft && !manual) || version(item) !== input.revision) throw stale();
    return { item, path };
  }

  // Only an explicit local PR reference is a candidate. A single arbitrary
  // "#123" in a report must never be enough to change an approval prompt.
  async function related(input) {
    if (input.kind !== 'issue') return;
    const match = input.summary?.match(/(?:^|[\s(])(?:related draft|draft pr|pr|pull request|关联草稿|关联 PR)\s*[:：]?\s*#([1-9]\d{0,8})\b/i);
    const prefix = 'https://github.com/' + repo + '/pull/';
    const link = input.summary?.split(prefix)[1]?.match(/^([1-9]\d{0,8})\b/);
    const number = Number(match?.[1] ?? link?.[1]);
    if (!number || number === input.number) return;
    const { token } = await auth(false);
    const pr = await call(token, '/repos/' + repo + '/pulls/' + number);
    if (pr.number !== number || pr.state !== 'open' || !pr.head?.sha || pr.base?.repo?.full_name !== repo) return;
    return { number, url: prefix + number, title: pr.title.slice(0, 180), draft: !!pr.draft, head: pr.head.sha };
  }

  async function observedItem(input) {
    const pr = input.kind === 'pr';
    const expected = 'https://github.com/' + repo + (pr ? '/pull/' : '/issues/') + input.number;
    if (!['pr', 'issue'].includes(input.kind) || !Number.isSafeInteger(input.number) || input.url !== expected) throw stale();
    const { token } = await auth(false);
    const item = await call(token, '/repos/' + repo + (pr ? '/pulls/' : '/issues/') + input.number);
    if (item.number !== input.number || !!item.pull_request || (pr && item.base?.repo?.full_name && item.base.repo.full_name !== repo)) throw stale();
    return item;
  }

  // Observe only the configured repository. Never derive a write destination
  // from a comment, a check name, or the PR's fork.
  async function observe(input) {
    const item = await observedItem(input);
    if (!['open', 'closed'].includes(item.state)) throw stale();
    const state = item.merged_at || item.merged ? 'merged' : item.state;
    const result = { state, title: item.title, comments: item.comments, reviews: item.review_comments };
    if (input.kind !== 'pr' || state !== 'open') return result;
    const head = item.head?.sha;
    if (!/^[a-f0-9]{40}$/i.test(head)) throw stale();
    result.head = head;
    result.draft = !!item.draft;
    try {
      const checks = await runsFor(head);
      const runs = checks.check_runs;
      const broken = runs.filter(c => ['failure','timed_out','action_required','startup_failure'].includes(c.conclusion));
      result.ci = broken.length ? 'failed' : !runs.length ? 'none' :
        checks.total_count !== runs.length ? 'partial' :
        runs.some(c => c.status !== 'completed') ? 'pending' :
        runs.every(c => c.conclusion === 'success') ? 'passed' : 'other';
      if (broken.length) result.failure = String(broken[0].name || '').replace(/[\r\n]/g, ' ').slice(0, 70);
    } catch {
      // Missing checks permission must not mask a later close or merge.
      result.ci = 'unknown';
    }
    return result;
  }

  async function check(input) {
    const item = await observedItem(input);
    const state = item.merged_at ? '已合入' : item.state === 'closed' ? '已关闭' : item.draft ? '仍是草稿' : '仍开放';
    return state + (version(item) === input.revision ? '，标题、说明和版本没有变化。' : '，内容有更新，请查看原帖。');
  }

  async function runsFor(head) {
    const checks = await call((await auth('checks')).token,
      '/repos/' + repo + '/commits/' + head + '/check-runs?per_page=100');
    if (!Array.isArray(checks.check_runs) || checks.check_runs.some(c => c.head_sha !== head)) throw stale();
    return checks;
  }

  async function checkRuns(input, { advice = false } = {}) {
    if (input.kind !== 'pr' || !/^[a-f0-9]{40}$/i.test(input.head)) throw stale();
    const { item } = await current(input, (await auth(false)).token);
    if (item.head.sha !== input.head) throw stale();
    const checks = await runsFor(input.head);
    const runs = checks.check_runs;
    const passed = runs.filter(c => c.status === 'completed' && c.conclusion === 'success').length;
    const pending = runs.filter(c => c.status !== 'completed').length;
    const skipped = runs.filter(c => c.status === 'completed' && c.conclusion === 'skipped').length;
    const failed = runs.filter(c => c.status === 'completed' && c.conclusion === 'failure').length;
    const prefix = 'PR #' + input.number + ' 的 ' + input.head.slice(0, 8);
    const incomplete = checks.total_count > runs.length;
    const other = runs.length - passed - pending - skipped - failed;
    if (!runs.length) return prefix + ' 没查到 GitHub 检查记录，无法确认 CI 是否运行过。';
    const result = prefix + ' 查到 ' + runs.length + ' 项检查，' + passed + ' 项通过' +
      (pending ? '，' + pending + ' 项未完成' : '') +
      (skipped ? '，' + skipped + ' 项跳过' : '') + (failed ? '，' + failed + ' 项失败' : '') +
      (other ? '，其余未标记为成功' : '') +
      (incomplete ? '（只核对了前 100 项）' : '') + '。';
    if (!advice) return result;
    const next = failed ? '先看失败的检查，再决定要不要改代码。' :
      pending ? '还有检查没跑完，先等结果。' :
      incomplete || other ? '还有结果要到 GitHub 核对。' :
      skipped ? '建议先核对跳过的检查是否覆盖这次改动。' :
      item.draft ? '转为待审前可以先过一遍改动。' : '';
    if (!next) return result;
    return result + '\n' + (item.draft ? '这还是草稿，' : '') + next;
  }

  async function prepare(input, signal) {
    if (!review && input.kind !== 'merge') {
      return { body: '已记录动态，主机未配置审阅模型。请在 GitHub 查看原帖。' };
    }
    const { token } = await auth();
    const { item, path } = await current(input, token);
    if (input.kind === 'merge') {
      return { body: `已合入于 ${item.merged_at || '未知时间'}\n${item.title}${item.body ? '\n\n' + item.body.slice(0, 4000) : ''}` };
    }
    const summary = item.body?.slice(0, 12000);
    const data = input.kind === 'pr' ? { title: item.title, requirements: summary } : { title: item.title, body: summary };
    let partial = item.body?.length > 12000;
    if (input.kind === 'pr') {
      const files = await call(token, path + '/files?per_page=100');
      let budget = 60000;
      partial ||= files.length !== item.changed_files;
      data.files = [];
      // Give implementation changes priority over test fixtures in the patch budget.
      const testFile = file => Number(/(?:^|[./])(?:tests?|spec)[./]/i.test(file.filename));
      for (const file of files.sort((a, b) => testFile(a) - testFile(b))) {
        if (!file.patch || file.patch.length > budget) partial = true;
        const patch = file.patch?.slice(0, budget) ?? '';
        data.files.push({ path: file.filename, patch });
        budget -= patch.length;
        if (!budget) {
          partial ||= data.files.length < files.length;
          break;
        }
      }
      if (budget === 60000) throw new Problem('没有可审视的文本变更，请在 GitHub 手动核对');
      await current(input, token);
    }
    signal?.throwIfAborted();
    const result = await review(input.kind, data, signal);
    signal?.throwIfAborted();
    await current(input, token);
    const header = input.kind === 'pr' ? '毕方 · PR 审视 ' + item.head.sha.slice(0, 8) : '毕方 · Issue 分析';
    const body = [header, partial && '仅覆盖部分内容，请人工核对原帖。', result].filter(Boolean).join('\n\n');
    const autoPublish = automatic && input.kind === 'pr' && !partial &&
      item.head.repo?.full_name === repo && ['MEMBER', 'OWNER', 'COLLABORATOR'].includes(item.author_association) &&
      !/[@<>!]|https?:|\]\(/i.test(result);
    const mergeCandidate = allowMerge && input.kind === 'pr' && !partial && item.draft === false &&
      item.base.ref === 'main' && item.head.repo?.full_name === repo;
    const author = cli ? login : usePersonal() ? 'bitfun-ai' : (await call(appToken(), '/app')).slug + '[bot]';
    return { body, author, autoPublish, mergeCandidate, draftPr: item.draft, cliAuthor: login };
  }

  // Always let GitHub enforce branch rules. An SDK review is never an approval.
  async function prepareMerge(input) {
    if (!allowMerge || input.kind !== 'pr') throw new Problem('主机未允许合并', 403);
    const { token } = await auth('read');
    const { item, path } = await current(input, token);
    if (item.draft !== false || item.base.ref !== 'main' || item.head.repo?.full_name !== repo ||
        item.mergeable !== true || item.mergeable_state !== 'clean') {
      throw new Problem('仅支持可直接合入 main 的同仓库非草稿 PR，请在 GitHub 核对', 409);
    }
    const base = await call(token, '/repos/' + repo + '/branches/main');
    if (!base.protected || base.commit?.sha !== item.base.sha) throw new Problem('请核对主干版本及分支保护规则', 409);
    const reviews = await call(token, path + '/reviews?per_page=100');
    if (reviews.length >= 100 || reviews.some(r => r.state === 'CHANGES_REQUESTED') ||
        !reviews.some(r => r.state === 'APPROVED' && r.commit_id === item.head.sha &&
          r.user?.type === 'User' && r.user.login !== item.user.login &&
          ['MEMBER', 'OWNER', 'COLLABORATOR'].includes(r.author_association))) {
      throw new Problem('请先完成当前提交的独立人工审批，并核对未解决的修改请求', 409);
    }
    const checks = await call((await auth('checks')).token,
      '/repos/' + repo + '/commits/' + item.head.sha + '/check-runs?per_page=100');
    if (!checks.total_count || checks.check_runs?.length !== checks.total_count ||
        checks.check_runs.some(c => c.head_sha !== item.head.sha || c.status !== 'completed' || c.conclusion !== 'success')) {
      throw new Problem('当前提交的检查尚未全部通过', 409);
    }
    const writer = await auth('write');
    const latest = await current(input, writer.token);
    if (latest.item.draft !== false || latest.item.mergeable_state !== 'clean' ||
        latest.item.base.ref !== 'main' || latest.item.head.repo?.full_name !== repo) throw stale();
    return async () => {
      const result = await call(writer.token, path + '/merge', { sha: item.head.sha, merge_method: 'merge' }, 'PUT');
      if (result.merged !== true || !result.sha) throw new Problem('请在 GitHub 核对合并结果');
    };
  }

  async function poll(cursor, enqueue) {
    const { token } = await auth(false);
    // GitHub list endpoints may briefly lag the individual Issue/PR endpoint.
    // Overlap polls and let the durable revision key absorb repeated entries.
    const lookback = Math.max(1, Math.min(1440, Number(env.GITHUB_LOOKBACK_MINUTES) || 5));
    const since = new Date(cursor?.since ? Date.parse(cursor.since) - 300_000 :
      Date.now() - lookback * 60_000).toISOString().slice(0, 19) + 'Z';
    const next = new Date().toISOString();
    for (const kind of ['pulls', 'issues']) {
      for (let page = 1; ; page++) {
        const list = await call(token, `/repos/${repo}/${kind}?state=open&sort=updated&direction=desc&per_page=100&page=${page}`);
        for (const item of list) {
          if (item.updated_at < since || (item.draft && !manual) || item.pull_request) continue;
          enqueue(task(item, kind === 'pulls'));
        }
        if (list.length < 100 || list.at(-1).updated_at < since) break;
      }
    }
    for (let page = 1; ; page++) {
      const list = await call(token, `/repos/${repo}/pulls?state=closed&sort=updated&direction=desc&per_page=100&page=${page}`);
      for (const item of list) {
        if (item.updated_at < since || !item.merged_at || item.draft || !item.head?.sha) continue;
        enqueue(task(item, true, 'merge'));
      }
      if (list.length < 100 || list.at(-1)?.updated_at < since) break;
    }
    return { since: next.slice(0, 19) + 'Z' };
  }

  async function prepareWrite(input, draft) {
    if (readOnly) throw new Problem('本机 GitHub 连接仅允许读取', 403);
    if (draft.cliAuthor !== login) throw new Problem('发布账号发生变化，请重新审视', 409);
    const { token, author } = await auth(draft.author === 'bitfun-ai' ? 'bitfun-ai' : input.kind);
    if (author !== draft.author) throw new Problem('发布账号发生变化，请重新审视', 409);
    const { item, path } = await current(input, token);
    const pr = input.kind === 'pr';
    const body = pr ? { event: 'COMMENT', commit_id: item.head.sha, body: draft.body } : { body: draft.body };
    let writer = token;
    if (!cli && draft.author === 'bitfun-ai') {
      writer = accounts?.get('bitfun')?.token;
      if (!writer || (await call(writer, '/user')).login !== author) {
        throw new Problem('请登录 bitfun-ai 并授权发布这条评论', 401);
      }
    }
    return () => call(writer, path + (pr ? '/reviews' : '/comments'), body);
  }

  return {
    summarize: manual && review && env.GITHUB_EVENT_SUMMARIES === 'true' ? data => review('brief', data) : undefined,
    related, observe, check, checkRuns, webhook, poll, connect, cursor: 'github:' + repo, prepare, prepareWrite, prepareMerge, manual, canReview: !!review,
    get allowMerge() { return allowMerge && writable(); },
    get readOnly() { return !writable(); },
    cliAuthor: login, cli,
    repair: repairs({
      repo, review, focus: env.GITHUB_REPAIR_LINE ? Number(env.GITHUB_REPAIR_LINE) : undefined,
      path: env.GITHUB_REPAIR_FILE, write: !readOnly && env.GITHUB_REPAIR_PR === 'true',
      currentIssue: async input => (await current(input, (await auth()).token)).item,
      request: async (grant, path, body, method) => call((await auth(grant)).token, '/repos/' + repo + path, body, method)
    }),
    describe: () => ({
      name: 'GitHub', scope: repo, readOnly: !writable(), allowMerge: allowMerge && writable(), cliAuthor: login,
      createDraft: writable() && !!env.GITHUB_REPAIR_FILE && !!review && env.GITHUB_REPAIR_PR === 'true',
      detail: login ? identity + ' · @' + login + (verified ? ' · 可写，操作前确认' : ' · 待验证写入权限') :
        readOnly ? 'GitHub CLI · 只读' : (usePersonal() ? '指定 bitfun-ai' : 'GitHub App 机器人') + (automatic ? ' · 符合条件的 PR 自动评论' : ' · 发布前确认'),
      // The normal GitHub App path needs no personal OAuth login. Ask for
      // bitfun-ai only when that identity was explicitly selected and is not
      // already stored on the host.
      connect: !cli && env.GITHUB_AUTHOR === 'bitfun-ai' && !accounts?.get('bitfun') ? 'bitfun' : undefined
    })
  };
}
