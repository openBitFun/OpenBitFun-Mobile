# Bifang World Prototype (Full-Screen World-Native Unified UI)

[毕方世界美术资源与复用指南](../../ai-messenger/assets/world-art/README.md) 收录角色、家具和场景的程序化源文件索引、动作参考帧及 iPhone 17 模拟器转场预览。
[十种第一性世界原型实验室](../../ai-messenger/world/prototype-lab.html) · [十种方向说明](BIFANG_WORLD_10_PROTOTYPES.md)


Branch: `wgq/bifang-world-prototype` (worktree prototype; `main` remains untouched).

## 1. Product & Architecture Overview

Bifang World replaces the legacy opaque 3-tab shell (`对话 / 此刻 / 我的`) with a **full-screen living 3D Personal Agent World** where dialogue, approvals, memory, and workspace controls float organically inside the space itself:

- **Full-Screen Living Miniature Stage (`src/apps/mobile/ai-messenger/world-scene/main.ts`)**
  - Edge-to-edge Three.js WebGL2 canvas displaying 3 handcrafted isometric cutaway rooms along a continuous camera track: **小屋 (`cabin`)**, **工作室 (`studio`)**, and **花园 (`garden`)**.
  - Signs hang from the cabin base, with the studio on the left and the garden on the right. Each has a sign leading home. Dragging the scene remains an orbit gesture in every room.
  - Telephoto isometric perspective (`RoomEnvironment` IBL + `RoundedBoxGeometry` + soft PCF shadows + sunlit dust motes + fireflies + shader studio backdrop) with dynamic `camera.setViewOffset` framing (`ambient` `0.62–0.86`, `veil` `0.34`, `clean` `0.84`).
  - **Faithful 3D Bifang** (`smooth` clearcoat rounded cube & `plush` fuzzy pom-pom puff, white oval eyes, tiny beak, warm blush, chrome antenna + glowing mood orb) reacts to petting, celebrations, working status, and pending approvals.
  - Gentle elastic orbit inspection + direct tap raycasting (`bifang`, `workbench`, `corkboard`, `bookshelf`, `calendar`, `mirror`, `plant`, `window`) plus `background_tap` to toggle clean/ambient viewing or dismiss history/keyboard.
- **Organic Floating Foreground Dialogue & Frosted Veil (`src/apps/mobile/ai-messenger/components/WorldDialogueLayer.tsx`)**
  - **Ambient mode (default)**: Last 1–2 exchanges float as translucent Liquid Glass whispers over a feathered bottom gradient; live pending approvals surface automatically right above the composer.
  - **Frosted veil mode (`veil`)**: Swiping up on dialogue, tapping expand, or focusing input reveals the full scrollable `<List>` history inside a translucent frosted-glass veil (`backdropFilter: blur(24px)`) so the 3D room glows softly behind it.
  - **Clean mode (`clean`)**: Tapping empty sky dims ambient bubbles so the room breathes unobstructed while keeping urgent approvals and the glass composer ready.
  - **Honest cold-start**: Works out of the box without login or API key (`基础陪伴模式`); sending text without a configured model keeps drafts intact and prompts Bifang in-world to guide the user toward the studio workbench.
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
