# Native generated apps

`native_ui` stores a versioned JSON page description and renders it through NSH native controls. The description contains a `look`, typed fields, collections, and an ordered set of sections. The host accepts `paper`, `celadon`, `blueprint`, and `aurora` looks. Pages are capped at 32 KiB, with up to 12 fields, 4 collections, 40 sections, and 200 rows per collection. Persisted user values stay on device and are never included in model prompts.

## Layout and components

`paper` is the compact, editorial look for everyday tools. It uses a restrained page gutter, fine separators, compact summaries, and direct field controls. `celadon` uses a soft green accent, `blueprint` uses a dark technical surface, and `aurora` uses a more expressive secondary surface. All layouts use one column on phone-width screens. On wide screens, an app with an entry form followed by a record list places the form and shortcuts in a left column and records and analysis in a right column.

Available sections are `overview`, `cover`, `ticket`, `countdown`, `hero_metric`, `metric_grid`, `progress`, `chart`, `entry_form`, `quick_actions`, `record_list`, `checklist`, `timeline`, `leaderboard`, `filter_chips`, `callout`, and `divider`. The overview binds a numeric field and date field to a month total, goal progress, and a seven-day summary. Aggregates may specify `period` (`today`, `week`, or `month`) and `dateField`.

Select fields render as direct choice chips. Record lists support independent category filtering, search, more rows, inline editing, and confirmed deletion. Date fields support ISO calendar dates and quick today or yesterday actions. Required fields, numeric limits, date values, component properties, and nested records are validated before publishing or saving.

## Authoring

Use `create_miniapp` with `native_ui` for persistent personal tools such as ledgers, habit trackers, and planners. The value is a complete v1 page. Use `patch_miniapp` with a complete replacement `native_ui` description when changing an existing native page. Preserve existing field, collection, and section IDs to keep records available. New pages render in a hidden native host before publication. Failed layouts and writes retain the previous app and data.

Native pages cannot be edited through OpenUI source tools. Existing OpenUI pages remain on their original renderer. The native page schema and examples are in `ai-messenger/domain/native-ui.ts` and `ai-messenger/testing/NativeUiApp.tsx`.

## In-turn progressive UI

`publish_genui_card` accepts the preferred structured form with `title`, `fallback_text`, and an ordered `blocks` array. The runtime consumes the SDK's `ToolArgumentsDelta` events and publishes an ephemeral preview whenever another complete block is available. The client validates that snapshot with the same GenUI v1 allowlist before rendering it in the streaming assistant message. Actions and checklist changes stay disabled while the preview is incomplete.

When the tool finishes, the preview is removed and the validated `gen_ui_published` event creates the durable conversation card. Cancellation, interruption, turn completion, and session reset also clear the preview. Preview state is held in a signal keyed by the assistant message and never enters the chat archive.

## Verification

Run `nsh check .`, `node --experimental-strip-types --test domain/*.test.ts`, `node --test theme/tokens.test.mjs`, `nsh test NativeUiApp.test.tsx`, `nsh test Water.test.tsx`, and `nsh build` from `src/apps/mobile/ai-messenger`. Verify the compact and wide layouts on HarmonyOS, and exercise save, reopen, filtering, editing, and deletion on device.
