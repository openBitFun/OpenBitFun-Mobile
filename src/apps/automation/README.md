# Bifang Plugin Automation Host

> 逻辑总览见 [`PLUGIN_INTEGRATION.md`](../mobile/docs/ai-messenger/PLUGIN_INTEGRATION.md)。本主机是后台自动化的可选后端，当前手机聊天默认把需要浏览器、仓库或本机登录态的即时任务交给已连接 OpenBitFun 电脑。

This directory contains a persistent automation host and an NSH mobile connection and review page. Plugins own GitHub, Gmail, and other accounts. A SQLite queue tracks deduplication, checkpoints, and job state.

## Run the OpenBitFun SDK service

The CLI uses the same Rust SDK revision as the mobile app. Node owns OAuth, scheduling, the SQLite queue and the mobile API. A short-lived Rust agent drafts each PR review or Issue analysis using an OpenAI-compatible streaming model. It gets only the review input and model configuration. It has an empty workspace, no tools and one model request per attempt. A tool request or incomplete response fails the job. The host can fetch a scoped source file via the GitHub API. It never runs repository code. Draft PR creation and protected merges require separate opt-ins and explicit mobile confirmation.

Build and test from this directory with Rust and Node 22.15+ or Node 24.

```sh
cargo build --locked --release --manifest-path cli/Cargo.toml
node cli/smoke.mjs
node --test *.test.mjs
node --env-file=.env cli.mjs serve
```

The smoke test uses the actual SDK and a loopback model fixture. Copy .env.example to a private .env in this directory before starting. Supply a strong random AUTOMATION_ADMIN_TOKEN and keep it stable since it also protects the account store. Point BIFANG_REVIEW_BIN at an alternate build if needed. Starting server.mjs directly without that variable retains the legacy HTTP reviewer.

In a second shell use the same environment file.

```sh
node --env-file=.env cli.mjs status
node --env-file=.env cli.mjs jobs
node --env-file=.env cli.mjs digest
printf '%s\n' '{"title":"Empty input fails","body":"Reproduces with an empty file"}' | node --env-file=.env cli.mjs review issue
```

The review command sends the JSON to the configured model and prints a draft. It never posts to GitHub. The service status differentiates configuration from a successful poll. Model configuration is presence-only and does not trigger a paid request.

### Private systemd installation

Stage the following files in a fresh directory on the Linux host. Use a verified official Node 24 Linux binary named `node` and the release binary named `bifang-review` for the target CPU. Include `cli.mjs`, `common.mjs`, `oauth.mjs`, `queue.mjs`, `briefing.mjs`, `tracking.mjs`, `followups.mjs`, `conversation.mjs`, `prompts.mjs`, `personal.mjs`, `repair.mjs`, `server.mjs`, `plugins/` and `deploy/`. Run `sudo sh deploy/install.sh` once. It refuses to overwrite an existing installation, generates a root-only environment file and enables the service. The dedicated runtime in /opt/bifang leaves the system Node installation intact.

- The service uses a dynamic non-root user, private temporary storage, /var/lib/bifang for state and 127.0.0.1:8787 for HTTP. Keep the port private. A phone needs an authenticated private tunnel or an HTTPS gateway to reach it. OAuth callbacks and inbound webhooks also need a reachable origin.
- Use `sudo bifang status`, `sudo bifang jobs` and `sudo bifang digest` on the server. The installed wrapper reads /etc/bifang/automation.env for these three commands. For manual `bifang review pr` or `bifang review issue`, provide REVIEW_URL, REVIEW_MODEL and REVIEW_API_KEY in the invoking user's environment. Only systemd should start the persistent instance.
- Edit /etc/bifang/automation.env without replacing the generated token. Restart with `sudo systemctl restart bifang`. For GitHub polling configure GITHUB_REPOSITORY and GITHUB_APP_ID. Install the GitHub App on that repository with Issues and Pull requests read access. Store the PEM as /etc/bifang/github.pem with root-only permissions. Add a systemd drop-in with `[Service]` and `LoadCredential=github.pem:/etc/bifang/github.pem`, set GITHUB_PRIVATE_KEY_FILE=/run/credentials/bifang.service/github.pem in the environment file, then reload systemd and restart. A webhook secret is optional for polling. Leave GITHUB_AUTO_REVIEW=false.
- Without a review model, new PRs and Issues become follow-up items. To enable drafts for future jobs configure the three REVIEW variables. Choose an endpoint approved for the repository contents. It receives titles, bodies and PR patches. Gmail data is excluded.
- GITHUB_NOTIFY_URL optionally delivers new PR, Issue and merge events to an HTTPS bridge independently of drafts and daily digests. GITHUB_NOTIFY_BEARER is optional. The bridge receives event, id, title, target and url. Deduplicate by the Idempotency-Key header, which matches id. The SQLite queue retries failed deliveries with exponential backoff up to one hour between attempts, including after restarts. An unset URL disables delivery and does not enqueue new alerts. Keep each host and its pending queue scoped to one owner and one bridge.
- To stop and disable without deleting credentials or jobs use `sudo systemctl disable --now bifang`.

