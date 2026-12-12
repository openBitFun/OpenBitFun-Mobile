# Legacy mobile project

The former Android, iOS, HarmonyOS and Kotlin Multiplatform controller project
was removed from `main` after the standalone NSH product became the repository
focus.

The complete pre-cleanup tree remains on the `1.0.0-backup` branch. That branch
is the recovery point for the old native applications, shared Kotlin modules,
native MiniApp hosts and their platform-specific checks.

The current `main` branch owns the NSH Personal Agent under
`src/apps/mobile/ai-messenger` and the browser-based design system under
`design-system`.
