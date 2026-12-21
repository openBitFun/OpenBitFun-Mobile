# Bifang Plugin Automation Host

> 逻辑总览见 [`PLUGIN_INTEGRATION.md`](../mobile/docs/ai-messenger/PLUGIN_INTEGRATION.md)。本主机是后台自动化的可选后端，当前手机聊天默认把需要浏览器、仓库或本机登录态的即时任务交给已连接 OpenBitFun 电脑。

This directory contains a persistent automation host and an NSH mobile connection and review page. Plugins own GitHub, Gmail, and other accounts. A SQLite queue tracks deduplication, checkpoints, and job state.

## Mobile-first interim path

The mobile product does not require this host while the managed cloud service is being built. For now, when a GitHub or Gmail request needs a browser, repository, or account on a computer, Bifang can inspect an online connected OpenBitFun computer and propose sending the work to an existing remote session. The user approves each remote write or execute action in the conversation. This host remains an optional backend prototype for the later cloud/plugin service.

## Dynamic authorization

Connect to a host from **Me → Plugins & Automation**. If login or a permission scope is missing, the job stays queued and the host reports the required action. After approval, resume that job. Read and write scopes are requested separately. Cancelling authorization keeps the job.

| Request | Authorization |
| --- | --- |
| Read GitHub PRs and issues | GitHub App installation on an approved repository with issue and pull request read access |
| Publish a review | Ask for write access when a comment is confirmed, then write only on that PR or issue |
| Gmail inbox follow-up | Google Authorization Code + PKCE. Default scope is `gmail.metadata`, limited to inbox headers |
| Gmail search | Only when a search is configured, request `gmail.readonly`. Gmail API requires this broader scope for query searches, while the plugin still reads headers only |
| Comment as `bitfun-ai` | Separate OAuth login. Verify the username and require confirmation before posting |

OAuth credentials are encrypted with AES-GCM in the host data directory. The key is derived from the host Bearer token. The mobile app keeps the host address and token in memory only. Provider tokens do not enter the job database, logs, or model prompts.

## First deployment

1. Create a GitHub App with Issues and Pull requests read access and webhook URL `https://<host>/webhooks/github`. Subscribe to `pull_request` and `issues`, configure a private webhook secret, and limit the initial installation to `openBitFun/OpenBitFun-Mobile`.
2. Set its authorization callback URL to `https://<host>/oauth/github`.
3. Create a Google Web OAuth client with callback `https://<host>/oauth/gmail`, and enable the Gmail API.
4. Copy `src/apps/automation/.env.example` to `.env` at the repository root and configure the enabled providers. The model endpoint receives GitHub titles, descriptions and PR patches. Use a provider approved for that code. Do not commit `.env` or key files. Set `AUTOMATION_ADMIN_TOKEN` to at least 32 random characters.
5. Start the process behind an HTTPS reverse proxy.

```sh
node --env-file=.env src/apps/automation/server.mjs
```

The service listens on loopback by default. Before setting `AUTOMATION_HOST=0.0.0.0` so a phone can reach it, put it behind TLS, network access controls, and a reverse proxy. Apply request size limits to the webhook path and keep its secret separate from the admin token.

## Daily digest

The host checks for a daily digest after `AUTOMATION_DAILY_DIGEST_HOUR` in `AUTOMATION_TIMEZONE`, using the previous `AUTOMATION_DIGEST_WINDOW_HOURS` hours of Gmail arrivals and GitHub pull requests merged into the configured repository. The digest is persisted in SQLite and returned by `GET /api/jobs` and `GET /api/digest`. The mobile plugin page refreshes it while open.

Set `AUTOMATION_NOTIFY_URL` to an HTTPS push bridge when the phone should receive a notification while the app is closed. The host sends a JSON `daily_digest` event with the digest body and counts. The bearer value is optional and is sent only to that configured endpoint.

The runtime uses Node.js 22.15+ built-in SQLite.

## Review policy

`GITHUB_AUTO_REVIEW=false` by default. PRs and issues produce drafts that the user verifies against the source before publishing. The example sets `GITHUB_AUTHOR=bitfun-ai`. This requires that account's authorization at publish time and never falls back to the bot. Leave it empty on a fresh host for bot drafts. Connecting bitfun-ai affects future drafts only.

GitHub App permissions are bounded by the installation and by the user's own access. To publish, the app owner must enable write on Pull requests or Issues as applicable and the installation owner must accept the change. OAuth login alone cannot raise that ceiling. The host narrows installation tokens per action. See [GitHub installation tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app).

When `GITHUB_AUTO_REVIEW=true`, only complete diffs on same-repository PRs by trusted collaborators that pass the conservative output filter may receive an automatic COMMENT. The feature never automatically approves or requests changes. It does not claim tests ran unless a separate check provides evidence.

Unknown and partial diffs are marked for review. Model output is size limited. After a publishing timeout the job becomes **Check the source** and will not retry automatically, which avoids duplicate comments.

## Gmail

Initially the host checks up to 50 inbox messages and keeps arrivals from the last 15 minutes. It checks [Gmail history](https://developers.google.com/workspace/gmail/api/guides/sync) every minute thereafter. An expired history cursor restarts the bounded inbox scan and may miss older arrivals. The plugin does not read body, attachments, or Gmail snippets, send email content to a model, or change message state. When `GMAIL_QUERY` is set, OAuth requests Gmail read-only scope because the Gmail API does not allow search parameters with `gmail.metadata`. The plugin still reads only headers. If the user declines the higher scope, keep the job and show the required permission.

## API

- `POST /api/connect/:provider` starts `gmail`, `search`, `bitfun`, or `github` OAuth / App installation.
- `GET /api/jobs?offset=0` returns plugin status and revision-tagged jobs.
- `POST /webhooks/github` verifies `X-Hub-Signature-256` and receives GitHub events.
- `GET /api/digest` returns the latest persisted daily digest.
- `POST /api/jobs/:id/publish|retry|dismiss` accepts a body containing `{ revision }`.
- OAuth callbacks use `/oauth/gmail` and `/oauth/github`. State and PKCE verifier expire after ten minutes and are held in process memory.

`/api/*` requires `Authorization: Bearer <AUTOMATION_ADMIN_TOKEN>`. SQLite data lives in `~/.openbitfun/automation/`. Override the directory with `AUTOMATION_DIR`.
