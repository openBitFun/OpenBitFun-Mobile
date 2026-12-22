//! Original procedural 3D blind-box chibi characters tailored to each provider
//! design:
//! - DeepSeek 鲸鱼娘: cobalt-to-sky-cyan hair, ruffled white maid headband,
//!   two-tone whale-fin ears, navy maid dress, white apron with whale emblem,
//!   twin-fluke whale tail.
//! - GPT 龙娘: snow-white to ice-lavender flowing hair, pearl ridged dragon
//!   horns, white braided-knot rosette, lilac-violet eyes, flowing white gown,
//!   pearl-white sculpted wings and scaled dragon tail.
//! - Claude 大小姐: vibrant copper-orange hair, 8-petal starburst brooch &
//!   hair ornament, black & cream ribbons, golden-amber eyes, cream blouse with
//!   black corset belt, terracotta center sash, lace-up cream boots & grimoire.
//! - Gemini 星娘: periwinkle-to-orchid-pink gradient hair, cat ears & twin buns,
//!   ruby-pink / golden-amber heterochromia eyes, indigo idol tunic, floating
//!   iridescent 4-point stars and fluffy cat tail.
//!
//! Every vertex color is converted from sRGB to linear RGB so `cabin.wgsl` shades
//! the characters under the exact same room sunlight, lamps, shadow map and
//! ACES filmic curve used by Bifang and the island.

use crate::agents::{Activity, Character};
use glam::{Vec3, vec3};

pub(crate) const NPC_STRIDE: usize = 12;

#[derive(Clone, Copy)]
pub(crate) struct NpcPose {
    pub bob: f32,
    pub arm_swing: f32,
    pub head_tilt: f32,
    pub head_nod: f32,
    pub blink: f32,
    pub happy_eyes: bool,
    pub sleeping: bool,
    pub time: f32,
    pub phase: f32,
}

#[derive(Clone, Copy)]
struct Palette {
    skin: [f32; 4],
    hair_top: [f32; 4],
    hair_mid: [f32; 4],
    hair_tip: [f32; 4],
    eye_left_dark: [f32; 4],
    eye_left_glow: [f32; 4],
    eye_right_dark: [f32; 4],
    eye_right_glow: [f32; 4],
    dress: [f32; 4],
    dress_light: [f32; 4],
    trim: [f32; 4],
    accent: [f32; 4],
    shoe: [f32; 4],
}

fn srgb_chan(c: u8) -> f32 {
    let v = c as f32 / 255.0;
    if v <= 0.04045 {
        v / 12.92
    } else {
        ((v + 0.055) / 1.055).powf(2.4)
    }
}

fn hex(rgb: u32) -> [f32; 4] {
    [
        srgb_chan(((rgb >> 16) & 0xff) as u8),
        srgb_chan(((rgb >> 8) & 0xff) as u8),
        srgb_chan((rgb & 0xff) as u8),
        1.0,
    ]
}

fn hexa(rgb: u32, a: f32) -> [f32; 4] {
    let mut c = hex(rgb);
    c[3] = a;
    c
}

fn mix_col(a: [f32; 4], b: [f32; 4], t: f32) -> [f32; 4] {
    let u = t.clamp(0.0, 1.0);
    [
        a[0] + (b[0] - a[0]) * u,
        a[1] + (b[1] - a[1]) * u,
        a[2] + (b[2] - a[2]) * u,
        a[3] + (b[3] - a[3]) * u,
    ]
}

fn palette_for(character: Character) -> Palette {
    match character {
        Character::Deepseek => Palette {
            skin: hex(0xfff1e6),
            hair_top: hex(0x2f5bc4),
            hair_mid: hex(0x417be0),
            hair_tip: hex(0x63bdf7),
            eye_left_dark: hex(0x112d66),
            eye_left_glow: hex(0x4dbdff),
            eye_right_dark: hex(0x112d66),
            eye_right_glow: hex(0x4dbdff),
            dress: hex(0x1f294d),
            dress_light: hex(0xfafcff),
            trim: hex(0x5bb2f2),
            accent: hex(0xe8bf5c),
            shoe: hex(0x1a2548),
        },
        Character::Gpt => Palette {
            skin: hex(0xfff2ea),
            hair_top: hex(0xf8f8fe),
            hair_mid: hex(0xe3e2f5),
            hair_tip: hex(0xc5c4e8),
            eye_left_dark: hex(0x4a3778),
            eye_left_glow: hex(0xc7b3ff),
            eye_right_dark: hex(0x4a3778),
            eye_right_glow: hex(0xc7b3ff),
            dress: hex(0xffffff),
            dress_light: hex(0xe6e6f4),
            trim: hex(0xb5b7db),
            accent: hex(0xcfd0ea),
            shoe: hex(0xd6d7eb),
        },
        Character::Claude => Palette {
            skin: hex(0xfff0e5),
            hair_top: hex(0xd95820),
            hair_mid: hex(0xe86e2d),
            hair_tip: hex(0xf58a42),
            eye_left_dark: hex(0x5c2b0c),
            eye_left_glow: hex(0xf5bd4a),
            eye_right_dark: hex(0x5c2b0c),
            eye_right_glow: hex(0xf5bd4a),
            dress: hex(0xfaf2e4),
            dress_light: hex(0x221e26),
            trim: hex(0xd95520),
            accent: hex(0xe6b450),
            shoe: hex(0xf3e8d8),
        },
        Character::Gemini => Palette {
            skin: hex(0xfff1ea),
            hair_top: hex(0x737eed),
            hair_mid: hex(0xac8cf5),
            hair_tip: hex(0xe296f5),
            // Heterochromia: viewer's left ruby-magenta, viewer's right golden-amber
            eye_left_dark: hex(0x6b1032),
            eye_left_glow: hex(0xff6b9e),
            eye_right_dark: hex(0x6e4306),
            eye_right_glow: hex(0xffe058),
            dress: hex(0x292b63),
            dress_light: hex(0xf8f8ff),
            trim: hex(0xa882f5),
            accent: hex(0xffd45c),
            shoe: hex(0x34327a),
        },
        Character::Generic | Character::Unknown => Palette {
            skin: hex(0xfff1e6),
            hair_top: hex(0x58968f),
            hair_mid: hex(0x73b0a8),
            hair_tip: hex(0x9bd1c8),
            eye_left_dark: hex(0x193634),
            eye_left_glow: hex(0x47b0a5),
            eye_right_dark: hex(0x193634),
            eye_right_glow: hex(0x47b0a5),
            dress: hex(0xf6f0e3),
            dress_light: hex(0x428781),
            trim: hex(0xdca95a),
            accent: hex(0x357570),
            shoe: hex(0x5e4c3b),
        },
    }
}

struct Xform {
    origin: Vec3,
    sin_y: f32,
    cos_y: f32,
    scale: f32,
}

impl Xform {
    fn new(origin: Vec3, yaw: f32, scale: f32) -> Self {
        let (sin_y, cos_y) = yaw.sin_cos();
        Self {
            origin,
            sin_y,
            cos_y,
            scale,
        }
    }

    fn point(&self, p: Vec3) -> Vec3 {
        let x = p.x * self.cos_y + p.z * self.sin_y;
        let z = -p.x * self.sin_y + p.z * self.cos_y;
        self.origin + vec3(x, p.y, z) * self.scale
    }

    fn dir(&self, n: Vec3) -> Vec3 {
        let x = n.x * self.cos_y + n.z * self.sin_y;
        let z = -n.x * self.sin_y + n.z * self.cos_y;
        vec3(x, n.y, z).normalize_or(Vec3::Y)
    }
}

#[inline]
fn push_v(out: &mut Vec<f32>, p: Vec3, n: Vec3, c: [f32; 4]) {
    out.extend_from_slice(&[p.x, p.y, p.z, 0., n.x, n.y, n.z, 0., c[0], c[1], c[2], c[3]]);
}

