# OpenBitFun Mobile

This directory contains the standalone NSH Personal Agent product.

## Product

`ai-messenger/` is the product entrypoint. It contains the NSH screens, shared
UI components, domain models, local fixtures and the runtime bridge used by the
prototype.

The main navigation is organized around the user's conversation with Bifang,
current work and personal settings. The UI is implemented with reusable
components under `ai-messenger/ui` and business compositions under
`ai-messenger/components`.

## Development

Use NSH CLI 0.9.0 for the app checks. The HarmonyOS plugin in `nsh.lock` targets NSH 0.9.

```sh
cd src/apps/mobile/ai-messenger
nsh check .
node --experimental-strip-types --test domain/*.test.ts
node --test theme/tokens.test.mjs
nsh build
```

From the repository root, use `pnpm run check` for the design lab, color
governance, domain tests and UI contract checks.

The legacy native controller project is preserved on the `1.0.0-backup` branch.
It is not part of the current product build or CI.
