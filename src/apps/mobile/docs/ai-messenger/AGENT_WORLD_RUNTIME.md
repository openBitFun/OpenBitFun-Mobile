# Agent world runtime

The world scene is a continuous diorama. Product state is projected in
`domain/worldAgents.ts` and the renderer only consumes the resulting NPC and
encounter contracts.

## NPC states

Agents and linked remote sessions become stable NPC records. Their visible
states include idle, walking, working, awaiting approval, delegating, talking,
celebrating, sleeping and offline. A stable room anchor and generated local
waypoints keep movement deterministic across snapshots. The mobile preview
uses BitFun companion spritesheets, while Bifang remains the sculpted rig.

## Encounters

Delegation, approval, conversation and delivery are projected as short-lived
encounters. The scene draws an animated connection and a compact event bubble
when both endpoints are visible. An approval without a target points toward the
active room's shared work surface. A delivery can target Bifang directly.

## Interaction

NPC taps emit `agent_interact` through the same WebView bridge as furniture.
The host opens a linked remote session when one exists, or the matching agent
conversation when available. Standalone preview taps show the current speech or
status locally.

## Asset packaging

The two reusable companion sheets live in
`world/assets/agent-companions/`. `scripts/build-world-scene.mjs` bundles them
as data URLs, which keeps iOS, Android and desktop WebViews on the same asset
path and avoids a platform-specific file loader.