#[inline]
fn push_uv(out: &mut Vec<f32>, p: Vec3, n: Vec3, uv: [f32; 2], c: [f32; 4]) {
    out.extend_from_slice(&[p.x, p.y, p.z, uv[0], n.x, n.y, n.z, uv[1], c[0], c[1], c[2], c[3]]);
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum SpriteFrame {
    Idle = 0,
    Blink = 1,
    Walk = 2,
    Work = 3,
    Wave = 4,
    Celebrate = 5,
}

/// Row index in the 6x4 animated provider sprite sheet (`None` uses 3D fallback).
/// Row 0=DeepSeek, 1=GPT, 2=Claude, 3=Gemini;
/// Col 0=Idle, 1=Blink, 2=Walk, 3=Work, 4=Wave, 5=Celebrate.
pub(crate) fn sprite_row(character: Character) -> Option<u32> {
    match character {
        Character::Deepseek => Some(0),
        Character::Gpt => Some(1),
        Character::Claude => Some(2),
        Character::Gemini => Some(3),
        Character::Generic | Character::Unknown => None,
    }
}

fn append_textured_chibi_sprite(
    out: &mut Vec<f32>,
    uv_rect: [f32; 4], // [u_left, u_right, v_top, v_bot]
    world_size: f32,
    origin: Vec3,
    camera_right: Vec3,
    camera_facing: Vec3,
    yaw_offset: f32,
    flip_x: bool,
    tint: [f32; 4],
    pose: &NpcPose,
) {
    let [u_left, u_right, v_top, v_bot] = uv_rect;
    let (u0, u1) = if flip_x {
        (u_right, u_left)
    } else {
        (u_left, u_right)
    };

    // Subtle individual 3D turn around Y so figurines read with real spatial depth.
    let yaw = yaw_offset.clamp(-0.28, 0.28);
    let (syaw, cyaw) = yaw.sin_cos();
    let char_right = (camera_right * cyaw + camera_facing * syaw).normalize();
    let char_facing = (-camera_right * syaw + camera_facing * cyaw).normalize();

    let world_h = world_size;
    let world_w = world_size;
    let tilt = 0.14_f32; // subtle backward tilt for isometric clarity
    let (st, ct) = tilt.sin_cos();
    let up = (Vec3::Y * ct - char_facing * st).normalize();
    let tilted_facing = (char_facing * ct + Vec3::Y * st).normalize();

    let breath = (pose.time * 2.15 + pose.phase).sin() * if pose.sleeping { 0.012 } else { 0.020 };
    let hop_stretch = (pose.bob * 2.4).clamp(0.0, 0.055);
    let scale_y = 1.0 + breath + hop_stretch;
    let scale_x = 1.0 / scale_y.sqrt();
    let sway = pose.head_tilt * 0.42 + pose.arm_swing * 0.032;

    let base = origin + vec3(0.0, pose.bob, 0.0);
    let cols = 4usize;
    let rows = 6usize;
    let grid = |ci: usize, ri: usize| -> (Vec3, Vec3, [f32; 2]) {
        let fx = ci as f32 / cols as f32; // 0..1 left->right
        let h = ri as f32 / rows as f32; // 0..1 bottom->top
        let dome_x = (fx * std::f32::consts::PI).sin();
        let dome_y = (h.powf(0.75) * std::f32::consts::PI * 0.92).sin();
        let outer = ((fx - 0.5).abs() * 2.0).powi(2);
        let flutter = (pose.time * 2.4 + pose.phase + h * 3.8 + fx * 2.2).sin() * outer * h * 0.018;
        let nod_push = pose.head_nod * (h - 0.55).max(0.0) * 0.45;
        let local_x = (fx - 0.5) * world_w * scale_x + sway * h * h + flutter * 0.35;
        let local_y = h * world_h * scale_y;
        let local_z = dome_x * dome_y * 0.115 + flutter + nod_push;
        let pos = base + char_right * local_x + up * local_y + tilted_facing * local_z;

        let nx = (fx - 0.5) * 1.15;
        let ny = (h - 0.35) * 0.55;
        let nz = (1.0 - (nx * nx * 0.45 + ny * ny * 0.35)).max(0.35).sqrt();
        let normal = (char_right * nx + up * ny + tilted_facing * nz).normalize();

        let u = u0 + (u1 - u0) * fx;
        let v = v_bot + (v_top - v_bot) * h;
        (pos, normal, [u, v])
    };

    for ri in 0..rows {
        for ci in 0..cols {
            let (p00, n00, uv00) = grid(ci, ri);
            let (p10, n10, uv10) = grid(ci + 1, ri);
            let (p11, n11, uv11) = grid(ci + 1, ri + 1);
            let (p01, n01, uv01) = grid(ci, ri + 1);
            push_uv(out, p00, n00, uv00, tint);
            push_uv(out, p10, n10, uv10, tint);
            push_uv(out, p11, n11, uv11, tint);
            push_uv(out, p00, n00, uv00, tint);
            push_uv(out, p11, n11, uv11, tint);
            push_uv(out, p01, n01, uv01, tint);
        }
    }
}

fn append_textured_shadow_caster(
    out: &mut Vec<f32>,
    uv_rect: [f32; 4], // [u_left, u_right, v_top, v_bot]
    world_size: f32,
    origin: Vec3,
    flip_x: bool,
    bob: f32,
) {
    let [u_left, u_right, v_top, v_bot] = uv_rect;
    let (u0, u1) = if flip_x {
        (u_right, u_left)
    } else {
        (u_left, u_right)
    };
    let sun_facing = vec3(6.5, 0.0, -0.65).normalize();
    let sun_right = vec3(0.65, 0.0, 6.5).normalize();
    let half_w = world_size * 0.5;
    let h = world_size;
    let base = origin - sun_facing * 0.11 + vec3(0.0, bob, 0.0);
    let bl = base - sun_right * half_w;
    let br = base + sun_right * half_w;
    let tr = br + Vec3::Y * h;
    let tl = bl + Vec3::Y * h;
    let white = [1.0; 4];
    push_uv(out, bl, sun_facing, [u0, v_bot], white);
    push_uv(out, br, sun_facing, [u1, v_bot], white);
    push_uv(out, tr, sun_facing, [u1, v_top], white);
    push_uv(out, bl, sun_facing, [u0, v_bot], white);
    push_uv(out, tr, sun_facing, [u1, v_top], white);
    push_uv(out, tl, sun_facing, [u0, v_top], white);
}

fn atlas_cell_uv(row: u32, frame: SpriteFrame) -> [f32; 4] {
    const ATLAS_W: f32 = 3072.0; // 6 cols * 512
    const ATLAS_H: f32 = 2048.0; // 4 rows * 512
    const CELL: f32 = 512.0;
    let cx = frame as u32 as f32 * CELL;
    let cy = row as f32 * CELL;
    [
        (cx + 8.0) / ATLAS_W,
        (cx + 504.0) / ATLAS_W,
        (cy + 4.0) / ATLAS_H,
        (cy + 500.0) / ATLAS_H,
    ]
}

fn bifang_cell_uv(frame: SpriteFrame) -> [f32; 4] {
    const ATLAS_W: f32 = 1536.0; // 3 cols * 512
    const ATLAS_H: f32 = 1024.0; // 2 rows * 512
    const CELL: f32 = 512.0;
    let idx = frame as u32;
    let col = idx % 3;
    let row = idx / 3;
    let cx = col as f32 * CELL;
    let cy = row as f32 * CELL;
    [
        (cx + 8.0) / ATLAS_W,
        (cx + 504.0) / ATLAS_W,
        (cy + 4.0) / ATLAS_H,
        (cy + 500.0) / ATLAS_H,
    ]
}

/// Emit a 4-column x 6-row (48-triangle, 144-vertex) curved 2.5D sculptural
/// relief sprite for one of the 4 provider chibis from the 6x4 animated sheet.
#[allow(clippy::too_many_arguments)]
pub(crate) fn append_chibi_sprite(
    out: &mut Vec<f32>,
    character: Character,
    frame: SpriteFrame,
    origin: Vec3,
    camera_right: Vec3,
    camera_facing: Vec3,
    yaw_offset: f32,
    flip_x: bool,
    tint: [f32; 4],
    pose: &NpcPose,
) {
    let Some(row) = sprite_row(character) else {
        return;
    };
    append_textured_chibi_sprite(
        out,
        atlas_cell_uv(row, frame),
        1.04,
        origin,
        camera_right,
        camera_facing,
        yaw_offset,
        flip_x,
        tint,
        pose,
    );
}

/// Emit a sun-aligned alpha-cutout shadow-caster quad for a provider chibi.
pub(crate) fn append_chibi_shadow_caster(
    out: &mut Vec<f32>,
    character: Character,
    frame: SpriteFrame,
    origin: Vec3,
    flip_x: bool,
    bob: f32,
) {
    let Some(row) = sprite_row(character) else {
        return;
    };
    append_textured_shadow_caster(out, atlas_cell_uv(row, frame), 1.04, origin, flip_x, bob);
}

/// Emit the 2.5D sculptural chibi steward sprite for Bifang (slightly taller
/// captain scale `1.12` to stand naturally alongside the 4 provider chibis).
#[allow(clippy::too_many_arguments)]
pub(crate) fn append_bifang_sprite(
    out: &mut Vec<f32>,
    frame: SpriteFrame,
    origin: Vec3,
    camera_right: Vec3,
    camera_facing: Vec3,
    yaw_offset: f32,
    flip_x: bool,
    tint: [f32; 4],
    pose: &NpcPose,
) {
    append_textured_chibi_sprite(
        out,
        bifang_cell_uv(frame),
        1.12,
        origin,
        camera_right,
        camera_facing,
        yaw_offset,
        flip_x,
        tint,
        pose,
    );
}

/// Emit the sun-aligned alpha-cutout shadow-caster quad for Bifang.
pub(crate) fn append_bifang_shadow_caster(
    out: &mut Vec<f32>,
    frame: SpriteFrame,
    origin: Vec3,
    flip_x: bool,
    bob: f32,
) {
    append_textured_shadow_caster(out, bifang_cell_uv(frame), 1.12, origin, flip_x, bob);
}

fn push_tri(out: &mut Vec<f32>, a: (Vec3, Vec3), b: (Vec3, Vec3), c: (Vec3, Vec3), color: [f32; 4]) {
    push_v(out, a.0, a.1, color);
    push_v(out, b.0, b.1, color);
    push_v(out, c.0, c.1, color);
}

fn push_tri_grad(
    out: &mut Vec<f32>,
    a: (Vec3, Vec3, [f32; 4]),
    b: (Vec3, Vec3, [f32; 4]),
    c: (Vec3, Vec3, [f32; 4]),
) {
    push_v(out, a.0, a.1, a.2);
    push_v(out, b.0, b.1, b.2);
    push_v(out, c.0, c.1, c.2);
}

fn push_flat_tri(out: &mut Vec<f32>, a: Vec3, b: Vec3, c: Vec3, color: [f32; 4]) {
    let n = (b - a).cross(c - a).normalize_or(Vec3::Y);
    push_v(out, a, n, color);
    push_v(out, b, n, color);
    push_v(out, c, n, color);
}

fn head_pt(local: Vec3, pivot: Vec3, nod: f32, tilt: f32) -> Vec3 {
    let (sn, cn) = nod.sin_cos();
    let (st, ct) = tilt.sin_cos();
    let p1 = vec3(local.x * ct - local.y * st, local.x * st + local.y * ct, local.z);
    let p2 = vec3(p1.x, p1.y * cn - p1.z * sn, p1.y * sn + p1.z * cn);
    pivot + p2
}

fn head_dir(local: Vec3, nod: f32, tilt: f32) -> Vec3 {
    let (sn, cn) = nod.sin_cos();
    let (st, ct) = tilt.sin_cos();
    let d1 = vec3(local.x * ct - local.y * st, local.x * st + local.y * ct, local.z);
    vec3(d1.x, d1.y * cn - d1.z * sn, d1.y * sn + d1.z * cn).normalize_or(Vec3::Y)
}

fn rot_x(p: Vec3, a: f32) -> Vec3 {
    let (s, c) = a.sin_cos();
    vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c)
}

fn rot_z(p: Vec3, a: f32) -> Vec3 {
    let (s, c) = a.sin_cos();
    vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z)
}

fn spow(v: f32, e: f32) -> f32 {
    v.signum() * v.abs().powf(e)
}

#[allow(clippy::too_many_arguments)]
fn add_superellipsoid<F: Fn(Vec3, Vec3) -> (Vec3, Vec3)>(
    out: &mut Vec<f32>,
    center: Vec3,
    radii: Vec3,
    power: f32,
    rings: usize,
    segs: usize,
    color: [f32; 4],
    map: &F,
) {
    let e = 2.0 / power;
    let vert = |u: f32, v: f32| {
        let cu = u.cos();
        let su = u.sin();
        let cv = v.cos();
        let sv = v.sin();
        let x = spow(cu * cv, e);
        let y = spow(su, e);
        let z = spow(cu * sv, e);
        let local = center + vec3(x * radii.x, y * radii.y, z * radii.z);
        let n = vec3(x / radii.x.max(1e-4), y / radii.y.max(1e-4), z / radii.z.max(1e-4))
            .normalize_or(Vec3::Y);
        map(local, n)
    };
    for r in 0..rings {
        let u0 = -std::f32::consts::FRAC_PI_2 + std::f32::consts::PI * r as f32 / rings as f32;
        let u1 = -std::f32::consts::FRAC_PI_2 + std::f32::consts::PI * (r + 1) as f32 / rings as f32;
        for s in 0..segs {
            let v0 = std::f32::consts::TAU * s as f32 / segs as f32;
            let v1 = std::f32::consts::TAU * (s + 1) as f32 / segs as f32;
            let a = vert(u0, v0);
            let b = vert(u1, v1);
            let c = vert(u1, v0);
            let d = vert(u0, v1);
            push_tri(out, a, c, b, color);
            push_tri(out, a, b, d, color);
        }
    }
}

/// Plump lower-cheek blind-box chibi head (Image 5 silhouette: soft rounded
/// chin, slightly fuller cheeks below eye level).
fn add_chibi_head<F: Fn(Vec3, Vec3) -> (Vec3, Vec3)>(
    out: &mut Vec<f32>,
    center: Vec3,
    skin: [f32; 4],
    map: &F,
) {
    let rx = 0.220_f32;
    let ry = 0.196_f32;
    let rz = 0.206_f32;
    let rings = 10usize;
    let segs = 16usize;
    let e = 2.0 / 2.18;
    let vert = |u: f32, v: f32| {
        let cu = u.cos();
        let su = u.sin();
        let cv = v.cos();
        let sv = v.sin();
        let x0 = spow(cu * cv, e);
        let y0 = spow(su, e);
        let z0 = spow(cu * sv, e);
        // Slightly plumper lower cheeks, gentle rounded chin
        let cheek = 1.0 + 0.08 * (-y0).clamp(0.0, 1.0) * (1.0 - (-y0 - 0.55).max(0.0) * 1.1);
        let local = center + vec3(x0 * rx * cheek, y0 * ry, z0 * rz * cheek.min(1.04));
        let n = vec3(x0 / rx, y0 / ry, z0 / rz).normalize_or(Vec3::Y);
        map(local, n)
    };
    for r in 0..rings {
        let u0 = -std::f32::consts::FRAC_PI_2 + std::f32::consts::PI * r as f32 / rings as f32;
        let u1 = -std::f32::consts::FRAC_PI_2 + std::f32::consts::PI * (r + 1) as f32 / rings as f32;
        for s in 0..segs {
            let v0 = std::f32::consts::TAU * s as f32 / segs as f32;
            let v1 = std::f32::consts::TAU * (s + 1) as f32 / segs as f32;
            let a = vert(u0, v0);
            let b = vert(u1, v1);
            let c = vert(u1, v0);
            let d = vert(u0, v1);
            push_tri(out, a, c, b, skin);
            push_tri(out, a, b, d, skin);
        }
    }
}

/// Smooth revolved profile around Y axis.
fn add_lathe<F: Fn(Vec3, Vec3) -> (Vec3, Vec3)>(
    out: &mut Vec<f32>,
    profile: &[(f32, f32)],
    segs: usize,
    color: [f32; 4],
    map: &F,
) {
    let vert = |idx: usize, s: usize| {
        let (y, r) = profile[idx];
        let a = std::f32::consts::TAU * s as f32 / segs as f32;
        let ca = a.cos();
        let sa = a.sin();
        let prev = profile[idx.saturating_sub(1)];
        let next = profile[(idx + 1).min(profile.len() - 1)];
        let dy = (next.0 - prev.0).max(1e-4);
        let dr = next.1 - prev.1;
        let local = vec3(ca * r, y, sa * r);
        let n = vec3(ca * dy, -dr, sa * dy).normalize_or(Vec3::Y);
        map(local, n)
    };
    for i in 0..profile.len().saturating_sub(1) {
        for s in 0..segs {
            let s1 = (s + 1) % segs;
            let a = vert(i, s);
            let b = vert(i, s1);
            let c = vert(i + 1, s1);
            let d = vert(i + 1, s);
            push_tri(out, a, d, c, color);
            push_tri(out, a, c, b, color);
        }
    }
}

