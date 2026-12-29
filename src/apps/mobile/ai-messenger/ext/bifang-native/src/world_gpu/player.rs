//! Modular player and island resident renderer
//! with live per-slot tinting, soft airbrushed cheek blushes, 360° Creator
//! turntable mode, joyful customize hop, walking stride, wave, and 3D phone raise.

use glam::{Mat3, Mat4, Vec2, Vec3};

use super::motion::{Arm, BODY_SCALE, HEAD_SCALE, Motion, Pose, PREVIEW_SPEED};

use super::atmosphere::hex_to_linear;
use super::glb::{AvatarPalette, PlayerAvatarLibrary};
use super::nav::{CABIN_PLAYER_SPAWN, SceneSpace, resolve_movement_in, sample_walk_y, sample_walk_y_in, steer_toward_in};
use super::plush::{Exchange, FxVertex, MeshBuilder, push_fx_quad};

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
    Freckles,
}

impl FaceStyle {
    pub fn from_str(s: &str) -> Self {
        match s {
            "sparkle" => Self::Sparkle,
            "gentle" => Self::Gentle,
            "sleepy" => Self::Sleepy,
            "button" => Self::Button,
            "freckles" => Self::Freckles,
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
            Self::Freckles => 5,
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
    Postman,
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
            "postman" => Self::Postman,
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
            Self::Postman => 7,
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
    Postcap,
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
            "postcap" => Self::Postcap,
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
            Self::Postcap => Some(6),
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
            outfit_style: OutfitStyle::Dress,
            top_hex: 0xC9B093,
            bottom_hex: 0x6B5749,
            accent_hex: 0xFAF5EB,
            shoe_hex: 0x544035,
            accessory: AccessoryStyle::Hairpin,
        }
    }
}

impl PlayerAppearance {
    fn peer_hash(seed_str: &str) -> u32 {
        let mut h: u32 = 2166136261;
        for b in seed_str.bytes() {
            h ^= b as u32;
            h = h.wrapping_mul(16777619);
        }
        h
    }

