# OpenBitFun Mobile implementation progress

Updated 2026-12-14. The product implementation lives in `src/apps/mobile/ai-messenger`. UI claims in this log distinguish simulator results from code that has not been verified in a running app.

## Product baseline

The ongoing goal includes the [Agent Native page decisions and acceptance criteria](AGENT_NATIVE.md). Every default path starts from a user outcome. Resources remain available as explicit overrides and evidence. Preserve access boundaries and surface actual results only. This supersedes earlier object-based navigation decisions.

- Keep the primary tabs **对话 / 此刻 / 我的**. Chat is the user's expression and delegation surface. 此刻 presents useful changes, decisions, and delivered work. 我的 manages identity, the assistant, memory, connections, and permissions.
- Treat conversation, proactive updates, long-term attention, memory, and task execution as connected capabilities of one Personal Agent.
- Carry desktop context into relevant conversations, updates, evidence, authorization, and task continuation. Keep the underlying agent runtime terminology out of routine user flows.
- Do not make notes the main first-use path. Support managed setup and BYO setup, and keep useful local capabilities available while the model is unconfigured.
- Express Bifang's personality through remembered preferences, consistent behavior, considered initiative, and a continuing relationship.

## Delivery and conversation continuation · 2026-12-14

- Chat and 此刻 share a delivery preview. It uses the published kind and summary when available. The default 动态 view shows one recent delivery after pending approvals. 交付 retains the full archive. This adds no unread or execution status.
- The reading page opens with the document title and source conversation. It preserves paragraphs and headings, skips a repeated leading title, and keeps 继续对话 available in the header. Missing sources cannot be opened. Images and links in the body remain literal text.
- Simulator path in `Artifact.ios.test.tsx`: open the topic, enter an unsent draft, read its delivery, return, switch to another conversation, then open the delivery from both 动态 and 交付. Scroll the document and use 继续对话 to restore the source conversation and its draft. Passed in light mode and dark accessibility-large on iOS 26.3 using the production UI and an isolated published-event fixture.
- [Before and after screenshots](review-v2/implementation-2026-12-14). Automated layout assertions and screenshot text recognition verified the reading order, first-paragraph placement and the pinned action. Visual judgment and smaller-screen coverage remain open. The fixture does not verify hosted publication or desktop execution.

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

1. P0 · Keep permission and delivery states consistent with actual actions. Verify the live desktop receipt and the schedule / cancel loop for local reminders. No connected desktop action has been exercised.
2. P1 · Verify native notification timing, return from system settings and delayed cancellation. Check a denied notification permission with previously scheduled reminders.
3. P1 · Improve source clarity and recovery. Show a verified work title when available. Keep precise scope visible for a write. Do not infer the target from adjacent messages.
4. P1 · Check real keyboard candidate selection and continuity after authentication. Standard text and narrow-screen dark mode are the regular visual checks. Use increased text size for targeted overflow checks.

## Design decisions and tradeoffs

- Conversation history is virtualized with the NSH native `List`. Message identity is the list key. Reading position is keyed by conversation ID and the first visible message. This improves long histories while preserving viewport stability.
- Reading anchors persist conversation and message IDs plus a bounded pixel offset in a separate NSH storage entry. Unsent draft text stays in process memory. Logout clears the anchors and drafts. The composer cursor remains unpersisted.
- The composer uses a single-row presentation until content needs more room, then grows in place. At its cap, the native multiline input keeps its own scrolling. A dedicated explicit send control avoids confusing Return with Send on iOS.
- Simulator checks are the current acceptance surface. No result in this iteration claims physical-device behavior.

## Validation and environment

- iOS Simulator 26.3, iPhone 17 Pro Max. Formal entry run with `nsh test App.ios.test.tsx --target ios` and `nsh test History.ios.test.tsx --target ios`.
- Xcode is installed outside the active command-line-tools selection. Simulator commands must set `DEVELOPER_DIR="$HOME/Applications/Xcode-26.3/Xcode.app/Contents/Developer"`. No repository build configuration was changed to compensate.
- A history test run overlapped with the full chat suite and timed out while both used the same simulator. Rerunning the history test sequentially passed in 13.7 seconds.
- The task form has no execution or receipt binding. Physical-device verification is deferred because the user asked to use the simulator.

## Next iteration

Verify the native notification lifecycle and improve desktop source clarity during interrupted work. Live hosted access, real device delivery and connected desktop approvals remain unverified.

## Production onboarding and model selection · 2026-12-12

- Corrected the earlier return-path result. The Welcome harness bypassed the production root. Both Welcome tests now open App.tsx. Opening BYO leaves the welcome choice intact until the user saves or chooses to browse. From chat, Back returns to chat. The profile login button opens account settings even with a configured BYO model.
- Signing in does not save a provider or overwrite BYO. The managed setup offers explicit activation with local configuration. A credential does not establish plan eligibility or connectivity. Login failures use short recovery guidance. Signing out reloads the model configuration.
- Mask secrets, save only the visible mode, require fresh credentials for changed endpoints, and offer connection testing only for the unchanged active configuration. Initial setup uses a single save action. Three domain tests cover mode isolation, validation and test eligibility.
- iOS 26.3 dedicated 16e simulator. [Welcome before](review-v2/implementation-2026-12-12/managed-byo-onboarding/welcome.png), [after](review-v2/implementation-2026-12-12/managed-byo-onboarding/01-welcome.jpg), [dark](review-v2/implementation-2026-12-12/managed-byo-onboarding/01-welcome-dark.jpg). Open BYO, expand advanced fields, go back, reopen, switch to managed, go back and browse. [Managed before](review-v2/implementation-2026-12-12/managed-byo-onboarding/managed-before.jpg) showed the wrong provider. [Managed after](review-v2/implementation-2026-12-12/managed-byo-onboarding/01-welcome-managed-setup.jpg) keeps technical fields in settings. [BYO](review-v2/implementation-2026-12-12/managed-byo-onboarding/01-welcome-byo-setup.jpg) wraps to two columns at accessibility-large to fix split words ([before](review-v2/implementation-2026-12-12/managed-byo-onboarding/large-before.jpg), [after](review-v2/implementation-2026-12-12/managed-byo-onboarding/01-welcome-byo-setup-dark.jpg)).
- Welcome 2/2 light and dark accessibility-large, App 5/5, Composer 1/1, TaskDetail 4/4. History failed at initial position before any gesture. Root checks passed 20 UI, 47 domain, 3 theme/contract and color audit. NSH check and build passed. Real OAuth, sign-out, hosted entitlement and provider responses were not exercised. The tests save local placeholder input without contacting a provider.