/// Smooth curved tube with optional start-to-end color gradient.
fn add_tube_grad<F: Fn(Vec3, Vec3) -> (Vec3, Vec3)>(
    out: &mut Vec<f32>,
    points: &[(Vec3, f32, [f32; 4])],
    segs: usize,
    map: &F,
) {
    if points.len() < 2 {
        return;
    }
    let frame_at = |i: usize| {
        let prev = points[i.saturating_sub(1)].0;
        let next = points[(i + 1).min(points.len() - 1)].0;
        let tangent = (next - prev).normalize_or(Vec3::Y);
        let ref_up = if tangent.y.abs() > 0.9 { Vec3::X } else { Vec3::Y };
        let u = tangent.cross(ref_up).normalize_or(Vec3::X);
        let v = tangent.cross(u).normalize_or(Vec3::Z);
        (u, v)
    };
    for i in 0..points.len() - 1 {
        let (p0, r0, c0) = points[i];
        let (p1, r1, c1) = points[i + 1];
        let (u0, v0) = frame_at(i);
        let (u1, v1) = frame_at(i + 1);
        for s in 0..segs {
            let a0 = std::f32::consts::TAU * s as f32 / segs as f32;
            let a1 = std::f32::consts::TAU * (s + 1) as f32 / segs as f32;
            let n00 = (u0 * a0.cos() + v0 * a0.sin()).normalize_or(Vec3::Y);
            let n01 = (u0 * a1.cos() + v0 * a1.sin()).normalize_or(Vec3::Y);
            let n10 = (u1 * a0.cos() + v1 * a0.sin()).normalize_or(Vec3::Y);
            let n11 = (u1 * a1.cos() + v1 * a1.sin()).normalize_or(Vec3::Y);
            let (pa, na) = map(p0 + n00 * r0, n00);
            let (pb, nb) = map(p0 + n01 * r0, n01);
            let (pc, nc) = map(p1 + n11 * r1, n11);
            let (pd, nd) = map(p1 + n10 * r1, n10);
            push_tri_grad(out, (pa, na, c0), (pd, nd, c1), (pc, nc, c1));
            push_tri_grad(out, (pa, na, c0), (pc, nc, c1), (pb, nb, c0));
        }
    }
}

fn add_tube<F: Fn(Vec3, Vec3) -> (Vec3, Vec3)>(
    out: &mut Vec<f32>,
    points: &[(Vec3, f32)],
    segs: usize,
    color: [f32; 4],
    map: &F,
) {
    let g: Vec<(Vec3, f32, [f32; 4])> = points.iter().map(|&(p, r)| (p, r, color)).collect();
    add_tube_grad(out, &g, segs, map);
}

/// Flattened elliptical tapered hair ribbon strand with gradient coloring,
/// replacing cylindrical sausage bangs with silky anime locks.
fn add_hair_ribbon<F: Fn(Vec3, Vec3) -> (Vec3, Vec3)>(
    out: &mut Vec<f32>,
    points: &[(Vec3, f32, f32, [f32; 4])], // (pos, half_width, half_depth, color)
    segs: usize,
    map: &F,
) {
    if points.len() < 2 {
        return;
    }
    let frame_at = |i: usize| {
        let prev = points[i.saturating_sub(1)].0;
        let next = points[(i + 1).min(points.len() - 1)].0;
        let tangent = (next - prev).normalize_or(Vec3::NEG_Y);
        let radial = vec3(points[i].0.x, 0.0, points[i].0.z).normalize_or(Vec3::Z);
        let side = radial.cross(tangent).normalize_or(Vec3::X);
        let depth = tangent.cross(side).normalize_or(Vec3::Z);
        (side, depth)
    };
    for i in 0..points.len() - 1 {
        let (p0, w0, d0, c0) = points[i];
        let (p1, w1, d1, c1) = points[i + 1];
        let (u0, v0) = frame_at(i);
        let (u1, v1) = frame_at(i + 1);
        for s in 0..segs {
            let a0 = std::f32::consts::TAU * s as f32 / segs as f32;
            let a1 = std::f32::consts::TAU * (s + 1) as f32 / segs as f32;
            let l00 = u0 * (a0.cos() * w0) + v0 * (a0.sin() * d0);
            let l01 = u0 * (a1.cos() * w0) + v0 * (a1.sin() * d0);
            let l10 = u1 * (a0.cos() * w1) + v1 * (a0.sin() * d1);
            let l11 = u1 * (a1.cos() * w1) + v1 * (a1.sin() * d1);
            let n00 = (u0 * (a0.cos() / w0.max(1e-4)) + v0 * (a0.sin() / d0.max(1e-4))).normalize_or(Vec3::Z);
            let n01 = (u0 * (a1.cos() / w0.max(1e-4)) + v0 * (a1.sin() / d0.max(1e-4))).normalize_or(Vec3::Z);
            let n10 = (u1 * (a0.cos() / w1.max(1e-4)) + v1 * (a0.sin() / d1.max(1e-4))).normalize_or(Vec3::Z);
            let n11 = (u1 * (a1.cos() / w1.max(1e-4)) + v1 * (a1.sin() / d1.max(1e-4))).normalize_or(Vec3::Z);
            let (pa, na) = map(p0 + l00, n00);
            let (pb, nb) = map(p0 + l01, n01);
            let (pc, nc) = map(p1 + l11, n11);
            let (pd, nd) = map(p1 + l10, n10);
            push_tri_grad(out, (pa, na, c0), (pd, nd, c1), (pc, nc, c1));
            push_tri_grad(out, (pa, na, c0), (pc, nc, c1), (pb, nb, c0));
        }
    }
}

fn add_box<F: Fn(Vec3, Vec3) -> (Vec3, Vec3)>(
    out: &mut Vec<f32>,
    center: Vec3,
    half: Vec3,
    color: [f32; 4],
    map: &F,
) {
    let corners = [
        vec3(-half.x, -half.y, -half.z),
        vec3(half.x, -half.y, -half.z),
        vec3(half.x, half.y, -half.z),
        vec3(-half.x, half.y, -half.z),
        vec3(-half.x, -half.y, half.z),
        vec3(half.x, -half.y, half.z),
        vec3(half.x, half.y, half.z),
        vec3(-half.x, half.y, half.z),
    ];
    let faces = [
        ([4, 5, 6, 7], Vec3::Z),
        ([1, 0, 3, 2], -Vec3::Z),
        ([5, 1, 2, 6], Vec3::X),
        ([0, 4, 7, 3], -Vec3::X),
        ([7, 6, 2, 3], Vec3::Y),
        ([0, 1, 5, 4], -Vec3::Y),
    ];
    for (idx, n) in faces {
        let a = map(center + corners[idx[0]], n);
        let b = map(center + corners[idx[1]], n);
        let c = map(center + corners[idx[2]], n);
        let d = map(center + corners[idx[3]], n);
        push_tri(out, a, b, c, color);
        push_tri(out, a, c, d, color);
    }
}

/// Jewel-like tall anime eye wrapped onto the curved chibi face surface.
#[allow(clippy::too_many_arguments)]
fn add_chibi_eye<F: Fn(Vec3, Vec3) -> (Vec3, Vec3)>(
    out: &mut Vec<f32>,
    side: f32,
    eye_center: Vec3,
    dark: [f32; 4],
    glow: [f32; 4],
    ey_scale: f32,
    map: &F,
) {
    // Rotate slightly outward along the curved cheek plane
    let yaw = side * 0.20;
    let (sy, cy) = yaw.sin_cos();
    let eye_map = |p: Vec3, n: Vec3| {
        let lp = eye_center + vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy);
        let ln = vec3(n.x * cy + n.z * sy, n.y, -n.x * sy + n.z * cy).normalize_or(Vec3::Z);
        map(lp, ln)
    };
    // Crisp white sclera backing
    add_superellipsoid(
        out,
        vec3(0., 0., 0.002),
        vec3(0.047, 0.056 * ey_scale, 0.012),
        2.1,
        4,
        8,
        hex(0xfbfbff),
        &eye_map,
    );
    // Deep saturated upper iris base
    add_superellipsoid(
        out,
        vec3(0., 0.002 * ey_scale, 0.009),
        vec3(0.039, 0.051 * ey_scale, 0.012),
        2.0,
        5,
        8,
        dark,
        &eye_map,
    );
    if ey_scale > 0.35 {
        // Luminous bright lower iris crescent
        add_superellipsoid(
            out,
            vec3(0., -0.015 * ey_scale, 0.015),
            vec3(0.031, 0.029 * ey_scale, 0.009),
            2.0,
            4,
            7,
            glow,
            &eye_map,
        );
        // Dark crisp center pupil
        add_superellipsoid(
            out,
            vec3(0., 0.004 * ey_scale, 0.020),
            vec3(0.015, 0.020 * ey_scale, 0.006),
            2.0,
            3,
            6,
            mix_col(dark, [0.02, 0.02, 0.04, 1.0], 0.55),
            &eye_map,
        );
        // Large crisp upper-left white catchlight
        add_superellipsoid(
            out,
            vec3(-0.014, 0.021 * ey_scale, 0.024),
            vec3(0.013, 0.014 * ey_scale, 0.006),
            2.0,
            3,
            6,
            [1., 1., 1., 1.],
            &eye_map,
        );
        // Secondary lower-right sparkle dot
        add_superellipsoid(
            out,
            vec3(0.014, -0.017 * ey_scale, 0.024),
            vec3(0.007, 0.007 * ey_scale, 0.005),
            2.0,
            2,
            5,
            [1., 1., 1., 1.],
            &eye_map,
        );
    }
    // Curved dark upper eyelash arch slightly lifted at the outer corner
    let lash = mix_col(dark, [0.03, 0.02, 0.04, 1.0], 0.65);
    add_tube(
        out,
        &[
            (vec3(-side * 0.039, 0.038 * ey_scale, 0.014), 0.0075),
            (vec3(0., 0.056 * ey_scale, 0.018), 0.010),
            (vec3(side * 0.044, 0.040 * ey_scale, 0.015), 0.0085),
            (vec3(side * 0.056, 0.047 * ey_scale, 0.011), 0.0055),
        ],
        4,
        lash,
        &eye_map,
    );
}

/// Sculpted 3D double-sided curved dragon wing panel with thickness and bones.
fn add_wing<F: Fn(Vec3, Vec3) -> (Vec3, Vec3)>(
    out: &mut Vec<f32>,
    side: f32,
    anchor: Vec3,
    membrane: [f32; 4],
    bone: [f32; 4],
    map: &F,
) {
    let thickness = 0.010;
    let pts = [
        anchor,
        anchor + vec3(side * 0.14, 0.13, -0.04),
        anchor + vec3(side * 0.31, 0.07, -0.10),
        anchor + vec3(side * 0.24, -0.07, -0.09),
        anchor + vec3(side * 0.13, -0.11, -0.06),
        anchor + vec3(side * 0.04, -0.07, -0.02),
    ];
    let fwd = vec3(side * -0.35, 0.0, 0.94).normalize();
    let offset = fwd * thickness;
    for i in 1..pts.len() - 1 {
        let f0 = map(pts[0] + offset, fwd);
        let f1 = map(pts[i] + offset, fwd);
        let f2 = map(pts[i + 1] + offset, fwd);
        push_tri(out, f0, f1, f2, membrane);
        let b0 = map(pts[0] - offset, -fwd);
        let b1 = map(pts[i + 1] - offset, -fwd);
        let b2 = map(pts[i] - offset, -fwd);
        push_tri(out, b0, b1, b2, membrane);
    }
    add_tube(out, &[(pts[0], 0.017), (pts[1], 0.015), (pts[2], 0.009)], 5, bone, map);
    add_tube(out, &[(pts[1], 0.010), (pts[3], 0.007)], 4, bone, map);
}

/// 3D faceted 4-point Gemini star gem.
fn add_star_gem<F: Fn(Vec3, Vec3) -> (Vec3, Vec3)>(
    out: &mut Vec<f32>,
    center: Vec3,
    radius: f32,
    color: [f32; 4],
    map: &F,
) {
    let front = center + vec3(0., 0., radius * 0.34);
    let back = center + vec3(0., 0., -radius * 0.34);
    let inner = radius * 0.34;
    let ring: [Vec3; 8] = std::array::from_fn(|i| {
        let a = i as f32 * std::f32::consts::FRAC_PI_4;
        let r = if i % 2 == 0 { radius } else { inner };
        let ry = if i == 2 || i == 6 { r * 1.18 } else { r };
        center + vec3(a.cos() * r, a.sin() * ry, 0.)
    });
    for i in 0..8 {
        let j = (i + 1) % 8;
        let nf = (ring[i] - front).cross(ring[j] - front).normalize_or(Vec3::Z);
        let nb = (ring[j] - back).cross(ring[i] - back).normalize_or(-Vec3::Z);
        push_tri(out, map(front, nf), map(ring[i], nf), map(ring[j], nf), color);
        push_tri(out, map(back, nb), map(ring[j], nb), map(ring[i], nb), color);
    }
}