    /// Deterministic harmonious styling for each community peer on the Public Island.
    pub fn from_peer_seed(seed_str: &str) -> Self {
        let h = Self::peer_hash(seed_str);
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
        let faces = [
            FaceStyle::Classic, FaceStyle::Sparkle, FaceStyle::Gentle,
            FaceStyle::Sleepy, FaceStyle::Button, FaceStyle::Freckles,
        ];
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
            eye_dark: hex_to_linear(0x30202C),
            eye_iris,
            iris_light,
            eye_white: hex_to_linear(0xFFFFFF),
            mouth: hex_to_linear(0x893B37),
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

// Two unevenly spaced blinks. The lid falls faster than it opens.
fn eye_closure(time: f32) -> f32 {
    let t = time.rem_euclid(8.7);
    let d = if t < 4.5 { t - 2.75 } else { t - 6.25 };
    let k = (1.0 - d.abs() / if d < 0.0 { 0.085 } else { 0.135 }).clamp(0.0, 1.0);
    k * k * (3.0 - 2.0 * k)
}

// Look toward the next turn before the head catches up. Offsets are in
// local face units so close-ups and distant residents share one expression.
fn eye_target(time: f32, walk: f32, turn: f32, phone: f32) -> Vec2 {
    let lead = ((time + 0.18) * 1.04).sin().powi(5);
    let idle = Vec2::new(0.0068 * lead, 0.0022 * lead.abs()) * (1.0 - walk);
    let glance = idle + Vec2::new(0.009 * turn, -0.0015 * walk);
    glance.lerp(Vec2::new(0.0, -0.009), phone)
}

const WAVE_DURATION: f32 = 1.05;

fn wave_weight(remaining: f32) -> f32 {
    let t = (remaining.min(WAVE_DURATION - remaining) / 0.21).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

// Anticipate the greeting, spring up on the first beat, and meet the
// viewer's gaze on the second, while the hand is still raised.
#[derive(Default, Debug, PartialEq)]
struct Greeting {
    nod: f32,
    hop: f32,
    squint: f32,
    kick: f32,
}

fn greeting_beats(remaining: f32) -> Greeting {
    let t = WAVE_DURATION - remaining;
    let pulse = |center: f32, radius: f32| {
        let x = (t - center) / radius;
        (1.0 - x * x).max(0.0).powi(2)
    };
    let nod = 0.14 * pulse(0.11, 0.11) - 0.09 * pulse(0.32, 0.19)
        + 0.085 * pulse(0.54, 0.15) - 0.036 * pulse(0.73, 0.16);
    let squint = ((0.23 - (t - 0.36).abs()) / 0.115).clamp(0.0, 1.0);
    Greeting {
        nod,
        hop: (0.051 - 4.9 * (t - 0.31).powi(2)).max(0.0),
        squint: squint * squint * (3.0 - 2.0 * squint),
        kick: pulse(0.49, 0.31),
    }
}

#[derive(Clone, Copy, Debug, Default)]
struct CompanionPose {
    look: f32,
    turn: f32,
    reach: f32,
    stroke: f32,
    offer: f32,
    play: f32,
}

#[allow(clippy::too_many_arguments)]
fn render_chibi_character(
    pos: Vec3,
    yaw: f32,
    appearance: PlayerAppearance,
    scale: f32,
    now_sec: f32,
    motion: Motion,
    companion: CompanionPose,
    wave_remaining: f32,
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
) -> Option<Vec3> {
    let palette = appearance.to_palette();
    let outfit = &lib.outfits[appearance.outfit_style.index()];
    let face = &lib.faces[appearance.face_style.index()];
    let hair = &lib.hairs[appearance.hair_style.index()];

    let beats = greeting_beats(wave_remaining);
    let nod_beat = beats.nod * (1.0 - pa);
    let reach = companion.reach;
    let play = companion.play;
    let dip = 0.16 * nod_beat.max(0.0) + 0.040 * reach + 0.010 * companion.stroke;
    let gait = motion.pose(dip, beats.kick * (1.0 - pa));
    let stride = gait.stride;
    let walk_amt = gait.amount;
    let inhale = (now_sec * 2.1).sin();
    let breath = inhale * 0.005 * (1.0 - 0.65 * walk_amt);
    let glance = (now_sec * 1.04).sin().powi(5) * (1.0 - walk_amt) * (1.0 - pa) * (1.0 - companion.look);
    let wave = wave_weight(wave_remaining) * (1.0 - pa);
    let react_hop = react_hop + beats.hop * (1.0 - walk_amt) * (1.0 - pa);
    let elapsed = WAVE_DURATION - wave_remaining;
    let wave_phase = elapsed * 18.0 - 2.0 * elapsed * elapsed;
    let sway = (now_sec * 1.35).sin() * 0.028 * (1.0 - walk_amt) * (1.0 - pa);
    let side_lean = -companion.turn * (0.058 + 0.17 * reach);
    let roll = sway + side_lean - 0.081 * gait.weight + 0.033 * gait.turn
        - (0.092 + 0.026 * wave_phase.sin()) * wave;
    let twist = 0.16 * stride - 0.067 * gait.weight + 0.062 * glance + 0.13 * wave + 0.28 * companion.turn;
    let lean = walk_amt * 0.055 + 0.115 * gait.run + 0.045 * pa + 0.52 * nod_beat + 0.085 * reach;

    // A broad penumbra follows the body. The two contact patches below
    // use the shoe axes so they also turn when the player changes course.
    let facing = Mat3::from_rotation_y(yaw + react_twist);
    let sh_scale = (1.0 + react_hop) * scale;
    push_fx_quad(
        fx_verts,
        fx_idxs,
        Vec3::new(pos.x, pos.y + 0.025, pos.z),
        facing.x_axis,
        facing.z_axis,
        0.41 * sh_scale,
        0.34 * sh_scale,
        [0.069, 0.047, 0.061, 0.46 * (1.0 - react_hop * 2.6)],
        3.0,
    );

    let root = Mat4::from_translation(pos + Vec3::new(0.0, (gait.rise + react_hop) * scale, 0.0))
        * Mat4::from_mat3(facing)
        * Mat4::from_scale(Vec3::splat(scale));

    let base_xf = root * Mat4::from_scale(BODY_SCALE);
    let torso_xf = base_xf
        * Mat4::from_translation(outfit.torso.pivot + Vec3::Y * (0.45 * breath))
        * Mat4::from_rotation_z(roll)
        * Mat4::from_rotation_x(lean)
        * Mat4::from_rotation_y(twist);
    let flutter = 0.010 * walk_amt + 0.017 * stride * stride
        + 0.33 * react_hop + 0.025 * gait.turn.abs();
    let torso_pose = if matches!(appearance.outfit_style, OutfitStyle::Dress | OutfitStyle::Sailor) {
        Pose::Hem {
            rotation: Mat3::from_rotation_y(gait.cloth.x - 1.15 * twist)
                * Mat3::from_rotation_x(-lean - 0.063 * gait.cloth.y)
                * Mat3::from_rotation_z(-0.72 * roll - 0.035 * stride),
            lift: 0.54 * flutter + 0.008 * gait.weight * stride - 0.024 * nod_beat,
            stride,
            trail: gait.cloth,
        }
    } else {
        Pose::Rest
    };
    outfit.torso.append_posed(torso_xf, &palette, mb, torso_pose);

    let head_pos = torso_xf.transform_point3(
        lib.head_base.pivot - outfit.torso.pivot + Vec3::Y * (0.55 * breath - 0.009),
    );
    let nod = (now_sec * 1.15).sin() * 0.022 + 0.83 * gait.rise
        - 0.043 * wave + nod_beat + 0.049 * stride * gait.weight;
    let head_xf = Mat4::from_translation(head_pos)
        * Mat4::from_rotation_y(yaw + react_twist + 0.046 * stride + 0.19 * gait.turn
            + 0.135 * glance - 0.12 * wave + 0.74 * companion.turn)
        * Mat4::from_rotation_x(pa * 0.21 + nod + 0.055 * gait.run
            + 0.35 * companion.look + 0.08 * companion.stroke - 0.13 * play)
        * Mat4::from_rotation_z((now_sec * 0.85).cos() * 0.046 - (0.18 + 0.043 * (wave_phase - 0.74).sin()) * wave
            - stride * 0.054 + 0.042 * gait.weight - 0.073 * glance + 0.48 * side_lean)
        * Mat4::from_scale(Vec3::splat(HEAD_SCALE * scale));
    let shadow = &lib.fringe_shadows[appearance.hair_style.index()];
    lib.head_base.append_posed(head_xf, &palette, mb, Pose::Head(shadow));
    if appearance.face_style == FaceStyle::Gentle {
        // Its sculpted crescent eyes already smile even at rest.
        face.append_tinted(head_xf, &palette, mb);
    } else {
        let pose = Pose::Face {
            blink: eye_closure(now_sec).max(beats.squint * (1.0 - pa)),
            smile: wave.max(0.63 * companion.look),
            gaze: eye_target(now_sec, walk_amt, gait.turn, pa) * (1.0 - wave - companion.look).max(0.0)
                + Vec2::new(0.010 * companion.turn, -0.008 * companion.look),
        };
        face.append_posed(head_xf, &palette, mb, pose);
    }
    let hair_swing = gait.swing - react_twist * 0.60 - 0.046 * glance
        + 0.021 * (1.7 * now_sec).sin() + 0.058 * wave * (wave_phase - 1.6).sin();
    let hair_pose = Pose::Hair {
        tuck: appearance.hair_style == HairStyle::Buns && matches!(
            appearance.accessory, AccessoryStyle::Postcap | AccessoryStyle::Beret | AccessoryStyle::Sunhat
        ),
        rotation: Mat3::from_rotation_y(hair_swing) * Mat3::from_rotation_x(flutter + 0.065 * walk_amt),
        lift: flutter + 0.014 * gait.weight * stride - 0.004 * inhale,
    };
    hair.append_posed(head_xf, &palette, mb, hair_pose);
    if let Some(ai) = appearance.accessory.index() {
        lib.accessories[ai].append_tinted(head_xf, &palette, mb);
    }

    for (part, leg) in [(&outfit.leg_l, &gait.legs[0]), (&outfit.leg_r, &gait.legs[1])] {
        let leg_xf = base_xf * Mat4::from_translation(part.pivot);
        part.append_posed(leg_xf, &palette, mb, Pose::Leg(leg));
        let shoe = leg_xf.transform_point3(Vec3::new(0.0, -part.pivot.y, leg.forward + 0.020));
        let lift = ((react_hop + leg.lift) / 0.11).clamp(0.0, 1.0);
        if lift < 1.0 {
            // A lifted sole casts a wider, fainter patch. Keep the centre
            // on the floor instead of carrying it up with the animated ankle.
            let spread = (1.0 + 0.67 * lift) * scale;
            let opacity = 0.76 * (1.0 - lift).powi(2);
            push_fx_quad(
                fx_verts, fx_idxs, Vec3::new(shoe.x, pos.y + 0.012, shoe.z),
                facing.x_axis, facing.z_axis, 0.124 * spread, 0.188 * spread,
                [0.041, 0.027, 0.036, opacity], 3.0,
            );
        }
    }

    let mut hand = None;
    // Anchor both shoulders to the turning ribcage, not just to world yaw.
    // The advancing shoulder leads the forearm; the wrist follows the elbow.
    for (side, arm) in [(1.0, &outfit.arm_l), (-1.0, &outfit.arm_r)] {
        let greeting = if side < 0.0 { wave } else { 0.0 };
        let toward = (side * companion.turn).max(0.0);
        let extend = toward * reach;
        let free = (1.0 - pa) * (1.0 - greeting);
        let swing = side * (stride + 0.25 * gait.weight) * free;
        let clearance = if side < 0.0 && appearance.outfit_style == OutfitStyle::Postman {
            0.16
        } else if matches!(appearance.outfit_style, OutfitStyle::Dress | OutfitStyle::Sailor) {
            0.127
        } else {
            0.0
        };
        let spread = (0.038 + clearance + 0.048 * walk_amt + 0.025 * inhale) * free
            + 0.15 * (wave - greeting) - 0.24 * pa
            + (1.28 + 0.085 * wave_phase.sin()) * greeting
            + extend * (1.00 - clearance - 0.27 * companion.stroke - 0.29 * companion.offer)
            + 0.54 * play;
        let shoulder = torso_xf.transform_point3(arm.pivot - outfit.torso.pivot);
        let arm_xf = Mat4::from_translation(shoulder)
            * Mat4::from_rotation_y(yaw + react_twist + 0.24 * companion.turn)
            * Mat4::from_scale(BODY_SCALE * scale)
            * Mat4::from_rotation_x(swing * (0.53 + gait.run * 0.18) - 1.18 * pa)
            * Mat4::from_rotation_y(-side * (0.34 * pa + 0.35 * greeting))
            * Mat4::from_rotation_z(side * spread + sway * free);
        // A soft inward carrying angle keeps the elbow clear of the skirt.
        // The wrist trails the arm on the return stroke, relaxing at rest.
        let bend = (0.14 + 0.15 * walk_amt + 0.48 * gait.run) * free
            - 0.21 * swing + 0.105 * greeting + 0.45 * play + 0.25 * extend;
        let raise = (1.06 + 0.26 * (wave_phase - 0.58).sin()) * greeting
            - (0.116 + 0.031 * inhale) * free + 0.49 * extend + 0.28 * play;
        let flick = (0.32 + 0.44 * (wave_phase - 1.19).sin()) * greeting
            + (0.026 - 0.085 * side * gait.weight) * free;
        let pose = Arm::new(side, bend, raise, flick);
        if toward > 0.01 && reach > 0.01 {
            hand = Some(arm_xf.transform_point3(pose.palm()));
        }
        arm.append_posed(arm_xf, &palette, mb, Pose::Arm(pose));
    }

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
    hand
}

/// Renders an articulated 3D community peer chibi resident on the Public Island.
#[allow(clippy::too_many_arguments)]
pub fn build_peer_chibi(
    pos: Vec3,
    yaw: f32,
    seed_id: &str,
    now_sec: f32,
    motion: Motion,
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
    // Residents with equal-length IDs should not all blink and step together.
    let phase_offset = (PlayerAppearance::peer_hash(seed_id) % 8700) as f32 * 0.001;
    render_chibi_character(
        pos,
        yaw,
        appearance,
        0.92,
        now_sec + phase_offset,
        motion,
        CompanionPose::default(),
        0.0,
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
    motion: Motion,
    companion: CompanionPose,
    pub preview_walk: bool,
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
            pos: CABIN_PLAYER_SPAWN,
            vel_x: 0.0,
            vel_z: 0.0,
            yaw: 0.26,
            move_target: None,
            motion: Motion::default(),
            companion: CompanionPose::default(),
            preview_walk: false,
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
        self.motion = Motion::default();
        self.companion = CompanionPose::default();
        match space {
            SceneSpace::Cabin => {
                self.pos = CABIN_PLAYER_SPAWN;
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
        self.wave_timer = WAVE_DURATION;
    }

    pub fn trigger_creator_react(&mut self) {
        self.creator_react_timer = 0.48;
    }

    pub fn update(&mut self, dt: f32, _now_sec: f32, cam_pos: Vec3) {
        let prev_yaw = self.yaw;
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
            let speed = if self.preview_walk { PREVIEW_SPEED } else { 0.0 };
            self.motion.advance(dt, speed, self.yaw - prev_yaw);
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

        let mut moved = 0.0;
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
            moved = (nx - prev_x).hypot(nz - prev_z);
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

        self.motion.advance(dt, moved / dt.max(0.001), self.yaw - prev_yaw);
        self.pos.y = sample_walk_y_in(self.scene_space, self.pos.x, self.pos.z);
    }

    // Let the feet settle before reaching. Aim the nearer shoulder and
    // both eyes at the same companion, regardless of the camera orbit.
    pub fn respond(&mut self, dt: f32, view_right: Vec3, close: bool, buddy: Vec3, beat: Exchange) {
        if self.creator_mode || self.phone_raised {
            self.companion = CompanionPose::default();
            return;
        }
        let idle = (1.0 - self.vel_x.hypot(self.vel_z) / 0.70).clamp(0.0, 1.0);
        let ease = 1.0 - (-12.0 * dt).exp();
        let delta = buddy - self.pos;
        let offset = delta.x.atan2(delta.z) - self.yaw;
        let angle = offset.sin().atan2(offset.cos());
        let weight = idle * (1.0 - self.phone_anim) * (1.0 - wave_weight(self.wave_timer));
        // A passing glance should never rotate the feet a bit more on
        // every idle cycle. Only stage a pose for a closeup or an action.
        if close || beat.pat.max(beat.offer).max(beat.play) > 0.0 {
            let target = (-view_right.z).atan2(view_right.x) - self.yaw;
            self.yaw += target.sin().atan2(target.cos()) * idle * (1.0 - (-6.0 * dt).exp());
        }
        let pose = &mut self.companion;
        pose.look += (weight * beat.look - pose.look) * ease;
        pose.turn += (angle.clamp(-1.0, 1.0) * weight * beat.look - pose.turn) * ease;
        pose.reach += (weight * beat.pat.max(beat.offer) - pose.reach) * ease;
        pose.offer += (weight * beat.offer - pose.offer) * ease;
        pose.play += (weight * beat.play - pose.play) * ease;
        pose.stroke = beat.stroke * pose.reach;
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
    ) -> Option<Vec3> {
        let lib = avatars?;
        let pa = self.phone_anim * self.phone_anim * (3.0 - 2.0 * self.phone_anim);
        let rt = self.creator_react_timer / 0.48;
        let hop_limit = match self.appearance.accessory {
            AccessoryStyle::Postcap | AccessoryStyle::Sunhat | AccessoryStyle::Beret => 0.034,
            _ => 0.064,
        };
        let react_hop = (rt * std::f32::consts::PI).sin() * hop_limit;
        let react_twist = if rt > 0.0 { (rt * std::f32::consts::PI * 2.0).sin() * 0.16 * rt } else { 0.0 };
        render_chibi_character(
            self.pos,
            self.yaw,
            self.appearance,
            1.0,
            now_sec,
            self.motion,
            self.companion,
            self.wave_timer,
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
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::super::glb::parse_player_avatars;

    #[test]
    fn idle_glances_in_follow_mode_do_not_turn_the_feet() {
        let mut player = PlayerSim::default();
        let heading = player.yaw;
        let buddy = player.pos - Vec3::X * 0.85;
        for _ in 0..90 {
            let glance = Exchange { look: 0.8, ..Exchange::default() };
            player.respond(1.0 / 30.0, Vec3::X, false, buddy, glance);
        }
        assert_eq!(player.yaw, heading);
        assert!(player.companion.turn.abs() > 0.4);
        assert_eq!(player.companion.reach, 0.0);
    }

    #[test]
    fn companion_response_reaches_with_the_near_hand_and_releases_for_phone_and_creator() {
        let lib = parse_player_avatars().unwrap();
        let mut p = PlayerSim::default();
        for side in [-1.0, 1.0] {
            let target = p.pos + Vec3::new(0.65 * side, 0.32, 0.08);
            let pet = Exchange { look: 1.0, pat: 1.0, stroke: 1.0, ..Exchange::default() };
            for _ in 0..30 {
                p.respond(1.0 / 30.0, Vec3::X, true, target, pet);
            }
            let mut mb = MeshBuilder::default();
            let hand = p.build_mesh(0.4, Vec3::X, Vec3::Y, Some(&lib), &mut mb, &mut vec![],
                &mut vec![], &mut vec![], &mut vec![]).unwrap();
            assert!((hand.x - p.pos.x) * side > 0.30);
            assert!((0.20..0.46).contains(&hand.distance(target)), "{hand:?} {target:?}");
            p.phone_raised = true;
            p.respond(0.03, Vec3::X, false, target, pet);
            assert_eq!(p.companion.reach, 0.0);
            p.phone_raised = false;
            p.creator_mode = true;
            p.respond(0.03, Vec3::X, false, target, pet);
            assert_eq!(p.companion.turn, 0.0);
            p.creator_mode = false;
        }
    }

    #[test]
    fn painted_folds_stay_on_the_garment_during_a_step_or_wave() {
        let lib = parse_player_avatars().unwrap();
        let palette = PlayerAppearance::default().to_palette();
        let dress = &lib.outfits[OutfitStyle::Dress.index()];
        let sailor = &lib.outfits[OutfitStyle::Sailor.index()];
        let hoodie = &lib.outfits[OutfitStyle::Hoodie.index()];
        for (part, flag, sleeve) in [
            (&dress.torso, -8.0, false),
            (&dress.torso, -1.0, false),
            (&sailor.torso, -1.0, false),
            (&dress.arm_l, -1.0, true),
            (&hoodie.arm_l, -1.0, true),
        ] {
            let pose = if sleeve {
                Pose::Arm(Arm::new(1.0, 0.35, 1.1, 0.3))
            } else {
                Pose::Hem {
                    rotation: Mat3::from_rotation_y(0.19),
                    lift: 0.02,
                    stride: 0.8,
                    trail: Vec2::new(-0.12, 0.6),
                }
            };
            let mut posed = MeshBuilder::default();
            part.append_posed(Mat4::IDENTITY, &palette, &mut posed, pose);
            let mut valley = false;
            let mut ridge = false;
            for (v, p) in part.verts.iter().zip(&posed.verts) {
                if p.mat[3] == flag {
                    assert_eq!(v.flow, p.color[3]);
                    assert!((-1.0..=1.0).contains(&v.flow));
                    valley |= v.flow < -0.35;
                    ridge |= v.flow > 0.35;
                }
            }
            assert!(valley && ridge, "missing signed relief for material {flag}");
        }
    }

    #[test]
    fn gaze_moves_both_irises_under_fixed_lids_and_follows_the_phone() {
        use super::super::glb::ColorSlot;
        let lib = parse_player_avatars().unwrap();
        let palette = PlayerAppearance::default().to_palette();
        let glance = eye_target(1.3, 0.0, 0.0, 0.0);
        assert!(glance.x > 0.005);
        assert_eq!(eye_target(1.3, 1.0, 0.6, 1.0), Vec2::new(0.0, -0.009));
        for (style, slot, flag) in [
            (FaceStyle::Classic, ColorSlot::EyeOpen, -10.0),
            (FaceStyle::Sparkle, ColorSlot::EyeStar, -11.0),
        ] {
            let face = &lib.faces[style.index()];
            let draw = |gaze, blink| {
                let mut mesh = MeshBuilder::default();
                let pose = Pose::Face { gaze, blink, smile: 0.0 };
                face.append_posed(Mat4::IDENTITY, &palette, &mut mesh, pose);
                mesh
            };
            let rest = draw(Vec2::ZERO, 0.0);
            let look = draw(glance, 0.0);
            let blink = draw(glance, 1.0);
            let mut eyes = [false; 2];
            for (i, v) in face.verts.iter().enumerate() {
                if v.slot != slot {
                    continue;
                }
                let a = &rest.verts[i];
                let b = &look.verts[i];
                eyes[usize::from(v.pos[0] > 0.0)] = true;
                assert_eq!(a.pos, b.pos);
                assert_eq!(b.mat[3], flag);
                assert!((a.mat[1] - b.mat[1] - glance.x).abs() < 1e-6);
                assert!((a.mat[2] - b.mat[2] - glance.y).abs() < 1e-6);
                assert_eq!(blink.verts[i].mat[0], 1.0);
            }
            assert_eq!(eyes, [true, true]);
        }
    }

    #[test]
    fn blink_closes_then_opens_without_a_jump_at_loop_boundary() {
        assert_eq!(eye_closure(0.0), 0.0);
        assert_eq!(eye_closure(8.7), 0.0);
        for at in [2.75, 6.25] {
            assert_eq!(eye_closure(at), 1.0);
            assert!(eye_closure(at - 0.05) < eye_closure(at + 0.05));
            assert_eq!(eye_closure(at + 0.14), 0.0);
        }
    }

    #[test]
    fn fitting_room_walk_is_in_place_and_releases_on_stop() {
        let mut p = PlayerSim { creator_mode: true, preview_walk: true, ..PlayerSim::default() };
        let pos = p.pos;
        for _ in 0..25 {
            p.update(0.016, 0.0, Vec3::Z);
        }
        assert!(p.motion.pose(0.0, 0.0).amount > 0.9);
        assert_eq!((pos.x, pos.z), (p.pos.x, p.pos.z));
        assert!(p.move_target.is_none());
        p.preview_walk = false;
        for _ in 0..40 {
            p.update(0.016, 0.0, Vec3::Z);
        }
        assert_eq!(p.motion.pose(0.0, 0.0).amount, 0.0);
        assert_eq!((pos.x, pos.z), (p.pos.x, p.pos.z));
    }

    #[test]
    fn wave_eases_in_and_returns_to_the_rest_pose() {
        assert_eq!(wave_weight(0.0), 0.0);
        assert_eq!(wave_weight(WAVE_DURATION), 0.0);
        assert_eq!(wave_weight(WAVE_DURATION * 0.5), 1.0);
        assert!((wave_weight(0.105) - 0.5).abs() < 1e-5);
        assert!((wave_weight(WAVE_DURATION - 0.105) - 0.5).abs() < 1e-5);
    }

    #[test]
    fn greeting_prepares_then_lands_and_opens_eyes_before_lowering_hand() {
        assert_eq!(greeting_beats(WAVE_DURATION), Greeting::default());
        assert_eq!(greeting_beats(0.0), Greeting::default());
        let dip = greeting_beats(WAVE_DURATION - 0.11);
        assert!(dip.nod > 0.0 && dip.hop == 0.0);
        let jump = greeting_beats(WAVE_DURATION - 0.31);
        assert!(jump.nod < 0.0 && jump.hop > 0.04 && jump.squint == 1.0);
        let landed = greeting_beats(0.32);
        assert_eq!((landed.hop, landed.squint, wave_weight(0.32)), (0.0, 0.0, 1.0));
    }

    #[test]
    fn greeting_widens_the_smile_but_keeps_freckles_fixed() {
        use super::super::glb::ColorSlot;
        let lib = parse_player_avatars().unwrap();
        let face = &lib.faces[FaceStyle::from_str("freckles").index()];
        let palette = PlayerAppearance::default().to_palette();
        let mut rest = MeshBuilder::default();
        let mut greeting = MeshBuilder::default();
        face.append_tinted(Mat4::IDENTITY, &palette, &mut rest);
        face.append_posed(Mat4::IDENTITY, &palette, &mut greeting, Pose::Face { blink: 1.0, smile: 1.0, gaze: Vec2::ZERO });
        let mut spots = 0;
        let mut widths = (0.0_f32, 0.0_f32);
        for ((v, a), b) in face.verts.iter().zip(&rest.verts).zip(&greeting.verts) {
            match v.slot {
                ColorSlot::Freckle => {
                    spots += 1;
                    assert_eq!(a.pos, b.pos);
                }
                ColorSlot::Mouth => {
                    widths.0 = widths.0.max(a.pos[0].abs());
                    widths.1 = widths.1.max(b.pos[0].abs());
                }
                ColorSlot::EyeIris => assert_eq!(b.mat[0], 0.0),
                _ => {}
            }
        }
        assert!(spots > 0);
        assert!(widths.1 > widths.0 * 1.25);
    }

    #[test]
    fn sole_shadows_turn_with_the_boot_and_fade_on_takeoff() {
        let lib = parse_player_avatars().unwrap();
        let shadows = |yaw: f32, timer: f32| {
            let player = PlayerSim {
                pos: Vec3::ZERO,
                yaw,
                creator_react_timer: timer,
                ..PlayerSim::default()
            };
            let mut fx = vec![];
            player.build_mesh(
                0.0, Vec3::X, Vec3::Y, Some(&lib), &mut MeshBuilder::default(),
                &mut fx, &mut vec![], &mut vec![], &mut vec![],
            );
            fx
        };
        let standing = shadows(0.0, 0.0);
        let turning = shadows(std::f32::consts::FRAC_PI_2, 0.0);
        let airborne = shadows(0.0, 0.24);
        // The broad body shadow is followed by the left and right soles.
        for first in [4, 8] {
            let axis = |fx: &[FxVertex]| {
                Vec3::from_array(fx[first + 3].pos) - Vec3::from_array(fx[first].pos)
            };
            assert!(axis(&standing).normalize().abs_diff_eq(Vec3::Z, 1e-5));
            assert!(axis(&turning).normalize().abs_diff_eq(Vec3::X, 1e-5));
            assert!(axis(&airborne).length() > axis(&standing).length());
            assert!(airborne[first].color[3] < standing[first].color[3]);
            assert_eq!(airborne[first].pos[1], standing[first].pos[1]);
        }
    }

    #[test]
    fn default_outfit_stays_three_heads_tall_and_grounded() {
        let lib = parse_player_avatars().unwrap();
        let player = PlayerSim { pos: Vec3::ZERO, ..PlayerSim::default() };
        let mut mesh = MeshBuilder::default();
        player.build_mesh(
            0.0, Vec3::X, Vec3::Y, Some(&lib), &mut mesh,
            &mut vec![], &mut vec![], &mut vec![], &mut vec![],
        );

        let sole = mesh.verts.iter().map(|v| v.pos[1]).fold(f32::INFINITY, f32::min);
        let crown = mesh.verts.iter().map(|v| v.pos[1]).fold(f32::NEG_INFINITY, f32::max);
        let jaw = lib.head_base.verts.iter().map(|v| v.pos[1]).fold(f32::INFINITY, f32::min);
        let hair = &lib.hairs[player.appearance.hair_style.index()];
        let tip = hair.verts.iter().map(|v| v.pos[1]).fold(f32::NEG_INFINITY, f32::max);
        let heads = (crown - sole) / ((tip - jaw) * HEAD_SCALE);
        assert!(sole.abs() < 0.001, "sole at {sole}");
        assert!((1.12..1.20).contains(&crown), "crown at {crown}");
        assert!((2.85..3.10).contains(&heads), "height in heads: {heads}");
    }

    #[test]
    fn player_avatar_builds_cleanly_for_all_modular_combos_and_states() {
        let lib = parse_player_avatars().expect("world_player_avatars.glb should load");
        for (h, f, o, a) in [
            (HairStyle::Bob, FaceStyle::Freckles, OutfitStyle::Postman, AccessoryStyle::Postcap),
            (HairStyle::Fluffy, FaceStyle::Freckles, OutfitStyle::Hoodie, AccessoryStyle::None),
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
            assert!(fv.len() >= 4, "contact shadow missing");
            for flag in [-1.0, -2.0, -3.0] {
                assert!(mb.verts.iter().any(|v| v.mat[3] == flag), "avatar material {flag} missing");
            }
            assert!(mb.verts.iter().all(|v| v.mat.iter().all(|k| k.is_finite())));
        }
        // Peer deterministic chibi rendering with raised 3D phone
        let mut mb = MeshBuilder::default();
        let (mut fv, mut fi, mut av, mut ai) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
        build_peer_chibi(
            Vec3::new(1.0, 0.0, 1.0),
            0.3,
            "community:alice",
            1.2,
            Motion::default(),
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
