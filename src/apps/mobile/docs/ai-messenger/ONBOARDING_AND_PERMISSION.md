# Onboarding and Permissions

## 1. First launch

OpenBitFun Mobile (Bifang) is a standalone native IM + personal assistant product, separate from OpenBitFun Remote Controller. The first screen is the primary assistant welcome conversation, not device pairing or model configuration.

Suggested first-run sequence:
1. Sign in or create an account.
2. Land in the primary assistant thread with one concrete example prompt.
3. User sends a first message or chats in native in-app IM; no desktop connection is required to start conversing or running foreground mobile tasks.
4. Offer optional connected-device awareness only when Bifang needs to perceive or act on local files, a repository, or host tools on the user's computer; humans never operate remote hosts inside this app.
5. Offer optional BYO model/provider setup in Bifang’s settings; never block basic product entry on it.

Cloud Runtime is deferred out of v1. The app must not simulate cloud execution or imply that Mobile can run durable background agents after the OS suspends it.

## 2. Model and provider setup

Two possible product modes:
- Managed: OpenBitFun provides the model/Agent service, subject to plan, region, quota and privacy policy.
- Bring your own: user configures a provider endpoint and credential, stored in secure platform storage and never echoed in UI/logs.

Model choice is an advanced configuration, not a mandatory first-run step. The primary assistant remains usable with the managed default when available.

## 3. Permission tiers

### Conversation permission
Read/write only the current conversation and its permitted attachments.

### Task permission
Task-specific permission to use declared Agent capabilities. A task request alone does not grant access to external resources.

### Connected resource approval
Before reading/writing a connected host resource, show:
- exact host/device label;
- exact path or resource identifier;
- operation (read/write/execute);
- purpose and task;
- one-time vs reusable scope;
- expiration/duration when known;
- potential side effects.

Default to one-time, least-privilege approval. Group @mention does not authorize access.

### Cloud data policy (deferred post-v1)
When Cloud Runtime is introduced post-v1, disclose the data location/processing class before uploading sensitive user content to Cloud and apply account policy. If the user or organization disallows cloud processing, do not route the task there.

## 4. Offline and degraded onboarding

- Offline before sign-in: show a retry state and explain network is required for account service.
- Offline after sign-in: show cached conversations and drafts, mark them stale, queue only safe message sends according to the messaging contract.
- Model/service unavailable: allow reading cached conversations and local drafts; never fake a running task or background cloud worker.
- Connected host offline: allow unrelated conversations and eligible mobile foreground work; host-bound tasks wait for that resource.
- Model/provider failure: retain user draft, identify the failing provider and offer retry/change provider if supported.

## 5. Notification onboarding

Do not request push permission on first launch before the user understands task notifications. Ask after the first task is created or when the user enables proactive follow-up. Explain immediate approvals/blocks separately from digest milestones. Respect quiet hours, per-Agent mute and system authorization.

## 6. Privacy controls

Provide discoverable controls for conversation retention, memory scopes, Agent access, connected host approvals, cloud processing policy, notification settings and account data export/deletion. Revocation must stop future access; already-created artifacts follow explicit retention/access rules.