/// 8-petal Claude sunflower / starburst brooch or hair ornament.
fn add_starburst<F: Fn(Vec3, Vec3) -> (Vec3, Vec3)>(
    out: &mut Vec<f32>,
    center: Vec3,
    radius: f32,
    petal_col: [f32; 4],
    core_col: [f32; 4],
    map: &F,
) {
    for i in 0..8 {
        let a = i as f32 * std::f32::consts::FRAC_PI_4;
        let tip = center + vec3(a.cos() * radius, a.sin() * radius, 0.005);
        add_tube(out, &[(center, radius * 0.24), (tip, radius * 0.12)], 4, petal_col, map);
    }
    add_superellipsoid(
        out,
        center + vec3(0., 0., 0.008),
        vec3(radius * 0.34, radius * 0.34, radius * 0.22),
        2.0,
        3,
        6,
        core_col,
        map,
    );
}

/// Stylized OpenAI braided-knot rosette pin for GPT dragon girl.
fn add_knot_ring<F: Fn(Vec3, Vec3) -> (Vec3, Vec3)>(
    out: &mut Vec<f32>,
    center: Vec3,
    radius: f32,
    color: [f32; 4],
    map: &F,
) {
    let mut pts = Vec::with_capacity(13);
    for i in 0..=12 {
        let a = i as f32 * std::f32::consts::TAU / 12.0;
        let r = radius * (0.78 + 0.26 * (a * 3.0).cos());
        pts.push((center + vec3(a.cos() * r, a.sin() * r, (a * 3.0).sin() * radius * 0.14), radius * 0.22));
    }
    add_tube(out, &pts, 4, color, map);
}

/// Tiny sculpted whale emblem + water spout on DeepSeek's front white apron.
fn add_mini_whale<F: Fn(Vec3, Vec3) -> (Vec3, Vec3)>(
    out: &mut Vec<f32>,
    center: Vec3,
    color: [f32; 4],
    map: &F,
) {
    add_superellipsoid(out, center, vec3(0.036, 0.022, 0.012), 2.0, 3, 6, color, map);
    add_superellipsoid(out, center + vec3(0.036, 0.012, 0.0), vec3(0.016, 0.010, 0.008), 2.0, 2, 5, color, map);
    // Tiny cute spout dot above head
    add_superellipsoid(out, center + vec3(-0.012, 0.036, 0.004), vec3(0.008, 0.011, 0.006), 2.0, 2, 5, color, map);
}

/// Cute twin-loop bow with center knot.
fn add_bow<F: Fn(Vec3, Vec3) -> (Vec3, Vec3)>(
    out: &mut Vec<f32>,
    center: Vec3,
    size: f32,
    color: [f32; 4],
    knot_col: [f32; 4],
    map: &F,
) {
    for s in [-1.0_f32, 1.0_f32] {
        let bm = |p: Vec3, n: Vec3| {
            let lp = rot_z(p, -0.25 * s) + center + vec3(s * size * 0.65, 0., 0.);
            map(lp, rot_z(n, -0.25 * s))
        };
        add_superellipsoid(
            out,
            Vec3::ZERO,
            vec3(size * 0.72, size * 0.44, size * 0.28),
            2.1,
            3,
            6,
            color,
            &bm,
        );
    }
    add_superellipsoid(out, center + vec3(0., 0., size * 0.14), Vec3::splat(size * 0.28), 2.0, 3, 6, knot_col, map);
}

