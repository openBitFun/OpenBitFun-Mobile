# Bifang World character assets

The four provider NPC meshes and the native billboard atlas in
`native/src/baked/npc/` are mobile derivatives of the models from
[ai-girls-3d](https://github.com/ningfangtianwai-pixel/ai-girls-3d).
The source project publishes these character assets under the Creative Commons
Attribution 4.0 International license.

These files were reduced and exported as position, normal, and vertex-colour
streams for the native Rust + wgpu renderer. The runtime does not load the
source GLB files, textures, or a glTF parser. Provider identity and activity
state remain product data and are rendered by the native scene.

When redistributing the app, retain this attribution and the CC BY 4.0 notice.