## Managed and BYO first-use setup · 2026-12-12

- Reworked the formal Welcome screen around the Personal Agent relationship. The primary choice starts OpenBitFun sign-in. There is no managed entitlement check. The second choice opens the real model setup flow for a user's own provider. Browsing the workspace remains available without implying that chat works before a model is ready. The self-hosted Relay address remains under account settings.
- Added an onboarding presentation to the existing model screen. It starts with provider selection and the API key. Endpoint and model overrides stay behind an explicit advanced disclosure. Saving a ready BYO config returns to the workspace. Model setup entry points from an unconfigured chat use the same simplified flow and preserve the unsent draft.
- The first version inferred service availability from missing local configuration. The follow-up below corrects that inference. The managed provider still needs a real account-issued token. This work does not provision hosted access or claim a successful hosted response.
- iOS Simulator 26.3, dedicated clean iPhone 16e. A test-only navigation root returned from Welcome → BYO → advanced settings, with no endpoint/model fields visible until expanded. Captures are in [the onboarding evidence folder](review-v2/implementation-2026-12-12/managed-byo-onboarding/). The formal App suite passed 5/5, Composer 1/1, History 1/1 after one initial-position flake on the first run, TaskDetail 4/4, and Welcome 1/1. History's retry passed unchanged.
- Root `pnpm run check`, NSH `nsh check .`, and `nsh build` passed. The model-save E2E confirms the BYO key is not echoed and the chat draft remains available after setup. No real hosted login or provider response was exercised.
- The BYO screen still offers several provider presets at once. A later visual pass should assess narrow screens and larger text. Hosted plan availability and privacy language require a service contract before they can be made more specific.

## Chat continuity and checklist verification · 2026-12-12

- The iPhone 16e simulator passed App (6) and Composer (1). The keyboard area is excluded from NSH screenshots. Chinese text insertion does not prove marked-text composition.
- History uses the real app shell with a test-only history and incoming events. Scroll above the latest message, receive two updates, switch to the 500-message topic, toggle the checklist, switch away and back, then uncheck it. Return to the reading line, visit New Task and finally jump to the streamed reply. See [earlier history](review-v2/implementation-2026-12-12/07-before.jpg), [reading](review-v2/implementation-2026-12-12/07-reading.jpg), [return](review-v2/implementation-2026-12-12/08-return.jpg) and [checklist](review-v2/implementation-2026-12-12/11-checklist.jpg).
- The extended History test timed out once on initial positioning on iPhone 16e. Two subsequent 16e runs and one 17 Pro Max run passed. The v3 live archive round trip is covered with in-memory storage and a renderable checklist. A forced native process termination and relaunch was not exercised.

## Live permission requests in 对话 and 此刻 · 2026-12-12

- Added one approval card used in both surfaces. It names the concrete action, computer or local resource, purpose, supplied action summary, expiry, and source conversation. This replaces the raw `write` label as the main action description. Requests sort by the soonest expiry. The 此刻 badge counts active native requests and an available reply, not dormant local tasks.
- Approval controls call the native runtime once and show a pending confirmation state. A native error leaves the request open and explains that the outcome is unknown. The user can inspect the source conversation. A request past its expiry loses its controls in both places. Restart reconciliation closes archived permission messages as interrupted because native request handles are process-local.
- The review harness uses a short-lived, explicitly test-only approval, then removes its controls. It cannot approve a native operation. Native tests for explicit approval or denial and offline-target rejection passed.
- Approval E2E passed in light and dark appearance at accessibility-large text on iPhone 16e. The buttons remain above the tab bar. The iOS 26 header already carries the active page name, so 此刻 and 我的 no longer repeat that title inside the page. See [此刻 before removing the duplicate title](review-v2/implementation-2026-12-12/03-now-tab-before.jpg), [approval before the header change](review-v2/implementation-2026-12-12/16-approval-before-header-dark.jpg), [approval in 此刻](review-v2/implementation-2026-12-12/16-approval-now.jpg), [dark approval](review-v2/implementation-2026-12-12/16-approval-now-dark.jpg), [expired request](review-v2/implementation-2026-12-12/17-approval-expired.jpg), and [dark expired request](review-v2/implementation-2026-12-12/17-approval-expired-dark.jpg).
- Approval outcome confirmation still depends on the native event bridge. If the decision call fails before a resolution event arrives, the card stays pending until another event or expiry. Automatic reconciliation against a restarted native process is not available.
- The complete iPhone 16e suite passed serially: App 6, Composer 1, History 1, TaskDetail 4. Root checks passed UI 20, domain 42, theme and contract 3 plus color audit. `nsh check .`, `nsh build`, and native approval tests passed. No physical device was used.

## Reading position archive · 2026-12-12

- Store only conversation ID, first visible message ID, last-read message ID and pixel offset in `bifang.chat.reading.v1`. The chat archive never receives composer drafts. The archive caps saved threads at 40, validates loaded IDs and offsets, and reports local read or write failures.
- Flush the coalesced write on backgrounding. Load reading anchors before the home screen becomes available. Returning to latest and signing out remove saved anchors. When an anchor message was removed, fall back to the last-read message if it still exists, then return to latest if both IDs are gone.
- The iPhone 16e History E2E scrolls the 60-message thread, flushes to the real NSH Storage, creates a fresh archive instance, reloads the position, and checks that the same message returns within 2 screen points of its saved vertical position. The larger History flow also verifies reading through incoming messages, switching topics, and opening and closing task details. The screenshot [records the archive reload step](review-v2/implementation-2026-12-12/20-reading-restored-test.jpg). It includes controls from the test fixture and is not a product screenshot.
- Domain tests verify a new archive instance restores positions, drafts do not enter the stored record, malformed positions are rejected, logout removes a thread position, and the 40-thread bound is enforced. The full iPhone 16e suite passed serially: App 6, Composer 1, History 1, TaskDetail 4. Root checks passed UI 20, domain 44, theme and contract 3 plus color audit. `nsh check .` and `nsh build` passed.
- NSH's test runner isolates separate test cases' local storage, so the simulator scenario reloads a newly created archive within the same app test. The app loads the persistent NSH storage during startup. A forced process termination and relaunch was not exercised in this simulator run.

