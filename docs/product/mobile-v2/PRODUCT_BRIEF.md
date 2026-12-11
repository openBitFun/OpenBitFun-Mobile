# OpenBitFun Mobile — Product Brief

Historical v0.1 concept. For current scope and delivery priorities, see the [product specification](../../../src/apps/mobile/docs/ai-messenger/README.md) and [personal agent roadmap](../../../src/apps/mobile/docs/ai-messenger/PERSONAL_AGENT_ROADMAP.md).

## Agreed decisions
- Product shape: Hybrid AI Messenger + Personal Assistant.
- Agent model: persistent primary assistant, independent agent contacts and multi-agent group conversations.
- Execution: independent execution where available plus connected external execution resources.

## Definition
OpenBitFun Mobile is an AI-native messenger and personal assistant. Users communicate with a persistent primary assistant, talk to specialist agents directly, and bring agents into project conversations. Work starts in conversation, becomes a durable task, executes on eligible runtimes and returns as messages and artifacts.

**Promise:** Tell your assistant what you need. Stay in the conversation. OpenBitFun coordinates the work, keeps you informed and asks for a decision only when needed.

It is not a mobile IDE, desktop remote-control shell, agent marketplace or generic chatbot wrapper.

## Product boundaries
New Mobile owns the primary assistant relationship, persistent conversations and memory controls, agent directory and DMs, group conversations, task lifecycle, activity, approvals, result delivery and mobile-first capture/notifications.

The existing Remote Controller retains Device → Workspace → Session navigation, remote session observation/control and runtime-specific terminal/file/workspace operations.

The products may share identity, transport, agent runtime, task services, MCP integrations and execution adapters. They must not share navigation or require a desktop connection to enter the new product.

## Principles
1. Assistant first: a persistent counterpart, not a transient session.
2. Conversation first: the user's working surface; tasks and artifacts appear in its timeline.
3. Persistent by default: conversations outlive task runs.
4. Proactive, not noisy: meaningful milestones and user-controlled notifications.
5. Multi-agent, user-directed: visible roles, accountable owner and bounded delegation.
6. Execution abstracted: explain local/cloud/connected constraints when they matter.
7. Native first: stable UI in NSH; generated UI is structured and permission-scoped; WebView is an explicit escape hatch.

## Core entities
Conversation, Agent, Task, Run, Activity, Artifact and Approval are distinct entities. A task may have multiple runs; a conversation may contain many tasks; runs emit activities/artifacts. Finishing a task never closes its conversation.

## Navigation
- Messages: inbox, pinned assistant, agent DMs, group conversations, search and compose.
- Activity: active work, needs attention, completed work and meaningful history.
- Me: profile, assistant/agent management, models/providers, execution resources, notifications, privacy and security.

Agent discovery belongs inside Messages, not a separate top-level tab. Task detail is contextual.

## MVP
Persistent primary-assistant conversation; agent directory and direct conversations; group chats and @mentions; text/attachments/structured messages; task cards and supported controls; Activity filters; scoped approvals; artifact preview; execution target selection; notification controls; empty/offline/failure/recovery states.

Later: public marketplace, unbounded agent-to-agent chat, enterprise console, full mobile IDE/terminal and arbitrary model-authored native layouts.

## Success criteria
A user can make a useful first request without connecting a desktop, return to the same assistant thread, identify task owner and blockers, follow tasks while navigating elsewhere, distinguish independent from connected execution and use core flows one-handed.

## Guardrails
Do not recreate Device → Workspace → Session as primary navigation. Do not equate messages with tasks or tasks with conversations. Do not expose ACP/runtime IDs/worktree paths in ordinary UI. Never claim independent execution when a connected host is required. Do not notify per token/tool event. Generated UI cannot bypass component validation or permission policy.
