import { digest, Problem, request, required } from '../common.mjs';

const api = 'https://gmail.googleapis.com/gmail/v1/users/me';

export function gmail(env, accounts, send = request) {
  const query = env.GMAIL_QUERY?.trim();
  const account = () => accounts.get('gmail');
  let cache;
  async function get(path, body) {
    const user = account();
    if (!user) throw new Problem('请登录 Gmail，允许读取收件箱邮件头', 401);
    if (query && !user.search) throw new Problem('使用搜索条件需要 Gmail 只读权限，该权限允许读取完整邮件。插件只取邮件头。', 403);
    if (cache?.user !== user || Date.now() >= cache.expires) {
      const result = await send('https://oauth2.googleapis.com/token', {
        method: 'POST', body: new URLSearchParams({
          client_id: required(env, 'GOOGLE_CLIENT_ID'), client_secret: required(env, 'GOOGLE_CLIENT_SECRET'),
          refresh_token: user.refresh, grant_type: 'refresh_token'
        })
      });
      if (!result.access_token) throw new Problem('请重新登录 Gmail', 401);
      cache = { token: result.access_token, user, expires: Date.now() + (result.expires_in - 60) * 1000 };
    }
    try {
      if (account()?.email !== user.email) throw new Problem('邮箱已变更，请重新同步', 409);
      return await send(api + path, { headers: { Authorization: 'Bearer ' + cache.token, 'Content-Type': 'application/json' },
        ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) });
    } catch (error) {
      cache = undefined;
      throw error;
    }
  }

  async function poll(previous, enqueue) {
    const now = Math.floor(Date.now() / 1000);
    const since = previous?.since ?? now - 900;
    const email = account()?.email;
    const ids = new Set(previous?.ids);
    const recent = [];
    let pageToken = previous?.pageToken;
    // The metadata scope supports labels but not q. Limit the initial inbox
    // snapshot to 50 and use Gmail history for subsequent arrivals.
    const history = !query && previous?.history;
    const baseline = !query && !history ? (await get('/profile')).historyId : undefined;
    const params = new URLSearchParams({ labelId: 'INBOX', maxResults: '50' });
    let page;
    if (pageToken) params.set('pageToken', pageToken);
    if (history) {
      params.set('startHistoryId', history);
      params.set('historyTypes', 'messageAdded');
      try {
        page = await get('/history?' + params);
      } catch (error) {
        if (error.providerStatus === 404) return { since, reset: true };
        throw error;
      }
      for (const record of page.history ?? []) {
        for (const entry of record.messagesAdded ?? []) recent.push(entry.message);
      }
    } else {
      params.delete('labelId');
      params.set('labelIds', 'INBOX');
      if (query) params.set('q', '(' + query + ') after:' + since);
      page = await get('/messages?' + params);
      recent.push(...(page.messages ?? []));
    }
    for (const message of recent) {
      if (ids.has(message.id)) continue;
      ids.add(message.id);
      const fields = 'format=metadata&metadataHeaders=Subject&metadataHeaders=From&fields=threadId,internalDate,labelIds,payload(headers)';
      let meta;
      try {
        meta = await get('/messages/' + encodeURIComponent(message.id) + '?' + fields);
      } catch (error) {
        if (error.providerStatus === 404) continue;
        throw error;
      }
      if (account()?.email !== email) throw new Problem('邮箱已变更，请重新同步', 409);
      if (!meta.labelIds?.includes('INBOX')) continue;
      const timestamp = Number(meta.internalDate);
      if (!history && timestamp < since * 1000) continue;
      const headers = Object.fromEntries((meta.payload?.headers ?? []).map(h => [h.name.toLowerCase(), h.value]));
      enqueue({
        key: [email, message.id], thread: meta.threadId, owner: email, kind: 'mail', title: headers.subject || '（无主题）',
        target: headers.from || '未知发件人', received: new Date(timestamp).toISOString(),
        url: 'https://mail.google.com/mail/u/?authuser=' + encodeURIComponent(email) + '#all/' + encodeURIComponent(meta.threadId)
      });
    }
    const more = (query || history) && page.nextPageToken;
    return {
      since: more ? since : (previous?.started ?? now) - 60, started: more ? previous?.started ?? now : undefined,
      pageToken: more || undefined, ids: [...ids].slice(-500),
      history: more ? history : baseline || page.historyId
    };
  }

  const fields = 'format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Message-ID';
  const header = (m, name) => m.payload?.headers?.find(h => h.name.toLowerCase() === name)?.value?.replace(/[\r\n]+/g, ' ').trim() || '';
  const link = thread => 'https://mail.google.com/mail/u/?authuser=' + encodeURIComponent(account().email) + '#all/' + encodeURIComponent(thread);

  async function sent() {
    const owner = account()?.email;
    const list = await get('/messages?labelIds=SENT&maxResults=10');
    const seen = new Set();
    const results = [];
    for (const { id } of (list.messages ?? []).slice(0, 10)) {
      const m = await get('/messages/' + encodeURIComponent(id) + '?' + fields + '&fields=threadId,internalDate,labelIds,payload(headers)');
      if (!m.labelIds?.includes('SENT') || !m.threadId || seen.has(m.threadId)) continue;
      seen.add(m.threadId);
      results.push({ owner, thread: m.threadId, title: header(m, 'subject') || '（无主题）', to: header(m, 'to'), at: Number(m.internalDate) });
    }
    if (owner !== account()?.email) throw new Problem('邮箱已变更，请重新同步',409);
    return results;
  }

  async function thread(id, owner, { includeIncoming = false } = {}) {
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id) || !owner || account()?.email !== owner) throw new Problem('请核对 Gmail 账号与会话', 403);
    const data = await get('/threads/' + id + '?' + fields + '&fields=id,messages(id,internalDate,labelIds,payload(headers))');
    if (account()?.email !== owner || data.id !== id || !data.messages?.length ||
        data.messages.some(m => !m.id || !Array.isArray(m.labelIds) || !Number.isFinite(Number(m.internalDate)))) {
      throw new Problem('无法核对完整邮件往来', 409);
    }
    const messages = data.messages.filter(m => !m.labelIds.includes('DRAFT'))
      .sort((a,b) => Number(a.internalDate) - Number(b.internalDate));
    const last = messages.at(-1);
    if (!last) throw new Problem('这条往来里还没有已发送或收到的邮件', 409);
    const outgoing = last.labelIds.includes('SENT');
    const to = header(last, 'to');
    const address = to.match(/^(?:[^<>,;]*<)?([^\s<>,;@]+@[^\s<>,;@]+)>?$/)?.[1];
    const messageId = header(last, 'message-id');
    const subject = header(last, 'subject');
    const canDraft = outgoing && address && address.toLowerCase() !== owner.toLowerCase() &&
      /^<[^<>\s]+>$/.test(messageId) && subject.length > 0 && subject.length <= 180;
    const sent = messages.findLast(m => m.labelIds.includes('SENT'));
    const incoming = includeIncoming ? messages.filter(m => !m.labelIds.some(label => ['SENT', 'TRASH', 'SPAM'].includes(label))) : [];
    return { owner, thread: id, url: link(id), title: subject || '（无主题）', at: Number(last.internalDate),
      outgoing, party: outgoing ? to : header(last, 'from'), sentBefore: !!sent,
      sentTitle: includeIncoming && sent ? header(sent, 'subject') || '（无主题）' : undefined,
      incoming: includeIncoming ? incoming.map(m => ({ id: m.id, at: Number(m.internalDate), from: header(m, 'from').slice(0, 120) })) : undefined,
      version: digest([owner, id, messages.map(m => m.id), outgoing, to, messageId, subject]),
      reply: canDraft ? { to: address, messageId, subject } : undefined };
  }

  async function prepareDraft(facts, body) {
    if (!account()?.compose) throw new Problem('请先授权 Gmail 草稿权限', 403);
    const latest = await thread(facts.thread, facts.owner);
    if (!latest.reply || latest.version !== facts.version) throw new Problem('邮件已有变化，请重新核对后再保存', 409);
    const { to, subject, messageId } = latest.reply;
    const raw = Buffer.from([
      'To: ' + to, 'Subject: =?UTF-8?B?' + Buffer.from(subject).toString('base64') + '?=',
      'In-Reply-To: ' + messageId, 'References: ' + messageId, 'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '',
      Buffer.from(body).toString('base64').match(/.{1,76}/g).join('\r\n')
    ].join('\r\n')).toString('base64url');
    return async () => {
      if (!account()?.compose || account().email !== facts.owner) throw new Problem('请核对 Gmail 授权', 403);
      const result = await get('/drafts', { message: { raw, threadId: facts.thread } });
      if (!result.id || result.message?.threadId !== facts.thread) throw new Problem('请在 Gmail 核对草稿', 409);
      return result.id;
    };
  }

  return {
    poll, thread, sent, prepareDraft,
    get cursor() { return digest(['gmail', account()?.email, query]); },
    prepare: async input => ({ body: '收到于 ' + input.received + ' · 仅同步邮件头' }),
    describe: () => ({
      name: 'Gmail', tracking: true, compose: !!account()?.compose, scope: account()?.email || '未登录',
      detail: query ? '收件箱搜索 · ' + query : '收件箱 · 仅发件人、主题和时间',
      connect: !account() ? 'gmail' : query && !account().search ? 'search' : undefined
    })
  };
}
