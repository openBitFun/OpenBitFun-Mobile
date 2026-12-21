import { createHmac, createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { digest, matches, Problem, request, required } from '../common.mjs';

const api = 'https://api.github.com';
const version = item => digest([item.title, item.body ?? '', item.head?.sha, item.base?.sha]);
const stale = () => new Problem('原帖已关闭、转为草稿或内容已变更，请核对最新版本', 409);

export function github(env, review, send = request, accounts) {
  const repo = required(env, 'GITHUB_REPOSITORY');
  let installation = env.GITHUB_INSTALLATION_ID;
  const appId = env.GITHUB_APP_ID;
  const secret = env.GITHUB_WEBHOOK_SECRET;
  const key = createPrivateKey(readFileSync(required(env, 'GITHUB_PRIVATE_KEY_FILE')));
  const usePersonal = () => env.GITHUB_AUTHOR === 'bitfun-ai' || !!accounts?.get('bitfun');
  const automatic = env.GITHUB_AUTO_REVIEW === 'true';
  if (!/^[\w-]+\/[\w.-]+$/.test(repo) || (installation && !/^\d+$/.test(installation)) || !/^\d+$/.test(appId)) {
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
        (!merged && !actions.includes(payload.action)) || (!merged && item?.state !== 'open') || item.draft || item.pull_request ||
        !Number.isSafeInteger(item.number) || (pr && !item.head?.sha)) return;
    return task(item, pr, merged ? 'merge' : undefined);
  }

  function task(item, pr, kindOverride) {
    const kind = kindOverride || (pr ? 'pr' : 'issue');
    const url = `https://github.com/${repo}/${pr ? 'pull' : 'issues'}/${item.number}`;
    const revision = version(item);
    return {
      key: [url, revision, kind], kind, url, number: item.number, revision, title: item.title,
      summary: item.body?.slice(0, 800), mergedAt: item.merged_at || undefined,
      changedFiles: item.changed_files, additions: item.additions, deletions: item.deletions,
      target: `${repo} #${item.number}${pr ? ' · ' + item.head.sha.slice(0, 8) : ''}`
    };
  }

  function call(token, path, body) {
    return send(api + path, {
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {})
    });
  }

  function appToken() {
    const now = Math.floor(Date.now() / 1000);
    const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
    const claims = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + encode({ iat: now - 60, exp: now + 540, iss: appId });
    return claims + '.' + sign('RSA-SHA256', Buffer.from(claims), key).toString('base64url');
  }

  async function connect() {
    const app = await call(appToken(), '/app');
    return installation ? 'https://github.com/settings/installations/' + installation :
      'https://github.com/apps/' + app.slug + '/installations/new';
  }

  async function auth(writeKind) {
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
    const permissions = ['pr', 'issue'].includes(writeKind)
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
    if (!input.url.startsWith('https://github.com/' + repo + '/') || !validState || item.draft || version(item) !== input.revision) throw stale();
    return { item, path };
  }

  async function prepare(input) {
    const { token } = await auth();
    const { item, path } = await current(input, token);
    if (input.kind === 'merge') {
      return { body: `已合入于 ${item.merged_at || '未知时间'}\n${item.title}${item.body ? '\n\n' + item.body.slice(0, 4000) : ''}` };
    }
    const data = { title: item.title, body: item.body?.slice(0, 12000) };
    let partial = item.body?.length > 12000;
    if (input.kind === 'pr') {
      const files = await call(token, path + '/files?per_page=100');
      let budget = 60000;
      partial ||= files.length !== item.changed_files;
      data.files = [];
      for (const file of files) {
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
    const result = await review(input.kind, data);
    const header = input.kind === 'pr' ? '毕方 · PR 审视 ' + item.head.sha.slice(0, 8) : '毕方 · Issue 分析';
    const body = [header, partial && '仅覆盖部分内容，请人工核对原帖。', result].filter(Boolean).join('\n\n');
    const autoPublish = automatic && input.kind === 'pr' && !partial &&
      item.head.repo?.full_name === repo && ['MEMBER', 'OWNER', 'COLLABORATOR'].includes(item.author_association) &&
      !/[@<>!]|https?:|\]\(/i.test(result);
    return { body, author: usePersonal() ? 'bitfun-ai' : (await call(appToken(), '/app')).slug + '[bot]', autoPublish };
  }

  async function poll(cursor, enqueue) {
    const { token } = await auth(false);
    const since = cursor?.since ?? new Date(Date.now() - 5 * 60_000).toISOString();
    const next = new Date().toISOString();
    for (const kind of ['pulls', 'issues']) {
      for (let page = 1; ; page++) {
        const list = await call(token, `/repos/${repo}/${kind}?state=open&sort=updated&direction=desc&per_page=100&page=${page}`);
        for (const item of list) {
          if (item.updated_at < since || item.draft || item.pull_request) continue;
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
    const { token, author } = await auth(draft.author === 'bitfun-ai' ? 'bitfun-ai' : input.kind);
    if (author !== draft.author) throw new Problem('发布账号发生变化，请重新审视', 409);
    const { item, path } = await current(input, token);
    const pr = input.kind === 'pr';
    const body = pr ? { event: 'COMMENT', commit_id: item.head.sha, body: draft.body } : { body: draft.body };
    let writer = token;
    if (draft.author === 'bitfun-ai') {
      writer = accounts?.get('bitfun')?.token;
      if (!writer || (await call(writer, '/user')).login !== author) {
        throw new Problem('请登录 bitfun-ai 并授权发布这条评论', 401);
      }
    }
    return () => call(writer, path + (pr ? '/reviews' : '/comments'), body);
  }

  return {
    webhook, poll, connect, cursor: 'github:' + repo, prepare, prepareWrite,
    describe: () => ({
      name: 'GitHub', scope: repo,
      detail: (usePersonal() ? '指定 bitfun-ai' : 'GitHub App 机器人') + (automatic ? ' · 符合条件的 PR 自动评论' : ' · 发布前确认'),
      // The normal GitHub App path needs no personal OAuth login. Ask for
      // bitfun-ai only when that identity was explicitly selected and is not
      // already stored on the host.
      connect: env.GITHUB_AUTHOR === 'bitfun-ai' && !accounts?.get('bitfun') ? 'bitfun' : undefined
    })
  };
}