## Structured checklist readability · 2026-12-12

- GenUI checklist cards summarize completion next to the title. Each item now uses a 24-point checkbox with a full-width row at least 48 points high, replacing the 14-point text glyph as the only control affordance.
- History passed on the iPhone 16e simulator. It checks row height and width, the 0/1 to 1/1 progress change, preservation across conversation switches, and the return to 0/1 after unchecking. The [simulator capture](review-v2/implementation-2026-12-12/11-checklist-final.jpg) includes the test harness controls.

## Task drafts and conversation handoff · 2026-12-12

- The form and proposal previously entered a local running or approval state without submitting to the native agent. They now create a local draft. Only explicit saves enter the v3 archive. The ordinary chat input remains in memory. Users can add requirements, hide or restore a draft in 此刻 and carry it to the original private thread for review. An existing chat draft is preserved. A repeated handoff of the same trailing text adds no duplicate.
- Retired the template completion action and local-only execution controls from the official detail screen. Older records remain readable. A selected computer contributes a visible name to the editable request. No permission or execution is inferred from it. Native approval decisions and native published documents remain independent. Sending an edited request does not update the saved draft or establish task progress. Linking turns and deliveries to tasks needs an explicit native identity contract.
- Simulator path on iPhone 16e with iOS 26.3, using NSH 0.9.0. Start with an unsent message, press +, save, add a requirement, hide, reopen from chat, restore, visit 此刻, append to the original message and try to send before model setup. A separate test converts a topic message into a draft using the test-only history. Both passed in light and dark with the latter using accessibility-large. The simulator settings were restored. Footer visibility is asserted during entry and review. App passed 6/6. Root checks passed 20 UI, 41 domain, 3 theme and contract tests, and the color audit. NSH check and build passed.
- Evidence includes the [intermediate local-only status](review-v2/implementation-2026-12-12/task-intermediate.jpg), [form](review-v2/implementation-2026-12-12/12-task-form.jpg), [detail](review-v2/implementation-2026-12-12/13-task-detail.jpg), [handoff](review-v2/implementation-2026-12-12/14-task-chat.jpg), [此刻](review-v2/implementation-2026-12-12/15-task-now.jpg) and [large-text detail](review-v2/implementation-2026-12-12/13-task-detail-dark.jpg). The first capture was taken after removing the demo button. Device replacement and offline conditions were tested in domain code only.

## Multiline Chinese input · 2026-12-12

- The send button dims and rejects submission while text is marked. Stop generation remains available. The composer buffers edits until composition ends because UIKit delivers the final edit before the end event.
- Composer passed on iPhone 16e and 17 Pro Max. Starting without a model, insert a newline, paste two lines, [compose pinyin](review-v2/implementation-2026-12-12/18-ime-composition.jpg), cancel, check the exact draft, paste committed Chinese, visit New Task and [return](review-v2/implementation-2026-12-12/19-ime-restored.jpg). The original height and clearing checks still run. TaskDetail passed serially on 16e. NSH check passed.
- NSH typing can leave the last character marked. The test establishes a committed suffix via paste before composing. System candidate selection and keyboard graphics remain unverified.

## Initial chat positioning · 2026-12-12

- Reproduced an initial History timeout with the latest control visible before the first gesture. Guard automatic list measurements during the first two frames of opening a conversation without a saved anchor. A drag immediately takes precedence. Saved reading lines use the existing restoration path.
- History passed three consecutive runs on the dedicated iPhone 16e iOS 26.3 simulator after the final change. The test now checks that neither the 60-message nor the 500-message thread initially shows the latest control. It also checks updates during reading, a task round trip, streaming, scrolling to latest, and persisted anchor reload within two points. The [initial view](review-v2/implementation-2026-12-12/history-start.jpg) contains test controls. NSH check and build passed. Other refresh rates and assistive scrolling remain unverified.

## Recovering a failed model reply · 2026-12-12

- A rejected local connection exposed an English transport exception and the full request URL in the conversation. Failed replies now retain partial text, name the model and offer settings or editing. Re-editing restores the original request or explicitly appends it to the current draft. It never submits. Unknown execution results ask for verification without a resend control.
- Associate the native send receipt with the exact user message. A receipt arriving after completion can fill in the reference without reviving the stream. A failed start annotates the user's message. Late text and tool updates cannot restart settled replies. Raw native exceptions are no longer copied into new chat records. The provider SDK still emits diagnostic logs with the endpoint.
- Formal App.tsx, dedicated iOS 26.3 simulator. Configure an unreachable loopback endpoint and a test-only value, send a Chinese request, append to a newer draft, test the saved connection in settings, return, clear and re-edit. [Before](review-v2/implementation-2026-12-12/model-failure-before.jpg), [after](review-v2/implementation-2026-12-12/model-failure.jpg), [restored](review-v2/implementation-2026-12-12/model-failure-edit.jpg), [dark accessibility-large](review-v2/implementation-2026-12-12/model-failure-dark.jpg) and [dark restored](review-v2/implementation-2026-12-12/model-failure-edit-dark.jpg). The input and actions remain visible. NSH screenshots omit the system keyboard.
- Final serial simulator run passed ModelFailure 1, Welcome 2, App 5, Composer 1, History 1 and TaskDetail 4. Root checks passed 20 UI, 49 domain, 3 theme and contract tests and the color audit. NSH check and build passed. Start failure, late receipt, partial reply and unknown outcome were tested in domain code. No external provider, hosted account, desktop execution or physical device was involved.

## Composer isolation · 2026-12-14

