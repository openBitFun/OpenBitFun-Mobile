# Bifang Messenger and Island Prototype

[毕方世界美术资源与复用指南](../../ai-messenger/assets/world-art/README.md) 收录角色、家具和场景的程序化源文件索引、动作参考帧及 iPhone 17 模拟器转场预览。

Branch: `wgq/bifang-world-prototype` (worktree prototype; `main` remains untouched).

## 1. Product & Architecture Overview

The app opens on **消息**. The lighthouse button in the top right starts the optional 3D world. The renderer, loading screen and character creator stay off the cold launch path. The in-world 消息 button returns to the same inbox.

- **Messenger (`screens/MessengerScreen.tsx`)**
  - 消息 brings together the pinned Bifang assistant, topics, Relay contacts, the community lobby, private messages and the notification inbox. 社区, 此刻 and 我的 remain available on the bottom bar. Conversation details hide the bar.
  - On iOS, NSH's `TabBar` displays native badges. `NavStack` and `NavPage` provide conversation headers and interactive back navigation. Long-pressing a community message opens the system context menu on mobile.
  - Search includes community partners with no message history. The default inbox shows private chats with messages or drafts. Lobby previews and chat use the same merged timeline. Long assistant replies open in a separate reader.
  - On launch, the native client restores confirmed messages, display names and unread counts for the same server and login. Conversations stay readable while the index, lobby and community state refresh in parallel. Only opening a conversation can mark it read. Background refresh covers the three most recent private chats, with other histories fetched on demand.
  - The inbox uses `/api/state?compact=true&focus=lobby` alongside `/im/index` and `/im/history`. Opening the issue board or entering the island loads full issue data and the developer digest on demand. A compact refresh reuses those details for the same account, permissions and revision.
  - A gateway `im_kicked` response pauses IM requests and keeps history readable. Only confirming 切换到这里 can move the connection from another client. A stale incremental cursor triggers a fresh history read without replaying a write.
  - The local snapshot retains up to 60 lobby messages, 40 assistant entries and 24 messages per private chat for up to 16 chats. Small, versioned private chat portraits share a 160 KiB budget. The snapshot excludes attachment files and pending sends. A snapshot older than seven days is discarded on launch. Logout, changing accounts and clearing local chat history remove it.
  - Opening the directory preserves unread counts. Community text drafts stay in memory per conversation and are cleared when leaving the account.
  - `screens/ChatTab.tsx` handles assistant, topic and Relay conversations. `components/CommunitySheet.tsx` handles island conversations. `components/PhoneOverlay.tsx` coordinates the frame handoff when moving between messages and the game.
- **Full-Screen Living Miniature Stage (`src/apps/mobile/ai-messenger/world-scene/main.ts`)**
  - Edge-to-edge Three.js WebGL2 canvas displaying 3 handcrafted isometric cutaway rooms along a continuous camera track: **小屋 (`cabin`)**, **工作室 (`studio`)**, and **花园 (`garden`)**.
  - Signs hang from the cabin base, with the studio on the left and the garden on the right. Each has a sign leading home. Dragging the scene remains an orbit gesture in every room.
  - Telephoto isometric perspective (`RoomEnvironment` IBL + `RoundedBoxGeometry` + soft PCF shadows + sunlit dust motes + fireflies + shader studio backdrop) with dynamic `camera.setViewOffset` framing (`ambient` `0.62–0.86`, `veil` `0.34`, `clean` `0.84`).
  - **Faithful 3D Bifang** (`smooth` clearcoat rounded cube & `plush` fuzzy pom-pom puff, white oval eyes, tiny beak, warm blush, chrome antenna + glowing mood orb) reacts to petting, celebrations, working status, and pending approvals.
  - Gentle elastic orbit inspection + direct tap raycasting (`bifang`, `workbench`, `corkboard`, `bookshelf`, `calendar`, `mirror`, `plant`, `window`) plus `background_tap` to toggle clean/ambient viewing or dismiss history/keyboard.
- **Unified World Hub & Room-Entity Sheets (`components/WorldHubSheet.tsx`, `components/WorldInteractSheets.tsx`)**
  - Top-right World Hub glass sheet unifies conversation/topic switching, active tasks, remote sessions, artifacts, memory, model/account settings, and wardrobe/lighting controls.
  - The corkboard stores local todos with optional dates. The calendar filters them to today, and iOS can also show authorized calendar entries and local reminders. A todo can prefill a new delegation for review.
  - The cabin tea table and studio desk share a work list for decisions, current work and drafts. The bookshelf opens deliveries and memory. The garden tree grows with goal milestones. The mirror changes appearance and the window changes lighting.
  - The Rust + wgpu cabin and the embedded WebView use the same furniture positions, app state and native sheets. See [GPU preview and interaction tests](../../ai-messenger/ext/bifang-world/README.md).
- **Domain & Persistence (`src/apps/mobile/ai-messenger/domain/world.ts`)**
  - Persists `activeRoom`, `roomTheme`, `timeOverride`, `notes`, `goals`, `petCount`, and visit timestamps under `bifang.world.state.v1`.

## 2. Running & Verifying

See the [native cabin guide](../../ai-messenger/ext/bifang-world/README.md) for the shared Rust + wgpu renderer. From the repository root run `pnpm run preview:world-gpu app-ios` or `pnpm run preview:world-gpu app-android` to test the product with a native cabin. Use `ios` or `android` without the `app-` prefix for the isolated viewer. The GPU build keeps the cabin, studio and garden on one Rust surface. Tap the labels by the water to move between islands. The camera follows Bifang across a shared surface with a moving shaft of light and ripples. Reduce Motion moves directly to the destination. The regular build uses the WebView scene.

From the worktree root:

```sh
pnpm install
node scripts/build-world-scene.mjs
pnpm run check
```

From `src/apps/mobile/ai-messenger`:

```sh
PATH="$HOME/.nsh/bin:$PATH" nsh check .
PATH="$HOME/.nsh/bin:$PATH" nsh build
```

Standalone browser preview of the 3-room isometric diorama:
Open `src/apps/mobile/ai-messenger/world/preview.html`.

## Plush cabin preview

Build with `pnpm run build:world-scene` at the repository root. The standalone
preview adds **看毕方 / 全景**, **打盹** and **庆祝** to the scene controls. Drag
over the body to stroke the fur, then release to see the rebound. Drag elsewhere
to orbit. Test both finishes in daylight and at night. The close camera and
manual mood controls are for the preview only.

- `world-scene/plush.ts` draws a velour core and instanced tapered strands.
  The full room uses 9,400 strands. The preview close camera uses 32,000.
- `world-scene/motion.ts` samples the jump, rebound, celebration and eyelids.
  The same gesture drives height, squash, roll and antenna response.
- `world-scene/cabin.ts` batches small props. `world-scene/cabinLight.ts`
  shares the projected window light with the coat. The lamp and contact
  shading are approximations for a small mobile scene.
- Run `node --experimental-strip-types --test world-scene/motion.test.mjs`
  from the app directory, then `pnpm exec tsc -p src/apps/mobile/ai-messenger/world-scene`
  from the repository root.