/// Emit the full opaque 3D blind-box chibi geometry into `out` (mode 22).
/// Total authored height is ~0.92 units with feet planted cleanly at `origin.y`.
pub(crate) fn append_chibi_solid(
    out: &mut Vec<f32>,
    character: Character,
    origin: Vec3,
    yaw: f32,
    pose: &NpcPose,
) {
    let pal = palette_for(character);
    let xf = Xform::new(origin + vec3(0., pose.bob, 0.), yaw, 1.0);
    let body_map = |p: Vec3, n: Vec3| (xf.point(p), xf.dir(n));
    let head_pivot = vec3(0., 0.565, 0.);
    let head_center = vec3(0., 0.055, 0.);
    let head_map = |p: Vec3, n: Vec3| {
        let hp = head_pt(p, head_pivot, pose.head_nod, pose.head_tilt);
        let hn = head_dir(n, pose.head_nod, pose.head_tilt);
        (xf.point(hp), xf.dir(hn))
    };

    // 1. Legs, ruffled socks & shoes planted cleanly at y = 0.0
    let leg_stride = pose.arm_swing * 0.030;
    for side in [-1.0_f32, 1.0_f32] {
        let z_step = if side < 0. { -leg_stride } else { leg_stride };
        add_tube(
            out,
            &[
                (vec3(side * 0.062, 0.042, z_step), 0.038),
                (vec3(side * 0.062, 0.145, z_step * 0.4), 0.042),
            ],
            7,
            pal.skin,
            &body_map,
        );
        let sock_col = match character {
            Character::Gpt => pal.dress_light,
            Character::Claude => pal.dress,
            _ => hex(0xfafcff),
        };
        let sock_top = if character == Character::Gemini { 0.125 } else { 0.095 };
        add_tube(
            out,
            &[
                (vec3(side * 0.062, 0.040, z_step), if character == Character::Gemini { 0.050 } else { 0.043 }),
                (vec3(side * 0.062, sock_top, z_step * 0.65), if character == Character::Gemini { 0.048 } else { 0.046 }),
            ],
            7,
            sock_col,
            &body_map,
        );
        // Shoes (sole rests at y ~ 0.002)
        add_superellipsoid(
            out,
            vec3(side * 0.062, 0.034, z_step + 0.018),
            vec3(0.049, 0.033, 0.066),
            2.3,
            5,
            9,
            pal.shoe,
            &body_map,
        );
        if character == Character::Claude {
            // Warm brown sole on Claude's ivory lace-up ankle boots
            add_box(out, vec3(side * 0.062, 0.014, z_step + 0.020), vec3(0.046, 0.011, 0.062), hex(0x6b3e2c), &body_map);
        }
        // Cute shoe strap / tiny bow
        add_box(
            out,
            vec3(side * 0.062, 0.056, z_step + 0.048),
            vec3(0.024, 0.008, 0.012),
            if character == Character::Gemini { hex(0x7be0f5) } else { pal.trim },
            &body_map,
        );
    }

    // 2. Character-tailored dress / skirt / bodice silhouette
    let skirt_profile = match character {
        Character::Gemini => [
            (0.145, 0.196),
            (0.165, 0.205),
            (0.220, 0.166),
            (0.275, 0.125),
            (0.325, 0.095),
            (0.398, 0.092),
            (0.438, 0.072),
        ],
        Character::Gpt => [
            (0.095, 0.206),
            (0.125, 0.202),
            (0.195, 0.166),
            (0.270, 0.126),
            (0.330, 0.094),
            (0.400, 0.092),
            (0.440, 0.072),
        ],
        _ => [
            (0.115, 0.196),
            (0.132, 0.206),
            (0.195, 0.168),
            (0.268, 0.128),
            (0.328, 0.096),
            (0.398, 0.094),
            (0.438, 0.072),
        ],
    };
    add_lathe(out, &skirt_profile, 14, pal.dress, &body_map);

    // Underskirt ruffle peeking cleanly under hem
    let ruffle_y = if character == Character::Gemini { 0.128 } else { 0.096 };
    let ruffle_col = match character {
        Character::Claude => hex(0xede0cc),
        Character::Gpt => pal.dress_light,
        _ => hex(0xfafcff),
    };
    add_lathe(
        out,
        &[(ruffle_y, 0.178), (ruffle_y + 0.018, 0.194), (ruffle_y + 0.032, 0.164)],
        14,
        ruffle_col,
        &body_map,
    );

    // Hem trim stripe
    add_lathe(
        out,
        &[(ruffle_y + 0.032, 0.206), (ruffle_y + 0.044, 0.202)],
        14,
        if character == Character::Claude { pal.accent } else { pal.trim },
        &body_map,
    );

    // Character-specific bodice / corset / apron / sash / medallions
    match character {
        Character::Deepseek => {
            // Crisp white blouse bib & ruffled collar
            add_superellipsoid(out, vec3(0., 0.390, 0.074), vec3(0.068, 0.056, 0.038), 2.1, 4, 8, pal.dress_light, &body_map);
            add_superellipsoid(out, vec3(0., 0.434, 0.012), vec3(0.100, 0.022, 0.094), 2.2, 4, 10, pal.dress_light, &body_map);
            // Navy neck bow with sky-blue gem
            add_bow(out, vec3(0., 0.415, 0.098), 0.034, pal.dress, pal.trim, &body_map);
            // Gold double bodice buttons
            for bx in [-0.034_f32, 0.034] {
                for by in [0.335_f32, 0.365] {
                    add_superellipsoid(out, vec3(bx, by, 0.106), Vec3::splat(0.010), 2.0, 2, 5, pal.accent, &body_map);
                }
            }
            // Scalloped white pinafore apron + miniature whale emblem
            add_superellipsoid(out, vec3(0., 0.228, 0.092), vec3(0.122, 0.112, 0.078), 2.3, 5, 10, pal.dress_light, &body_map);
            add_mini_whale(out, vec3(0.0, 0.215, 0.168), hex(0x2862ba), &body_map);
            // Big crisp white waist bow on back
            add_bow(out, vec3(0., 0.315, -0.115), 0.062, pal.dress_light, pal.dress_light, &body_map);
        }
        Character::Gpt => {
            // High mandarin collar + silver-lavender waist band
            add_lathe(out, &[(0.425, 0.074), (0.452, 0.068)], 12, pal.dress_light, &body_map);
            add_lathe(out, &[(0.310, 0.104), (0.332, 0.100)], 12, pal.trim, &body_map);
            // Braided OpenAI white-lavender knot medallions on waist hips
            for side in [-1.0_f32, 1.0_f32] {
                add_knot_ring(out, vec3(side * 0.095, 0.305, 0.108), 0.030, pal.dress_light, &body_map);
            }
            add_knot_ring(out, vec3(0., 0.185, 0.168), 0.026, pal.trim, &body_map);
            // Subtle silver waist chain tassel
            add_tube(out, &[(vec3(0., 0.300, 0.118), 0.008), (vec3(0.04, 0.225, 0.145), 0.006)], 4, pal.trim, &body_map);
        }
        Character::Claude => {
            // High cream ruffled collar + shoulder capelet
            add_lathe(out, &[(0.382, 0.135), (0.436, 0.088)], 12, pal.dress, &body_map);
            // Black neck ribbon + signature orange starburst brooch
            add_bow(out, vec3(0., 0.415, 0.096), 0.034, pal.dress_light, pal.trim, &body_map);
            add_starburst(out, vec3(0., 0.415, 0.112), 0.026, pal.trim, pal.accent, &body_map);
            // Black high-waisted corset belt with tiny gold buttons
            add_lathe(out, &[(0.295, 0.118), (0.355, 0.104)], 14, pal.dress_light, &body_map);
            for bx in [-0.036_f32, 0.036] {
                add_superellipsoid(out, vec3(bx, 0.325, 0.116), Vec3::splat(0.009), 2.0, 2, 5, pal.accent, &body_map);
            }
            // Long terracotta-orange center-front sash with gold tassel
            add_box(out, vec3(0.008, 0.235, 0.142), vec3(0.036, 0.095, 0.016), pal.trim, &body_map);
            add_superellipsoid(out, vec3(0.008, 0.135, 0.156), vec3(0.014, 0.022, 0.014), 2.0, 2, 5, pal.accent, &body_map);
            // Black layered side overskirt panels + orange starburst pins
            for side in [-1.0_f32, 1.0_f32] {
                add_superellipsoid(out, vec3(side * 0.142, 0.205, 0.055), vec3(0.068, 0.098, 0.085), 2.4, 4, 7, pal.dress_light, &body_map);
                add_starburst(out, vec3(side * 0.128, 0.225, 0.136), 0.024, pal.trim, pal.accent, &body_map);
            }
        }
        Character::Gemini => {
            // Starry waist band & gold-trimmed indigo tunic ribbon
            add_lathe(out, &[(0.315, 0.104), (0.342, 0.100)], 12, pal.trim, &body_map);
            add_star_gem(out, vec3(0., 0.345, 0.112), 0.030, hex(0x8ae8ff), &body_map);
            add_star_gem(out, vec3(0., 0.415, 0.098), 0.022, pal.accent, &body_map);
            // Hip iridescent 4-point star charms
            for side in [-1.0_f32, 1.0_f32] {
                add_star_gem(out, vec3(side * 0.142, 0.215, 0.136), 0.028, hex(0xd5a4ff), &body_map);
            }
            // Flowing lilac cape ribbons behind shoulders
            for side in [-1.0_f32, 1.0_f32] {
                add_hair_ribbon(
                    out,
                    &[
                        (vec3(side * 0.085, 0.39, -0.085), 0.038, 0.012, pal.dress),
                        (vec3(side * 0.165, 0.24, -0.145), 0.048, 0.012, pal.trim),
                        (vec3(side * 0.215, 0.11, -0.165), 0.020, 0.008, pal.hair_tip),
                    ],
                    5,
                    &body_map,
                );
            }
        }
        Character::Generic | Character::Unknown => {
            add_lathe(out, &[(0.315, 0.105), (0.338, 0.101)], 12, pal.trim, &body_map);
            add_bow(out, vec3(0., 0.412, 0.095), 0.032, pal.trim, pal.dress_light, &body_map);
        }
    }

    // 3. Articulated arms with character-matched sleeves & cuffs
    for side in [-1.0_f32, 1.0_f32] {
        let shoulder = vec3(side * 0.112, 0.402, 0.0);
        let swing = if side < 0. { pose.arm_swing } else { -pose.arm_swing };
        let arm_map = |p: Vec3, n: Vec3| {
            let local = rot_x(p - shoulder, swing * 0.50) + shoulder;
            let ln = rot_x(n, swing * 0.50);
            body_map(local, ln)
        };
        let sleeve_col = match character {
            Character::Gpt => pal.dress,
            Character::Claude => pal.dress,
            _ => pal.dress,
        };
        let puff_col = match character {
            Character::Deepseek => pal.dress,
            Character::Gemini => pal.dress_light,
            _ => pal.dress,
        };
        add_superellipsoid(out, shoulder + vec3(side * 0.016, -0.012, 0.), vec3(0.046, 0.046, 0.044), 2.0, 4, 8, puff_col, &arm_map);
        add_tube(
            out,
            &[
                (shoulder + vec3(side * 0.022, -0.025, 0.), if character == Character::Gpt { 0.040 } else { 0.032 }),
                (shoulder + vec3(side * 0.048, -0.112, 0.022), if matches!(character, Character::Gpt | Character::Gemini) { 0.046 } else { 0.029 }),
            ],
            6,
            sleeve_col,
            &arm_map,
        );
        // Ruffled cuff trim
        add_superellipsoid(
            out,
            shoulder + vec3(side * 0.048, -0.108, 0.022),
            vec3(0.034, 0.015, 0.034),
            2.0,
            3,
            7,
            if character == Character::Claude { pal.dress } else { pal.dress_light },
            &arm_map,
        );
        // Plump little hand
        add_superellipsoid(
            out,
            shoulder + vec3(side * 0.054, -0.134, 0.028),
            vec3(0.029, 0.029, 0.027),
            2.0,
            4,
            7,
            pal.skin,
            &arm_map,
        );
    }

    // Claude's tiny leather grimoire book with orange starburst emblem tucked at her right side
    if character == Character::Claude {
        let bm = |p: Vec3, n: Vec3| {
            let lp = rot_z(p, 0.25) + vec3(-0.165, 0.30, 0.068);
            body_map(lp, rot_z(n, 0.25))
        };
        add_box(out, Vec3::ZERO, vec3(0.046, 0.064, 0.016), hex(0x47281e), &bm);
        add_box(out, vec3(0.004, 0., 0.), vec3(0.042, 0.058, 0.011), hex(0xfaf2e4), &bm);
        add_starburst(out, vec3(0., 0., 0.018), 0.020, pal.trim, pal.accent, &bm);
    }

    // 4. Short neck connector
    add_tube(out, &[(vec3(0., 0.42, 0.), 0.048), (vec3(0., 0.48, 0.), 0.044)], 7, pal.skin, &body_map);

    // 5. Plump lower-cheek blind-box chibi head (Image 5 proportions)
    add_chibi_head(out, head_center, pal.skin, &head_map);

    // 6. Jewel-like tall anime eyes (with independent left/right heterochromia support)
    let eye_y = head_center.y - 0.022;
    let blush = hex(0xff9eb0);
    for side in [-1.0_f32, 1.0_f32] {
        let ex = side * 0.078;
        let (dark, glow) = if side < 0. {
            (pal.eye_left_dark, pal.eye_left_glow)
        } else {
            (pal.eye_right_dark, pal.eye_right_glow)
        };
        if pose.sleeping {
            add_tube(
                out,
                &[
                    (vec3(ex - 0.032, eye_y + 0.004, 0.194), 0.007),
                    (vec3(ex, eye_y - 0.008, 0.200), 0.009),
                    (vec3(ex + 0.032, eye_y + 0.004, 0.194), 0.007),
                ],
                4,
                dark,
                &head_map,
            );
        } else if pose.happy_eyes {
            add_tube(
                out,
                &[
                    (vec3(ex - 0.030, eye_y - 0.010, 0.195), 0.008),
                    (vec3(ex, eye_y + 0.018, 0.202), 0.010),
                    (vec3(ex + 0.030, eye_y - 0.010, 0.195), 0.008),
                ],
                4,
                dark,
                &head_map,
            );
        } else {
            let ey_scale = (1.0 - pose.blink * 0.86).max(0.14);
            add_chibi_eye(out, side, vec3(ex, eye_y, 0.186), dark, glow, ey_scale, &head_map);
        }
        // Soft rosy cheek blush ovals under outer eye corners
        add_superellipsoid(
            out,
            vec3(side * 0.130, head_center.y - 0.074, 0.168),
            vec3(0.030, 0.013, 0.010),
            2.0,
            3,
            6,
            blush,
            &head_map,
        );
    }

    // Tiny sweet mouth
    if character == Character::Deepseek {
        // Happy tiny open smile like Reference 1
        add_superellipsoid(out, vec3(0., head_center.y - 0.080, 0.200), vec3(0.014, 0.010, 0.007), 2.0, 2, 5, hex(0xd46a6a), &head_map);
    } else {
        add_tube(
            out,
            &[
                (vec3(-0.015, head_center.y - 0.076, 0.198), 0.004),
                (vec3(0., head_center.y - 0.082, 0.200), 0.0048),
                (vec3(0.015, head_center.y - 0.076, 0.198), 0.004),
            ],
            4,
            hex(0xb8665e),
            &head_map,
        );
    }

    // 7. Full sculpted hair cap, 2-tone flaring curled back ribbons & swept tapered bangs
    add_superellipsoid(
        out,
        head_center + vec3(0., 0.056, -0.010),
        vec3(0.242, 0.188, 0.228),
        2.14,
        7,
        12,
        pal.hair_top,
        &head_map,
    );
    // Volumetric gradient back hair curtain with outward curl at bottom
    add_superellipsoid(
        out,
        head_center + vec3(0., -0.095, -0.118),
        vec3(0.244, 0.250, 0.135),
        2.25,
        6,
        11,
        pal.hair_mid,
        &head_map,
    );
    // Flowing 2-tone/3-stop curled back hair ribbons (Image 5 flare!)
    for &hx in &[-0.175_f32, -0.095, 0.0, 0.095, 0.175] {
        let sway = (pose.time * 2.0 + pose.phase + hx * 4.0).sin() * 0.012;
        let flare = hx.signum() * 0.068;
        add_hair_ribbon(
            out,
            &[
                (head_center + vec3(hx * 0.92, 0.04, -0.138), 0.056, 0.036, pal.hair_top),
                (head_center + vec3(hx * 1.05 + sway * 0.5, -0.14, -0.170), 0.054, 0.034, pal.hair_mid),
                (head_center + vec3(hx * 1.18 + flare + sway, -0.31, -0.142), 0.040, 0.024, pal.hair_tip),
                (head_center + vec3(hx * 1.24 + flare * 1.35 + sway, -0.36, -0.115), 0.018, 0.012, pal.hair_tip),
            ],
            5,
            &head_map,
        );
    }

    // Silky tapered swept ribbon bangs framing softly just above the eyes
    let bangs: &[(f32, f32, f32, f32)] = &[
        (-0.140, -0.022, 0.052, 0.145),
        (-0.076, -0.010, 0.050, 0.128),
        (-0.010, 0.016, 0.048, 0.132),
        (0.054, 0.014, 0.049, 0.126),
        (0.118, 0.022, 0.051, 0.140),
    ];
    for &(bx, sweep, bw, blen) in bangs {
        add_hair_ribbon(
            out,
            &[
                (head_center + vec3(bx * 0.72, 0.165, 0.124 - bx.abs() * 0.18), bw, 0.028, pal.hair_top),
                (head_center + vec3(bx, 0.074, 0.200 - bx.abs() * 0.26), bw * 0.94, 0.026, pal.hair_mid),
                (head_center + vec3(bx + sweep, 0.074 - blen * 0.42, 0.205 - bx.abs() * 0.28), bw * 0.30, 0.012, pal.hair_tip),
            ],
            5,
            &head_map,
        );
    }

    // Outward-curling face-framing side locks (signature Image 5 cheek curl)
    for side in [-1.0_f32, 1.0_f32] {
        add_hair_ribbon(
            out,
            &[
                (head_center + vec3(side * 0.175, 0.100, 0.068), 0.050, 0.030, pal.hair_top),
                (head_center + vec3(side * 0.214, -0.050, 0.082), 0.044, 0.026, pal.hair_mid),
                (head_center + vec3(side * 0.242, -0.175, 0.068), 0.032, 0.020, pal.hair_tip),
                (head_center + vec3(side * 0.270, -0.198, 0.054), 0.014, 0.010, pal.hair_tip),
            ],
            5,
            &head_map,
        );
    }

    // 8. Unmistakable reference-faithful silhouette accessories
    match character {
        Character::Deepseek => {
            // Multi-puff scalloped white ruffled maid headband arching across crown
            for i in 0..9 {
                let t = i as f32 / 8.0;
                let a = (t - 0.5) * 2.15;
                let p = head_center + vec3(a.sin() * 0.228, 0.115 + a.cos() * 0.125, 0.042);
                add_superellipsoid(out, p, Vec3::splat(0.034), 2.0, 3, 6, pal.dress_light, &head_map);
            }
            // Two-tone whale-fin side ears + sky-blue bows with gold center dots
            for side in [-1.0_f32, 1.0_f32] {
                add_tube_grad(
                    out,
                    &[
                        (head_center + vec3(side * 0.195, 0.082, 0.024), 0.046, pal.hair_top),
                        (head_center + vec3(side * 0.335, 0.018, 0.004), 0.015, pal.hair_top),
                    ],
                    6,
                    &head_map,
                );
                // Crisp white underside of whale fin ear
                add_superellipsoid(
                    out,
                    head_center + vec3(side * 0.262, 0.032, 0.026),
                    vec3(0.068, 0.016, 0.026),
                    2.0,
                    3,
                    6,
                    pal.dress_light,
                    &head_map,
                );
                add_bow(
                    out,
                    head_center + vec3(side * 0.198, 0.136, 0.082),
                    0.038,
                    pal.trim,
                    pal.accent,
                    &head_map,
                );
            }
            // Signature large curved cobalt ahoge loop on crown
            add_tube_grad(
                out,
                &[
                    (head_center + vec3(0., 0.238, 0.02), 0.018, pal.hair_top),
                    (head_center + vec3(0.032, 0.312, 0.026), 0.014, pal.hair_mid),
                    (head_center + vec3(0.086, 0.308, 0.020), 0.010, pal.hair_tip),
                    (head_center + vec3(0.098, 0.268, 0.016), 0.006, pal.hair_tip),
                ],
                5,
                &head_map,
            );
            // Sweeping navy-to-cyan whale tail with twin wide flukes
            let tail_sway = (pose.time * 2.5 + pose.phase).sin() * 0.034;
            add_tube_grad(
                out,
                &[
                    (vec3(0., 0.17, -0.10), 0.052, pal.dress),
                    (vec3(0.05 + tail_sway * 0.5, 0.14, -0.24), 0.038, pal.hair_top),
                    (vec3(0.10 + tail_sway, 0.21, -0.35), 0.024, pal.hair_tip),
                ],
                6,
                &body_map,
            );
            for side in [-1.0_f32, 1.0_f32] {
                add_superellipsoid(
                    out,
                    vec3(0.10 + tail_sway + side * 0.072, 0.22, -0.38),
                    vec3(0.082, 0.022, 0.048),
                    2.0,
                    4,
                    7,
                    mix_col(pal.hair_mid, pal.hair_tip, 0.5),
                    &body_map,
                );
            }
        }
        Character::Gpt => {
            // Pointed pale elf/dragon ears peeking out
            for side in [-1.0_f32, 1.0_f32] {
                add_tube(
                    out,
                    &[
                        (head_center + vec3(side * 0.195, 0.015, 0.015), 0.026),
                        (head_center + vec3(side * 0.290, 0.002, -0.010), 0.007),
                    ],
                    5,
                    pal.skin,
                    &head_map,
                );
            }
            // Curved pearl-white ridged dragon horns (ZERO green/yellow!)
            for side in [-1.0_f32, 1.0_f32] {
                let hpts = [
                    (head_center + vec3(side * 0.118, 0.175, 0.045), 0.038, pal.dress),
                    (head_center + vec3(side * 0.158, 0.258, 0.018), 0.028, pal.dress_light),
                    (head_center + vec3(side * 0.145, 0.335, -0.022), 0.012, pal.trim),
                ];
                add_tube_grad(out, &hpts, 6, &head_map);
                // Subtle lavender-silver ridge rings
                for r in 0..3 {
                    let t = (r as f32 + 0.5) / 3.0;
                    let rp = hpts[0].0.lerp(hpts[2].0, t);
                    add_superellipsoid(out, rp, vec3(0.034 - r as f32 * 0.006, 0.010, 0.034 - r as f32 * 0.006), 2.0, 2, 6, pal.trim, &head_map);
                }
            }
            // Delicate white ahoge curl
            add_tube(
                out,
                &[
                    (head_center + vec3(0., 0.238, 0.02), 0.014),
                    (head_center + vec3(-0.024, 0.296, 0.024), 0.010),
                    (head_center + vec3(-0.064, 0.290, 0.018), 0.006),
                ],
                4,
                pal.hair_top,
                &head_map,
            );
            // Braided-knot white rosette pin with silver tassel on left hair
            add_knot_ring(out, head_center + vec3(0.178, 0.145, 0.072), 0.032, pal.dress, &head_map);
            add_tube(out, &[(head_center + vec3(0.184, 0.118, 0.070), 0.007), (head_center + vec3(0.194, 0.048, 0.066), 0.010)], 4, pal.trim, &head_map);
            // Sculpted pearl-white / ice-lavender bat-dragon wings
            for side in [-1.0_f32, 1.0_f32] {
                add_wing(out, side, vec3(side * 0.075, 0.365, -0.088), pal.dress_light, pal.trim, &body_map);
            }
            // Thick curved snow-white scaled dragon tail with tiny dorsal ridge bumps
            let tail_sway = (pose.time * 2.4 + pose.phase).sin() * 0.030;
            let tp = [
                (vec3(0., 0.19, -0.11), 0.064, pal.dress),
                (vec3(tail_sway * 0.5, 0.14, -0.25), 0.052, pal.dress_light),
                (vec3(tail_sway, 0.22, -0.39), 0.032, pal.hair_tip),
                (vec3(tail_sway * 1.2, 0.31, -0.45), 0.014, pal.trim),
            ];
            add_tube_grad(out, &tp, 6, &body_map);
            for i in 0..3 {
                let bp = tp[i].0 + vec3(0., tp[i].1 * 0.92, 0.);
                add_superellipsoid(out, bp, vec3(0.014, 0.024, 0.020), 1.8, 2, 5, pal.trim, &body_map);
            }
        }
        Character::Claude => {
            // Signature 8-petal orange starburst hair ornament + black & cream ribbon bow
            add_bow(
                out,
                head_center + vec3(0.168, 0.158, 0.098),
                0.046,
                pal.dress_light,
                pal.dress,
                &head_map,
            );
            add_starburst(
                out,
                head_center + vec3(0.138, 0.172, 0.124),
                0.048,
                pal.trim,
                pal.accent,
                &head_map,
            );
            // Tiny black bow ribbon tails draped behind hair
            add_superellipsoid(out, vec3(0., 0.30, -0.145), vec3(0.072, 0.030, 0.024), 2.0, 3, 6, pal.dress_light, &body_map);
        }
        Character::Gemini => {
            // Fluffy pointed cat ears with soft pastel pink inner tufts + twin buns
            for side in [-1.0_f32, 1.0_f32] {
                add_tube_grad(
                    out,
                    &[
                        (head_center + vec3(side * 0.142, 0.168, 0.018), 0.060, pal.hair_top),
                        (head_center + vec3(side * 0.178, 0.278, 0.010), 0.016, pal.hair_mid),
                    ],
                    6,
                    &head_map,
                );
                add_superellipsoid(
                    out,
                    head_center + vec3(side * 0.158, 0.214, 0.056),
                    vec3(0.024, 0.034, 0.010),
                    2.0,
                    3,
                    5,
                    hex(0xf7bfd6),
                    &head_map,
                );
                // Side bun curls
                add_superellipsoid(
                    out,
                    head_center + vec3(side * 0.212, 0.128, -0.025),
                    Vec3::splat(0.054),
                    2.0,
                    4,
                    7,
                    pal.hair_mid,
                    &head_map,
                );
            }
            // Small curved ahoge
            add_tube(
                out,
                &[
                    (head_center + vec3(0., 0.238, 0.02), 0.015),
                    (head_center + vec3(0.026, 0.296, 0.025), 0.011),
                    (head_center + vec3(0.060, 0.292, 0.020), 0.006),
                ],
                4,
                pal.hair_top,
                &head_map,
            );
            // Iridescent 4-point Gemini star hairpin on left bun
            add_star_gem(out, head_center + vec3(0.195, 0.165, 0.058), 0.044, hex(0x8ae8ff), &head_map);
            // Two floating iridescent 4-point stars gently bobbing beside head
            let bob1 = (pose.time * 3.0 + pose.phase).sin() * 0.018;
            let bob2 = (pose.time * 2.6 + pose.phase + 1.8).sin() * 0.015;
            add_star_gem(out, head_center + vec3(-0.248, 0.185 + bob1, 0.055), 0.050, hex(0x7ef2ff), &head_map);
            add_star_gem(out, head_center + vec3(0.248, 0.235 + bob2, 0.035), 0.044, hex(0xf0a6ff), &head_map);
            // Fluffy curved periwinkle-to-pastel-pink cat tail
            let tail_sway = (pose.time * 2.4 + pose.phase).sin() * 0.038;
            add_tube_grad(
                out,
                &[
                    (vec3(0.02, 0.18, -0.11), 0.042, pal.hair_top),
                    (vec3(0.10 + tail_sway * 0.6, 0.21, -0.26), 0.036, pal.hair_mid),
                    (vec3(0.16 + tail_sway, 0.34, -0.33), 0.028, pal.hair_tip),
                ],
                6,
                &body_map,
            );
        }
        Character::Generic | Character::Unknown => {
            add_superellipsoid(out, vec3(0.085, 0.375, 0.082), vec3(0.028, 0.058, 0.018), 2.1, 3, 6, pal.trim, &body_map);
        }
    }
}