- Reproduced marked pinyin and a seven-line draft remaining visible under the primary conversation header. Mount the native editor per thread and ignore stale edits and send callbacks. Let iOS finish composition in the original topic, including any literal suffix it commits on dismissal.
- In `Composer.ios.test.tsx`, switch between two drafts during composition, check send availability and restored height, edit again and revisit both threads. [Before](review-v2/implementation-2026-12-14/composer-before.jpg) and [after](review-v2/implementation-2026-12-14/composer-short.jpg) were checked with OCR and input assertions. All 16 iOS simulator cases passed. Root checks and NSH check/build passed. Candidate selection with the system keyboard, cursor placement and manual visual inspection remain unverified.

## Private quote handoff · 2026-12-14

- Reproduced the loss of a pre-existing primary draft when quoting a direct message without a model. The same action with a configured model previously sent the quotation immediately. Both paths now prepare an editable draft. The action clearly names the destination. Appending an identical trailing quotation twice leaves a single copy.
- `Quote.ios.test.tsx` uses an isolated incoming message. Type in both conversations, quote twice and check both drafts. Passed on iOS in light and dark accessibility-large, along with the two composer regressions, root checks and NSH check/build. [Before](review-v2/implementation-2026-12-14/quote-before.jpg) and [after](review-v2/implementation-2026-12-14/quote-draft.jpg) checked via OCR. No external message or model request was made. Live account delivery remains unverified.

## Direct send recovery · 2026-12-14

- Keep the direct draft pending a delivered or queued receipt. Disable duplicate submits in that thread. Clear only the unchanged text and ignore replies after session reset. Surface failed messages and avoid exposing native error strings in the send preview.
- [Signed-out simulator result](review-v2/implementation-2026-12-14/direct-signed-out.jpg). Verified the exact multiline draft remains and no outgoing bubble appears. Quote, Composer, App and ModelFailure passed (10 cases), as did root checks and NSH check/build. No live contact was messaged. Pending edits, lost receipts and offline delivery remain to be verified against the transport.

## 此刻 hierarchy · 2026-12-14

- Kept permission decisions first. Show the two latest results in descending order with local dates and times, and keep the complete list in 交付. Two is a layout choice for phone screens. There is no implied unread state. Drafts now use compact rows with their device context. Original objectives remain in detail.
- Reviewed simulator captures [before](review-v2/implementation-2026-12-14/now-before.jpg), [after](review-v2/implementation-2026-12-14/now-light.jpg) and [dark with larger type](review-v2/implementation-2026-12-14/now-dark.jpg). In the isolated mixed feed, the second result now appears above the draft. Large type requires scrolling to the draft. Now.ios.test.tsx verifies opening the second result, inspecting the older archive and scrolling to open a draft.
- Now passed in both settings. TaskDetail, Artifact and App passed 10 cases including expiry, handoff and empty states. Root checks, NSH check and build passed. Live delivery and smaller screens remain open. Next priority is preventing accidental loss of saved notes.

## Memory removal · 2026-12-14

- Reproduced immediate loss of a test note. Both entry points now use the same row and native confirmation, with note text above source and a 44 pt minimum action target. The confirmation explains that the note disappears from both views and original conversations remain.
- Memory.ios.test.tsx adds a note in 我的 → 记忆 → 备忘, cancels removal there and in 此刻, confirms removal in 此刻, and checks the memory list. Passed light and dark accessibility-large. The test driver answers the dialog. Its native presentation and OS keyboard are outside these captures. Reviewed [before](review-v2/implementation-2026-12-14/memory-before.jpg), [light](review-v2/implementation-2026-12-14/memory-light.jpg), [dark](review-v2/implementation-2026-12-14/memory-dark.jpg). Root checks and NSH check/build passed.
- Next focus is small-screen text scaling and chat recovery for uncertain computer actions.

## Interrupted work · 2026-12-14

- A dispatched command without a definitive result used to show an unusable recovery action in every thread. Only succeeded and failed journal entries can now bypass the decision when reconciliation is required. No raw tool name or native error is shown. 此刻 links to the original topic at its latest message, replacing the saved reading position only when following that link. Normal topic switches retain their reading positions.
- Recovery.ios.test.tsx on a dedicated iPhone SE (3rd generation) simulator, iOS 26.3. Open 此刻, follow the topic, cancel, choose incomplete, observe a real native rejection for an isolated missing turn, then switch topics. Passed light and dark accessibility-large. The first large-type failure layout clipped the title, so the failure replaces the explanation. [Before](review-v2/implementation-2026-12-14/recovery-before.jpg), [topic](review-v2/implementation-2026-12-14/recovery-light.jpg), [dark failure](review-v2/implementation-2026-12-14/recovery-dark.jpg), [entry](review-v2/implementation-2026-12-14/recovery-now.jpg).
- NSH check/build, root checks and Now, History, TaskDetail and ModelFailure passed. The driver answers native dialogs. Successful resume with a real computer and real authorization remains open. The recovery record lacks a device name or command preview. Do not infer these from adjacent messages. Next verify small-screen composition.

## Chat with the keyboard open · 2026-12-14

- Use one header row while typing, retaining the recipient and adding a 44 pt keyboard dismissal target. On the SE the two-line result title becomes readable above the long draft. [Before](review-v2/implementation-2026-12-14/se-before.jpg) and [after](review-v2/implementation-2026-12-14/se-after.jpg) exclude the OS keyboard.
- Composer passed three cases on iPhone SE accessibility-large in dark mode. Verified draft and tab restoration, marked-text send protection, thread isolation, and Enter at the end of committed Chinese text. The selector-based submit step sometimes inserted a newline mid-phrase. The focused keyboard Enter test preserved the full phrase and appended a newline. System Chinese candidate selection remains unverified. Default simulator Composer (first two cases), History, Now, Quote, NSH check/build and root checks passed.

## Conversation drawer · 2026-12-14

- Reproduced 1 unread appearing as 3 when two history messages loaded after the thread summary. Track the sequence covered by that count separately from the newest arrival. Accept updated counts from current snapshots. Defer read acknowledgement until the destination chat has the latest message.
- Draft markers preserve the incoming preview without copying unsent content into the drawer. The visible badge caps at 99+ and its accessibility label keeps the full count.
- Threads.ios.test.tsx opens a mixed drawer, reads a private conversation, clears its draft and restores the other topic. Verified with isolated history in light mode and SE dark accessibility-large. Reviewed [before](review-v2/implementation-2026-12-14/threads-before.jpg), [after](review-v2/implementation-2026-12-14/threads-after.jpg), [dark](review-v2/implementation-2026-12-14/threads-dark.jpg). Quote, Composer, History, Artifact, Recovery, root checks and NSH check/build passed. Live multi-device read receipts and stale offline snapshots remain unverified.

