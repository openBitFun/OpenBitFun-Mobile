# Conversation and Task Model

## 1. Entities

### Conversation
OpenBitFun Mobile is a native in-app IM product paired with one persistent personal assistant (Bifang). The current prototype distinguishes the private primary thread, a private topic with the same Bifang, and a local demonstration of a native direct conversation with a person. Each thread owns its participants, ordered messages and unread state. Specialist Agent collaborations, multi-person groups, server read cursors and membership changes are later service contracts. Conversation lifetime is independent of tasks.

A private plan can lead to a message for another person. The recipient sees the approved invitation text under the user's identity. Private constraints and remembered preferences stay in the source thread. The human reply stays in the direct conversation. The personal assistant can bring that reply back to the user for a private decision. This round trip does not create a Task, a Run or a device approval.

### Agent
Stable identity, role, capabilities, availability, policy and permission requirements. The primary assistant (Bifang) is the persistent personal participant across private threads and future group collaborations. Specialist Agents are collaborators introduced later when group workflows open, not a separate v1 marketplace or top-level directory tab.

### Message
Immutable identity and conversation sequence/revision; author; timestamp; content blocks; optional task/artifact/approval references; delivery/streaming metadata. Editing or retrying a response must not mutate another message's identity.

### Goal, Commitment and Trigger (proposed)

A goal identifies an ongoing outcome, its owner and its end or pause condition. A commitment records a specific promise, the party or event being awaited, its source and the next check. A trigger binds a schedule or authorized event to the work it should start. A one-off task can exist independently of all three.

For a weekday briefing, each scheduled occurrence can start a task with its own runs. A retry belongs to that occurrence. Finishing the briefing leaves the goal active. Ending the goal retires its future triggers and keeps past deliveries available. The first milestone exercises schedules on an online host. Event subscriptions follow in the next milestone. [Product roadmap](PERSONAL_AGENT_ROADMAP.md)

### Task
User-recognizable work objective with originating conversation, accountable owner, collaborators, execution requirements, preferred/effective target, lifecycle state, permission grants, current Run reference, result and timestamps.

### Run
One attempt to execute a Task. Contains attempt number, target, capability snapshot, start/end times, state, interruption reason and output cursor. A retry creates a new Run.

### Activity
A deduplicated, user-meaningful event associated with a Task/Run and optionally a Conversation. Examples: task accepted, meaningful milestone, approval required, blocked, completed, failed.

### Approval
A scoped, expiring decision request. Contains requester, action, target, exact resource scope, purpose, duration, one-time/reusable flag and decision. Approval is not inferred from an @mention.

### Artifact
Immutable result revision with type, title, content reference, MIME type, provenance, originating Task/Conversation, owner and access policy.

## 2. Message does not equal Task

A user message is always recorded as a message first. The assistant may:
- answer conversationally;
- ask a clarifying question;
- propose a Task summary for confirmation;
- create a Task when the user explicitly delegates work or confirms the proposal.

Do not use a client-side keyword regex to create tasks. Intent classification and task proposal belong to the assistant/orchestrator. The UI renders the resulting structured event. Explicit "Create task" and "Assign to agent" actions are valid deterministic entry points.

## 3. Task lifecycle

User-facing states:
- Draft: task proposal not accepted.
- Queued: accepted, waiting for eligible runtime.
- In progress: a Run is active.
- Needs your input: an approval or clarification blocks progress.
- Paused: explicitly paused with resumable context.
- Waiting for resource: required runtime unavailable.
- Completed: final result accepted and artifact references available.
- Failed: run ended unsuccessfully and no automatic retry is active.
- Cancelled: user or policy ended the task.

State transitions:
- Draft → Queued on acceptance.
- Queued → In progress when an eligible Run starts.
- In progress → Needs your input for approval/clarification.
- Needs your input → In progress on valid approval/answer.
- In progress → Paused on supported pause.
- Paused → In progress on resume, creating a new Run only if the executor requires it.
- In progress → Waiting for resource on target loss.
- Waiting for resource → Queued only after target recovery and user-confirmed retry.
- In progress → Completed on authoritative completion.
- In progress → Failed on terminal failure.
- Any nonterminal state → Cancelled on accepted cancellation.

A stale or expired approval cannot transition to In progress. Refresh the request and ask again.

## 4. Run lifecycle

Run states: queued, starting, running, waiting_for_approval, interrupted, succeeded, failed, cancelled.

Each Run is bound to one immutable execution target. Reconnection does not resume side effects automatically. A retry increments attempt and records the previous Run outcome.

## 5. Group delegation (planned)

- A group message can address an Agent using @mention.
- Mention is an intent signal, not a grant of access.
- The orchestrator resolves a single accountable owner and optional collaborators.
- Before execution, a Task card states objective, owner, collaborators, target and required approvals.
- Agent-to-agent internal messages are not copied wholesale into the human-visible timeline. The primary assistant posts concise summaries and meaningful decisions.
- Duplicate or conflicting assignments are reconciled by the coordinator, not by clients.

## 6. Editing and cancelling work

- User can add instructions to an active Task; store them as appended task updates with author and timestamp.
- The coordinator determines whether an update can steer the active Run or must queue for the next Run.
- UI must distinguish "instruction received" from "execution updated".
- Cancel is available only when the executor advertises cancellation. Explain possible side effects if cancellation is not atomic.
- Retry preserves Task ID and history, creates a new Run and rechecks permissions.
- Target switch always requires user confirmation.

## 7. Artifact return

An Artifact references the Task and originating Conversation. The same artifact is reachable from the conversation message and the Now tab (`此刻 → 我的空间与交付`) / task detail. Completion posts one idempotent artifact message to the source Conversation. Duplicate completion events must not create duplicate delivery messages.

## 8. Event ordering and idempotency

All server-originated updates carry stable event IDs and monotonic entity revisions. Clients deduplicate by event ID, apply only newer revisions and retain a last-confirmed timestamp. Optimistic UI may show pending local input, but must not claim a task transition until acknowledged by the coordinator.
