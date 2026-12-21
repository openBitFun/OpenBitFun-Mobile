//! Mobile LOD meshes baked from the CC BY 4.0 AI Girls 3D release.
//!
//! The source GLBs are reduced in Blender before being converted to a flat
//! position/normal/vertex-colour stream. Runtime rendering stays on the same
//! wgpu pipeline as the procedural Bifang character, with no glTF parser or
//! texture upload on the phone.

use crate::agents::Character;

pub(crate) struct Model {
    pub bytes: &'static [u8],
    pub vertices: usize,
    pub source_height: f32,
}

/// The source GLBs are sampled from their packed base-colour textures during
/// export. Runtime rendering stays on the native wgpu path with no glTF parser.
pub(crate) const USE_BAKED_MODELS: bool = true;
/// The source release also ships clean front views. Keep these as a native
/// wgpu fallback for the phone camera, where a readable character is more
/// valuable than a noisy low-resolution mesh.
pub(crate) const USE_BAKED_BILLBOARDS: bool = true;

const DEEPSEEK: Model = Model {
    bytes: include_bytes!("baked/npc/deepseek.bin"),
    vertices: 26_994,
    source_height: 1.0,
};
const GPT: Model = Model {
    bytes: include_bytes!("baked/npc/gpt.bin"),
    vertices: 76_764,
    source_height: 1.051,
};
const CLAUDE: Model = Model {
    bytes: include_bytes!("baked/npc/claude.bin"),
    vertices: 78_360,
    source_height: 1.05,
};
const GEMINI: Model = Model {
    bytes: include_bytes!("baked/npc/gemini.bin"),
    vertices: 80_013,
    source_height: 1.55,
};

pub(crate) fn for_character(character: Character) -> Option<&'static Model> {
    match character {
        Character::Deepseek => Some(&DEEPSEEK),
        Character::Gpt => Some(&GPT),
        Character::Claude => Some(&CLAUDE),
        Character::Gemini => Some(&GEMINI),
        Character::Generic | Character::Unknown => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mobile_lods_have_expected_vertex_streams() {
        for model in [&DEEPSEEK, &GPT, &CLAUDE, &GEMINI] {
            assert_eq!(model.bytes.len(), model.vertices * 12 * 4);
            assert!(model.vertices > 10_000);
        }
    }
}
