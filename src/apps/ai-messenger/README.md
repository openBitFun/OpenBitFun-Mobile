# OpenBitFun Mobile — NSH Prototype

An independent AI-native mobile messenger prototype. It is separate from the existing Remote Controller.

## Product decisions
- Hybrid AI Messenger + persistent personal assistant.
- Primary assistant, independent specialist-agent contacts and multi-agent group conversations.
- Independent phone-side work plus connected external execution resources.

## Run
Use NSH 0.8.1.

```sh
cd src/apps/ai-messenger
nsh run . --target web
nsh check .
```

## Prototype scope
Messages, persistent primary-assistant thread, specialist DMs, project group, task cards, Activity, approval decisions, artifacts and execution-resource status. Interactions use deterministic local fixtures; no real backend action is performed.

Product docs: ../../../docs/product/mobile-v2/
