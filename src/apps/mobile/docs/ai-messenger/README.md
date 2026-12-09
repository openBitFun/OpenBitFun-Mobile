# OpenBitFun Mobile — Independent AI Messenger

This directory is the canonical product and architecture specification for the independent AI Messenger product line. The earlier `docs/product/mobile-v2/` files are retained as the v0.1 concept brief; implementation decisions should follow the specifications here.

## Agreed product decisions
- Hybrid Muse-style Living Companion Home (`毕方`) + Authentic IM (`消息`) + Wardrobe & Devices (`我的`).
- Single general-purpose personal Bifang (`你的毕方`) rather than artificial role-split worker bots; additional Agents appear only at real human/social or permission/memory boundaries (e.g. a teammate's Bifang in a group chat, or a repo-scoped guard Agent).
- Customizable Bifang identity using PR #4041 official multi-state & palette assets (6 body colors × 2 finishes: 3D plush / 3D smooth × live antenna status orbs) that hop interactively across active task cards.
- Independent mobile experience (mobile-side conversation & foreground tasks) plus optional connected external execution resources; Cloud Runtime is deferred out of v1 scope.
- NSH 0.8.1 is the UI framework for the standalone prototype and shared mobile UI surface: iOS and Android use NSH's built-in native targets, and HarmonyOS / OpenHarmony targets use [`huacnlee/nsh-platform-harmonyos`](https://github.com/huacnlee/nsh-platform-harmonyos) (`nsh add nsh-platform-harmonyos`, rendering via ArkUI on API 20+).

## Documents
- [Runtime architecture](RUNTIME_ARCHITECTURE.md)
- [Conversation and task model](CONVERSATION_TASK_MODEL.md)
- [Cross-device continuity](CROSS_DEVICE_CONTINUITY.md)
- [GenUI and MiniApp integration](GENUI_INTEGRATION.md)
- [Onboarding and permissions](ONBOARDING_AND_PERMISSION.md)
- [Prototype implementation and review plan](PROTOTYPE_PLAN.md)

## Source ownership
- Product prototype: `src/apps/mobile/ai-messenger/`
- Existing native app and design system: `src/apps/mobile/`
- Canonical visual source: `src/apps/mobile/design-system/tokens/mobile-tokens.json`
- Existing native GenUI and MiniApp capability contracts remain owned by `src/apps/mobile/`.

The NSH prototype is a separate product surface and must not silently replace or mutate the current Remote Controller. Any later production embedding or platform rollout must explicitly reconcile with the repository's native-app ownership rules in the root and mobile `AGENTS.md`.
