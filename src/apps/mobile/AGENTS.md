# AGENTS.md

The current mobile product lives under `ai-messenger/`.

## Product boundaries

- Keep reusable product UI in `ai-messenger/ui/`.
- Keep business compositions in `ai-messenger/components/`.
- Keep page-level state, navigation and user interactions in `ai-messenger/screens/`.
- Keep domain rules and typed product state in `ai-messenger/domain/`.
- Keep user-facing copy concise and action-oriented.
- Keep advanced runtime and account details behind secondary settings surfaces.
- Keep credentials, signing files, device identifiers and generated build output
  out of the repository.

## Verification

Run from the repository root:

```sh
pnpm install
pnpm run check
```

Run the focused NSH checks from `src/apps/mobile/ai-messenger`:

```sh
nsh check .
node --experimental-strip-types --test domain/*.test.ts
node --test theme/tokens.test.mjs
nsh build
```

The former Android, iOS, HarmonyOS and Kotlin Multiplatform controller project
is preserved on the `1.0.0-backup` branch and is intentionally absent from
`main`.
