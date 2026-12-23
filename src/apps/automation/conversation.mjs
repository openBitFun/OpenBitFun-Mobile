import { Problem } from './common.mjs';
import { chatPrompt } from './prompts.mjs';

const messageForError = error => error instanceof Problem ? error.message : '连接失败，请检查主机配置。';
const references = text => [...new Set(Array.from(text.matchAll(/#(\d{1,9})\b/g), m => m[1]))];

// Prefer a complete sentence from the cached arrival summary if a short
// answer turns into a report. An edit summary may describe a different change.
function overviewReply(text, pr, issues) {
  const sentence = value => value?.trim().replaceAll('**', '').split(/(?<=[。！？])(?=[^”」’])/u)[0].trim();
  let answer = sentence(text);
  const brief = pr.job.brief;
  const cached = brief?.change === 'received' && sentence(brief.summary);
  if (answer.length > 65 && cached && cached.length < answer.length) answer = cached;
  const numbers = issues.map(ref => '#' + ref.input.number);
  if (!numbers.length || numbers.some(n => answer.includes(n))) return answer;
  const draft = pr.job.draftPr && !answer.includes('草稿') ? '草稿 ' : ' ';
  return answer + (/[。！？]$/.test(answer) ? '' : '。') + '这就是 ' + numbers.join('、') + ' 里提到的' + draft + 'PR。';
}

// Only pure generation enters the durable queue. Commands are interpreted once,
// directly from an authenticated user's turn, never from a model completion.
export function chatRuntime(generate, jobs, model) {
  const active = new Map();
  const waiters = new Map();

  function settle(id, status, text) {
    const result = jobs.finishTurn(id, status, text);
    waiters.get(id)?.(result);
    waiters.delete(id);
    return result;
  }

  async function respond({ id, message }, signal) {
    const numbers = references(message);
    const focus = jobs.focusFor(id);
    const refs = (numbers.length ? numbers.slice(0, 3) : focus?.number ? [focus.number] : [])
      .map(n => jobs.reference(n)).filter(ref => ref && (!focus || ref.input.url === focus.url));
    if (refs.length === 1 && refs[0].context.related) {
      const linked = jobs.reference(refs[0].context.related);
      if (linked?.input.kind === 'pr' || linked?.input.kind === 'merge') refs.push(linked);
    }
    const issues = refs.length === 1 && refs[0].input.kind === 'pr' ? jobs.linkedIssues(refs[0].input) : [];
    const github = refs.length ? [...refs, ...issues].map(ref => ref.context) : undefined;
    const pr = refs.find(ref => ref.input.kind === 'pr');
    const testing = pr && refs.filter(ref => ref.input.kind === 'pr').length === 1 &&
      /测过|测试|跑过|跑了|验证|检查结果|流水线|\bci\b/i.test(message);
    const overview = !testing && refs.length === 1 && pr &&
      /^(?:请|帮我|简单|用一句话|说说|看看|这个|那个|它|那|这|的|PR|#\d+|\s)*(?:改了什么|改了啥|做了什么|做了啥|有什么变化|有什么改动|主要改了什么|改动是什么)[吗呢呀？?。\s]*$/i.test(message);
    const goals = jobs.personal.goals().filter(g => g.state === 'active' &&
      (message.includes(g.title) || refs.some(r => references([g.title, ...g.steps.map(step => step.text)].join(' ')).includes(String(r.input.number)))))
      .slice(0, 4).map(g => ({ title: g.title, next: g.steps.find(s => !s.done)?.text }));
    // The model only paraphrases the author's evidence. The host supplies
    // live check results, even if the language provider is unavailable.
    const checks = testing && jobs.checks(pr.input);
    const data = overview || testing ? {
      message, history: [], github: github.map(({ target, kind, title, original }) => ({ target, kind, title, original }))
    } : { history: jobs.chatHistory(id), github, goals, message };
    let text;
    try {
      text = await generate(chatPrompt(!!github, testing, overview), data, signal);
    } catch (error) {
      if (!testing || signal.aborted) throw error;
      text = '';
    }
    signal.throwIfAborted();
    if (overview) return overviewReply(text, pr, issues);
    if (!testing) return text;
    const evidence = await checks;
    signal.throwIfAborted();
    if (evidence.verified) jobs.linkReview(id, pr);
    const report = text.split(/(?<=[。！？\n])/).filter(s => !/\bci\b|流水线|自动化检查/i.test(s)).join('').trim();
    return [report, evidence.text].filter(Boolean).join('\n');
  }

  function pump() {
    for (const turn of jobs.pending()) {
      if (active.size >= 2) break;
      const { id } = turn;
      if (!jobs.claim(id)) continue;
      const controller = new AbortController();
      active.set(id, controller);
      void respond(turn, controller.signal).then(
        reply => { if (!controller.signal.aborted) settle(id, 'completed', reply); },
        () => { if (!controller.signal.aborted) settle(id, 'failed'); }
      ).finally(() => {
        active.delete(id);
        pump();
      });
    }
  }

  // Resolve the target before yielding, so an unrelated notification or a
  // slower answer cannot change the meaning of the next instruction.
  async function route(id, message) {
    const finish = text => settle(id, 'completed', text);
    const plan = message.trim().match(/^(?:新建)?目标[：:]([\s\S]*)$/);
    if (plan) {
      const [title, ...steps] = plan[1].split(/[;；\n]/).map(s => s.trim()).filter(Boolean);
      try {
        const goal = jobs.personal.create(title, steps);
        return finish('记下了「' + goal.title + '」。' + (steps.length ? '第一步是' + steps[0] + '。' : '') + '在「此刻」可以更新进度。');
      } catch (error) { return finish(messageForError(error)); }
    }
    if (/^(?:我的目标|查看目标)[？?]?$/.test(message.trim())) {
      return finish(jobs.personal.goals().map(g => g.title + ' · ' + (g.state === 'paused' ? '已暂停' :
        g.steps.find(s => !s.done)?.text || '待确认完成')).join('\n') || '还没有目标。可以说「目标：准备发版；审阅 #19；整理说明」。');
    }
    const numbers = references(message);
    const command = message.replace(/[，。！？、\s]/g, '').replace(/^(?:请帮我|帮我|请)/, '')
      .replace(/^(?:Issue|PR)?#\d+/i, '').replace(/(?:Issue|PR)?#\d+$/i, '');
    const schedule = command.match(/^(明早|明天早上?|周[日一二三四五六天](?:早上|上午)?)(?:如果|要是)?(还没回|没回|没回复|还没回复|没回信)?(?:再)?提醒我(?:一下|看看|跟进)?$/);
    const cancel = /^(?:取消提醒|取消跟进|停止跟进|不用再提醒我了)$/.test(command);
    const hold = /^(?:先别|不要|先不要|暂停|别)(?:发布|发出去|合入|合并|提交|发评论)(?:了)?$/.test(command);
    const release = command === '恢复发布';
    if (release && !/^(?:恢复发布(?:PR|Issue)?#\d+|(?:PR|Issue)?#\d+恢复发布)$/i.test(message.replace(/\s/g, ''))) {
      return finish('没有变更权限。请明确说「恢复发布 #19」并替换为对应编号。');
    }
    const previous = jobs.previousFocus(id);
    const recent = !numbers.length && (schedule || cancel || /^(?:那|这|它|刚才|上面|这个|那个|有没有|测过|测试|能合|还有|再看|进展|怎么|为什么|修好|有回|对方|回了)/.test(command))
      ? previous ?? jobs.follows.recent() : undefined;
    const target = numbers.length ? undefined : hold ? previous : recent;
    const ref = numbers.length === 1 ? jobs.reference(numbers[0]) : target?.number ? jobs.reference(target.number) : undefined;
    let focus = ref && (!target || ref.input.url === target.url) ? ref.input : target?.thread ? { ...target, kind: 'mail' } : undefined;
    const query = !numbers.length && command.match(/^(?:再)?(?:看看|查一下|查查)(.{1,30}?)(?:的)?(?:回信|回复|邮件)$/);
    if (query) {
      const candidates = jobs.follows.active().filter(w => w.thread &&
        [w.title, w.party].some(text => text?.toLowerCase().includes(query[1].toLowerCase())));
      if (candidates.length !== 1) return finish('没能唯一确定这封邮件。请在 Gmail 连接器里选择要跟进的往来。');
      focus = candidates[0];
    }
    if (focus) jobs.follows.remember(id, focus);
    if (numbers.length > 1 && /先别发布|暂停发布|恢复发布/.test(command)) {
      return finish('没有变更权限。请一次指定一个编号。');
    }
    if (hold || release) {
      if (!['issue','pr'].includes(focus?.kind) || (release && numbers.length !== 1)) {
        return finish('没有变更权限。请指定一个编号，例如「' + (release ? '恢复发布' : '先别发布') + ' #19」。');
      }
      jobs.personal.restrict(focus, hold);
      return finish('#' + focus.number + (hold ? ' 已暂停后续发布、建 PR 和合入。已发出的请求无法撤回。' :
        ' 已解除暂停。没有发布任何内容，写入仍需重新确认。'));
    }
    if (numbers.length === 1 && /^(?:审一下|审阅|审阅一下|review|检查一下代码)$/i.test(command) &&
        !/[?？]/.test(message) && focus?.kind === 'pr') {
      if (['running','queued'].includes(ref.job.status)) return finish('正在审阅 #' + focus.number + '，有结果我会告诉你。');
      if (ref.job.status === 'draft') return finish('#' + focus.number + ' 的审阅意见已准备好，还没发布。');
      try {
        await jobs.act(ref.job.id, 'dispatch', ref.job.revision);
        return finish('已安排审阅 #' + focus.number + '。意见先留给你看。');
      } catch (error) { return finish('未派发审阅。' + messageForError(error)); }
    }
    if (/^(?:草稿PR只记录|草稿PR不要提醒|关闭草稿PR提醒|恢复草稿PR提醒|开启草稿PR提醒)$/i.test(command)) {
      const quiet = !/^(恢复|开启)/.test(command);
      jobs.follows.setQuiet(quiet);
      return finish(quiet ? '以后草稿 PR 只留在自动化记录里，转为待审阅时再告诉你。' : '已经恢复草稿 PR 提醒。');
    }
    if (schedule || cancel) {
      if (!focus) return finish('请带上要跟进的编号，例如「#19 明早提醒我」。邮件可以在 Gmail 连接器里选择。');
      if (cancel) {
        try { return finish(jobs.follows.cancel(focus) ? '这条提醒已经取消。' : '这件事目前没有待执行的提醒。'); }
        catch (error) { return finish('未能取消。' + messageForError(error)); }
      }
      const conditional = !!schedule[2];
      if (conditional && focus.kind !== 'mail') return finish('请先选择要等回信的邮件。');
      const weekday = schedule[1].startsWith('周') ? '日一二三四五六'.indexOf(schedule[1][1].replace('天','日')) : undefined;
      try {
        const result = await jobs.follows.schedule(focus, { weekday, conditional });
        return finish(result.reply);
      } catch (e) { return finish('提醒没有设置成功。' + messageForError(e)); }
    }
    if (/^(?:明早|明天|今天|后天|周.|下周|每|到时|如果|请|帮我|提醒).{0,18}提醒我|^提醒我/.test(command)) return finish('还没有设置提醒。可以说「#19 明早提醒我」或「周一没回再提醒我」。');
    if (focus?.kind === 'mail' && /回信|回了|回复|邮件|对方|进展/.test(command)) {
      try { return finish(await jobs.follows.mailStatus(focus)); }
      catch (e) { return finish('暂时无法确认邮件往来。' + messageForError(e)); }
    }
    if (jobs.pending().length >= 24) return finish('等待回复的消息较多，请稍后重试。');
    jobs.defer(id);
    pump();
  }

  function accept(input) {
    const { message, id } = input ?? {};
    if (typeof message !== 'string' || !message.trim() || message.length > 16000 ||
        typeof id !== 'string' || !/^[a-zA-Z0-9_-]{12,80}$/.test(id)) {
      throw new Problem('消息编号无效或内容超出 16000 字符', 400);
    }
    const existing = jobs.turn(id);
    if (existing) {
      if (existing.message !== message) throw new Problem('消息编号冲突', 409);
      return existing;
    }
    jobs.beginTurn(id, message, model);
    void route(id, message).catch(() => settle(id, 'failed'));
    return jobs.turn(id);
  }

  async function send(input) {
    const existing = typeof input?.id === 'string' && jobs.turn(input.id);
    const turn = accept(input);
    if (existing || !['running','queued'].includes(turn.status)) return turn;
    return new Promise(resolve => waiters.set(turn.id, resolve));
  }

  function cancel(id) {
    if (typeof id !== 'string') throw new Problem('无效的消息编号', 400);
    const controller = active.get(id);
    if (controller?.signal.aborted || (!controller && jobs.turn(id)?.status !== 'queued')) throw new Problem('该消息已不在生成中', 409);
    controller?.abort();
    settle(id, 'cancelled');
    jobs.personal.record('chat', '对话', 'cancelled');
  }

  pump();
  return { send, accept, cancel };
}
