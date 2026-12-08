# Onboarding and Permissions

## 1. First launch

The first screen is the primary assistant welcome conversation, not device pairing or model configuration.

Suggested first-run sequence:
1. Sign in or create an account.
2. Land in the primary assistant thread with one concrete example prompt.
3. User sends a first message; no desktop connection or user-supplied API key is required for the default managed experience.
4. When the first request needs durable execution, explain that it will run in Cloud if that service is enabled.
5. Offer optional connected-device setup only when a task needs local files, a repository, GPU or another host capability.
6. Offer optional BYO model/provider setup under Me; never block basic product entry on it.

If Cloud is not yet enabled for the account, the app must say so and offer the currently available supported path. It must not simulate cloud execution or imply that Mobile can run durable background agents after the OS suspends it.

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

### Cloud data policy
Before uploading sensitive user content to Cloud, disclose the data location/processing class and apply account policy. If the user or organization disallows cloud processing, do not route the task there.

## 4. Offline and degraded onboarding

- Offline before sign-in: show a retry state and explain network is required for account service.
- Offline after sign-in: show cached conversations and drafts, mark them stale, queue only safe message sends according to the messaging contract.
- Cloud unavailable: allow conversation where supported, show that durable tasks cannot start; never fake a running task.
- Connected host offline: allow unrelated conversations and eligible cloud tasks; host-bound tasks wait for that resource.
- Model/provider failure: retain user draft, identify the failing provider and offer retry/change provider if supported.

## 5. Notification onboarding

Do not request push permission on first launch before the user understands task notifications. Ask after the first task is created or when the user enables proactive follow-up. Explain immediate approvals/blocks separately from digest milestones. Respect quiet hours, per-Agent mute and system authorization.

## 6. Privacy controls

Provide discoverable controls for conversation retention, memory scopes, Agent access, connected host approvals, cloud processing policy, notification settings and account data export/deletion. Revocation must stop future access; already-created artifacts follow explicit retention/access rules.
