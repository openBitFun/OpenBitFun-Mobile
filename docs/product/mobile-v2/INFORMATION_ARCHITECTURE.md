# OpenBitFun Mobile — Information Architecture

## Global shell
| Tab | Purpose | Main content |
|---|---|---|
| Messages | Communication home | Inbox, pinned assistant, agents, group chats, search |
| Activity | Work awareness | Active tasks, approvals, completed work |
| Me | Personal configuration | Profile, agents, models, execution resources, privacy/settings |

Each tab preserves its own navigation stack and is independent of Remote Controller.

## Messages
Inbox hierarchy: top bar with search/compose; pinned primary assistant; compact recent-agent shortcuts; recency-grouped conversations; unread markers, preview, time and meaningful task/approval indicators.

Compose supports primary assistant, direct agent conversation, new group, recent conversation and attachments.

Conversation types: assistant_direct, agent_direct and group. Conversation screen contains identity/availability header, chronological message timeline, task/approval/artifact/validated generated-UI blocks and composer. Streaming must not pull users to bottom if they have scrolled away.

## Agent directory/profile
Reached from compose or participant controls. Show name, role, user-readable capabilities, availability, start conversation, add to group, permissions/data-access summary and accessible recent work. No marketplace ratings or follower counts in MVP.

## Group conversations
Membership is explicit; mentions only target current participants. A mention is a request, not authorization. Delegation creates a task card stating objective, accountable owner, collaborators, execution target and status. Primary assistant summarizes parallel work rather than exposing every internal agent exchange.

## Activity
An actionable inbox, not a raw runtime log:
- Needs attention: approvals, blocked tasks, questions.
- In progress: active tasks and latest milestone.
- Recently completed: results and artifacts.

Rows show task title, responsible agent, status, latest update and originating conversation. Task detail includes original request, outcome, owner, collaborators, status, run attempts, target, milestones, approvals, artifacts and supported actions.

## Me
Account/profile; primary assistant and memory controls; agent management; models/providers; independent/cloud and connected execution resources; notifications/quiet hours; privacy/security; appearance/accessibility; about/diagnostics.

## Entry points
Ask for help → pinned assistant. Ask specialist → compose/agent. Collaborate → new group. Check work → Activity/task detail. Approve → push or Activity. Review result → artifact. Change target → task detail or Me/resources. Return to remote session → explicit handoff only.

## Empty/failure states
No conversations: invite first request, never require desktop pairing. Assistant unavailable: retain thread/draft. No agents: assistant remains usable. No resources: explain which tasks require a connected resource. Resource offline: preserve task and explain impact. Permission denied: explain requested scope and alternatives. Stale task: show last confirmed update.