### Optional independent systemd writer and model

For a single repository use the GitHub App above or a named account with a repository-scoped token. The named writer requires Linux systemd credentials, a loopback listener and manual dispatch. Keep the token out of the service environment. Encrypt it on the target host via standard input using `systemd-creds encrypt --with-key=host --name=github.token - /etc/bifang/github.token.cred` under umask 077. Restrict the output to root. A host key does not protect a compromised server or a copy of the entire disk. The application restricts requests to the configured repository and the account identity check. A broader token retains its original GitHub scopes.

- For local inference, install a verified llama.cpp CPU release including its libraries under /opt/bifang/model and a compatible Qwen2.5-Coder GGUF as weights.gguf. Install `deploy/bifang-model.service` under /etc/systemd/system and generate a random 32-byte hex key in /etc/bifang/review.key with mode 0600. This optional service listens on 127.0.0.1:18375 with a separate dynamic user and a 3 GB limit.
- Install `deploy/bifang-writer.conf` as /etc/systemd/system/bifang.service.d/writer.conf for the combined deployment. Set GITHUB_SERVICE_WRITE_AS to the exact GitHub login, GITHUB_REPOSITORY to owner/repo, GITHUB_DISPATCH to manual, REVIEW_SYSTEMD_CREDENTIAL to true, REVIEW_MODEL to qwen2.5-coder and REVIEW_URL to http://127.0.0.1:18375/v1/chat/completions. Leave both CLI settings off. Select the repair and merge options below. Keep the original host access key.
- Run `systemctl daemon-reload`, `systemctl enable --now bifang-model`, `systemctl restart bifang`, then `bifang status`. Check both the model health endpoint and an actual review. Restart the service after credential rotation. Revoke the original credential on GitHub to invalidate all copies.
- For a USB-connected Android device or emulator, forward the private API using `ssh -NT -o ExitOnForwardFailure=yes -L 127.0.0.1:18378:127.0.0.1:8787 <host>` and `adb reverse tcp:18378 tcp:18378`. Connect to http://127.0.0.1:18378 in the app with the host access key. This tunnel is only for the phone session. The server continues polling independently.

### Official DeepSeek API with the systemd writer

Keep the repository, manual dispatch and GitHub writer settings above. The SDK sends task content, including selected source code or PR patches, to DeepSeek. Usage is billed to the API account.

1. Pipe only the OpenBitFun DeepSeek API key over SSH to `systemd-creds encrypt --with-key=host --name=review.key - /etc/bifang/deepseek.cred` on the server with umask 077. Keep the encrypted file root-only. This is a one-time copy. When rotating the local key, replace the encrypted credential and restart `bifang`.
2. Install `deploy/bifang-deepseek.conf` as `/etc/systemd/system/bifang.service.d/writer.conf`, replacing the local inference drop-in. Set `REVIEW_SYSTEMD_CREDENTIAL=true`, `REVIEW_MODEL=deepseek-flash` and `REVIEW_URL=https://api.deepseek.com/v1/chat/completions` in `/etc/bifang/automation.env`. Leave `REVIEW_API_KEY` unset.
3. Run `systemctl daemon-reload`, `systemctl restart bifang` and `bifang status`. Verify an SDK review without publishing it. If switching from a dedicated local model, run `systemctl disable --now bifang-model` after verification.

