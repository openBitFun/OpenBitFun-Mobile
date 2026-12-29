//! Atmosphere moods (8 preset×time combinations) and 3 island material palettes.
//! Ported from `world-scene/environment/Atmosphere.ts` and `TerrainWorld.ts`.

use bytemuck::{Pod, Zeroable};
use glam::Vec3;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TimeOfDay {
    Morning,
    Afternoon,
    Evening,
    Night,
}

impl TimeOfDay {
    pub fn from_str(s: &str) -> Self {
        match s {
            "morning" => Self::Morning,
            "evening" => Self::Evening,
            "night" => Self::Night,
            _ => Self::Afternoon,
        }
    }

    pub fn is_dark(self) -> bool {
        matches!(self, Self::Evening | Self::Night)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ScenePreset {
    WarmCove,
    Starlight,
}

impl ScenePreset {
    pub fn from_str(s: &str) -> Self {
        if s == "ai-office" {
            Self::Starlight
        } else {
            Self::WarmCove
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum IslandTheme {
    WarmWood,
    NordicMist,
    MidnightStudio,
}

impl IslandTheme {
    pub fn from_str(s: &str) -> Self {
        match s {
            "nordic-mist" => Self::NordicMist,
            "midnight-studio" => Self::MidnightStudio,
            _ => Self::WarmWood,
        }
    }
}

pub fn hex_to_linear(hex: u32) -> Vec3 {
    let ch = |shift: u32| {
        let s = ((hex >> shift) & 0xFF) as f32 / 255.0;
        if s <= 0.04045 {
            s / 12.92
        } else {
            ((s + 0.055) / 1.055).powf(2.4)
        }
    };
    Vec3::new(ch(16), ch(8), ch(0))
}

pub fn css_hex_to_linear(hex: &str) -> Option<Vec3> {
    let clean = hex.trim().trim_start_matches('#');
    if clean.len() != 6 {
        return None;
    }
    u32::from_str_radix(clean, 16).ok().map(hex_to_linear)
}

#[derive(Clone, Copy, Debug)]
pub struct MoodState {
    pub sky_top: Vec3,
    pub sky_mid: Vec3,
    pub sky_bot: Vec3,
    pub fog_color: Vec3,
    pub fog_density: f32,
    pub sun_color: Vec3,
    pub sun_intensity: f32,
    pub sun_dir: Vec3,
    pub hemi_sky: Vec3,
    pub hemi_ground: Vec3,
    pub hemi_intensity: f32,
    pub env_intensity: f32,
    pub exposure: f32,
    pub lamp_color: Vec3,
    pub lamp_intensity: f32,
    pub rim_color: Vec3,
    pub cloud_color: Vec3,
    pub star_opacity: f32,
    pub firefly_opacity: f32,
    pub firefly_color: Vec3,
    pub mote_opacity: f32,
    pub halo_opacity: f32,
    pub water_color: Vec3,
    pub water_foam: Vec3,
    pub sun_disc_opacity: f32,
    pub moon_disc_opacity: f32,
    pub campfire_light: f32,
    pub holo_light: f32,
    pub cabin_light: f32,
}

impl MoodState {
    pub fn for_setting(preset: ScenePreset, time: TimeOfDay) -> Self {
        let base = match time {
            TimeOfDay::Morning => Self {
                sky_top: hex_to_linear(0x56A3E3),
                sky_mid: hex_to_linear(0xB9DDF8),
                sky_bot: hex_to_linear(0xFFEDD1),
                fog_color: hex_to_linear(0xE3EEF5),
                fog_density: 0.0105,
                sun_color: hex_to_linear(0xFFF0CC),
                sun_intensity: 2.15,
                sun_dir: Vec3::new(14.0, 15.0, 8.0).normalize(),
                hemi_sky: hex_to_linear(0xD4ECFF),
                hemi_ground: hex_to_linear(0x809C62),
                hemi_intensity: 0.96,
                env_intensity: 0.50,
                exposure: 1.00,
                lamp_color: hex_to_linear(0xFFD180),
                lamp_intensity: 0.25,
                rim_color: hex_to_linear(0xFFF3D1),
                cloud_color: hex_to_linear(0xFFF9F0),
                star_opacity: 0.0,
                firefly_opacity: 0.0,
                firefly_color: hex_to_linear(0xFFE484),
                mote_opacity: 0.45,
                halo_opacity: 0.14,
                water_color: hex_to_linear(0x36B2C7),
                water_foam: hex_to_linear(0xEEFBFF),
                sun_disc_opacity: 0.92,
                moon_disc_opacity: 0.0,
                campfire_light: 0.45,
                holo_light: 0.30,
                cabin_light: 0.25,
            },
            TimeOfDay::Afternoon => Self {
                sky_top: hex_to_linear(0x3A8FD9),
                sky_mid: hex_to_linear(0x97CEF8),
                sky_bot: hex_to_linear(0xE7F4FF),
                fog_color: hex_to_linear(0xD5ECF9),
                fog_density: 0.009,
                sun_color: hex_to_linear(0xFFF3DA),
                sun_intensity: 2.0,
                sun_dir: Vec3::new(12.0, 18.0, 9.0).normalize(),
                hemi_sky: hex_to_linear(0xD6EDFF),
                hemi_ground: hex_to_linear(0x948574),
                hemi_intensity: 0.94,
                env_intensity: 0.48,
                exposure: 0.98,
                lamp_color: hex_to_linear(0xFFD180),
                lamp_intensity: 0.12,
                rim_color: hex_to_linear(0xDCF4FF),
                cloud_color: hex_to_linear(0xFFFFFF),
                star_opacity: 0.0,
                firefly_opacity: 0.0,
                firefly_color: hex_to_linear(0xFFE484),
                mote_opacity: 0.34,
                halo_opacity: 0.08,
                water_color: hex_to_linear(0x2BA4C2),
                water_foam: hex_to_linear(0xF4FCFF),
                sun_disc_opacity: 0.95,
                moon_disc_opacity: 0.0,
                campfire_light: 0.35,
                holo_light: 0.32,
                cabin_light: 0.18,
            },
            TimeOfDay::Evening => Self {
                sky_top: hex_to_linear(0x363B73),
                sky_mid: hex_to_linear(0x9E5E80),
                sky_bot: hex_to_linear(0xFCAB75),
                fog_color: hex_to_linear(0xC99482),
                fog_density: 0.0125,
                sun_color: hex_to_linear(0xFF9E61),
                sun_intensity: 1.9,
                sun_dir: Vec3::new(-15.0, 7.2, 9.0).normalize(),
                hemi_sky: hex_to_linear(0xFFC09D),
                hemi_ground: hex_to_linear(0x544033),
                hemi_intensity: 0.88,
                env_intensity: 0.38,
                exposure: 1.00,
                lamp_color: hex_to_linear(0xFFB857),
                lamp_intensity: 2.2,
                rim_color: hex_to_linear(0xFFBD80),
                cloud_color: hex_to_linear(0xFFCCA8),
                star_opacity: 0.42,
                firefly_opacity: 0.72,
                firefly_color: hex_to_linear(0xFFE484),
                mote_opacity: 0.16,
                halo_opacity: 0.56,
                water_color: hex_to_linear(0x2E5E82),
                water_foam: hex_to_linear(0xFFE0C4),
                sun_disc_opacity: 0.76,
                moon_disc_opacity: 0.28,
                campfire_light: 2.6,
                holo_light: 1.35,
                cabin_light: 1.65,
            },
            TimeOfDay::Night => Self {
                sky_top: hex_to_linear(0x0B142C),
                sky_mid: hex_to_linear(0x192A52),
                sky_bot: hex_to_linear(0x2D416B),
                fog_color: hex_to_linear(0x1A2947),
                fog_density: 0.0145,
                sun_color: hex_to_linear(0x90ABF0),
                sun_intensity: 0.83,
                sun_dir: Vec3::new(-10.0, 14.0, -9.0).normalize(),
                hemi_sky: hex_to_linear(0x486AA6),
                hemi_ground: hex_to_linear(0x2E2C36),
                hemi_intensity: 0.90,
                env_intensity: 0.17,
                exposure: 1.01,
                lamp_color: hex_to_linear(0xFFBF76),
                lamp_intensity: 3.3,
                rim_color: hex_to_linear(0x8CC2FF),
                cloud_color: hex_to_linear(0x4A5F8C),
                star_opacity: 0.96,
                firefly_opacity: 0.95,
                firefly_color: hex_to_linear(0xFFE484),
                mote_opacity: 0.0,
                halo_opacity: 0.78,
                water_color: hex_to_linear(0x142F54),
                water_foam: hex_to_linear(0x8FBCE6),
                sun_disc_opacity: 0.0,
                moon_disc_opacity: 0.95,
                campfire_light: 3.2,
                holo_light: 2.1,
                cabin_light: 2.2,
            },
        };
        if preset == ScenePreset::WarmCove {
            return base;
        }
        match time {
            TimeOfDay::Morning => Self {
                sky_top: hex_to_linear(0x3C6DA8),
                sky_mid: hex_to_linear(0x84B6DC),
                sky_bot: hex_to_linear(0xD9E8F5),
                fog_color: hex_to_linear(0xCBE0F0),
                sun_color: hex_to_linear(0xE6F2FF),
                sun_intensity: 2.05,
                rim_color: hex_to_linear(0x7DD3FC),
                water_color: hex_to_linear(0x1E7699),
                firefly_color: hex_to_linear(0x67E8F9),
                holo_light: 1.1,
                ..base
            },
            TimeOfDay::Afternoon => Self {
                sky_top: hex_to_linear(0x2B5A94),
                sky_mid: hex_to_linear(0x6EA6D4),
                sky_bot: hex_to_linear(0xCCE2F5),
                fog_color: hex_to_linear(0xBAD6EC),
                sun_color: hex_to_linear(0xF0F7FF),
                sun_intensity: 2.1,
                rim_color: hex_to_linear(0x67E8F9),
                water_color: hex_to_linear(0x1C6F94),
                firefly_color: hex_to_linear(0x67E8F9),
                holo_light: 1.2,
                ..base
            },
            TimeOfDay::Evening => Self {
                sky_top: hex_to_linear(0x191D42),
                sky_mid: hex_to_linear(0x41326E),
                sky_bot: hex_to_linear(0x8F5B9E),
                fog_color: hex_to_linear(0x3A2F63),
                sun_color: hex_to_linear(0xC4B5FD),
                sun_intensity: 1.55,
                lamp_color: hex_to_linear(0x38BDF8),
                lamp_intensity: 2.6,
                rim_color: hex_to_linear(0x67E8F9),
                cloud_color: hex_to_linear(0x6E599C),
                star_opacity: 0.78,
                firefly_opacity: 0.88,
                firefly_color: hex_to_linear(0x67E8F9),
                halo_opacity: 0.68,
                water_color: hex_to_linear(0x183863),
                campfire_light: 2.2,
                holo_light: 2.4,
                cabin_light: 1.6,
                ..base
            },
            TimeOfDay::Night => Self {
                sky_top: hex_to_linear(0x060A18),
                sky_mid: hex_to_linear(0x0F1A38),
                sky_bot: hex_to_linear(0x1C2954),
                fog_color: hex_to_linear(0x101A33),
                sun_color: hex_to_linear(0x93C5FD),
                sun_intensity: 1.1,
                sun_dir: Vec3::new(-11.0, 15.0, -10.0).normalize(),
                hemi_sky: hex_to_linear(0x3D5E9E),
                hemi_ground: hex_to_linear(0x212438),
                hemi_intensity: 0.96,
                env_intensity: 0.28,
                exposure: 1.08,
                lamp_color: hex_to_linear(0x38BDF8),
                lamp_intensity: 3.4,
                rim_color: hex_to_linear(0x67E8F9),
                cloud_color: hex_to_linear(0x293B6B),
                star_opacity: 1.0,
                firefly_opacity: 1.0,
                firefly_color: hex_to_linear(0x67E8F9),
                halo_opacity: 0.86,
                water_color: hex_to_linear(0x0F2547),
                water_foam: hex_to_linear(0x67E8F9),
                campfire_light: 2.8,
                holo_light: 3.2,
                cabin_light: 2.1,
                ..base
            },
        }
    }

    pub fn lerp_toward(&mut self, target: &Self, k: f32) {
        self.sky_top = self.sky_top.lerp(target.sky_top, k);
        self.sky_mid = self.sky_mid.lerp(target.sky_mid, k);
        self.sky_bot = self.sky_bot.lerp(target.sky_bot, k);
        self.fog_color = self.fog_color.lerp(target.fog_color, k);
        self.fog_density += (target.fog_density - self.fog_density) * k;
        self.sun_color = self.sun_color.lerp(target.sun_color, k);
        self.sun_intensity += (target.sun_intensity - self.sun_intensity) * k;
        self.sun_dir = self.sun_dir.lerp(target.sun_dir, k).normalize_or(Vec3::Y);
        self.hemi_sky = self.hemi_sky.lerp(target.hemi_sky, k);
        self.hemi_ground = self.hemi_ground.lerp(target.hemi_ground, k);
        self.hemi_intensity += (target.hemi_intensity - self.hemi_intensity) * k;
        self.env_intensity += (target.env_intensity - self.env_intensity) * k;
        self.exposure += (target.exposure - self.exposure) * k;
        self.lamp_color = self.lamp_color.lerp(target.lamp_color, k);
        self.lamp_intensity += (target.lamp_intensity - self.lamp_intensity) * k;
        self.rim_color = self.rim_color.lerp(target.rim_color, k);
        self.cloud_color = self.cloud_color.lerp(target.cloud_color, k);
        self.star_opacity += (target.star_opacity - self.star_opacity) * k;
        self.firefly_opacity += (target.firefly_opacity - self.firefly_opacity) * k;
        self.firefly_color = self.firefly_color.lerp(target.firefly_color, k);
        self.mote_opacity += (target.mote_opacity - self.mote_opacity) * k;
        self.halo_opacity += (target.halo_opacity - self.halo_opacity) * k;
        self.water_color = self.water_color.lerp(target.water_color, k);
        self.water_foam = self.water_foam.lerp(target.water_foam, k);
        self.sun_disc_opacity += (target.sun_disc_opacity - self.sun_disc_opacity) * k;
        self.moon_disc_opacity += (target.moon_disc_opacity - self.moon_disc_opacity) * k;
        self.campfire_light += (target.campfire_light - self.campfire_light) * k;
        self.holo_light += (target.holo_light - self.holo_light) * k;
        self.cabin_light += (target.cabin_light - self.cabin_light) * k;
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct MaterialGpu {
    /// rgb = linear albedo, w = emissive intensity
    pub color_emissive: [f32; 4],
    /// x = roughness, y = metallic, z = grain_kind, w = unused
    pub params: [f32; 4],
}

/// Builds the 20-entry island material table matching `MATERIAL_NAMES` order in `glb.rs`.
pub fn build_material_palette(
    preset: ScenePreset,
    theme: IslandTheme,
    time: TimeOfDay,
) -> [MaterialGpu; super::glb::MATERIAL_COUNT] {
    let is_starlight = preset == ScenePreset::Starlight || theme == IslandTheme::MidnightStudio;
    let is_nordic = !is_starlight && theme == IslandTheme::NordicMist;
    let is_dark = time.is_dark();

    // Order matches MATERIAL_NAMES:
    // 0 FoliageA, 1 Trunk, 2 FoliageB, 3 PathStone, 4 WoodDark,
    // 5 MetalTrim, 6 RoofTile, 7 FabricAccent, 8 WoodWarm, 9 PlasterWall,
    // 10 Cliff, 11 LanternGlow, 12 Grass, 13 Sand, 14 PlazaStone,
    // 15 MonitorFrame, 16 WindowGlow, 17 GlassTint, 18 HoloAccent, 19 DeskSurface
    // 20 CoralCanvas, 21 IvoryCanvas, 22 GlazedTeal, 23 HoneyOak, 24 Clay, 25 Marigold
    let hexes: [u32; super::glb::MATERIAL_COUNT] = if is_starlight {
        [
            0x29756B, 0x4A3E3C, 0x429C91, 0x536280, 0x222938,
            0x7DD3FC, 0x465887, 0x2DD4BF, 0x7D5A42, 0xC8D2E3,
            0x30394F, 0xFFD07A, 0x2D615A, 0x5D6578, 0x434F69,
            0x161C28, 0xFFCF70, 0x38BDF8, 0x22D3EE, 0x353F57,
            0xCC7691, 0xC9D9ED, 0x326883, 0xA7785E, 0xBA6774, 0xF9B967,
        ]
    } else if is_nordic {
        [
            0x5B8F78, 0x825A3C, 0x7EA893, 0xC2CFD6, 0x586670,
            0xD4A85D, 0x56828F, 0x4A7882, 0xC2AC92, 0xF2E9DC,
            0xB09679, 0xFFE4A8, 0x7EAB8F, 0xE6CFA2, 0xE0E7EA,
            0x333F52, 0xFFDF9E, 0xAEDFF0, 0x38BDF8, 0xE2D0B6,
            0xCD816F, 0xF5ECDC, 0x416C76, 0xC69875, 0xBC6D54, 0xEAB36D,
        ]
    } else {
        [
            0x448867, 0x80573C, 0x84B962, 0xCBBCA4, 0x704934,
            0xE6AE5A, 0xD46B4C, 0x438E89, 0xC88C54, 0xF2E9DC,
            0xA99E91, 0xFFE4A8, 0x86B868, 0xE6CFA2, 0xDCD3C3,
            0x333F52, 0xFFDF9E, 0xAEDFF0, 0x38BDF8, 0xE9B77C,
            0xE27058, 0xFFF1D8, 0x286C79, 0xBD7D47, 0xBC523B, 0xFFB541,
        ]
    };

    let mut out = [MaterialGpu {
        color_emissive: [1.0, 1.0, 1.0, 0.0],
        params: [0.8, 0.0, 0.0, 0.0],
    }; super::glb::MATERIAL_COUNT];

    for (i, hex) in hexes.iter().enumerate() {
        let rgb = hex_to_linear(*hex);
        // params = [roughness, metallic, tex_layer, bump_scale]
        let (emissive, rough, metal, layer, bump) = match i {
            0 | 2 => (0.0, 0.82, 0.0, 9.0, 0.045), // foliage
            8 => (0.0, 0.68, 0.0, 4.0, 0.064), // plank flooring
            1 | 4 => (0.0, 0.64, 0.0, 10.0, 0.075), // continuous grain
            19 | 23 => (0.0, 0.42, 0.0, 10.0, 0.102), // oiled wood
            22 => (0.0, 0.29, 0.04, 0.0, 0.0), // glazed ceramic
            24 => (0.0, 0.59, 0.0, 6.0, 0.035), // terracotta
            25 => (0.0, 0.52, 0.0, 0.0, 0.0),
            3 => (0.0, 0.86, 0.0, 3.0, 0.065), // paving
            10 => (0.0, 0.80, 0.0, super::textures::TEX_SHALE as f32, 0.105),
            14 => (0.0, 0.84, 0.0, 2.0, 0.075), // plaza stone
            5 => (0.0, 0.24, 0.82, 0.0, 0.0), // brass/chrome metal trim
            6 => (0.0, 0.74, 0.0, 5.0, 0.11), // roof tile
            7 | 20 | 21 => (0.0, 0.88, 0.0, 8.0, 0.087), // fabric
            9 => (0.0, 0.88, 0.0, 6.0, 0.04), // plaster
            11 => (if is_dark { 2.5 } else { 0.75 }, 0.28, 0.0, 0.0, 0.0), // lantern glow
            12 => (0.0, 0.90, 0.0, 1.0, 0.045), // grass
            13 => (0.0, 0.92, 0.0, 7.0, 0.05), // sand
            15 => (0.0, 0.36, 0.48, 0.0, 0.0), // monitor frame
            16 => (if is_dark { 2.1 } else { 0.35 }, 0.25, 0.0, 0.0, 0.0), // window glow
            17 => (0.0, 0.08, 0.10, 0.0, 0.0), // glass tint / mirror
            18 => (
                if is_starlight {
                    if is_dark { 2.5 } else { 1.45 }
                } else if is_dark {
                    1.55
                } else {
                    0.60
                },
                0.20,
                0.15,
                0.0,
                0.0,
            ),
            _ => (0.0, 0.80, 0.0, 0.0, 0.0),
        };
        out[i] = MaterialGpu {
            color_emissive: [rgb.x, rgb.y, rgb.z, emissive],
            params: [rough, metal, layer, bump],
        };
    }
    out
}

pub fn grass_tuft_color(preset: ScenePreset, theme: IslandTheme) -> Vec3 {
    let is_starlight = preset == ScenePreset::Starlight || theme == IslandTheme::MidnightStudio;
    hex_to_linear(if is_starlight {
        0x2E7D70
    } else if theme == IslandTheme::NordicMist {
        0x7BA88D
    } else {
        0x6EB860
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::super::textures::{TEX_FABRIC, TEX_GRAIN, TEX_LAYERS, TEX_SHALE};

    #[test]
    fn surfaces_keep_their_texture_layers_across_palettes_and_time() {
        for theme in [IslandTheme::WarmWood, IslandTheme::NordicMist, IslandTheme::MidnightStudio] {
            for time in [TimeOfDay::Morning, TimeOfDay::Afternoon, TimeOfDay::Evening, TimeOfDay::Night] {
                let mats = build_material_palette(ScenePreset::WarmCove, theme, time);
                assert!(mats.iter().all(|m| (0.0..TEX_LAYERS as f32).contains(&m.params[2])));
                assert_eq!(mats[10].params[2], TEX_SHALE as f32);
                assert_ne!(mats[3].params[2], mats[10].params[2]);
                for i in [7, 20, 21] {
                    assert_eq!(mats[i].params[2], TEX_FABRIC as f32);
                }
                for i in [19, 23] {
                    assert_eq!(mats[i].params[2], TEX_GRAIN as f32);
                }
            }
        }
    }
}
