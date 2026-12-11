# GenUI and MiniApp Integration

In Bifang Mobile, GenUI and MiniApps turn multi-turn discussions, personal checklists, and cross-device findings into mobile-readable deliverables and lightweight tools inside `此刻 → 我的空间与交付`, instead of mirroring desktop interfaces onto a phone.

## 1. Three presentation layers

### Stable product UI — NSH
The private Bifang chat, person-to-person message thread, composer, Now tab, memory controls and Task/Approval/Artifact cards use stable NSH screens and components. The invitation preview is a product-owned component. A future generated card must obey the same recipient and sharing boundaries.

### Structured generated UI — NSH component registry
Agent-generated interactive content is a versioned declarative payload rendered through a fixed allowlist of NSH components. It is not arbitrary TSX execution inside a conversation.

Payload includes:
- schema version and renderer minimum version;
- component tree with allowlisted type IDs and validated props;
- data model and stable action IDs;
- permission declarations and provenance;
- accessible text/fallback summary;
- deterministic sizing and maximum depth/byte limits.

The host validates the full payload and every action against the task's permission scope. Actions call typed host intents; they cannot invoke arbitrary native APIs, local files, shell, network or filesystem access.

### Free-form content — existing MiniApp/WebView
Games, complex animation, free-form canvas and rich web documents remain isolated MiniApps/WebView. Reuse the existing document bridge and per-app storage allowlist. Never expose relay credentials, local paths or unrestricted native bridges to generated content.

## 2. Existing repository assets

- Canonical design tokens: `src/apps/mobile/design-system/tokens/mobile-tokens.json`.
- Component anatomy/state contract: `src/apps/mobile/design-system/components/mobile-components.json`.
- Existing local GenUI and MiniApp implementations are documented in `src/apps/mobile/README.md` and `src/apps/mobile/docs/native-parity-audit.md`.
- Existing MiniApp bridge and packaging remain owned by `src/apps/mobile/miniapps/`.

The NSH prototype should map semantic colors and geometry to the existing token contract. Do not introduce a second palette. Do not modify generated native token files by hand.

## 3. Message timeline rendering

A message body may contain ordered blocks:
- text/markdown;
- attachment;
- task summary;
- approval request;
- artifact preview;
- structured NSH payload;
- MiniApp launch reference;
- error/recovery summary.

Each block is independently validated and has stable identity. A malformed generated block degrades to fallback text without hiding the surrounding message.

## 4. Security and lifecycle

- Structured payloads are data, never executable source.
- Component and action registries are versioned and allowlisted.
- Approval is enforced by the backend, not just disabled buttons in the UI.
- MiniApp bridge permissions are per app and per task, revocable and least-privilege.
- Closing a MiniApp revokes transient host handles and stops foreground-only work.
- Unsupported client versions show the fallback summary and preserve the artifact reference.
- Renderer crashes cannot destroy conversation drafts or task state.

## 5. Rollout
Prototype static fixture payloads first. Next add schema validation and typed intents. Only then connect live Agent-generated UI. Do not enable arbitrary generated components as a shortcut.