## Persistent primary chat

Connect from **连接远端毕方** or **我的 → 连接器 → 自动化主机**. When the authenticated jobs snapshot advertises a persistent SDK model, the primary conversation uses the host. Other topics and person-to-person chats keep their existing routing. The phone never imports the provider key or bulk uploads its chat archive.

This deployment is **single-owner**. All devices with the host bearer key share one conversation and the same write authority. Messages and replies are stored as plaintext in the private host SQLite database. Protect the state directory and its backups. Disconnecting or clearing the phone cache leaves server history intact. The phone holds its host key in memory until disconnect, sign-out or process exit.

- Authenticated `GET /api/chat` returns 20 timeline entries, including GitHub jobs and daily digests. Follow the returned `next` cursor using `at` and `before` (the cursor key).
- `POST /api/chat` accepts a client-generated id and a text message. A repeated id with identical text returns the stored turn. Accepted requests continue if the phone disconnects. `POST /api/chat/cancel` explicitly stops the active id. Use `background: true` to acknowledge a turn immediately with HTTP 202. Two SDK replies can run concurrently. Up to 24 queued replies survive a restart. In-flight replies are marked interrupted. Control commands run once at acceptance and are never replayed. Pass up to 32 comma-separated turn IDs in `GET /api/chat?pending=...` to reconcile pending turns outside the current page.
- `GET /api/jobs` includes the personal workspace. `POST /api/goals` takes a title and up to 20 steps. `POST /api/goals/{id}` requires the current version and an action of toggle (zero-based index), pause, resume or complete. `GET /api/activity?before=...` pages back from an exclusive sequence number. The log contains titles and state transitions. Protect it as personal data.
- `POST /api/jobs/{id}/cancel` stops one dispatched review or repair by revision. A cancelled job can be retried. Cancellation discards late results and never undoes an external write.
- A hold in chat applies to the selected GitHub URL across revisions and restarts. Releasing it invalidates prior confirmations. The host rechecks the rule after asynchronous preflight. An external operation that already began cannot be recalled.
- The SDK sees up to eight recent successful turns within a character budget. Explicit references such as #19 may include up to three matching GitHub summaries from the current job page. The text model has no write tools. Card actions still use the separate revision-checked job routes.

## GitHub event summaries

On a manual SDK host set `GITHUB_EVENT_SUMMARIES=true` to summarize incoming PR and Issue descriptions before asking for a decision. This sends the title (up to 256 characters), description (up to 800 characters), event type, number, previous matching description and title, and the number, title and draft flag of an explicitly linked open PR in the same repository, if present, to the configured model. Calls may incur provider charges. No diffs, repository files, chat history or write credentials are included. The first start also covers up to 30 recent outstanding jobs. Summaries are cached per event in `github_briefs`. Restarting the host does not repeat completed calls.

Incoming messages prioritize the change, show an attributed excerpt on failure, and keep approval controls separate. Verified PR references get a link in place of a duplicate repair prompt. If the PR head changes without a description update, the message reports the new commit without guessing what its code does. Duplicate observations of a revision reuse the same job. Pending summaries cannot be dispatched. A newer revision retires older pending approval requests. The host checks the job revision again on dispatch. The separate review, repair, publish and merge rules below still apply.

## GitHub mobile dispatch

