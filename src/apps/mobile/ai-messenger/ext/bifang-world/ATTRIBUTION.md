# Bifang World assets

Furnishings, Bifang, and environment geometry in `bifang-world` are original
procedural assets authored in Rust (`native/src/room.rs`, `native/src/groom.rs`,
and `native/src/npc_mesh.rs` for the generic fallback), TypeScript/Three.js
(`world-scene/`), and WGSL (`native/src/cabin.wgsl`).

The four named provider NPC companions (`DeepSeek`, `GPT`, `Claude`, `Gemini`)
and the unified `Bifang` chibi steward are bundled as original HD-2D / 2.5D
chibi sprites:

- Provider 4×4 animated sheet (native wgpu): `native/src/sprites/chibi_atlas.png` (2048×2048 RGBA)
- Provider 4×4 animated sheet (WebGL scene): `world-scene/assets/chibi_atlas.webp` (1024×1024 RGBA)
- Bifang 2×2 animated sheet (native wgpu): `native/src/sprites/bifang_chibi.png` (1024×1024 RGBA)
- Bifang 2×2 animated sheet (WebGL scene): `world-scene/assets/bifang_chibi.webp` (768×768 RGBA)
