# Cross-device Continuity

## 1. Principle

OpenBitFun Mobile (Bifang) and OpenBitFun Remote Controller are two independent mobile products. Data and work are continuous across OpenBitFun hosts; product interactions remain separate. Mobile and desktop may share Account, Agent, Conversation, Task, Run, Activity, Artifact and user-controlled Memory identities, without sharing navigation or layout.

In Bifang Mobile, connected devices exist to give Bifang cross-device perception and bounded delegated execution—humans never operate remote workspaces, terminals, or files here. Hands-on remote control remains exclusively in the separate Remote Controller app.

## 2. Shared and local ownership

| Object | Shared identity/state | Client-local state |
|---|---|---|
| Account | Account ID, auth/session policy | Biometric unlock, local session cache |
| Agent | Agent ID, role, capabilities, policy | Favorite/pinned order, local display cache |
| Conversation | Conversation ID, participants, ordered messages, revisions, read cursor | Draft, scroll position, local search cache |
| Task | Task ID, objective, owner, status, approval references | Expanded/collapsed card state |
| Run | Run ID, attempt, target, lifecycle, output cursor | Timeline presentation |
| Activity | Event ID, severity, timestamp, seen state | Filter and sort preference |
| Artifact | Artifact ID, revision, provenance, access policy | Downloaded preview cache |
| Memory | Memory item ID, scope, provenance, consent and deletion state | Local cache only; no divergent private copy |

## 3. Synchronization contract

- Server is authoritative for shared entities.
- Every entity has stable ID, revision and updated-at timestamp.
- Conversation history is paginated by stable cursor; messages are ordered by server sequence, not local wall clock.
- Live events are replayable from a cursor. On reconnect, fetch the missing range before applying newer live events.
- Duplicate event IDs are ignored.
- Revision gaps trigger entity refresh, not speculative merging.
- Drafts remain local until acknowledged; failed sends retain draft and attachments.
- Task/Run state is restored from server snapshots and event cursor. Cached "running" state is never treated as current without freshness.
- Artifact references are shared; large binary previews may be cached locally with access/retention policy.

## 4. Desktop interoperability

Desktop can show the same Conversation and Task using its own workspace-oriented UI. When a Task requires a connected host, the shared Task points to a Connected Run and records the selected host identity. In Bifang Mobile, the user sees Bifang's grounded summary, scoped approval request, and resulting artifact—never raw desktop workspace controls.

Desktop-created tasks can surface in Bifang Mobile's Now tab (`此刻`) if user and Agent permissions allow it. Mobile-created tasks (and future cloud tasks once Cloud Runtime ships) can appear in desktop conversation history without requiring a workspace to be selected.

## 5. Memory continuity

Memory is not equivalent to the full transcript. Store memory as separately scoped, attributable records:
- user-global preferences;
- assistant-specific working memory;
- conversation-local context;
- project/team context where access is granted.

Each record carries source/provenance, created/updated time, visibility, scope, retention and deletion semantics. Users can inspect and change memory policy. A memory item from a private conversation must not leak into a group conversation by default.

## 6. Conflict and security rules

- Never merge messages by text similarity; use stable IDs and server revisions.
- Read cursors are per user and conversation.
- Group membership changes are server-authoritative and versioned.
- Removing an Agent or member revokes future access; cached artifacts follow their own access policy.
- Device-local cache encryption and account scoping follow the existing mobile security architecture.
- A logout clears local access tokens and account-scoped caches according to retention policy; it does not silently delete server conversations.

## 7. Migration and rollout

Start with read/write parity for conversations and tasks behind a feature flag. Then enable cross-device Activity and artifact delivery. Memory sync is a separate rollout after scopes and deletion semantics are implemented. Do not repurpose existing remote Session IDs as Conversation IDs without an explicit migration and compatibility contract.