1. Set `GITHUB_REPOSITORY=owner/repo` and configure an installation as above. For local development, `GITHUB_CLI_READ_ONLY=true` uses an already authenticated gh CLI on the host instead. This read-only mode never publishes. For local writes use the named account mode below. Never copy personal gh credentials to the service. Polls run every minute, overlap by five minutes and deduplicate by content revision. `GITHUB_LOOKBACK_MINUTES` controls the first scan, from 1 to 1440 minutes.
2. Connect under **我的 → 连接器 → 自动化主机**. Enable **GitHub 任务通知** to show repository names and titles on the phone. The foreground app polls the current task page and emits local alerts on the first page, including while the primary conversation is open. For offline delivery configure an external push bridge. In addition to incoming events, dispatched tasks send `github_review_complete`, `github_repair_complete` or the corresponding failed, stale or needs_permission event. Each result has a distinct id and a job field pointing to the original event. Draft content stays out of the notification.
3. The default `GITHUB_DISPATCH=manual` waits for **批准审阅**, a direct review instruction such as `审一下 #19`, **批准修复** in chat, or the corresponding action in task details, including for draft PRs. Dispatch queues work in SQLite. The phone can disconnect after acceptance. For a PR the agent receives the description and up to 100 changed files within a 60,000 character patch budget. Check the returned comments before publishing. Publishing a review uses COMMENT against the reviewed commit.
4. For an Issue, set `GITHUB_REPAIR_FILE` to one repository-relative source path on main, optionally restrict `GITHUB_REPAIR_LINE` to a positive line number, and grant Contents read. The model receives Issue data and numbered source lines. It can propose one changed line in a UTF-8 LF file up to 16 KB. A second model turn compares the old and new lines. No tests are executed by the default adapter. Treat patches as untrusted and inspect them before approval, especially when CI can access credentials. Set `GITHUB_REPAIR_PR=true` only with Contents and Pull requests write. Confirming creates a wgq/ branch and a draft targeting main. Grant Checks read to inspect runs. After an uncertain write inspect GitHub manually.
5. `GITHUB_ALLOW_MERGE=true` enables a separate confirmation for fully reviewed same-repository PRs targeting main. The GitHub App needs Contents and Pull requests write and Checks read. Keep the app out of branch-rule bypass lists. Only a clean non-draft PR on a protected branch with a current independent collaborator approval and all checks successful can proceed. Incomplete review history, change requests, skipped checks or a changed revision block the action. The merge request binds the head SHA. No automatic approval or merge is performed.

### Local GitHub CLI writer

Set `GITHUB_CLI_WRITE_AS` to the exact GitHub login already authenticated by gh, `GITHUB_REPOSITORY` to the exact owner/repository, `GITHUB_DISPATCH=manual` and `AUTOMATION_HOST=127.0.0.1`. Leave `GITHUB_AUTHOR` empty and `GITHUB_CLI_READ_ONLY=false`. The host obtains the named credential from gh in memory, checks the GitHub identity and repository push permission on each poll and before writing, and sends only the account name and capabilities to the phone. Treat the host access key as a write credential. Protect it and rotate it before upgrading a demo. The local account takes precedence over bot settings. No GitHub credentials should be installed on the device.

Use **重新审阅** on an existing read-only result to generate a fresh review with the new account. Publishing requires confirmation. Draft creation and merges still require the separate flags and checks above. A draft PR can receive comments but cannot be merged. Account changes, missing access or an archived repository stop writes.

## Mobile-first interim path

The mobile product does not require this host while the managed cloud service is being built. For now, when a GitHub or Gmail request needs a browser, repository, or account on a computer, Bifang can inspect an online connected OpenBitFun computer and propose sending the work to an existing remote session. The user approves each remote write or execute action in the conversation. This host remains an optional backend prototype for the later cloud/plugin service.

## Dynamic authorization

Connect to a host from **我的 → 连接器**. If login or a permission scope is missing, the job stays queued and the host reports the required action. After approval, resume that job. Read and write scopes are requested separately. Cancelling authorization keeps the job.

| Request | Authorization |
| --- | --- |
| Read GitHub PRs and issues | GitHub App installation on an approved repository with issue and pull request read access |
| Publish a review | Ask for write access when a comment is confirmed, then write only on that PR or issue |
| Gmail inbox follow-up | Google Authorization Code + PKCE. Default scope is `gmail.metadata`, limited to headers and thread metadata |
| Gmail search | Only when a search is configured, request `gmail.readonly`. Gmail API requires this broader scope for query searches, while the plugin still reads headers only |
| Comment as `bitfun-ai` | Separate OAuth login. Verify the username and require confirmation before posting |

OAuth credentials are encrypted with AES-GCM in the host data directory. The key is derived from the host Bearer token. The mobile app keeps the host address and token in memory only. Provider tokens do not enter the job database, logs, or model prompts.

