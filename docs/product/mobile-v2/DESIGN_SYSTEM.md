# OpenBitFun Mobile — Design System Direction

## Intent
Quietly capable: warm, focused and native. A trustworthy communication tool with serious work capability, not a developer dashboard or decorative AI toy.

Use the repository's existing OpenBitFun brand and mobile semantic-token contract. Do not invent a second identity or a new purple palette.

## References
Apple Messages for conversation hierarchy and composer ergonomics; Telegram for conversation organization and group identity; Linear for restrained task status; Muse for continuity and proactive follow-up. These are references, not pixel-copy targets.

## Layout
Readable inbox list; pinned assistant without dominating; compact recent-agent shortcuts; chronological conversation timeline; cards only for meaningful structured objects; Activity as actionable inbox; progressive task detail; sheets for short decisions and full pages for substantial details.

## Color and surfaces
Existing semantic tokens are source of truth. Neutral surfaces and strong contrast. Brand accent used sparingly for primary actions/selection. Status colors paired with labels/icons. Avoid gradients, neon glow, excessive borders and purple as a new brand color. Dark mode uses semantic tokens.

## Typography and agent identity
Maintain legible title/body/metadata hierarchy and accessible touch targets. Use one avatar/mark system with restrained role differentiation. Distinguish human/agent authorship by labels and semantics, not color alone.

## Task surfaces and motion
Task card shows title, owner, user-facing status, latest milestone and one next action. Reveal run metadata progressively. Never invent percentage progress. Show execution target only when it matters. Use short native transitions; no perpetual animation; respect reduced motion.

## Component inventory
AppTabBar, ConversationListRow, AssistantPinnedRow, AgentAvatar, ParticipantStack, PresenceIndicator, MessageBubble, MessageBlock, MessageComposer, TaskCard, TaskStatus, ActivityRow, ApprovalCard/Sheet, ArtifactCard/Preview, AgentPickerSheet, GroupParticipantPicker, ExecutionTargetSheet, EmptyState, OfflineState and ErrorState.
