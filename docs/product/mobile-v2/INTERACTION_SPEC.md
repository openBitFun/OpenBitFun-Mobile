# OpenBitFun Mobile — Interaction Specification

## Message/task semantics
A user message is not automatically a task. The assistant may answer, clarify or propose work. Delegation creates a task card with title, intended outcome and owner. A task links to its originating conversation, may have multiple runs, continues while the conversation is inactive, emits summarized activity/artifacts and can request scoped approval.

A task never silently migrates execution resources. Target changes are visible and user-confirmed.

## Message types
Text; streaming response; task summary; approval request; milestone; artifact; validated NSH structured UI; error/recovery. Each type has a clear attribution and supported action.

## Primary assistant
Pinned persistent thread, not a new session per visit. Fresh topics may create new conversations without erasing continuity. Memory is explicit and user-controlled. Proactive follow-ups include provenance and a link to the source task/conversation.

## Agent DMs and groups
Agent identity, role, capabilities and access limits are visible. Group membership is explicit; mentions list only current members. Mention is not authorization. Replies are attributed and coalesced. Every delegated task has one accountable owner. Primary assistant summarizes parallel work.

## Task lifecycle
User-facing states: Draft, Queued, In progress, Needs your input, Paused, Completed, Failed, Cancelled. Map internal runtime states to these labels and preserve last confirmed state/time.

Pause/resume/cancel only when backend supports them. Retry creates a new Run under the same Task by default. Switching target requires confirmation and may create a new Run.

## Approval
Show requested action, reason, exact scope (resource/files/destination/operation), requesting agent/task, duration/one-time nature when known and consequences. Approve/deny are separate explicit actions; never preselect approval. Expired requests cannot be approved.

## Notifications
Immediate: approvals, blocked tasks, high-impact failures. Digest: milestones/completion. Quiet: low-value progress stays in timeline. Controls include per-conversation mute, per-agent preferences and quiet hours. Deduplicate; never push per token/tool call.

## Composer
Text first; attachments/context actions secondary. Mention in groups. Draft survives navigation and recoverable transport failure. Respect keyboard/safe areas and keep send reachable.

## NSH structured UI
Stable chrome uses normal NSH components. Agent-generated content is a versioned structured payload rendered by an allowlisted registry. Validate schema, size, depth, component types, action IDs and permission scopes. No arbitrary native API, local-file or code execution. Unsupported payloads degrade to readable summaries or explicitly permitted WebView content.

## Accessibility
Respect text scaling and screen readers, platform touch-target minimums, non-color state cues, reduced motion, scroll position and draft persistence.