/// Emit tight soft contact AO disc directly under the shoes (merging with the
/// real sun-cast silhouette shadow) and pulsing floor status ring into `out` (mode 24).
#[allow(clippy::too_many_arguments)]
pub(crate) fn append_chibi_ground_overlay(
    out: &mut Vec<f32>,
    origin: Vec3,
    status_color: [f32; 4],
    activity: Activity,
    time: f32,
    phase: f32,
) {
    let shadow_y = origin.y + 0.005;
    let rings = [(0.0_f32, 0.36_f32), (0.14, 0.22), (0.23, 0.08), (0.30, 0.0)];
    let segs = 18usize;
    let dark = [0.055, 0.032, 0.018];
    for r in 0..rings.len() - 1 {
        let (r0, a0) = rings[r];
        let (r1, a1) = rings[r + 1];
        for s in 0..segs {
            let ang0 = std::f32::consts::TAU * s as f32 / segs as f32;
            let ang1 = std::f32::consts::TAU * (s + 1) as f32 / segs as f32;
            let p00 = origin + vec3(ang0.cos() * r0, shadow_y - origin.y, ang0.sin() * r0 * 0.72);
            let p01 = origin + vec3(ang1.cos() * r0, shadow_y - origin.y, ang1.sin() * r0 * 0.72);
            let p10 = origin + vec3(ang0.cos() * r1, shadow_y - origin.y, ang0.sin() * r1 * 0.72);
            let p11 = origin + vec3(ang1.cos() * r1, shadow_y - origin.y, ang1.sin() * r1 * 0.72);
            push_v(out, p00, Vec3::Y, [dark[0], dark[1], dark[2], a0]);
            push_v(out, p10, Vec3::Y, [dark[0], dark[1], dark[2], a1]);
            push_v(out, p11, Vec3::Y, [dark[0], dark[1], dark[2], a1]);
            push_v(out, p00, Vec3::Y, [dark[0], dark[1], dark[2], a0]);
            push_v(out, p11, Vec3::Y, [dark[0], dark[1], dark[2], a1]);
            push_v(out, p01, Vec3::Y, [dark[0], dark[1], dark[2], a0]);
        }
    }

    if !matches!(activity, Activity::Idle | Activity::Offline | Activity::Sleeping) {
        let ring_y = origin.y + 0.008;
        let pulse = 1.0
            + (time * 2.5 + phase).sin()
                * if activity == Activity::AwaitingApproval {
                    0.09
                } else {
                    0.03
                };
        let inner = 0.278 * pulse;
        let outer = 0.308 * pulse;
        let ring_col = [status_color[0], status_color[1], status_color[2], status_color[3] * 0.54];
        for s in 0..segs {
            let a0 = std::f32::consts::TAU * s as f32 / segs as f32;
            let a1 = std::f32::consts::TAU * (s + 1) as f32 / segs as f32;
            let p = |a: f32, r: f32| vec3(origin.x + a.cos() * r, ring_y, origin.z + a.sin() * r * 0.85);
            push_flat_tri(out, p(a0, outer), p(a1, outer), p(a1, inner), ring_col);
            push_flat_tri(out, p(a0, outer), p(a1, inner), p(a0, inner), ring_col);
        }
    }
}

