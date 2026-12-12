# AGENTS.md

## User preferences

- Use the `wgq/` prefix for branches created for this user.

## Repository scope

`main` contains the standalone NSH Personal Agent product and the browser-based
design system. The former Android, iOS, HarmonyOS and Kotlin Multiplatform
controller project is preserved on `1.0.0-backup`.

## Source ownership

- `src/apps/mobile/ai-messenger/` owns the NSH product entrypoint.
- `design-system/` owns browser design tokens, reusable UI packages and the
  Mobile Design Lab.
- `src/apps/mobile/docs/ai-messenger/` owns product and runtime specifications.
- `src/shared/` contains product-neutral contracts and fixtures that remain
  useful to the NSH prototype.

Keep UI components in `src/apps/mobile/ai-messenger/ui/`, business compositions
in `components/`, page state in `screens/`, and domain rules in `domain/`.
Keep credentials, signing files, device identifiers and generated build output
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

The legacy native project is intentionally absent from `main`. Use the
`1.0.0-backup` branch when inspecting or recovering it.