- Follow-up regression reproduced an older snapshot restoring two already-read messages. For an unchanged positive sequence the count can now only decrease. The next sequence may raise it again. Domain regression, Threads simulator path, root checks and NSH build passed.

## Structured message actions · 2026-12-14

- Reproduced a disabled reading action after returning from a document and missing progress for grouped checklists. Reading now stays available for documents in the originating conversation. Memory and proposal actions reflect existing records. Ambiguous duplicate action or checklist IDs fall back to text.
- Card.ios.test.tsx uses an isolated structured message. Check an item, open the document twice, create a proposal, switch to 此刻 and return. Passed light and dark SE accessibility-large. Reviewed [before](review-v2/implementation-2026-12-14/card-before-return.jpg), [after](review-v2/implementation-2026-12-14/card-after.jpg) and [dark](review-v2/implementation-2026-12-14/card-dark.jpg). The fixed-size checkmark stays inside its box at large type. History, TaskDetail, Artifact, Memory and root checks passed. Native memory persistence still needs separate verification.

## Memory write acknowledgement · 2026-12-14

- Memory changes now wait for the native operation before committing to the list and archive. Pending writes block duplicate taps on the same record. A deleted proposal no longer claims the memory is saved. Web keeps its existing local archive path.
- MemoryProposal.ios.test.tsx seeds a proposal, accepts it, reads its exact ID, scope and text through the native bridge, deletes it in settings, checks native absence and revisits the original conversation. The top-right read control is test-only. Reviewed [before deletion fix](review-v2/implementation-2026-12-14/mem-deleted-before.jpg), [after](review-v2/implementation-2026-12-14/mem-deleted-after.jpg), [proposal](review-v2/implementation-2026-12-14/mem-proposal-after.jpg) and [dark SE](review-v2/implementation-2026-12-14/mem-proposal-dark.jpg). Memory, Card, App and History, NSH check/build and root checks passed. This verifies same-process native reads. Cold restart and failure recovery remain separate checks.

## Memory retry and scope · 2026-12-14

- Settings exposes the category and shared scope before saving. An unchanged retry keeps its original ID. GenUI distinguishes deletion from saving. Reviewed [before](review-v2/implementation-2026-12-14/memory-scope-before.jpg), [after](review-v2/implementation-2026-12-14/memory-note.jpg), [retry](review-v2/implementation-2026-12-14/mem-retry-light.jpg) and [small dark](review-v2/implementation-2026-12-14/mem-retry-dark.jpg).
- MemoryFailure.ios.test.tsx injects the first save and delete errors at the persistence boundary. Retry uses the native bridge. Editing during delayed save preserves the new input. Both simulators passed, along with Memory, MemoryProposal, Card, root checks and NSH check/build. No physical storage failure induced. Default type is the visual reference, with targeted accessibility checks for critical controls.
- Remaining risk is stale archive data after native deletion. Check how to reconcile confirmed native records without discarding legacy local data.

## Memory archive reconciliation · 2026-12-14

- Successful native saves and list reads mark confirmed rows. Startup reconciles these against a successful full list, including an empty list. Failed reads, Web and legacy unconfirmed records retain their local data.
- Serialized stale archive regression passed for empty and partial remaining sets. Root checks (20 + 57 + 3), color audit, NSH check/build and MemoryProposal iOS E2E passed. A process kill between the native and archive writes has not been reproduced on iOS. Next inspect editing and leaving the outbound draft preview.

## Outbound preview · 2026-12-14

- Reproduced a clipped send button with a long display name and lost edits on return. The recipient now has a dedicated row with the login when available. The source card and preview share edits keyed by account, thread, peer and source message. Session reset clears this transient state. No additional unsent text is archived.
- Uncommitted IME input disables sending. Recheck account and recipient at submission. Unknown results retain the draft and link to the conversation. Resending requires confirmation. Acknowledged submissions are labelled submitted since the outbox can queue offline.
- Outbound.ios.test.tsx opens a seeded suggestion, composes, edits, returns, reopens, simulates a lost acknowledgement, cancels and confirms retry. The test transport accepts only the expected body and thread. No real message sent. Passed light and dark SE, Quote, Threads, root checks and NSH check/build. Reviewed [before](review-v2/implementation-2026-12-14/outbound-before.jpg), [after](review-v2/implementation-2026-12-14/outbound-light.jpg), [dark](review-v2/implementation-2026-12-14/outbound-dark.jpg) and [pending verification](review-v2/implementation-2026-12-14/outbound-card.jpg).
- Remaining P1 work includes the ordinary direct composer retry path and distinction between rejected and unknown submissions. Restart loses transient edits and preview status. Real relay delivery remains unverified.

## Direct retry identity · 2026-12-14

- Both send paths now supply a stable client message ID to the bridge on unchanged retries. Edited message bodies receive a fresh ID. Ordinary direct chat asks for confirmation after an unknown result and keeps the draft on cancellation.
- Outbound tests passed on both simulators with transport assertions for preserved and replaced IDs. Quote, root checks, NSH check and build passed. This covers client behavior only. Live server deduplication and reconnect ordering need separate evidence.

## Late message receipts · 2026-12-14

- Reproduced a delivered message reverting to queued while its draft still invited a retry. The reducer and SQLite now preserve delivered state and server sequence. A matching queued or delivered record clears the uncertain send prompt and only clears an unchanged draft. The source suggestion reflects submission. Queue status stays on its message, without a second global error banner.
- Receipt.ios.test.tsx exercises a delayed confirmation followed by stale queue data, a queue update with intervening edits, and a delayed preview confirmation. Passed on both simulators. [Before](review-v2/implementation-2026-12-14/receipt-before.jpg), [after](review-v2/implementation-2026-12-14/receipt-light.jpg), [queued with new draft](review-v2/implementation-2026-12-14/receipt-queue.jpg). 排队 and 回执 are test controls injecting reducer events. The native in-memory SQLite regression passed separately. No live relay or physical reconnect was exercised.
- Outbound, Quote, Threads, NSH check/build, root checks (20 + 58 + 3) and color audits passed. Next verify account changes during sync and remove remaining ambiguous send states.

