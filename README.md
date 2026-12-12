# OpenBitFun Mobile

The standalone NSH mobile product for
[OpenBitFun](https://github.com/openBitFun/OpenBitFun).

The legacy Android, iOS, HarmonyOS and shared Kotlin controller project is
preserved on the `1.0.0-backup` branch. The `main` branch contains the NSH
Personal Agent product and its browser-based design lab.

## Build

Use Node.js 22.12+ and pnpm 10.15.0.

```sh
pnpm install --frozen-lockfile
pnpm run prepare:assets
pnpm run check
```

- [NSH app](src/apps/mobile/ai-messenger/README.md): run the Personal Agent prototype and its checks.
- [Mobile Design Lab](design-system/apps/design-lab/README.md): inspect the browser-based product reference.

See [migration and compatibility ownership](MIGRATION.md), [app features](src/apps/mobile/README.md), and [contributing instructions](AGENTS.md).

## License

MIT; original OpenBitFun and bundled third-party notices are retained.
