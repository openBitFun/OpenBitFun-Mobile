# Agent companion assets

These two reduced spritesheets are the reusable NPC pack for the world scene.
They originate from the BitFun companion-pet export and are kept separately
from the Bifang rig so other rooms and future mini-apps can reuse them.

- `bitblob.webp` is used for build and tool agents.
- `openbitfun-girl.webp` is used for coordination and remote-session agents.

Each sheet is an 8 by 11 grid. The world renderer selects a row for the
agent's activity and advances the frame on the render cadence. The build script
inlines both files as data URLs, so the mobile WebView does not depend on a
relative file path. Keep the source spritesheets in BitFun's
`dist/agent-companion-pets` export when regenerating these files.