## Contact lookup · 2026-12-14

- Reproduced a delayed result opening a private conversation after drawer dismissal and a raw transport error in the drawer. Closing the drawer, changing input or changing creation mode invalidates navigation. Lookup and history responses check account and session before applying data. Closing the drawer does not cancel a server request already made.
- Contact.ios.test.tsx covers lookup success, error with retained input, dismissal and simulated account change during lookup. Reviewed [before](review-v2/implementation-2026-12-14/contact-before.jpg) and [after](review-v2/implementation-2026-12-14/contact-after.jpg). Standard iOS simulator, Threads, root and NSH checks/build passed. Transport isolated. Background sync account changes and persisted account separation still need dedicated evidence.

## Computer session references · 2026-12-14

- 此刻 → 设备 → 查看会话 → 引用 appends a question to the primary Bifang draft. Only the computer name, workspace basename and visible title are quoted. The user can edit before sending. This does not read message bodies or resume execution. Account settings retain their read-only list.
- Computer.ios.test.tsx uses an isolated session provider with a failed request, retry, mismatched device, Windows path and an existing draft. Repeating the reference leaves the draft unchanged. Standard and SE dark simulator passed. Reviewed [before](review-v2/implementation-2026-12-14/computer-before.jpg), [after](review-v2/implementation-2026-12-14/computer-light.jpg), [dark](review-v2/implementation-2026-12-14/computer-dark.jpg) and [draft](review-v2/implementation-2026-12-14/computer-draft-light.jpg). Now, TaskDetail, Quote, root checks and NSH check/build passed.
- Real desktop session retrieval, title disambiguation and permission-gated follow-up remain unverified. Next check device presence freshness and interrupted access.

## Computer presence freshness · 2026-12-14

- Cached computer names remain visible after refresh failure. Current presence, capability summaries and session lookup wait for fresh data. Computer.ios.test.tsx injected failure and recovery in the standard simulator. Reviewed [before](review-v2/implementation-2026-12-14/stale-before.jpg) and [after](review-v2/implementation-2026-12-14/stale-after.jpg). Now, App, root checks and NSH check/build passed.
- Design direction under discussion is to prioritize work outcomes and requests in chat and 此刻. Keep manual source lookup collapsed for now. Automatic identification of the intended desktop context is unverified.

## One 此刻 feed · 2026-12-14

- Removed the 动态 / 设备 / 交付 segments. Decisions and recovery come first. A live response links to its originating goal, with duplicate approval suppression. Pending reminders use native data. Results expand in place and inactive records stay under 留待继续.
- Manual desktop browsing, title filtering and reference moved to 我的 → 账号与电脑. No lookup until the user chooses search or browse. Same-device title and workspace filtering excludes summaries and paths. Show three matches first, then expand on demand.
- [Before](review-v2/implementation-2026-12-14/now-goals-before.jpg), [light](review-v2/implementation-2026-12-14/now-goals-light.jpg), [dark](review-v2/implementation-2026-12-14/now-goals-dark.jpg), [empty](review-v2/implementation-2026-12-14/03-now-tab.jpg), [manual lookup](review-v2/implementation-2026-12-14/work-match.jpg). Isolated stream and desktop data on both simulators. Now, Computer, App, Memory, Artifact, TaskDetail, Card, Recovery, root checks and NSH check/build passed. Pending native reminder timing, live services and long-running subscriptions remain unverified.

## Goal-directed desktop lookup · 2026-12-14

- The existing read tool accepts optional title and workspace keywords, filters locally and returns up to three candidate references plus a more-results flag. A full list remains available for explicit browsing. The model receives no preview, steps or workspace path through title lookup. Native access checks and write approvals are unchanged.
- The assistant instructions distinguish presence checks, goal-driven lookup, ambiguous sources, digest reads and writes. The model selects tool arguments. Prompt adherence and live relevance are unverified. The directory fetch still receives the host projection before local filtering.
- All 24 native library tests passed, including isolated title filtering, digest and write-denial coverage. NSH check/build, Now and Computer simulator flows passed. The simulator uses injected data and does not exercise a production model.

## Goal-first delegation · 2026-12-14

- Ordinary chat remains the primary entry. The optional composer expansion requires only the desired outcome, with a direct return to the original conversation. It does not create a task, send automatically or overwrite the existing draft. A separate save action preserves the local draft path. Titles and explicit device constraints are optional. Untitled drafts avoid repeating the goal in cards and detail.
- [Before](review-v2/implementation-2026-12-14/goal-form-before.jpg), [after](review-v2/implementation-2026-12-14/goal-form-light.jpg), [SE dark](review-v2/implementation-2026-12-14/goal-form-dark.jpg). Formal App passed six cases on both simulators. TaskDetail, Card and History passed. Composer's dismissal case failed with a hardware keyboard connected on both simulators. Temporarily toggling Simulator I/O → Keyboard → Connect Hardware Keyboard on the SE allowed all three Composer checks to pass. Toggled back afterwards. The system keyboard itself is omitted from NSH captures. Root checks (20 + 60 + 3), audit and NSH check/build passed.
- Next verify interrupted work and evidence when desktop context is missing or ambiguous. Live model tool selection, cross-device execution, long-term monitoring and reminder timing are open.

## Confirming a delegated answer · 2026-12-14

- A confirmation in 此刻 shows the originating request only when the response links to it in the same conversation. Sending a refusal to the computer is distinct from declining the delegation. Legacy decisions with unknown intent cannot be approved. The native command and preview share a decision parser, including confirm and reject aliases. Approval acknowledges consent only. A closed channel cannot emit success.
- Reproduced [wrong history position](review-v2/implementation-2026-12-14/decision-chat-before.jpg). 此刻 → [decision](review-v2/implementation-2026-12-14/decision-light.jpg) → [original approval](review-v2/implementation-2026-12-14/decision-chat-light.jpg) → latest now works with 60 messages on either side and a stale bookmark. [SE dark](review-v2/implementation-2026-12-14/decision-dark.jpg) and [chat](review-v2/implementation-2026-12-14/decision-chat-dark.jpg).
- Decision passed on both simulators. TaskDetail, History, Recovery and Now passed on standard iOS. 26 native tests, 20 design, 61 domain, 3 theme/contract, color audit and NSH check/build passed. The simulator used isolated requests and a missing native request for failure. No external decision sent. Live desktop receipt and readable source titles remain open.