## Optional public callbacks

1. Create a GitHub App with Issues and Pull requests read access and webhook URL `https://<host>/webhooks/github`. Subscribe to `pull_request` and `issues`, configure a private webhook secret, and limit the initial installation to `openBitFun/OpenBitFun-Mobile`.
2. Set its authorization callback URL to `https://<host>/oauth/github`.
3. Create a Google Web OAuth client with callback `https://<host>/oauth/gmail`, and enable the Gmail API.
4. Copy `src/apps/automation/.env.example` to `.env` at the repository root and configure the enabled providers. The model endpoint receives GitHub titles, descriptions and PR patches. Use a provider approved for that code. Do not commit `.env` or key files. Set `AUTOMATION_ADMIN_TOKEN` to at least 32 random characters.
5. Start the CLI behind an HTTPS reverse proxy. Skip this step for an existing systemd instance.

```sh
node --env-file=.env src/apps/automation/cli.mjs serve
```

The service listens on loopback by default. Before setting `AUTOMATION_HOST=0.0.0.0` so a phone can reach it, put it behind TLS, network access controls, and a reverse proxy. Apply request size limits to the webhook path and keep its secret separate from the admin token.

## Daily digest

By default the host checks both Gmail arrivals and merged GitHub PRs daily at `AUTOMATION_DAILY_DIGEST_HOUR` in `AUTOMATION_TIMEZONE`. The owner can edit this schedule in 此刻 → 定时任务 → 晨报 or in remote chat. A saved schedule overrides the default hour across restarts. Weekdays are Monday through Friday. The scheduler checks every 30 seconds and records at most one report per host calendar day. Changing the schedule after the chosen time takes effect on the next eligible day. Pausing preserves the configuration and leaves connector sync, individual check-ins and GitHub event alerts alone.

Authenticated `GET /api/jobs` includes the current `briefing` plan and latest `digest`. Send `POST /api/briefing` with the returned numeric `version`, boolean `enabled`, `days` (daily or weekdays), `time` (24-hour HH:mm) and `source` (both, github or gmail). Refresh on HTTP 409 before editing again. `GET /api/briefing/preview` reads cached arrivals without contacting providers, advancing the daily checkpoint or sending notifications. It uses the saved sources even when paused.

The default lookback is `AUTOMATION_DIGEST_WINDOW_HOURS` (24 hours), extended by 48 hours on weekday-only Mondays. Consecutive reports with a lookback of at least 24 hours start at the previous checkpoint so scheduler drift and daylight saving changes do not skip arrivals. Already reported arrivals are excluded. Missing sync is marked separately. The SQLite archive includes up to 12 links per source, including the account identifier in Gmail links. Keep the database private. `GET /api/digest` returns the latest report. Empty reports remain in the archive and are omitted from chat and push notifications.

Set `AUTOMATION_NOTIFY_URL` to an HTTPS push bridge when the phone should receive a notification while the app is closed. The host sends a JSON `daily_digest` event with the digest body and counts. The bearer value is optional and is sent only to that configured endpoint.

The runtime uses Node.js 22.15+ built-in SQLite.

## Review policy

`GITHUB_AUTO_REVIEW=false` by default. With GITHUB_DISPATCH=automatic, eligible PRs and Issues produce drafts without a manual dispatch. The example sets `GITHUB_AUTHOR=bitfun-ai`. This requires that account's authorization at publish time and never falls back to the bot. Leave it empty on a fresh host for bot drafts. Connecting bitfun-ai affects future drafts only.

GitHub App permissions are bounded by the installation and by the user's own access. To publish, the app owner must enable write on Pull requests or Issues as applicable and the installation owner must accept the change. OAuth login alone cannot raise that ceiling. The host narrows installation tokens per action. See [GitHub installation tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app).

When both `GITHUB_DISPATCH=automatic` and `GITHUB_AUTO_REVIEW=true`, only complete diffs on same-repository PRs by trusted collaborators that pass the conservative output filter may receive an automatic COMMENT. The feature never automatically approves or requests changes. It does not claim tests ran unless a separate check provides evidence.

