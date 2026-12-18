import { digest, Problem, request, required } from '../common.mjs';

const api = 'https://gmail.googleapis.com/gmail/v1/users/me';

export function gmail(env, accounts, send = request) {
  const query = env.GMAIL_QUERY?.trim();
  const account = () => accounts.get('gmail');
  let cache;
  async function get(path) {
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
      return await send(api + path, { headers: { Authorization: 'Bearer ' + cache.token } });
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
        key: [email, message.id], kind: 'mail', title: headers.subject || '（无主题）',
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

  return {
    poll,
    get cursor() { return digest(['gmail', account()?.email, query]); },
    prepare: async input => ({ body: '收到于 ' + input.received + ' · 仅同步邮件头' }),
    describe: () => ({
      name: 'Gmail', scope: account()?.email || '未登录',
      detail: query ? '收件箱搜索 · ' + query : '收件箱 · 仅发件人、主题和时间',
      connect: !account() ? 'gmail' : query && !account().search ? 'search' : undefined
    })
  };
}
