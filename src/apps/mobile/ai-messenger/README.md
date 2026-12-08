# OpenBitFun Mobile — NSH AI Messenger Prototype

An independent AI Messenger prototype, separate from the existing Remote Controller.

## Product direction
- Hybrid AI Messenger + persistent personal assistant.
- Primary assistant, specialist-agent direct conversations and multi-agent groups.
- Conversation, Task, Run, Approval and Artifact have separate identities.
- Mobile foreground and connected-host flows are demonstrated locally. Cloud Runtime is deliberately shown as unavailable until a real service is integrated.

## Run
Use NSH 0.8.1.

From the repository root:

```sh
cd src/apps/mobile/ai-messenger
nsh check .
nsh run . --target web
```

Native preview targets documented by NSH 0.8.1:

```sh
nsh run . --target ios
nsh run . --target android
```

HarmonyOS is not listed as an NSH 0.8.1 native target; do not infer parity.

## Tests
With Node.js 22.12+ from the repository root:

```sh
node --experimental-strip-types --test src/apps/mobile/ai-messenger/domain/model.test.ts
node --test src/apps/mobile/ai-messenger/theme/tokens.test.mjs
```

## Review paths
- Messages → 主助理 → 创建任务 → 补充要求 → pause/resume → complete → read artifact.
- Messages → 助理通讯录 → create group → @mention a member → create a delegated task.
- Group task → Activity → inspect exact resource scope → approve/deny.
- Me → disconnect workstation → inspect the interrupted Connected Run → reconnect → retry → re-approve.
- Switch system appearance to verify light/dark semantic theme.

All execution and device states in this prototype are deterministic local fixtures and reset when the app restarts. No real model request, cloud worker, workstation connection, file access, cross-device sync or push notification is performed.

## Architecture documents
See [independent AI Messenger specification](../docs/ai-messenger/README.md).