Unknown and partial diffs are marked for review. Model output is size limited. After a publishing timeout the job becomes **Check the source** and will not retry automatically, which avoids duplicate comments.

## Gmail

Initially the host checks up to 50 inbox messages and keeps arrivals from the last 15 minutes. It checks [Gmail history](https://developers.google.com/workspace/gmail/api/guides/sync) every minute thereafter. An expired history cursor restarts the bounded inbox scan and may miss older arrivals. The plugin does not read body, attachments, or Gmail snippets, send email content to a model, or change message state. When `GMAIL_QUERY` is set, OAuth requests Gmail read-only scope because the Gmail API does not allow search parameters with `gmail.metadata`. The plugin still reads only headers. If the user declines the higher scope, keep the job and show the required permission.

## API

- `POST /api/connect/:provider` starts `gmail`, `search`, `bitfun`, or `github` OAuth / App installation.
- `GET /api/status` returns connection, model, notification queue and schedule status without message contents.
- `GET /api/jobs?offset=0` returns plugin status and revision-tagged jobs.
- `POST /webhooks/github` verifies `X-Hub-Signature-256` and receives GitHub events.
- `GET /api/digest` returns the latest persisted daily digest.
- `POST /api/jobs/:id/dispatch|cancel|publish|retry|dismiss|propose|open-pr|inspect` accepts a body containing `{ revision }`.
- `POST /api/jobs/:id/merge` requires both `revision` and the confirmed full `head` SHA.
- OAuth callbacks use `/oauth/gmail` and `/oauth/github`. State and PKCE verifier expire after ten minutes and are held in process memory.

`/api/*` requires `Authorization: Bearer <AUTOMATION_ADMIN_TOKEN>`. SQLite data lives in `~/.openbitfun/automation/`. Override the directory with `AUTOMATION_DIR`.


## Continuous tracking

The authenticated `GET /api/jobs` response includes a `tracking` list, independent of one-off `watches`. To start, send `POST /api/tracking` with `action` set to `start` and either the job’s numeric `number` and original `url`, or the `owner` and `thread` returned by `GET /api/gmail/sent`. To stop, send `action` set to `stop` and the current tracking `id`. The ID changes on re-enrollment so stale taps cannot cancel a new watch. One-off and continuing reminders may coexist on a GitHub item. For a mail thread, stop the current mode before switching.

The host records a baseline and polls every five minutes. It reports net increases in comment counts, failed or fully successful GitHub check runs for the current head, closure and merge. Missing checks access is visible. Quiet drafts stay muted until ready. A closed item retires automatically. Mail tracks new incoming message IDs using metadata only, until explicitly stopped. A provider error produces one notice and a retry after 15 minutes. Tracking is read-only and does not dispatch review, send mail or change goal steps. Updates are persisted in the host chat and synced while the app is connected. The daily digest webhook is independent.

## Personal follow-ups

The authenticated host supports `POST /api/preferences` with a boolean `quietDrafts`, `GET /api/gmail/sent` for up to ten recent messages grouped by thread, and `POST /api/follow` or `/api/unfollow` with a repository `number` or Gmail `thread`. A conditional mail watch takes `conditional: true` and stops early on incoming mail. Checks run at 15-minute intervals until the selected morning. Unconditional morning reminders report even if nothing changed. One-off reminders use the host timezone and the environment's default hour independently of the editable briefing plan. The chat commands and examples are in the mobile plugin integration guide.

The server persists watches, focus, notifications, preferences and unsent draft previews in SQLite. Follow-up messages use `update:` timeline keys. Stop a watch in Automation. The phone's foreground alerts do not provide background push. Mail checks use metadata only, including To and Message-ID for a selected thread. The server creates a local template preview for eligible single-recipient threads. A separate `POST /api/connect/compose` OAuth grant adds gmail.compose to the read grant. Google also permits sending with this scope. The host exposes only draft creation via `POST /api/updates/<id>/draft`, never sends, and revalidates the exact account, thread and version before saving. A lost receipt requires manual verification. Never replay an uncertain write.

Run `node --test *.test.mjs` in this directory. Follow-up tests use provider fixtures and temporary databases.
