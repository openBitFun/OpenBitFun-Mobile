//! Modular Petit-Planet (星布谷地) anime-chibi Player & Island Peer renderer
//! with live per-slot tinting, soft airbrushed cheek blushes, 360° Creator
//! turntable mode, joyful customize hop, walking stride, wave, and 3D phone raise.

use glam::{Mat4, Vec3};

use super::atmosphere::hex_to_linear;
use super::glb::{AvatarPalette, PlayerAvatarLibrary};
use super::nav::{SceneSpace, resolve_movement_in, sample_walk_y, sample_walk_y_in, steer_toward_in};
use super::plush::{FxVertex, MeshBuilder, push_fx_quad};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HairStyle {
    Bob,
    Fluffy,
    Buns,
    Ponytail,
    Parted,
    Long,
    Twintails,
    Wolf,
}

impl HairStyle {
    pub fn from_str(s: &str) -> Self {
        match s {
            "fluffy" => Self::Fluffy,
            "buns" => Self::Buns,
            "ponytail" => Self::Ponytail,
            "parted" => Self::Parted,
            "long" => Self::Long,
            "twintails" => Self::Twintails,
            "wolf" => Self::Wolf,
            _ => Self::Bob,
        }
    }

    fn index(self) -> usize {
        match self {
            Self::Bob => 0,
            Self::Fluffy => 1,
            Self::Buns => 2,
            Self::Ponytail => 3,
            Self::Parted => 4,
            Self::Long => 5,
            Self::Twintails => 6,
            Self::Wolf => 7,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum FaceStyle {
    Classic,
    Sparkle,
    Gentle,
    Sleepy,
    Button,
}

impl FaceStyle {
    pub fn from_str(s: &str) -> Self {
        match s {
            "sparkle" => Self::Sparkle,
            "gentle" => Self::Gentle,
            "sleepy" => Self::Sleepy,
            "button" => Self::Button,
            _ => Self::Classic,
        }
    }

    fn index(self) -> usize {
        match self {
            Self::Classic => 0,
            Self::Sparkle => 1,
            Self::Gentle => 2,
            Self::Sleepy => 3,
            Self::Button => 4,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum OutfitStyle {
    Cardigan,
    Hoodie,
    Overalls,
    Sailor,
    Vest,
    Dress,
    Jacket,
}

impl OutfitStyle {
    pub fn from_str(s: &str) -> Self {
        match s {
            "hoodie" => Self::Hoodie,
            "overalls" => Self::Overalls,
            "sailor" => Self::Sailor,
            "vest" => Self::Vest,
            "dress" => Self::Dress,
            "jacket" => Self::Jacket,
            _ => Self::Cardigan,
        }
    }

    fn index(self) -> usize {
        match self {
            Self::Cardigan => 0,
            Self::Hoodie => 1,
            Self::Overalls => 2,
            Self::Sailor => 3,
            Self::Vest => 4,
            Self::Dress => 5,
            Self::Jacket => 6,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AccessoryStyle {
    None,
    Glasses,
    Beret,
    Sunhat,
    Hairpin,
    Catears,
    Headphones,
}

impl AccessoryStyle {
    pub fn from_str(s: &str) -> Self {
        match s {
            "glasses" => Self::Glasses,
            "beret" => Self::Beret,
            "sunhat" => Self::Sunhat,
            "hairpin" => Self::Hairpin,
            "catears" => Self::Catears,
            "headphones" => Self::Headphones,
            _ => Self::None,
        }
    }

    fn index(self) -> Option<usize> {
        match self {
            Self::None => None,
            Self::Glasses => Some(0),
            Self::Beret => Some(1),
            Self::Sunhat => Some(2),
            Self::Hairpin => Some(3),
            Self::Catears => Some(4),
            Self::Headphones => Some(5),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PlayerAppearance {
    pub skin_hex: u32,
    pub hair_style: HairStyle,
    pub hair_hex: u32,
    pub face_style: FaceStyle,
    pub eye_hex: u32,
    pub outfit_style: OutfitStyle,
    pub top_hex: u32,
    pub bottom_hex: u32,
    pub accent_hex: u32,
    pub shoe_hex: u32,
    pub accessory: AccessoryStyle,
}

impl Default for PlayerAppearance {
    fn default() -> Self {
        Self {
            skin_hex: 0xF7D4BA,
            hair_style: HairStyle::Bob,
            hair_hex: 0x6E4730,
            face_style: FaceStyle::Sparkle,
            eye_hex: 0x4A80C4,
            outfit_style: OutfitStyle::Cardigan,
            top_hex: 0x3E9C94,
            bottom_hex: 0x465B72,
            accent_hex: 0xF4C55E,
            shoe_hex: 0x694633,
            accessory: AccessoryStyle::Hairpin,
        }
    }
}

impl PlayerAppearance {
    /// Deterministic harmonious styling for each community peer on the Public Island.
    pub fn from_peer_seed(seed_str: &str) -> Self {
        let mut h: u32 = 2166136261;
        for b in seed_str.bytes() {
            h ^= b as u32;
            h = h.wrapping_mul(16777619);
        }
        let skins = [0xFFE6D8, 0xF7D4BA, 0xEEBC97, 0xD89C72];
        let hairs = [
            HairStyle::Bob,
            HairStyle::Fluffy,
            HairStyle::Buns,
            HairStyle::Ponytail,
            HairStyle::Parted,
            HairStyle::Long,
            HairStyle::Twintails,
            HairStyle::Wolf,
        ];
        let hair_cols = [0x6E4730, 0xA46538, 0xE8C478, 0x2B2E38, 0xEC9BB4, 0x6A93C6, 0x6EA383, 0x9A86D9];
        let faces = [FaceStyle::Classic, FaceStyle::Sparkle, FaceStyle::Gentle, FaceStyle::Sleepy, FaceStyle::Button];
        let eyes = [0x6E4A35, 0x4A80C4, 0x4B9B76, 0x8A6FD1, 0xD46D8A, 0x262A34];
        let outfits = [
            OutfitStyle::Cardigan,
            OutfitStyle::Hoodie,
            OutfitStyle::Overalls,
            OutfitStyle::Sailor,
            OutfitStyle::Vest,
            OutfitStyle::Dress,
            OutfitStyle::Jacket,
        ];
        let palettes = [
            (0x3E9C94, 0x465B72, 0xF4C55E, 0x694633),
            (0xE8BD5B, 0x5B6F88, 0xFBF7EC, 0x7A523B),
            (0xE68478, 0xE7DFD2, 0xF7D388, 0x7C4C3D),
            (0xF5F2EA, 0x5A80A8, 0xD9665B, 0x594132),
            (0x639674, 0xDED6C5, 0xE7B457, 0x5A4434),
            (0x9A88CF, 0x3F4961, 0xF7C3D4, 0x52465E),
            (0x3B414D, 0x596272, 0x52C2C4, 0x2A2F38),
        ];
        let accs = [
            AccessoryStyle::None,
            AccessoryStyle::Glasses,
            AccessoryStyle::Beret,
            AccessoryStyle::Sunhat,
            AccessoryStyle::Hairpin,
            AccessoryStyle::Catears,
            AccessoryStyle::Headphones,
        ];
        let pal = palettes[((h >> 12) as usize) % palettes.len()];
        Self {
            skin_hex: skins[(h as usize) % skins.len()],
            hair_style: hairs[((h >> 3) as usize) % hairs.len()],
            hair_hex: hair_cols[((h >> 6) as usize) % hair_cols.len()],
            face_style: faces[((h >> 9) as usize) % faces.len()],
            eye_hex: eyes[((h >> 15) as usize) % eyes.len()],
            outfit_style: outfits[((h >> 18) as usize) % outfits.len()],
            top_hex: pal.0,
            bottom_hex: pal.1,
            accent_hex: pal.2,
            shoe_hex: pal.3,
            accessory: accs[((h >> 22) as usize) % accs.len()],
        }
    }

    fn to_palette(self) -> AvatarPalette {
        let skin = hex_to_linear(self.skin_hex);
        let skin_warm = Vec3::new(skin.x * 1.0, skin.y * 0.78, skin.z * 0.74);
        let hair = hex_to_linear(self.hair_hex);
        let accent = hex_to_linear(self.accent_hex);
        let eye_iris = hex_to_linear(self.eye_hex);
        let iris_light = (eye_iris * 1.45 + Vec3::splat(0.35)).min(Vec3::ONE);
        let (acc_primary, acc_trim) = match self.accessory {
            AccessoryStyle::Sunhat => (hex_to_linear(0xE8CF96), accent),
            AccessoryStyle::Beret => (hex_to_linear(self.top_hex), accent),
            AccessoryStyle::Headphones => (hex_to_linear(0xE8CF96), hex_to_linear(self.top_hex)),
            _ => (hex_to_linear(0xE8CF96), accent),
        };
        AvatarPalette {
            skin,
            skin_warm,
            hair,
            hair_tie: accent,
            top: hex_to_linear(self.top_hex),
            bottom: hex_to_linear(self.bottom_hex),
            accent,
            white: hex_to_linear(0xFAF7F2),
            shoe: hex_to_linear(self.shoe_hex),
            brass: hex_to_linear(0xEAC45E),
            eye_sclera: hex_to_linear(0xFAF8FF),
            eye_dark: hex_to_linear(0x1D1A26),
            eye_iris,
            iris_light,
            eye_white: hex_to_linear(0xFFFFFF),
            mouth: hex_to_linear(0xBA5B5B),
            acc_primary,
            acc_trim,
        }
    }
}

pub fn parse_hex_color(s: Option<&str>, fallback: u32) -> u32 {
    let Some(raw) = s else {
        return fallback;
    };
    let clean = raw.trim().strip_prefix('#').unwrap_or(raw.trim());
    if clean.len() == 6 {
        u32::from_str_radix(clean, 16).unwrap_or(fallback)
    } else {
        fallback
    }
}

#[allow(clippy::too_many_arguments)]
fn render_chibi_character(
    pos: Vec3,
    yaw: f32,
    appearance: PlayerAppearance,
    scale: f32,
    now_sec: f32,
    walk_amt: f32,
    walk_phase: f32,
    wave_active: bool,
    pa: f32,
    react_hop: f32,
    react_twist: f32,
    cam_right: Vec3,
    cam_up: Vec3,
    lib: &PlayerAvatarLibrary,
    mb: &mut MeshBuilder,
    fx_verts: &mut Vec<FxVertex>,
    fx_idxs: &mut Vec<u32>,
    fx_add_verts: &mut Vec<FxVertex>,
    fx_add_idxs: &mut Vec<u32>,
) {
    let palette = appearance.to_palette();
    let outfit = &lib.outfits[appearance.outfit_style.index()];
    let face = &lib.faces[appearance.face_style.index()];
    let hair = &lib.hairs[appearance.hair_style.index()];

    let stride = walk_phase.sin() * walk_amt;
    let walk_bounce = walk_phase.sin().abs() * 0.042 * walk_amt;
    let breath = (now_sec * 2.1).sin() * 0.008;

    let sh_scale = (1.0 - react_hop * 1.4) * scale;
    push_fx_quad(
        fx_verts,
        fx_idxs,
        Vec3::new(pos.x, pos.y + 0.025, pos.z),
        Vec3::X,
        Vec3::Z,
        0.30 * sh_scale,
        0.30 * sh_scale,
        [0.05, 0.04, 0.03, 0.40 * (1.0 - react_hop * 1.4)],
        3.0,
    );

    let base_xf = Mat4::from_translation(pos + Vec3::new(0.0, (walk_bounce + react_hop) * scale, 0.0))
        * Mat4::from_rotation_y(yaw + react_twist)
        * Mat4::from_scale(Vec3::splat(scale));

    let torso_xf = base_xf
        * Mat4::from_translation(outfit.torso.pivot)
        * Mat4::from_rotation_x(walk_amt * 0.05 + pa * 0.05)
        * Mat4::from_rotation_z(stride * 0.028);
    outfit.torso.append_tinted(torso_xf, &palette, mb);

    let head_xf = base_xf
        * Mat4::from_translation(lib.head_base.pivot + Vec3::new(0.0, breath, 0.0))
        * Mat4::from_rotation_x(pa * 0.18 + (now_sec * 1.15).sin() * 0.014)
        * Mat4::from_rotation_z((now_sec * 0.85).cos() * 0.022);
    lib.head_base.append_tinted(head_xf, &palette, mb);
    face.append_tinted(head_xf, &palette, mb);
    hair.append_tinted(head_xf, &palette, mb);
    if let Some(ai) = appearance.accessory.index() {
        lib.accessories[ai].append_tinted(head_xf, &palette, mb);
    }

    let blush_col = [0.98, 0.46, 0.52, 0.48];
    for side in [-1.0_f32, 1.0_f32] {
        let local_p = Vec3::new(side * 0.124, 0.146, 0.194);
        let local_u = Vec3::new(side * 0.84, 0.0, -0.54).normalize();
        let wp = head_xf.transform_point3(local_p);
        let wu = head_xf.transform_vector3(local_u).normalize_or(Vec3::X);
        let wv = head_xf.transform_vector3(Vec3::Y).normalize_or(Vec3::Y);
        push_fx_quad(fx_verts, fx_idxs, wp, wu, wv, 0.042 * scale, 0.026 * scale, blush_col, 2.0);
    }

    let leg_l_xf = base_xf
        * Mat4::from_translation(outfit.leg_l.pivot)
        * Mat4::from_rotation_x(stride * 0.48);
    outfit.leg_l.append_tinted(leg_l_xf, &palette, mb);

    let leg_r_xf = base_xf
        * Mat4::from_translation(outfit.leg_r.pivot)
        * Mat4::from_rotation_x(-stride * 0.48);
    outfit.leg_r.append_tinted(leg_r_xf, &palette, mb);

    let arm_l_xf = base_xf
        * Mat4::from_translation(outfit.arm_l.pivot + Vec3::new(0.0, breath * 0.6, 0.0))
        * Mat4::from_rotation_x(-stride * 0.44 * (1.0 - pa) - 1.18 * pa)
        * Mat4::from_rotation_y(-0.34 * pa)
        * Mat4::from_rotation_z(-0.24 * pa);
    outfit.arm_l.append_tinted(arm_l_xf, &palette, mb);

    let arm_r_xf = if wave_active && pa < 0.1 {
        let wave_osc = (now_sec * 13.5).sin();
        base_xf
            * Mat4::from_translation(outfit.arm_r.pivot + Vec3::new(0.0, breath * 0.6, 0.0))
            * Mat4::from_rotation_z(-2.22 + wave_osc * 0.24)
    } else {
        base_xf
            * Mat4::from_translation(outfit.arm_r.pivot + Vec3::new(0.0, breath * 0.6, 0.0))
            * Mat4::from_rotation_x(stride * 0.44 * (1.0 - pa) - 1.18 * pa)
            * Mat4::from_rotation_y(0.34 * pa)
            * Mat4::from_rotation_z(0.24 * pa)
    };
    outfit.arm_r.append_tinted(arm_r_xf, &palette, mb);

    if pa > 0.03 {
        let p_pos = Vec3::new(0.0, 0.49 + 0.12 * pa, 0.18 + 0.16 * pa);
        let phone_xf = base_xf
            * Mat4::from_translation(p_pos)
            * Mat4::from_rotation_x(-0.38 * pa)
            * Mat4::from_scale(Vec3::splat(0.35 + 0.65 * pa));
        let body_col = hex_to_linear(0x1E293B);
        let screen_col = hex_to_linear(0x67E8F9);
        mb.add_box(phone_xf, Vec3::new(0.090, 0.148, 0.016), body_col, 0.0, 0.24, 0.72);
        mb.add_box(
            phone_xf * Mat4::from_translation(Vec3::new(0.0, 0.0, 0.018)),
            Vec3::new(0.074, 0.126, 0.004),
            screen_col,
            0.95,
            0.15,
            0.85,
        );
        mb.add_box(
            phone_xf * Mat4::from_translation(Vec3::new(0.0, 0.0, -0.018)),
            Vec3::new(0.074, 0.126, 0.004),
            screen_col * 0.85,
            0.70,
            0.18,
            0.80,
        );
        let glow_w = phone_xf.transform_point3(Vec3::new(0.0, 0.0, 0.05));
        push_fx_quad(
            fx_add_verts,
            fx_add_idxs,
            glow_w,
            cam_right,
            cam_up,
            0.40 * pa * scale,
            0.40 * pa * scale,
            [screen_col.x, screen_col.y, screen_col.z, 0.45 * pa],
            0.0,
        );
    }
}

/// Renders an articulated 3D community peer chibi resident on the Public Island.
#[allow(clippy::too_many_arguments)]
pub fn build_peer_chibi(
    pos: Vec3,
    yaw: f32,
    seed_id: &str,
    now_sec: f32,
    walk_amt: f32,
    phone_raised: bool,
    cam_right: Vec3,
    cam_up: Vec3,
    avatars: Option<&PlayerAvatarLibrary>,
    mb: &mut MeshBuilder,
    fx_verts: &mut Vec<FxVertex>,
    fx_idxs: &mut Vec<u32>,
    fx_add_verts: &mut Vec<FxVertex>,
    fx_add_idxs: &mut Vec<u32>,
) {
    let Some(lib) = avatars else {
        return;
    };
    let appearance = PlayerAppearance::from_peer_seed(seed_id);
    let phase_offset = (seed_id.len() as f32) * 1.17;
    render_chibi_character(
        pos,
        yaw,
        appearance,
        0.92,
        now_sec + phase_offset,
        walk_amt,
        now_sec * 5.2 + phase_offset,
        false,
        if phone_raised { 1.0 } else { 0.0 },
        0.0,
        0.0,
        cam_right,
        cam_up,
        lib,
        mb,
        fx_verts,
        fx_idxs,
        fx_add_verts,
        fx_add_idxs,
    );
}

pub struct PlayerSim {
    pub scene_space: SceneSpace,
    pub pos: Vec3,
    pub vel_x: f32,
    pub vel_z: f32,
    pub yaw: f32,
    pub move_target: Option<(f32, f32)>,
    pub walk_phase: f32,
    pub wave_timer: f32,
    pub phone_raised: bool,
    pub phone_anim: f32,
    pub creator_mode: bool,
    pub creator_yaw: f32,
    pub creator_react_timer: f32,
    pub appearance: PlayerAppearance,
    stuck_timer: f32,
}

impl Default for PlayerSim {
    fn default() -> Self {
        Self {
            scene_space: SceneSpace::Cabin,
            pos: Vec3::new(0.25, 0.0, 0.98),
            vel_x: 0.0,
            vel_z: 0.0,
            yaw: 0.26,
            move_target: None,
            walk_phase: 0.0,
            wave_timer: 0.0,
            phone_raised: false,
            phone_anim: 0.0,
            creator_mode: false,
            creator_yaw: 0.26,
            creator_react_timer: 0.0,
            appearance: PlayerAppearance::default(),
            stuck_timer: 0.0,
        }
    }
}

impl PlayerSim {
    pub fn reset_for_space(&mut self, space: SceneSpace) {
        self.scene_space = space;
        self.move_target = None;
        self.vel_x = 0.0;
        self.vel_z = 0.0;
        self.stuck_timer = 0.0;
        self.walk_phase = 0.0;
        match space {
            SceneSpace::Cabin => {
                self.pos = Vec3::new(0.25, 0.0, 0.98);
                self.yaw = 0.26;
            }
            SceneSpace::Island => {
                let (x, z) = (-0.6_f32, 1.8_f32);
                self.pos = Vec3::new(x, sample_walk_y(x, z), z);
                self.yaw = 0.22;
            }
        }
    }

    pub fn walk_to(&mut self, x: f32, z: f32) {
        if self.phone_raised || self.creator_mode {
            return;
        }
        let (tx, tz) = resolve_movement_in(self.scene_space, x, z, 0.0, 0.0, 0.42);
        self.move_target = Some((tx, tz));
        self.stuck_timer = 0.0;
    }

    pub fn trigger_wave(&mut self) {
        self.wave_timer = 1.05;
    }

    pub fn trigger_creator_react(&mut self) {
        self.creator_react_timer = 0.48;
    }

    pub fn update(&mut self, dt: f32, _now_sec: f32, cam_pos: Vec3) {
        let phone_target = if self.phone_raised && !self.creator_mode { 1.0 } else { 0.0 };
        let phone_step = dt * 5.2;
        if self.phone_anim < phone_target {
            self.phone_anim = (self.phone_anim + phone_step).min(1.0);
        } else if self.phone_anim > phone_target {
            self.phone_anim = (self.phone_anim - phone_step).max(0.0);
        }

        if self.wave_timer > 0.0 {
            self.wave_timer = (self.wave_timer - dt).max(0.0);
        }
        if self.creator_react_timer > 0.0 {
            self.creator_react_timer = (self.creator_react_timer - dt).max(0.0);
        }

        if self.creator_mode {
            self.move_target = None;
            let k = (dt * 12.0).min(1.0);
            self.vel_x *= 1.0 - k;
            self.vel_z *= 1.0 - k;
            let diff = self.creator_yaw - self.yaw;
            self.yaw += diff.sin().atan2(diff.cos()) * (dt * 11.0).min(1.0);
            self.pos.y = sample_walk_y_in(self.scene_space, self.pos.x, self.pos.z);
            return;
        }

        if self.phone_raised {
            self.move_target = None;
            let to_cam = (cam_pos.x - self.pos.x).atan2(cam_pos.z - self.pos.z);
            let diff = to_cam - self.yaw;
            self.yaw += diff.sin().atan2(diff.cos()) * (dt * 10.0).min(1.0);
        }

        let max_speed = if self.scene_space == SceneSpace::Cabin { 2.75_f32 } else { 3.75_f32 };
        let (desired_vx, desired_vz) = if let Some((tx, tz)) = self.move_target {
            let (dx, dz, dist) = steer_toward_in(self.scene_space, self.pos.x, self.pos.z, tx, tz, 0.40);
            if dist < 0.18 {
                self.move_target = None;
                (0.0, 0.0)
            } else {
                let s = (dist * 2.8).clamp(0.95, max_speed);
                (dx * s, dz * s)
            }
        } else {
            (0.0, 0.0)
        };

        let accel = if self.move_target.is_some() { 12.0 } else { 10.0 };
        let k = 1.0 - (-accel * dt).exp();
        self.vel_x += (desired_vx - self.vel_x) * k;
        self.vel_z += (desired_vz - self.vel_z) * k;
        let speed = self.vel_x.hypot(self.vel_z);

        if speed > 0.03 {
            let prev_x = self.pos.x;
            let prev_z = self.pos.z;
            let (nx, nz) = resolve_movement_in(
                self.scene_space,
                self.pos.x,
                self.pos.z,
                self.vel_x * dt,
                self.vel_z * dt,
                0.40,
            );
            self.pos.x = nx;
            self.pos.z = nz;
            self.walk_phase += dt * (4.6 + speed * 2.4);
            let moved = (nx - prev_x).hypot(nz - prev_z);
            if let Some((tx, tz)) = self.move_target {
                let dist_to_goal = (tx - nx).hypot(tz - nz);
                if dist_to_goal < 0.85 && moved < dt * 0.12 {
                    self.stuck_timer += dt;
                    if self.stuck_timer > 0.35 {
                        self.move_target = None;
                        self.vel_x = 0.0;
                        self.vel_z = 0.0;
                        self.stuck_timer = 0.0;
                    }
                } else {
                    self.stuck_timer = 0.0;
                }
            }
            let target_yaw = self.vel_x.atan2(self.vel_z);
            let diff = target_yaw - self.yaw;
            self.yaw += diff.sin().atan2(diff.cos()) * (dt * 12.0).min(1.0);
        }

        self.pos.y = sample_walk_y_in(self.scene_space, self.pos.x, self.pos.z);
    }

    #[allow(clippy::too_many_arguments)]
    pub fn build_mesh(
        &self,
        now_sec: f32,
        cam_right: Vec3,
        cam_up: Vec3,
        avatars: Option<&PlayerAvatarLibrary>,
        mb: &mut MeshBuilder,
        fx_verts: &mut Vec<FxVertex>,
        fx_idxs: &mut Vec<u32>,
        fx_add_verts: &mut Vec<FxVertex>,
        fx_add_idxs: &mut Vec<u32>,
    ) {
        let Some(lib) = avatars else {
            return;
        };
        let speed = self.vel_x.hypot(self.vel_z);
        let walk_amt = (speed / 2.2).clamp(0.0, 1.0);
        let pa = self.phone_anim * self.phone_anim * (3.0 - 2.0 * self.phone_anim);
        let rt = self.creator_react_timer / 0.48;
        let react_hop = if rt > 0.0 { (rt * std::f32::consts::PI).sin() * 0.085 } else { 0.0 };
        let react_twist = if rt > 0.0 { (rt * std::f32::consts::PI * 2.0).sin() * 0.16 * rt } else { 0.0 };
        render_chibi_character(
            self.pos,
            self.yaw,
            self.appearance,
            1.0,
            now_sec,
            walk_amt,
            self.walk_phase,
            self.wave_timer > 0.0,
            pa,
            react_hop,
            react_twist,
            cam_right,
            cam_up,
            lib,
            mb,
            fx_verts,
            fx_idxs,
            fx_add_verts,
            fx_add_idxs,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::super::glb::parse_player_avatars;

    #[test]
    fn player_avatar_builds_cleanly_for_all_modular_combos_and_states() {
        let lib = parse_player_avatars().expect("world_player_avatars.glb should load");
        for (h, f, o, a) in [
            (HairStyle::Bob, FaceStyle::Classic, OutfitStyle::Cardigan, AccessoryStyle::None),
            (HairStyle::Fluffy, FaceStyle::Sparkle, OutfitStyle::Hoodie, AccessoryStyle::Glasses),
            (HairStyle::Buns, FaceStyle::Gentle, OutfitStyle::Overalls, AccessoryStyle::Beret),
            (HairStyle::Ponytail, FaceStyle::Sleepy, OutfitStyle::Sailor, AccessoryStyle::Sunhat),
            (HairStyle::Parted, FaceStyle::Button, OutfitStyle::Vest, AccessoryStyle::Hairpin),
            (HairStyle::Long, FaceStyle::Sparkle, OutfitStyle::Dress, AccessoryStyle::Catears),
            (HairStyle::Twintails, FaceStyle::Classic, OutfitStyle::Jacket, AccessoryStyle::Headphones),
            (HairStyle::Wolf, FaceStyle::Sleepy, OutfitStyle::Cardigan, AccessoryStyle::Headphones),
        ] {
            let mut p = PlayerSim::default();
            p.appearance.hair_style = h;
            p.appearance.face_style = f;
            p.appearance.outfit_style = o;
            p.appearance.accessory = a;
            p.creator_mode = true;
            p.trigger_creator_react();
            let mut mb = MeshBuilder::default();
            let (mut fv, mut fi, mut av, mut ai) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
            p.build_mesh(0.5, Vec3::X, Vec3::Y, Some(&lib), &mut mb, &mut fv, &mut fi, &mut av, &mut ai);
            assert!(mb.verts.len() > 2000, "too few verts for ({h:?},{f:?},{o:?},{a:?})");
            assert!(!mb.indices.is_empty());
            assert!(mb.verts.iter().all(|v| v.pos.iter().all(|c| c.is_finite())));
            assert!(fv.len() >= 12, "shadow + cheek blushes missing");
        }
        // Peer deterministic chibi rendering with raised 3D phone
        let mut mb = MeshBuilder::default();
        let (mut fv, mut fi, mut av, mut ai) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
        build_peer_chibi(
            Vec3::new(1.0, 0.0, 1.0),
            0.3,
            "community:alice",
            1.2,
            0.0,
            true,
            Vec3::X,
            Vec3::Y,
            Some(&lib),
            &mut mb,
            &mut fv,
            &mut fi,
            &mut av,
            &mut ai,
        );
        assert!(mb.verts.len() > 2000);
        assert!(!av.is_empty(), "peer raised phone halo missing");
        assert_eq!(PlayerAppearance::from_peer_seed("u1"), PlayerAppearance::from_peer_seed("u1"));
    }
}
