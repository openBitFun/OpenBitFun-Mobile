# OpenBitFun Mobile — NSH High-Fidelity Prototype Plan

## Goal
Validate the core product loop and visual language with realistic mobile interactions. This is an independent product prototype, not a production backend integration and not the existing Remote Controller.

## Scenes
1. Messages inbox: pinned assistant, recent agents, conversations, unread/task indicators, search and compose.
2. Primary assistant conversation: timeline, composer, task creation and inline task card.
3. Agent directory/profile: capabilities, availability, direct conversation and add-to-group.
4. Multi-agent group: participants, @mention, attributed messages and delegation.
5. Activity: Needs attention / In progress / Completed.
6. Task detail: lifecycle, owner, run history, target, milestones, approvals and artifacts.
7. Approval: explicit scope review and approve/deny.
8. Artifact preview and return-to-conversation.
9. Me and execution resources: independent execution and connected targets.

## Interaction acceptance
Tab stacks preserve state; inbox opens correct thread; compose starts agent DM/group; sending yields deterministic fixture response; task cards open details and fixture controls change state; Activity filters work; approval updates fixture state; artifacts return to source conversation; target picker distinguishes independent, connected and unavailable resources. Fixtures are local, deterministic and never pretend to perform backend actions.

## NSH integration
The prototype targets NSH 0.8.1 and lives as an independent NSH app under src/apps/ai-messenger. It must not be mislabeled as HTML/React or routed through the legacy controller.

## Verification
Run nsh check . and node --experimental-strip-types --test model.test.ts from the app directory. Build and preview on target runtime. Verify keyboard, safe areas, back navigation, scroll anchoring and text scaling on actual devices. Confirm no route/data dependency on existing Remote Controller.