## Honest notification and local record controls · 2026-12-14

- 我的 → 通知与数据 previously offered three switches with no delivery mechanism. It now reads iOS notification authorization on entry and foreground without requesting permission. Approval and delivery updates are in-app only. Removed three unscheduled built-in routines from production initialization and from the live archive on load/save. No user-defined routines were removed.
- 清除本机对话记录 explains loss of unsynced drafts, tasks and local results. It keeps appearance, memory, device state and message sequence. Guard against interrupting active requests, pending decisions, in-progress sends, memory writes and visible recovery. This action does not clear model history or remote records.
- [Before](review-v2/implementation-2026-12-14/notifications-before.jpg), [after](review-v2/implementation-2026-12-14/notifications-light.jpg), [SE dark](review-v2/implementation-2026-12-14/notifications-dark.jpg), [confirmation](review-v2/implementation-2026-12-14/notifications-confirm-light.jpg), [SE confirmation](review-v2/implementation-2026-12-14/notifications-confirm-dark.jpg). Both simulators reported 尚未申请 via the native settings API. Tested cancel and a fixture with pending recovery. No user records deleted. Data retention tested in domain code. Denied, authorized and notification delivery remain unverified.
- Notifications passed on both simulators. App, Now, Recovery and ModelFailure passed on standard iOS. 26 native, 20 design, 63 domain, 3 theme/contract, color audit and NSH check/build passed.

## Live reminders in 此刻 · 2026-12-14

- The native reminder tool finishing invalidates the open feed. Re-read system requests even on failure. An approval alone never inserts a reminder. On read failure the previous items and empty-state reassurance are suppressed. A retry restores the current list. Cancellation always re-reads it.
- Reminder.ios.test.tsx reproduced a contradictory error and empty state before the fix. With an isolated reminder source and revision trigger, verified failure → retry → empty → new reminder without switching tabs → failed cancellation → retry → empty on [standard iOS](review-v2/implementation-2026-12-14/reminder-light.jpg) and [dark SE](review-v2/implementation-2026-12-14/reminder-dark.jpg). The test does not deliver a notification or drive a live model. Now, Notifications, Decision, root checks and NSH check/build passed.

## Interrupted work and delivery evidence · 2026-12-14

- 此刻 → original topic → 查看原授权 → 确认核对结果. Show the original goal only via its linked request. A prior approval contributes device name and instruction only if conversation, turn, tool, call ID and approved status match uniquely. Existing archives without call IDs keep their separate approval history. No new message bodies are exported from the SDK or fetched from computers.
- Separate receiving an instruction from completing the work, including the result sent back to the assistant. Validate target, command and call when reading the local write journal. Recovery checks the saved session, turn and pending call and cannot create a replacement session. If the outcome is uncertain, the user can leave it unresolved. The underlying journal still lacks an independent payload fingerprint.
- [Before in 此刻](review-v2/implementation-2026-12-14/resume-now-before.jpg) and [chat](review-v2/implementation-2026-12-14/resume-topic-before.jpg). The first linked version [repeated the instruction](review-v2/implementation-2026-12-14/resume-duplicate.jpg). Consolidated the receipt and the empty interrupted reply while recovery is pending. [Final feed](review-v2/implementation-2026-12-14/resume-now-light.jpg), [chat](review-v2/implementation-2026-12-14/resume-topic-light.jpg), [failed recovery](review-v2/implementation-2026-12-14/resume-failed-light.jpg), [SE dark feed](review-v2/implementation-2026-12-14/resume-now-dark.jpg) and [chat](review-v2/implementation-2026-12-14/resume-topic-dark.jpg).
- Recovery passed on both simulators with isolated events and an absent native session. Notifications, Decision, History, Now and ModelFailure passed on standard iOS. 20 design, 65 domain, 3 theme/contract, color audit, NSH check/build and 27 native tests passed. A native test shuts down the executor during dispatch and reopens the SDK files and SQLite journal. It rejects stale identifiers and missing decisions, then completes with one dispatch total. Provider and transport were isolated. Actual remote delivery and OS process termination remain unverified.
- Next check when a read-only interruption can be resolved without a manual decision. Investigate actual iOS notification lifecycle and desktop title availability separately.

## Resuming an interrupted lookup · 2026-12-14

- Reproduced a question that the user cannot answer about whether a read completed. The native runtime now identifies five read-only lookups separately from writes, drafts, publication and reminder scheduling. 继续查找 records the interruption as an unavailable result and resumes the original turn. The assistant can then request a fresh lookup under the existing access checks. No assumption of success, no unconditional retry and no user assertion about an unseen result.
- [Before](review-v2/implementation-2026-12-14/read-interrupted-before.jpg) and [after](review-v2/implementation-2026-12-14/read-interrupted-light.jpg) on standard iOS, [SE dark](review-v2/implementation-2026-12-14/read-interrupted-dark.jpg). ReadRecovery opened 此刻 → original conversation → 继续查找 without an outcome dialog. Isolated events and absent native session exercised the failure path. Recovery, Decision and Now passed. Root 20 design, 66 domain, 3 theme/contract, color audit and NSH check/build passed.
- 28 native tests passed including dropping the executor mid-read, reopening a durable turn, rejecting a fabricated affirmative decision and returning an explicit missing-result error to a scripted provider. A live model choosing to read again, real host availability and notification timing remain unverified.

## Recognizable desktop approval targets · 2026-12-14

