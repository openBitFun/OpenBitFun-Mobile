# OpenBitFun Mobile implementation progress

Updated 2026-12-12. The product implementation lives in `src/apps/mobile/ai-messenger`. UI claims in this log distinguish simulator results from code that has not been verified in a running app.

## Product baseline

- Keep the primary tabs **对话 / 此刻 / 我的**. Chat is the user's expression and delegation surface. 此刻 presents useful changes, decisions, and delivered work. 我的 manages identity, the assistant, memory, connections, and permissions.
- Treat conversation, proactive updates, long-term attention, memory, and task execution as connected capabilities of one Personal Agent.
- Carry desktop context into relevant conversations, updates, evidence, authorization, and task continuation. Keep the underlying agent runtime terminology out of routine user flows.
- Do not make notes the main first-use path. Support managed setup and BYO setup, and keep useful local capabilities available while the model is unconfigured.
- Express Bifang's personality through remembered preferences, consistent behavior, considered initiative, and a continuing relationship.

## Completed and verified

- Prevented an unconfigured chat from appearing sent. Preserve its draft and offer a path to model settings.
- Made task detail read the current task state and persisted structured-message checklist choices.
- Kept chat drafts when navigating to model settings. Clear local drafts and reading anchors when the account signs out.
- Replaced the chat's unbounded scrolling view with a native list. Keep its viewport below the page header and above the composer. Restore a conversation's visible message and offset, count new messages while reading, and offer a return-to-latest control.
- Made the chat composer multiline. Return inserts a newline. The explicit send button sends. It grows with content to 116 points, then retains an editable scrollable text area. The simulator verifies the draft stays unsent across Return, reaches the height cap, and shrinks when cleared.
- Captured before-and-after simulator screenshots in [the implementation evidence folder](review-v2/implementation-2026-12-12/), including the focused multiline composer state. `App.ios.test.tsx` passes 6 tests, `Composer.ios.test.tsx` passes 1, and `History.ios.test.tsx` passes 1. The history test covers the 60-message and 500-message reading, incoming-message, conversation-switch, task-navigation, and streaming checks.
- Verified this iteration on iOS Simulator 26.3, iPhone 17 Pro Max. The composer test confirms Return inserts newlines without sending, the field expands up to its cap, and clearing the draft shrinks it. The captured image shows a multiline draft in the unconfigured-model state, with the composer above the tab bar.
- Re-ran `pnpm run check` successfully with UI 20, domain 38, theme and NSH contracts 3, plus the color audit. `nsh check .` and `nsh build` also pass.

## Current priorities

1. Check candidate selection with the system keyboard, safe-area changes, narrow screens and larger text. NSH can simulate marked text and cancellation.
2. Persist reading positions across app restarts without archiving private draft text. Add restoration and stale-message handling to the reading-position model.
3. Establish a shared visual baseline across real NSH screens and refine response typography and structured-message density. Review narrow screens alongside light, dark, and larger text.
5. Validate real cross-device evidence and authorization outcomes when the connected desktop service is available. Do not show fixture data as a live result.

## Design decisions and tradeoffs

- Conversation history is virtualized with the NSH native `List`. Message identity is the list key. Reading position is keyed by conversation ID and the first visible message. This improves long histories while preserving viewport stability.
- Reading position and unsent drafts currently stay in process memory. Logout clears them. Restart restoration and cursor restoration remain open.
- The composer uses a single-row presentation until content needs more room, then grows in place. At its cap, the native multiline input keeps its own scrolling. A dedicated explicit send control avoids confusing Return with Send on iOS.
- Simulator checks are the current acceptance surface. No result in this iteration claims physical-device behavior.

## Validation and environment

- iOS Simulator 26.3, iPhone 17 Pro Max. Formal entry run with `nsh test App.ios.test.tsx --target ios` and `nsh test History.ios.test.tsx --target ios`.
- Xcode is installed outside the active command-line-tools selection. Simulator commands must set `DEVELOPER_DIR="$HOME/Applications/Xcode-26.3/Xcode.app/Contents/Developer"`. No repository build configuration was changed to compensate.
- A history test run overlapped with the full chat suite and timed out while both used the same simulator. Rerunning the history test sequentially passed in 13.7 seconds.
- The task form has no execution or receipt binding. Physical-device verification is deferred because the user asked to use the simulator.

## Next iteration

Prioritize actionable native permission requests in 此刻, prevent expired actions, then continue composing and launch-position checks.

## Chat continuity and checklist verification · 2026-12-12

- The iPhone 16e simulator passed App (6) and Composer (1). The keyboard area is excluded from NSH screenshots. Chinese text insertion does not prove marked-text composition.
- History uses the real app shell with a test-only history and incoming events. Scroll above the latest message, receive two updates, switch to the 500-message topic, toggle the checklist, switch away and back, then uncheck it. Return to the reading line, visit New Task and finally jump to the streamed reply. See [earlier history](review-v2/implementation-2026-12-12/07-before.jpg), [reading](review-v2/implementation-2026-12-12/07-reading.jpg), [return](review-v2/implementation-2026-12-12/08-return.jpg) and [checklist](review-v2/implementation-2026-12-12/11-checklist.jpg).
- The extended History test timed out once on initial positioning on iPhone 16e. Two subsequent 16e runs and one 17 Pro Max run passed. Track launch positioning separately. The v3 live archive round trip is covered with in-memory storage and a renderable checklist. Native process restart remains unverified.

