import { randomBytes } from 'node:crypto';
import { Problem } from './common.mjs';

const conflict = () => new Problem('原帖、主干或修复分支已变化，请重新检查', 409);
const sha = value => /^[0-9a-f]{40}$/.test(value);
const encode = text => Buffer.from(text).toString('base64');

// The operator chooses the only file the SDK may see. The model cannot pick
// a path, a command, a branch, a CI workflow or a GitHub operation.
export function repairs({ path, repo, currentIssue, request, review, write, focus, validate, openDraft }) {
  if (!path || !review) return;
  if (focus !== undefined && (!Number.isSafeInteger(focus) || focus < 1)) throw new Problem('请核对指定行号');
  if (!/^(?:[\w-]+\/)*[\w-]+\.(?:m?js|tsx?|py|rs|go)$/.test(path) || path.length > 180)
    throw new Problem('请指定一个仓库内的源码文件');
  const branchTip = async ref => {
    const result = await request('read', '/git/ref/heads/' + ref);
    if (!sha(result.object?.sha)) throw conflict();
    return result.object.sha;
  };
  async function loadFile(base) {
    const file = await request('read', '/contents/' + path + '?ref=' + base);
    if (file.type !== 'file' || file.encoding !== 'base64' || !sha(file.sha) || file.path !== path || file.size > 16000)
      throw new Problem('仅支持 16 KB 以内的单个源码文件');
    const bytes = Buffer.from(file.content, 'base64');
    const text = bytes.toString('utf8');
    if (bytes.length !== file.size || !Buffer.from(text).equals(bytes) || /[\0\r]/.test(text))
      throw new Problem('源码需要使用 UTF-8 和 LF 换行');
    return { text, blob: file.sha };
  }
  const capabilities = { path, repo, write };
  async function propose(input, signal) {
    const issue = await currentIssue(input);
    const base = await branchTip('main');
    const { text, blob } = await loadFile(base);
    const lines = text.split('\n');
    const source = lines.map((before, i) => ({ line: i + 1, before }))
      .filter(entry => !focus || entry.line === focus);
    if (!source.length) throw new Problem('请核对指定行号');
    signal?.throwIfAborted();
    const result = await review('repair', { title: issue.title, issue: issue.body?.slice(0, 4000), path, source }, signal);
    signal?.throwIfAborted();
    let edit;
    try { edit = JSON.parse(result.replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/g, '')); } catch {}
    const index = edit?.line - 1;
    const before = lines[index];
    const after = typeof edit?.after === 'string' && before ? before.match(/^\s*/)[0] + edit.after.trimStart() : '';
    if (!Number.isSafeInteger(edit?.line) || (focus && focus !== edit.line) ||
        ![before, after].every(line => typeof line === 'string' && line.trim() && line.length <= 240 &&
        !/[\u0000-\u0008\u000a-\u001f\u202a-\u202e\u2066-\u2069]/.test(line)) ||
        before === after || new RegExp('^' + edit.line + '\\s').test(after.trimStart()))
      throw new Problem('模型没有给出有效的单行修改，未写入代码');
    const plan = { stage: 'proposed', repo, path, base, blob, before, after, line: index + 1,
      branch: 'wgq/issue-' + issue.number + '-' + randomBytes(4).toString('hex') };
    const validation = validate ? await validate(plan, text) : {};
    // Keep the acceptance criteria and issue title together, separate from the two source lines.
    const requirements = [issue.body?.slice(0, 4000), issue.title].filter(Boolean).join('\n');
    signal?.throwIfAborted();
    const report = await review('audit', { requirements, before, after }, signal);
    signal?.throwIfAborted();
    await currentIssue(input);
    if (await branchTip('main') !== base) throw conflict();
    return { ...plan, ...validation, report };
  }

  async function prepareOpen(input, plan) {
    if (!write || plan.blocked || plan.repo !== repo || plan.path !== path ||
        (focus && plan.line !== focus) || plan.stage !== 'proposed' ||
        !plan.branch.startsWith('wgq/issue-' + input.number + '-')) throw conflict();
    await currentIssue(input);
    if (await branchTip('main') !== plan.base) throw conflict();
    const { text, blob } = await loadFile(plan.base);
    const lines = text.split('\n');
    if (blob !== plan.blob || lines[plan.line - 1] !== plan.before) throw conflict();
    lines[plan.line - 1] = plan.after;
    if (openDraft) return openDraft(input, plan, lines.join('\n'));
    return async () => {
      await request('write', '/git/refs', { ref: 'refs/heads/' + plan.branch, sha: plan.base });
      const title = 'Fix #' + input.number + ' · ' + input.title.slice(0, 100);
      const change = await request('write', '/contents/' + path, {
        message: title, content: encode(lines.join('\n')), sha: blob, branch: plan.branch
      }, 'PUT');
      const head = change.commit.sha;
      if (!sha(head) || await branchTip(plan.branch) !== head) throw conflict();
      const pr = await request('write', '/pulls', { base: 'main', head: plan.branch, draft: true, title, body: 'Fixes #' + input.number });
      if (!Number.isSafeInteger(pr.number) || pr.head.sha !== head || pr.base.sha !== plan.base) throw conflict();
      return { ...plan, stage: 'opened', head, number: pr.number };
    };
  }

  async function check(plan) {
    if (plan.repo !== repo || plan.path !== path || !sha(plan.head)) throw conflict();
    const pr = await request('read', '/pulls/' + plan.number);
    if (pr.state !== 'open' || pr.head.sha !== plan.head || pr.base.sha !== plan.base ||
        pr.base.ref !== 'main' || pr.head.ref !== plan.branch || pr.changed_files !== (plan.testFile ? 2 : 1)) throw conflict();
    const files = await request('read', '/pulls/' + plan.number + '/files');
    const patch = files.find(file => file.filename === path)?.patch;
    if (!patch || patch.length > 8000 || !patch.split('\n').includes('+' + plan.after) ||
        !patch.split('\n').includes('-' + plan.before)) throw conflict();
    const response = await request('checks', '/commits/' + plan.head + '/check-runs?per_page=100');
    const runs = response.check_runs;
    if (!Array.isArray(runs) || runs.length !== response.total_count || runs.some(run => run.head_sha !== plan.head))
      throw new Problem('检查结果不完整，请到代码平台核对');
    const checks = runs.map(run => ({ name: run.name.slice(0, 100), result: run.conclusion || 'pending' }));
    const green = checks.length > 0 && checks.every(item => item.result === 'success');
    return { ...plan, stage: 'checked', checks, green };
  }

  return { capabilities, propose, prepareOpen, check };
}
