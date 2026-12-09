# NSH Prototype Plan and Acceptance

## Purpose
A high-fidelity product prototype with deterministic local fixtures. It validates the interaction model; it is not connected to production Agent, Cloud or Connected Runtime services.

## Required end-to-end scenarios
1. First launch → primary assistant → ordinary conversation (no task created).
2. Assistant proposes a structured Task Proposal card inside the conversation; user reviews target/owner and confirms with one tap (or dismisses without creating a task), alongside an explicit manual "Create task" entry.
3. Navigate away while task runs; Activity shows the same Task and latest confirmed state.
4. Pause/resume/cancel with supported state transitions.
5. Create an Agent DM (including any specialist such as Code Assistant) and inspect capabilities/availability.
6. Create a group with multiple Agents; mention a member and assign one accountable owner.
7. Connected task requests exact-scope approval; approve/deny; denial cannot start a Run.
8. Connected host disconnect interrupts only its Run; mobile foreground work remains unaffected.
9. Retry creates a new Run under the same Task and re-requests approval.
10. Completion creates one Artifact and posts one result message to the originating Conversation.
11. Open Artifact from Activity and return to the same source conversation without stacking duplicate routes.
12. Switch light/dark appearance; all screens use canonical semantic tokens.
13. **Deferred:** restart fixture app and restore a last-confirmed snapshot; stale states must be visibly marked once persistence is added.

## Current implementation status

Implemented in the current branch: inbox with native mobile TabBar + unread/attention badges, persistent-thread interaction within the running process, in-chat structured Task Proposal confirmation cards, agent directory/profile, direct conversations (including lazy DM creation for any specialist), group creation and mentions, explicit manual task creation, shared Task/Run/Approval/Artifact state, Activity filters, scoped approval/denial, pause/resume/cancel, task instructions, connected-host interruption/retry, artifact delivery, light/dark semantic theme, and Node state/token tests.

Deferred / not implemented yet: Cloud Runtime (explicitly deferred out of v1), account sign-in/onboarding, server-backed conversation/task sync, process-death restoration, real Connected Runtime transport/file access, push notifications, and live generated-UI schema rendering. The demo fixture resets on app restart. These are integration milestones, not capabilities the prototype claims to provide.

## Acceptance criteria
- No keyword-regex task creation.
- No dead navigation controls.
- All visible actions have an implemented result.
- One shared state model drives inbox, conversation, Activity and task detail.
- Task/Run/Approval/Artifact IDs remain stable across navigation.
- Approval and completion actions are idempotent.
- No fake percentage progress; use milestones unless runtime provides progress.
- No hardcoded palette in screen files; use the NSH theme generated from the canonical mobile token contract.
- No live network calls or credentials in fixtures.
- Every fixture-only resource state is labelled as a simulation.
- Node unit tests cover state transitions, idempotency, offline/retry and conversation/task linking.

## NSH 0.8.1 and HarmonyOS platform path
NSH 0.8.1 ships native iOS and Android targets plus a web preview. For HarmonyOS and OpenHarmony (ArkUI, API 20+), use the community NSH 0.8 platform extension [`huacnlee/nsh-platform-harmonyos`](https://github.com/huacnlee/nsh-platform-harmonyos) (`nsh add nsh-platform-harmonyos`, `nsh run --target harmonyos`, `nsh package --target harmonyos`). It requires the OpenHarmony NDK (API 20+), Rust `aarch64-unknown-linux-ohos`, and DevEco Studio / hvigor tooling.

## Commands
From `src/apps/mobile/ai-messenger`:
```sh
nsh check .
nsh run . --target web
node --experimental-strip-types --test domain/model.test.ts
node --test theme/tokens.test.mjs
nsh package . --target ios-simulator --run
nsh run . --target android
# After adding nsh-platform-harmonyos:
# nsh add nsh-platform-harmonyos && nsh run . --target harmonyos
```

Run on real iOS and Android devices/simulators for keyboard, safe-area, back gesture, screen reader, dynamic text and process restoration. Record build/test results in the PR; do not claim them from source inspection alone.
