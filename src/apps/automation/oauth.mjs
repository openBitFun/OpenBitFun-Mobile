import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { Problem, request, required } from './common.mjs';

const nonce = () => randomBytes(32).toString('base64url');
const gmailScope = 'https://www.googleapis.com/auth/gmail.';

// Single-owner host. Keep provider credentials out of the job database and phone.
export function accounts(env, file, send = request) {
  const pending = new Map();
  const key = createHash('sha256').update(required(env, 'AUTOMATION_ADMIN_TOKEN')).digest();
  let saved = {};
  if (existsSync(file)) {
    const bytes = readFileSync(file);
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    saved = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]));
  }
  function store(provider, value) {
    const next = { ...saved, [provider]: value };
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const data = Buffer.concat([cipher.update(JSON.stringify(next)), cipher.final()]);
    writeFileSync(file + '.tmp', Buffer.concat([iv, cipher.getAuthTag(), data]), { mode: 0o600 });
    renameSync(file + '.tmp', file);
    saved = next;
  }

  function start(provider) {
    const google = ['gmail', 'search', 'compose'].includes(provider);
    if (!google && provider !== 'bitfun') throw new Problem('未知授权类型', 400);
    const prefix = google ? 'GOOGLE' : 'GITHUB';
    const client_id = required(env, prefix + '_CLIENT_ID');
    const client_secret = required(env, prefix + '_CLIENT_SECRET');
    const base = new URL(required(env, 'AUTOMATION_ORIGIN'));
    if (base.protocol !== 'https:' && base.hostname !== '127.0.0.1') throw new Problem('授权回调需要 HTTPS');
    const redirect_uri = base.origin + '/oauth/' + (google ? 'gmail' : 'github');
    const verifier = nonce();
    const state = nonce();
    const params = new URLSearchParams({
      client_id, redirect_uri, state, response_type: 'code', code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url')
    });
    const compose = provider === 'compose';
    const scope = gmailScope + (provider === 'search' || (compose && saved.gmail?.search) ? 'readonly' : 'metadata');
    if (compose && !saved.gmail) throw new Problem('请先连接 Gmail', 403);
    if (google) {
      params.set('scope', compose ? scope + ' ' + gmailScope + 'compose' : scope);
      params.set('access_type', 'offline');
      params.set('prompt', 'consent');
      if (saved.gmail) params.set('login_hint', saved.gmail.email);
    } else {
      params.set('login', 'bitfun-ai');
    }
    pending.set(google, { state, verifier, client_id, client_secret, redirect_uri, scope, compose, expires: Date.now() + 600000 });
    return (google ? 'https://accounts.google.com/o/oauth2/v2/auth?' : 'https://github.com/login/oauth/authorize?') + params;
  }

  async function finish(url) {
    const google = url.pathname === '/oauth/gmail';
    const flow = pending.get(google);
    if (!flow || flow.state !== url.searchParams.get('state') || flow.expires < Date.now()) {
      throw new Problem('授权请求无效或已过期，请返回应用重试', 400);
    }
    pending.delete(google);
    const code = url.searchParams.get('code');
    if (!code) throw new Problem('已取消授权，原任务仍保留', 400);
    const { client_id, client_secret, redirect_uri, verifier } = flow;
    const result = await send(google ? 'https://oauth2.googleapis.com/token' : 'https://github.com/login/oauth/access_token', {
      method: 'POST', headers: { Accept: 'application/json' },
      body: new URLSearchParams({ client_id, client_secret, redirect_uri, code, code_verifier: verifier, grant_type: 'authorization_code' })
    });
    if (!result.access_token) throw new Problem('登录未完成，请重试', 401);
    const headers = { Authorization: 'Bearer ' + result.access_token };
    if (google) {
      const scopes = result.scope?.split(' ') ?? [];
      const search = scopes.includes(gmailScope + 'readonly');
      if ((!result.refresh_token && !saved.gmail) || (!search && !scopes.includes(flow.scope))) throw new Problem('未授予所需的 Gmail 权限', 403);
      if (flow.compose && (!result.refresh_token || !scopes.includes(gmailScope + 'compose'))) {
        throw new Problem('未获得 Gmail 草稿权限，请重新授权', 403);
      }
      const profile = await send('https://gmail.googleapis.com/gmail/v1/users/me/profile', { headers });
      if (!profile.emailAddress || (saved.gmail && profile.emailAddress !== saved.gmail.email)) {
        throw new Problem('请使用原 Gmail 账号继续', 403);
      }
      store('gmail', { email: profile.emailAddress, refresh: result.refresh_token ?? saved.gmail?.refresh, search, compose: flow.compose });
    } else {
      const user = await send('https://api.github.com/user', { headers });
      if (user.login !== 'bitfun-ai') throw new Problem('请使用 bitfun-ai 登录，草稿已保留', 403);
      store('bitfun', { token: result.access_token });
    }
    return google ? 'gmail' : 'bitfun';
  }
  return { start, finish, get: name => saved[name] };
}