/// Emit overhead camera-facing progress pill & animated speech/approval dots
/// into `out` (mode 24, drawn after sprites).
#[allow(clippy::too_many_arguments)]
pub(crate) fn append_chibi_top_overlay(
    out: &mut Vec<f32>,
    origin: Vec3,
    camera_right: Vec3,
    camera_facing: Vec3,
    status_color: [f32; 4],
    activity: Activity,
    progress: Option<f32>,
    uses_holo_terminal: bool,
    time: f32,
    phase: f32,
) {
    let fill = progress.unwrap_or_else(|| {
        if matches!(activity, Activity::Working | Activity::Delegating) {
            (time * 0.42 + phase).sin() * 0.30 + 0.55
        } else {
            0.0
        }
    });
    let up = Vec3::Y;
    let quad = |out: &mut Vec<f32>, center: Vec3, half_w: f32, half_h: f32, color: [f32; 4]| {
        let bl = center - camera_right * half_w - up * half_h;
        let br = center + camera_right * half_w - up * half_h;
        let tr = center + camera_right * half_w + up * half_h;
        let tl = center - camera_right * half_w + up * half_h;
        push_v(out, bl, camera_facing, color);
        push_v(out, br, camera_facing, color);
        push_v(out, tr, camera_facing, color);
        push_v(out, bl, camera_facing, color);
        push_v(out, tr, camera_facing, color);
        push_v(out, tl, camera_facing, color);
    };
    let diamond = |out: &mut Vec<f32>, center: Vec3, r: f32, color: [f32; 4]| {
        let top = center + up * r;
        let bot = center - up * r;
        let left = center - camera_right * r;
        let right = center + camera_right * r;
        push_v(out, top, camera_facing, color);
        push_v(out, right, camera_facing, color);
        push_v(out, bot, camera_facing, color);
        push_v(out, top, camera_facing, color);
        push_v(out, bot, camera_facing, color);
        push_v(out, left, camera_facing, color);
    };
    if fill > 0.01 && !matches!(activity, Activity::Offline | Activity::Sleeping) {
        let bar_center = origin + vec3(0., 1.15, 0.);
        quad(out, bar_center, 0.165, 0.022, [0.02, 0.04, 0.06, 0.72]);
        let f = fill.clamp(0.05, 1.0);
        let fill_w = 0.152 * f;
        let fill_center = bar_center + camera_right * (-0.152 + fill_w) + camera_facing * 0.004;
        quad(out, fill_center, fill_w, 0.014, [status_color[0], status_color[1], status_color[2], 0.96]);
    }
    if activity == Activity::Working && uses_holo_terminal {
        let bob = (time * 2.6 + phase).sin() * 0.018;
        let center = origin + camera_right * 0.30 + vec3(0., 0.64 + bob, 0.) + camera_facing * 0.14;
        // Outer cyan glow border + dark translucent navy panel
        quad(out, center, 0.145, 0.102, hexa(0x52e0ff, 0.56));
        quad(out, center + camera_facing * 0.004, 0.130, 0.088, hexa(0x0c243b, 0.78));
        // 3 animated pulsing scanline code bars
        for i in 0..3 {
            let y_off = 0.042 - i as f32 * 0.042;
            let pulse = 0.65 + 0.35 * (time * 3.8 + phase + i as f32 * 1.1).sin();
            let bar_w = [0.095_f32, 0.068, 0.082][i] * (0.78 + 0.22 * pulse);
            let bar_col = if i == 0 {
                hexa(0x7beeff, 0.92 * pulse)
            } else {
                hexa(0x50d5f7, 0.80 * pulse)
            };
            quad(
                out,
                center + camera_right * (-0.095 + bar_w) + vec3(0., y_off, 0.) + camera_facing * 0.008,
                bar_w,
                0.012,
                bar_col,
            );
        }
    }
    if activity == Activity::AwaitingApproval {
        let hop = (time * 5.2 + phase).sin().abs() * 0.048;
        let center = origin + vec3(0., 1.28 + hop, 0.);
        diamond(out, center, 0.125, hexa(0xf59e0b, 0.95));
        diamond(out, center + camera_facing * 0.003, 0.095, hexa(0xfef3c7, 0.92));
        // Bold exclamation mark (!)
        quad(out, center + vec3(0., 0.018, 0.) + camera_facing * 0.006, 0.016, 0.036, hexa(0x92400e, 0.98));
        quad(out, center + vec3(0., -0.042, 0.) + camera_facing * 0.006, 0.017, 0.015, hexa(0x92400e, 0.98));
    }
    if activity == Activity::Celebrating {
        for i in 0..5 {
            let ang = time * 2.1 + phase + i as f32 * (std::f32::consts::TAU / 5.0);
            let rx = ang.cos() * 0.28;
            let rz = ang.sin() * 0.16;
            let ry = 0.84 + (i as f32 * 0.11) + (time * 3.4 + i as f32).sin() * 0.06;
            let star_pos = origin + camera_right * rx + camera_facing * rz + vec3(0., ry, 0.);
            let col = if i % 2 == 0 {
                hexa(0xfde047, 0.95)
            } else {
                hexa(0xffb8d1, 0.92)
            };
            diamond(out, star_pos, 0.040, col);
            diamond(out, star_pos + camera_facing * 0.002, 0.020, hexa(0xffffff, 0.96));
        }
    }
    if activity == Activity::Failed {
        let sway = (time * 2.6 + phase).sin() * 0.026;
        let center = origin + camera_right * sway + vec3(0., 1.32, 0.) + camera_facing * 0.06;
        // Dark slate-blue mini storm cloud (3 overlapping diamond puffs) + crisp red alert bar
        diamond(out, center - camera_right * 0.088, 0.086, hexa(0x475569, 0.94));
        diamond(out, center + camera_right * 0.088, 0.082, hexa(0x475569, 0.94));
        diamond(out, center + vec3(0., 0.040, 0.), 0.112, hexa(0x334155, 0.96));
        quad(out, center + vec3(0., -0.056, 0.) + camera_facing * 0.005, 0.066, 0.020, hexa(0xef4444, 0.98));
    }
    if activity == Activity::Sleeping {
        for i in 0..3 {
            let cyc = (time * 0.55 + phase + i as f32 * 0.33).fract();
            let alpha = (cyc * std::f32::consts::PI).sin().clamp(0.0, 1.0) * 0.92;
            let z_pos = origin
                + camera_right * (0.14 + cyc * 0.22)
                + vec3(0., 1.00 + cyc * 0.38, 0.)
                + camera_facing * 0.04;
            let r = 0.026 + cyc * 0.020;
            // Stylized Z glyph bars in pale lavender
            let zcol = hexa(0xc4b5fd, alpha);
            quad(out, z_pos + vec3(0., r * 0.72, 0.), r, r * 0.22, zcol);
            quad(out, z_pos, r * 0.55, r * 0.20, zcol);
            quad(out, z_pos - vec3(0., r * 0.72, 0.), r, r * 0.22, zcol);
        }
    }
    if matches!(activity, Activity::Talking | Activity::Delegating) {
        let dot_col = [0.95, 0.98, 0.98, 0.92];
        for (i, dx) in [-0.052_f32, 0., 0.052].iter().enumerate() {
            let lift = 1.24 + ((time * 4.2 + phase + i as f32 * 0.9).sin().max(0.)) * 0.026;
            quad(out, origin + camera_right * *dx + vec3(0., lift, 0.), 0.015, 0.015, dot_col);
        }
    }
}

/// Elevated curved dotted ribbon linking two communicating agents.
pub(crate) fn append_encounter_arc(
    out: &mut Vec<f32>,
    from: Vec3,
    to: Vec3,
    color: [f32; 4],
    time: f32,
) {
    let steps = 10usize;
    for i in 0..steps {
        let t0 = i as f32 / steps as f32;
        let t1 = (i + 1) as f32 / steps as f32;
        if i % 2 == 1 {
            continue;
        }
        let arc_pt = |t: f32| {
            let p = from.lerp(to, t);
            p + vec3(0., 1.02 + 4.0 * t * (1.0 - t) * 0.30, 0.)
        };
        let a = arc_pt(t0);
        let b = arc_pt(t1);
        let pulse = 0.65 + 0.35 * (time * 3.5 + t0 * 6.0).sin();
        let side = vec3(-(b.z - a.z), 0., b.x - a.x).normalize_or(Vec3::X) * 0.016;
        let col = [color[0], color[1], color[2], color[3] * pulse];
        push_flat_tri(out, a + side, a - side, b - side, col);
        push_flat_tri(out, a + side, b - side, b + side, col);
    }
}

/// Emit 16 lightweight camera-facing fireflies (at night) or sunlit dust motes
/// (in daytime) into `out` (mode 24 overlay).
pub(crate) fn append_ambient_motes(
    out: &mut Vec<f32>,
    camera_right: Vec3,
    camera_facing: Vec3,
    time: f32,
    night: bool,
) {
    let up = Vec3::Y;
    let diamond = |out: &mut Vec<f32>, center: Vec3, r: f32, color: [f32; 4]| {
        let top = center + up * r;
        let bot = center - up * r;
        let left = center - camera_right * r;
        let right = center + camera_right * r;
        push_v(out, top, camera_facing, color);
        push_v(out, right, camera_facing, color);
        push_v(out, bot, camera_facing, color);
        push_v(out, top, camera_facing, color);
        push_v(out, bot, camera_facing, color);
        push_v(out, left, camera_facing, color);
    };

    const NIGHT_ANCHORS: &[(f32, f32, f32, f32, f32)] = &[
        // 12 warm golden-lime fireflies drifting over garden meadow, goal plant, lantern & water
        (-2.65, 0.72, 2.35, 0.0, 0.92),
        (-1.82, 0.95, 2.75, 0.8, 1.05),
        (-0.85, 0.68, 2.55, 1.6, 0.84),
        (0.18, 0.88, 2.42, 2.4, 1.12),
        (1.48, 0.96, 2.68, 3.1, 0.95),
        (2.15, 1.18, 2.18, 3.9, 1.08),
        (2.74, 0.82, 1.56, 4.7, 0.88),
        (3.46, 0.64, 2.32, 5.4, 0.96),
        (-3.48, 0.62, 2.28, 1.1, 1.02),
        (1.92, 0.34, 3.58, 2.0, 0.78),
        (-0.32, 0.44, 3.24, 2.9, 0.86),
        (2.96, 1.48, 2.58, 4.2, 0.90),
        // 4 cozy warm dust sparks near bedside & studio desk lamps
        (-1.18, 1.12, -2.52, 0.5, 0.74),
        (-0.88, 1.38, -2.35, 1.9, 0.80),
        (2.62, 1.46, -2.18, 3.4, 0.76),
        (2.38, 1.62, -2.02, 5.0, 0.82),
    ];

    const DAY_ANCHORS: &[(f32, f32, f32, f32, f32)] = &[
        // 16 subtle creamy sunlit dust motes near cabin window sunbeam & garden terrace
        (-0.35, 1.25, -2.42, 0.3, 0.62),
        (0.12, 1.58, -2.28, 1.1, 0.54),
        (0.45, 1.18, -1.92, 1.9, 0.68),
        (0.76, 1.44, -2.06, 2.7, 0.58),
        (-0.18, 0.96, -1.55, 3.4, 0.52),
        (0.28, 1.72, -1.78, 4.2, 0.60),
        (1.62, 1.34, -1.86, 0.9, 0.56),
        (2.26, 1.56, -1.62, 2.1, 0.64),
        (-1.62, 1.28, -0.45, 3.8, 0.48),
        (-0.82, 0.92, 0.42, 4.9, 0.55),
        (-1.88, 0.88, 2.18, 1.4, 0.62),
        (-0.48, 0.98, 2.38, 2.6, 0.58),
        (0.74, 0.86, 2.26, 3.6, 0.64),
        (1.94, 1.14, 2.12, 4.5, 0.56),
        (2.58, 1.02, 1.66, 5.3, 0.60),
        (1.12, 1.32, -0.68, 0.6, 0.50),
    ];

    if night {
        for (i, &(ax, ay, az, phase, speed)) in NIGHT_ANCHORS.iter().enumerate() {
            let t = time * speed + phase;
            let pos = vec3(
                ax + (t * 0.62).sin() * 0.14,
                ay + (t * 0.85).cos() * 0.10,
                az + (t * 0.54 + 1.1).sin() * 0.11,
            );
            let pulse = 0.42 + 0.58 * ((t * 1.45).sin() * 0.5 + 0.5);
            let is_spark = i >= 12;
            let (halo_rgb, core_rgb, size) = if is_spark {
                (0xffd27a, 0xfff5c9, 0.036)
            } else if i % 3 == 0 {
                (0xd8ff82, 0xf7ffd2, 0.048)
            } else {
                (0xffe27a, 0xfffbe0, 0.052)
            };
            diamond(out, pos, size * (0.9 + 0.45 * pulse), hexa(halo_rgb, 0.34 * pulse));
            diamond(out, pos + camera_facing * 0.002, size * 0.42 * (0.85 + 0.35 * pulse), hexa(core_rgb, 0.92 * pulse));
        }
    } else {
        for &(ax, ay, az, phase, speed) in DAY_ANCHORS {
            let t = time * speed + phase;
            let pos = vec3(
                ax + (t * 0.48).sin() * 0.12,
                ay + (t * 0.62).cos() * 0.08,
                az + (t * 0.41 + 0.7).sin() * 0.09,
            );
            let pulse = 0.5 + 0.5 * (t * 1.1).sin();
            let alpha = 0.18 + 0.20 * pulse;
            diamond(out, pos, 0.030, hexa(0xfff4d2, alpha * 0.55));
            diamond(out, pos + camera_facing * 0.001, 0.015, hexa(0xfff9e6, alpha));
        }
    }
}

