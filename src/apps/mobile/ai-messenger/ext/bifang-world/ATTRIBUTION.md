# Bifang World assets

Furnishings, Bifang, and environment geometry in `bifang-world` are original
procedural assets authored in Rust (`native/src/room.rs`, `native/src/groom.rs`,
and `native/src/npc_mesh.rs` for the generic fallback), TypeScript/Three.js
(`world-scene/`), and WGSL (`native/src/cabin.wgsl`).

The four named provider NPC companions (`DeepSeek`, `GPT`, `Claude`, `Gemini`)
and the unified `Bifang` chibi steward are bundled as original HD-2D / 2.5D
chibi sprites:

- Provider atlas (native wgpu): `native/src/sprites/chibi_atlas.png` (1024×1024 RGBA)
- Provider atlas (WebGL scene): `world-scene/assets/chibi_atlas.webp` (1024×1024 RGBA)
- Bifang steward (native wgpu): `native/src/sprites/bifang_chibi.png` (512×512 RGBA)
- Bifang steward (WebGL scene): `world-scene/assets/bifang_chibi.webp` (512×512 RGBA)