- 此刻 → 核对编号 → 查看原对话. The most recent scoped title search in the current turn supplies workspace basename and title only for an exact account, relay, computer and session match. Missing names, ambiguous labels, unscoped browsing and truncated candidate sets keep the original identifiers visible. The lookup label is omitted from the persisted UI snapshot. It does not verify the contents of a computer permission request.
- [Before](review-v2/implementation-2026-12-14/target-before.jpg), [after](review-v2/implementation-2026-12-14/target-decision-light.jpg), [identifiers](review-v2/implementation-2026-12-14/target-decision-identifiers-light.jpg), [chat](review-v2/implementation-2026-12-14/target-decision-chat-light.jpg), [SE dark](review-v2/implementation-2026-12-14/target-decision-dark.jpg) and [SE chat](review-v2/implementation-2026-12-14/target-decision-chat-dark.jpg). Decision passed on both simulators with isolated events. Computer, TaskDetail, Recovery and Now passed on standard iOS. Root 20 design, 67 domain, 3 theme/contract, color audit, NSH check/build and 30 native tests passed.
- A scripted provider and catalog transport verified the registered search tool through to the approval event and refusal. Only the host capability and catalog requests were needed. No live host or provider used. Titles are a lookup snapshot and may change on the computer. Original identifiers remain available.

## Pause computer access · 2026-12-14

- 我的 → 账号与电脑 separates presence from access. Pause and resume save on this phone without a device refresh. A failed save leaves the previous choice in effect and can be retried. Stale directory responses preserve the last acknowledged choice. The screen describes on-demand access and keeps manual title lookup as a secondary action.
- Pausing invalidates unfinished title, digest and workspace reads on the mobile side. Prior results do not reappear on resume. Pending approvals remain visible and can be declined while the target is paused. Operations already sent to a computer may continue. The change does not introduce background monitoring or alter the default access policy.
- Computer and Decision passed four cases each on standard light and iPhone SE dark. The isolated fixtures exercised failed directory refresh, failed settings save, retry, duplicate input, stale directory data, pause and resume during a lookup, manual citation and an unavailable approval. The native transport test exercises local persistence and interruption while a host request is stalled. Root checks passed with 20 design, 68 domain, 3 theme and contract checks, and the color audit. NSH check, build and 31 native tests passed.
- [Before](review-v2/implementation-2026-12-14/pause-before.jpg), [local save failure](review-v2/implementation-2026-12-14/pause-error-light.jpg), [paused access](review-v2/implementation-2026-12-14/pause-after-light.jpg), [approval](review-v2/implementation-2026-12-14/pause-decision-light.jpg), [SE dark access](review-v2/implementation-2026-12-14/pause-after-dark.jpg) and [SE dark approval](review-v2/implementation-2026-12-14/pause-decision-dark.jpg). No live model, remote host or physical phone used.
- Next revisit whether existing work evidence and draft details give people enough context to continue when a computer is unavailable, without asking them to repeat resource selection.

## Continue a draft when the selected computer is unavailable · 2026-12-14

- 此刻 → saved draft → 先和毕方讨论 → original topic. Previously, an unavailable computer disabled the only action carrying the goal. A paused, offline, incompatible, missing or unconfirmed computer now allows discussion of the existing information. A source that is missing or a private chat cannot receive the draft. Draft cards use the source topic for ordinary drafts and show the computer status for an explicitly limited draft.
- The original computer stays on the saved draft. The editable message includes the goal and additions, preserving any existing unsent text. The entire message is discussion-only, with undo before editing. Clearing or sending ends that scope. A failed reply can be re-edited with its scope intact. Nothing is queued for reconnection. Unsent text stays in memory as elsewhere in chat.
- The native discussion path uses the configured model and the existing conversation. No new memory lookup, tool registration or tool definitions. Unexpected tool deltas are rejected before dispatch. A scripted provider verified history continuity and tool availability on the next ordinary request. This is a single-turn restriction. Earlier messages and evidence already in the conversation remain part of the model context.
- [Before](review-v2/implementation-2026-12-14/discussion-before.jpg), [detail](review-v2/implementation-2026-12-14/discussion-detail-light.jpg), [topic](review-v2/implementation-2026-12-14/discussion-chat-light.jpg), [retry](review-v2/implementation-2026-12-14/discussion-retry-light.jpg). SE dark [detail](review-v2/implementation-2026-12-14/discussion-detail-dark.jpg), [topic](review-v2/implementation-2026-12-14/discussion-chat-dark.jpg), [retry](review-v2/implementation-2026-12-14/discussion-retry-dark.jpg). The initial multiline handoff clipped the last line. Expanded the resting input for these longer drafts and checked both sizes again.
- Discussion passed five cases each on standard light and SE dark on iOS 26.3. Fixtures provide devices and saved drafts. Model setup and retry exercise a refused loopback connection. Standard App, TaskDetail, Now and ModelFailure passed 12 cases. Composer passed 2 of 3 with a hardware keyboard, where the software keyboard dismissal control was absent. All three passed on SE after temporarily disconnecting its hardware keyboard in Simulator, then restoring the setting. No physical phone, live model or real host. Root checks passed with 20 design, 69 domain, 3 theme and contract checks, color audit, NSH check and build, and 33 native tests.
- Next review the gap between suggestions in chat and a user's next request, especially the steps to save and reopen a proposed task before continuing. Real model selection, desktop continuity and system keyboard candidate selection remain open.

## Save an earlier message in place · 2026-12-14

- In a conversation with Bifang, tap your own message → 存为草稿. The original message now links to the saved draft. The action no longer jumps to the latest message, inserts a suggestion attributed to Bifang or requires a second confirmation. It leaves the input untouched. 查看草稿 opens the same local item, including after archiving. Existing proposals and assistant-generated suggestions retain their own flow. A discussion-only source stays discussion-only when brought back from the saved item.
- A storage round trip verifies the complete text, source link, scope and duplicate protection. Wrong author, private thread, missing source and existing proposal are covered. Root checks passed with 20 design, 70 domain, 3 theme and contract tests, color audit, NSH check and build. TaskDetail (4) and Card (1) passed on standard light. The message-save case also passed on SE dark.
- [Before](review-v2/implementation-2026-12-14/message-save-before.jpg), [after](review-v2/implementation-2026-12-14/message-save-light.jpg), [SE dark](review-v2/implementation-2026-12-14/message-save-dark.jpg). The overlay in the top right is the HistoryApp test harness, absent from production. No model or remote operation was required.
- Paused at user request. Outstanding work includes live model and desktop verification, native reminder delivery and proactive follow-up using genuine signals. The overall quality target remains open.