/// Append a cute floating subagent chibi-spirit (pastel luminous orb body,
/// glossy eyes + blush cheeks, fluttering pixie wings, golden halo ring,
/// and soft arched tether curve to `parent_origin`).
pub(crate) fn append_subagent_fairy(
    out: &mut Vec<f32>,
    origin: Vec3,
    parent_origin: Vec3,
    character: Character,
    camera_right: Vec3,
    camera_facing: Vec3,
    time: f32,
    phase: f32,
) {
    let pastel = match character {
        Character::Deepseek => [0.40, 0.83, 0.97, 1.0],
        Character::Gpt => [0.37, 0.92, 0.83, 1.0],
        Character::Claude => [0.99, 0.73, 0.45, 1.0],
        Character::Gemini => [0.77, 0.71, 0.99, 1.0],
        _ => [0.49, 0.88, 0.81, 1.0],
    };
    let white = [1.0, 0.98, 0.95, 0.85];
    let gold = [0.99, 0.90, 0.54, 0.92];
    let up = Vec3::Y;

    // Soft pastel round spirit disc facing camera
    let segs = 12;
    let r = 0.125_f32;
    let center = origin;
    for i in 0..segs {
        let a0 = (i as f32 / segs as f32) * std::f32::consts::TAU;
        let a1 = ((i + 1) as f32 / segs as f32) * std::f32::consts::TAU;
        let p0 = center + (camera_right * a0.cos() + up * (a0.sin() * 0.92)) * r;
        let p1 = center + (camera_right * a1.cos() + up * (a1.sin() * 0.92)) * r;
        push_flat_tri(out, center, p0, p1, pastel);
    }
    // Cute dark eyes + pink blush dots slightly in front of disc
    let eye_col = [0.16, 0.13, 0.21, 1.0];
    let blush_col = [1.0, 0.65, 0.72, 0.88];
    for side in [-1.0_f32, 1.0_f32] {
        let ec = origin + camera_right * (side * 0.042) + up * 0.01 + camera_facing * 0.025;
        let er = 0.019_f32;
        push_flat_tri(out, ec + up * er, ec - camera_right * er - up * er * 0.5, ec + camera_right * er - up * er * 0.5, eye_col);
        push_flat_tri(out, ec - up * er, ec + camera_right * er + up * er * 0.5, ec - camera_right * er + up * er * 0.5, eye_col);
        let bc = origin + camera_right * (side * 0.068) - up * 0.022 + camera_facing * 0.022;
        push_flat_tri(out, bc + up * 0.010, bc - camera_right * 0.018 - up * 0.008, bc + camera_right * 0.018 - up * 0.008, blush_col);
    }

    // Fluttering rounded double pixie wings
    let flap = (time * 12.0 + phase).sin() * 0.035;
    for side in [-1.0_f32, 1.0_f32] {
        let root = origin + camera_right * (side * 0.085) - camera_facing * 0.015;
        let top = root + camera_right * (side * 0.15) + up * (0.10 + flap);
        let mid = root + camera_right * (side * 0.17) + up * 0.01;
        let low = root + camera_right * (side * 0.10) - up * 0.09;
        push_flat_tri(out, root, top, mid, white);
        push_flat_tri(out, root, mid, low, white);
    }

    // Tiny golden halo bar floating above head
    let h_y = 0.18 + (time * 3.2 + phase).sin() * 0.012;
    let hc = origin + up * h_y;
    for i in 0..8 {
        let a0 = (i as f32 / 8.0) * std::f32::consts::TAU;
        let a1 = ((i + 1) as f32 / 8.0) * std::f32::consts::TAU;
        let p0 = hc + camera_right * (a0.cos() * 0.095) + camera_facing * (a0.sin() * 0.035);
        let p1 = hc + camera_right * (a1.cos() * 0.095) + camera_facing * (a1.sin() * 0.035);
        push_flat_tri(out, p0 + up * 0.008, p1 + up * 0.008, p1 - up * 0.008, gold);
        push_flat_tri(out, p0 + up * 0.008, p1 - up * 0.008, p0 - up * 0.008, gold);
    }

    // Soft arched energy tether curve linking parent -> spirit
    let p0 = parent_origin + up * 0.72;
    let p2 = origin - up * 0.10;
    let p1 = p0.lerp(p2, 0.5) + up * 0.22;
    let tether_col = [pastel[0], pastel[1], pastel[2], 0.52];
    let steps = 8;
    for i in 0..steps {
        let t0 = i as f32 / steps as f32;
        let t1 = (i + 1) as f32 / steps as f32;
        let q = |t: f32| {
            let u = 1.0 - t;
            p0 * (u * u) + p1 * (2.0 * u * t) + p2 * (t * t)
        };
        let a = q(t0);
        let b = q(t1);
        let perp = (b - a).normalize_or_zero().cross(camera_facing).normalize_or_zero() * 0.010;
        push_flat_tri(out, a - perp, a + perp, b + perp, tether_col);
        push_flat_tri(out, a - perp, b + perp, b - perp, tether_col);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn idle_pose() -> NpcPose {
        NpcPose {
            bob: 0.,
            arm_swing: 0.,
            head_tilt: 0.,
            head_nod: 0.,
            blink: 0.,
            happy_eyes: false,
            sleeping: false,
            time: 0.,
            phase: 0.,
        }
    }

    #[test]
    fn procedural_chibis_are_grounded_finite_and_mobile_sized() {
        let floor_y = 0.03;
        let mut signatures = Vec::new();
        for ch in [
            Character::Gpt,
            Character::Claude,
            Character::Gemini,
            Character::Deepseek,
            Character::Generic,
        ] {
            let mut out = Vec::new();
            append_chibi_solid(&mut out, ch, vec3(0., floor_y, 0.), 0.5, &idle_pose());
            assert_eq!(out.len() % NPC_STRIDE, 0);
            let verts = out.len() / NPC_STRIDE;
            assert!((1_500..=18_000).contains(&verts), "{ch:?} had {verts} vertices");
            assert!(out.iter().all(|v| v.is_finite()), "{ch:?} had non-finite vertex");

            let mut min_y = f32::MAX;
            let mut max_y = f32::MIN;
            let mut color_sum = 0.0_f32;
            for v in out.chunks_exact(NPC_STRIDE) {
                min_y = min_y.min(v[1]);
                max_y = max_y.max(v[1]);
                color_sum += v[8] + v[9] * 2.0 + v[10] * 3.0;
            }
            assert!(
                (min_y - floor_y).abs() < 0.025,
                "{ch:?} min_y={min_y} expected near {floor_y}"
            );
            assert!(max_y > floor_y + 0.80 && max_y < floor_y + 1.08, "{ch:?} max_y={max_y}");
            signatures.push((verts, (color_sum * 10.0) as i64));
        }
        signatures.dedup();
        assert_eq!(signatures.len(), 5, "all 5 characters should be distinct");
    }

    #[test]
    fn hd2d_sprites_are_grounded_with_valid_atlas_uvs() {
        let floor_y = 0.03;
        let right = vec3(1.0, 0.0, 0.0);
        let facing = vec3(0.0, 0.0, 1.0);
        for (ch, expected_row) in [
            (Character::Deepseek, 0u32),
            (Character::Gpt, 1),
            (Character::Claude, 2),
            (Character::Gemini, 3),
        ] {
            assert_eq!(sprite_row(ch), Some(expected_row));
            for frame in [
                SpriteFrame::Idle,
                SpriteFrame::Blink,
                SpriteFrame::Walk,
                SpriteFrame::Work,
                SpriteFrame::Wave,
                SpriteFrame::Celebrate,
            ] {
                let mut out = Vec::new();
                append_chibi_sprite(
                    &mut out,
                    ch,
                    frame,
                    vec3(0.0, floor_y, 0.0),
                    right,
                    facing,
                    0.08,
                    false,
                    [1.0; 4],
                    &idle_pose(),
                );
                assert_eq!(out.len() % NPC_STRIDE, 0);
                assert_eq!(out.len() / NPC_STRIDE, 144);
                assert!(out.iter().all(|v| v.is_finite()));

                let u_min = frame as u32 as f32 / 6.0;
                let u_max = (frame as u32 + 1) as f32 / 6.0;
                let v_min = expected_row as f32 * 0.25;
                let v_max = v_min + 0.25;
                let mut min_y = f32::MAX;
                let mut max_y = f32::MIN;
                let mut min_z = f32::MAX;
                let mut max_z = f32::MIN;
                for v in out.chunks_exact(NPC_STRIDE) {
                    min_y = min_y.min(v[1]);
                    max_y = max_y.max(v[1]);
                    min_z = min_z.min(v[2]);
                    max_z = max_z.max(v[2]);
                    let nlen = vec3(v[4], v[5], v[6]).length();
                    assert!((nlen - 1.0).abs() < 0.01, "{ch:?} {frame:?} normal len={nlen}");
                    assert!(v[3] > u_min && v[3] < u_max, "{ch:?} {frame:?} u={} out of [{u_min}, {u_max}]", v[3]);
                    assert!(v[7] > v_min && v[7] < v_max, "{ch:?} {frame:?} v={} out of [{v_min}, {v_max}]", v[7]);
                }
                assert!((min_y - floor_y).abs() < 0.015, "{ch:?} {frame:?} min_y={min_y}");
                assert!(max_y > floor_y + 1.00 && max_y < floor_y + 1.10, "{ch:?} {frame:?} max_y={max_y}");
                assert!(max_z - min_z > 0.08, "{ch:?} {frame:?} relief depth={} too flat", max_z - min_z);
            }
        }
        assert_eq!(sprite_row(Character::Generic), None);
        assert_eq!(sprite_row(Character::Unknown), None);
    }

    #[test]
    fn hd2d_shadow_caster_emits_grounded_sun_aligned_quad() {
        let floor_y = 0.03;
        let mut out = Vec::new();
        append_chibi_shadow_caster(&mut out, Character::Claude, SpriteFrame::Walk, vec3(0.0, floor_y, 0.0), false, 0.0);
        assert_eq!(out.len(), 6 * NPC_STRIDE);
        assert!(out.iter().all(|v| v.is_finite()));
        let mut min_y = f32::MAX;
        let mut max_y = f32::MIN;
        for v in out.chunks_exact(NPC_STRIDE) {
            min_y = min_y.min(v[1]);
            max_y = max_y.max(v[1]);
            assert!(v[3] > 2.0 / 6.0 && v[3] < 3.0 / 6.0);
            assert!(v[7] > 0.5 && v[7] < 0.75);
        }
        assert!((min_y - floor_y).abs() < 0.005);
        assert!((max_y - (floor_y + 1.04)).abs() < 0.005);
    }

    #[test]
    fn bundled_chibi_atlas_is_valid_clean_6x4_rgba() {
        let bytes = include_bytes!("sprites/chibi_atlas.png");
        let img = image::load_from_memory_with_format(bytes, image::ImageFormat::Png)
            .expect("decode chibi_atlas.png")
            .into_rgba8();
        assert_eq!(img.dimensions(), (3072, 2048));
        for row in 0u32..4 {
            for col in 0u32..6 {
                let x0 = col * 512;
                let y0 = row * 512;
                let mut opaque = 0usize;
                for y in y0..y0 + 512 {
                    for x in x0..x0 + 512 {
                        if img.get_pixel(x, y)[3] > 200 {
                            opaque += 1;
                        }
                    }
                }
                assert!(opaque > 25_000, "cell ({col},{row}) had only {opaque} opaque pixels");
                for (cx, cy) in [(x0, y0), (x0 + 511, y0), (x0, y0 + 511), (x0 + 511, y0 + 511)] {
                    let p = img.get_pixel(cx, cy);
                    assert_eq!(p[3], 0, "corner ({cx},{cy}) should be transparent");
                    let g_excess = i16::from(p[1]) - i16::from(p[0].max(p[2]));
                    assert!(g_excess < 40, "corner ({cx},{cy}) has green bleed: {p:?}");
                }
            }
        }
    }

    #[test]
    fn bundled_bifang_sprite_is_valid_clean_3x2_teal_rgba() {
        let bytes = include_bytes!("sprites/bifang_chibi.png");
        let img = image::load_from_memory_with_format(bytes, image::ImageFormat::Png)
            .expect("decode bifang_chibi.png")
            .into_rgba8();
        assert_eq!(img.dimensions(), (1536, 1024));
        for row in 0u32..2 {
            for col in 0u32..3 {
                let x0 = col * 512;
                let y0 = row * 512;
                let mut teal = 0usize;
                for y in y0..y0 + 512 {
                    for x in x0..x0 + 512 {
                        let p = img.get_pixel(x, y);
                        if p[3] > 200 && p[1] > p[0].saturating_add(18) && p[2] > p[0] {
                            teal += 1;
                        }
                    }
                }
                assert!(teal > 10_000, "bifang cell ({col},{row}) had only {teal} teal pixels");
                for (cx, cy) in [(x0, y0), (x0 + 511, y0), (x0, y0 + 511), (x0 + 511, y0 + 511)] {
                    let p = img.get_pixel(cx, cy);
                    assert_eq!(p[3], 0, "corner ({cx},{cy}) should be transparent");
                    let m_excess = i16::from(p[0].min(p[2])) - i16::from(p[1]);
                    assert!(m_excess < 40, "corner ({cx},{cy}) has magenta bleed: {p:?}");
                }
            }
        }
        let floor_y = 0.032;
        for frame in [
            SpriteFrame::Idle,
            SpriteFrame::Blink,
            SpriteFrame::Walk,
            SpriteFrame::Work,
            SpriteFrame::Wave,
            SpriteFrame::Celebrate,
        ] {
            let mut out = Vec::new();
            append_bifang_sprite(
                &mut out,
                frame,
                vec3(0.0, floor_y, 0.0),
                vec3(1.0, 0.0, 0.0),
                vec3(0.0, 0.0, 1.0),
                0.0,
                false,
                [1.0; 4],
                &idle_pose(),
            );
            assert_eq!(out.len(), 144 * NPC_STRIDE);
            assert!(out.iter().all(|v| v.is_finite()));
            let mut min_y = f32::MAX;
            let mut max_z = f32::MIN;
            let mut min_z = f32::MAX;
            for v in out.chunks_exact(NPC_STRIDE) {
                min_y = min_y.min(v[1]);
                min_z = min_z.min(v[2]);
                max_z = max_z.max(v[2]);
            }
            assert!((min_y - floor_y).abs() < 0.015);
            assert!(max_z - min_z > 0.08);
        }
    }

    #[test]
    fn ambient_motes_emit_finite_overlay_vertices_for_day_and_night() {
        let right = vec3(1.0, 0.0, 0.0);
        let facing = vec3(0.0, 0.0, 1.0);
        for night in [false, true] {
            let mut out = Vec::new();
            append_ambient_motes(&mut out, right, facing, 1.25, night);
            assert_eq!(out.len() % NPC_STRIDE, 0);
            assert_eq!(out.len() / NPC_STRIDE, 16 * 12);
            assert!(out.iter().all(|v| v.is_finite()));
        }
    }
}
