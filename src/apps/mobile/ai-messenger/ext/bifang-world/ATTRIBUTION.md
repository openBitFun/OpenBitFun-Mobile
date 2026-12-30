# Bifang World assets

Furnishings, Bifang, and environment geometry in `bifang-world` are original
procedural assets authored in Rust (`native/src/room.rs`, `native/src/groom.rs`,
and `native/src/npc_mesh.rs` for the generic fallback), TypeScript/Three.js
(`world-scene/`), and WGSL (`native/src/cabin.wgsl`).

The four named provider NPC companions (`DeepSeek`, `GPT`, `Claude`, `Gemini`)
and the unified `Bifang` chibi steward are bundled as original HD-2D / 2.5D
chibi sprites:

- Provider 4×4 animated sheet (native wgpu): `native/src/sprites/chibi_atlas.png` (2048×2048 RGBA)
- Provider 4×4 animated sheet (WebGL scene): `world-scene/assets/chibi_atlas.webp` (3072×2048 RGBA)
- Bifang 2×2 animated sheet (native wgpu): `native/src/sprites/bifang_chibi.png` (1536×1024 RGBA)
- Bifang 2×2 animated sheet (WebGL scene): `world-scene/assets/bifang_chibi.webp` (1536×1024 RGBA)

The `ai-office` C2 Double-Height Cyber-Loft scene (`world-scene/assets/cyber_loft.glb`,
`cyber_loft_day.webp`, `cyber_loft_night.webp`) is assembled, rematerialized, and
Cycles-baked in Blender (`scripts/blender/build_cyber_loft.py`) using selected CC0
1.0 Public Domain models from Kenney:

- [Kenney Furniture Kit](https://kenney.nl/assets/furniture-kit) (CC0 1.0)
- [Kenney Space Station Kit](https://kenney.nl/assets/space-station-kit) (CC0 1.0)
