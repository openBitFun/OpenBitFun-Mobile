# Bifang World assets

Furnishings, Bifang, and environment geometry in `bifang-world` are original
procedural assets authored in Rust (`native/src/room.rs`, `native/src/groom.rs`,
and `native/src/npc_mesh.rs` for the generic fallback), TypeScript/Three.js
(`world-scene/`), and WGSL (`native/src/cabin.wgsl`).

The four named provider NPC companions (`DeepSeek`, `GPT`, `Claude`, `Gemini`)
are bundled as an original HD-2D 2×2 chibi sprite atlas:

- Native wgpu: `native/src/sprites/chibi_atlas.png` (1024×1024 RGBA)
- WebGL scene: `world-scene/assets/chibi_atlas.webp` (1024×1024 RGBA)