## Live permission requests in 对话 and 此刻 · 2026-12-12

- Added one approval card used in both surfaces. It names the concrete action, computer or local resource, purpose, supplied action summary, expiry, and source conversation. This replaces the raw `write` label as the main action description. Requests sort by the soonest expiry. The 此刻 badge counts active native requests and an available reply, not dormant local tasks.
- Approval controls call the native runtime once and show a pending confirmation state. A native error leaves the request open and explains that the outcome is unknown. The user can inspect the source conversation. A request past its expiry loses its controls in both places. Restart reconciliation closes archived permission messages as interrupted because native request handles are process-local.
- The review harness uses a short-lived, explicitly test-only approval, then removes its controls. It cannot approve a native operation. Native tests for explicit approval or denial and offline-target rejection passed.
- Approval E2E passed in light and dark appearance at accessibility-large text on iPhone 16e. The buttons remain above the tab bar. The iOS 26 header already carries the active page name, so 此刻 and 我的 no longer repeat that title inside the page. See [此刻 before removing the duplicate title](review-v2/implementation-2026-12-12/03-now-tab-before.jpg), [approval before the header change](review-v2/implementation-2026-12-12/16-approval-before-header-dark.jpg), [approval in 此刻](review-v2/implementation-2026-12-12/16-approval-now.jpg), [dark approval](review-v2/implementation-2026-12-12/16-approval-now-dark.jpg), [expired request](review-v2/implementation-2026-12-12/17-approval-expired.jpg), and [dark expired request](review-v2/implementation-2026-12-12/17-approval-expired-dark.jpg).
- Approval outcome confirmation still depends on the native event bridge. If the decision call fails before a resolution event arrives, the card stays pending until another event or expiry. Automatic reconciliation against a restarted native process is not available.
- The complete iPhone 16e suite passed serially: App 6, Composer 1, History 1, TaskDetail 4. Root checks passed UI 20, domain 42, theme and contract 3 plus color audit. `nsh check .`, `nsh build`, and native approval tests passed. No physical device was used.

## Task drafts and conversation handoff · 2026-12-12

- The form and proposal previously entered a local running or approval state without submitting to the native agent. They now create a local draft. Only explicit saves enter the v3 archive. The ordinary chat input remains in memory. Users can add requirements, hide or restore a draft in 此刻 and carry it to the original private thread for review. An existing chat draft is preserved. A repeated handoff of the same trailing text adds no duplicate.
- Retired the template completion action and local-only execution controls from the official detail screen. Older records remain readable. A selected computer contributes a visible name to the editable request. No permission or execution is inferred from it. Native approval decisions and native published documents remain independent. Sending an edited request does not update the saved draft or establish task progress. Linking turns and deliveries to tasks needs an explicit native identity contract.
- Simulator path on iPhone 16e with iOS 26.3, using NSH 0.9.0. Start with an unsent message, press +, save, add a requirement, hide, reopen from chat, restore, visit 此刻, append to the original message and try to send before model setup. A separate test converts a topic message into a draft using the test-only history. Both passed in light and dark with the latter using accessibility-large. The simulator settings were restored. Footer visibility is asserted during entry and review. App passed 6/6. Root checks passed 20 UI, 41 domain, 3 theme and contract tests, and the color audit. NSH check and build passed.
- Evidence includes the [intermediate local-only status](review-v2/implementation-2026-12-12/task-intermediate.jpg), [form](review-v2/implementation-2026-12-12/12-task-form.jpg), [detail](review-v2/implementation-2026-12-12/13-task-detail.jpg), [handoff](review-v2/implementation-2026-12-12/14-task-chat.jpg), [此刻](review-v2/implementation-2026-12-12/15-task-now.jpg) and [large-text detail](review-v2/implementation-2026-12-12/13-task-detail-dark.jpg). The first capture was taken after removing the demo button. Device replacement and offline conditions were tested in domain code only.

## Multiline Chinese input · 2026-12-12

- The send button dims and rejects submission while text is marked. Stop generation remains available. The composer buffers edits until composition ends because UIKit delivers the final edit before the end event.
- Composer passed on iPhone 16e and 17 Pro Max. Starting without a model, insert a newline, paste two lines, [compose pinyin](review-v2/implementation-2026-12-12/18-ime-composition.jpg), cancel, check the exact draft, paste committed Chinese, visit New Task and [return](review-v2/implementation-2026-12-12/19-ime-restored.jpg). The original height and clearing checks still run. TaskDetail passed serially on 16e. NSH check passed.
- NSH typing can leave the last character marked. The test establishes a committed suffix via paste before composing. System candidate selection and keyboard graphics remain unverified.
