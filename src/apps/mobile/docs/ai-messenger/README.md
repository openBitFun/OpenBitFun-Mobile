# OpenBitFun Mobile — Personal Bifang Agent Specification

This directory is the canonical product and architecture specification for OpenBitFun Mobile — an independent **Personal Agent** app centered on your single **Bifang (`毕方`)** companion.

## Product thesis
OpenBitFun Mobile combines two capabilities into one unmistakable surface:
1. **Personal Agent Companion (Muse-class personal workflow)**: one continuous relationship with your own customizable Bifang, featuring persistent conversation, transparent Memory (inspectable & forgettable), proactive Routines, and personal Spaces / Artifacts / local GenUI & MiniApps.
2. **Account Device & OpenBitFun Session Awareness + AI-Delegated Control**: the phone observes online devices signed into the same OpenBitFun account and the live status of OpenBitFun sessions running on those devices. Instead of turning the phone into a manual remote-control IDE, **the user inspects read-only status and instructs Bifang; Bifang observes and acts on the remote session under explicit scoped approval**.

## Information architecture (2 Primary Tabs + Avatar Studio)
- **Tab 1 · 对话 (Chat)**: continuous conversation with your Bifang, topped by a subtle live device-awareness pill; top-left drawer manages optional focused Topic threads (and future external IM/contacts); top-right Bifang avatar opens Wardrobe, Memory, and Device settings.
- **Tab 2 · 此刻 (Now / Awareness & Spaces)**: read-only awareness of online devices and their live OpenBitFun sessions (with one-tap "让毕方处理" AI-delegated handoff), personal Spaces & Artifacts, and toggleable proactive Routines. Your single Bifang hops interactively across focused cards here.
- **Avatar Sheet / Studio (via top-right Bifang avatar)**: PR #4041 Bifang Wardrobe (6 official body colors × 2 finishes: 3D plush / 3D smooth × live antenna status orbs), inspectable/deletable Memory items, and connected device state.

## Platform & runtime scope
- **v1 execution classes**: Mobile foreground (`mobile`) + account-connected OpenBitFun desktop/CLI hosts (`connected`). Cloud Runtime is deferred out of v1 scope.
- **Cross-platform UI**: NSH 0.8.1 native iOS and Android targets, plus HarmonyOS / OpenHarmony (ArkUI, API 20+) via [`huacnlee/nsh-platform-harmonyos`](https://github.com/huacnlee/nsh-platform-harmonyos).

## Documents
- [Runtime architecture](RUNTIME_ARCHITECTURE.md)
- [Conversation and task model](CONVERSATION_TASK_MODEL.md)
- [Cross-device continuity](CROSS_DEVICE_CONTINUITY.md)
- [GenUI and MiniApp integration](GENUI_INTEGRATION.md)
- [Onboarding and permissions](ONBOARDING_AND_PERMISSION.md)
- [Prototype implementation and review plan](PROTOTYPE_PLAN.md)
