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
}

/// The current source release has inconsistent vertex colours across its
/// disconnected material islands. Keep the native procedural silhouette as
/// the shipping path until the meshes are re-exported with mobile materials.
/// The baked files and loader stay in place for that follow-up pass.
pub(crate) const USE_BAKED_MODELS: bool = false;

const DEEPSEEK: Model = Model {
    bytes: include_bytes!("baked/npc/deepseek.bin"),
    vertices: 15_126,
};
const GPT: Model = Model {
    bytes: include_bytes!("baked/npc/gpt.bin"),
    vertices: 27_939,
};
const CLAUDE: Model = Model {
    bytes: include_bytes!("baked/npc/claude.bin"),
    vertices: 26_001,
};
const GEMINI: Model = Model {
    bytes: include_bytes!("baked/npc/gemini.bin"),
    vertices: 24_981,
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
