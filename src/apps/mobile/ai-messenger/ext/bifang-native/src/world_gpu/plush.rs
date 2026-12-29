//! Round ombre plush puffball Bifang, 4 signature companion skins, fur instancing,
//! expression/gesture state machine, and multi-agent actor pool.

use bytemuck::{Pod, Zeroable};
use glam::{Mat3, Mat4, Vec3};
use std::collections::HashMap;
use std::f32::consts::{PI, TAU};

use super::atmosphere::{TimeOfDay, css_hex_to_linear, hex_to_linear};
use super::glb::CharacterLibrary;
use super::nav::{
    AWAITING_SLOTS, CELEBRATING_SLOTS, FAILED_SLOTS, MEETING_SLOTS, REST_SLOTS, SceneSpace,
    WORK_SLOTS, meeting_seat_lift, resolve_movement, resolve_movement_in, sample_walk_y,
    sample_walk_y_in, steer_toward, steer_toward_in,
};

pub const FUR_MAX_INSTANCES: usize = 16_000;
pub const BIFANG_NORMAL_STRANDS: u32 = 7_500;
pub const BIFANG_CLOSE_STRANDS: u32 = 12_000;
pub const COMPANION_STRANDS: u32 = 5_600;

pub const PET_DURATION: f32 = 1.18;
pub const CELEBRATE_DURATION: f32 = 2.1;
pub const FEED_DURATION: f32 = 1.35;
pub const PLAY_DURATION: f32 = 1.45;
pub const WAVE_DURATION: f32 = 1.2;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PetActionKind {
    Pet,
    Feed,
    Play,
    Wave,
}

impl PetActionKind {
    pub fn from_str(s: &str) -> Self {
        match s {
            "feed" => Self::Feed,
            "play" => Self::Play,
            "wave" => Self::Wave,
            _ => Self::Pet,
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct PetParticle {
    pub pos: Vec3,
    pub vel: Vec3,
    pub age: f32,
    pub max_age: f32,
    pub color: Vec3,
    pub size: f32,
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct ActorVertex {
    pub pos: [f32; 3],
    pub normal: [f32; 3],
    /// rgb = linear albedo, a = emissive factor
    pub color: [f32; 4],
    /// x = roughness, y = metallic, z = clearcoat, w = flags (>0.5 backside unlit rim shell)
    pub mat: [f32; 4],
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct FurRibbonVertex {
    pub pos: [f32; 3],
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct FurInstance {
    pub root: [f32; 3],
    pub _pad0: f32,
    pub outward: [f32; 3],
    pub _pad1: f32,
    pub comb: [f32; 4],
}

/// Dynamic billboard / soft sprite vertex (blush, dust, ripples, glow, shadows, fireflies, motes).
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct FxVertex {
    pub pos: [f32; 3],
    pub uv: [f32; 2],
    /// rgb = linear premultiplied or additive tint, a = opacity
    pub color: [f32; 4],
    /// 0 glow, 1 ripple, 2 blush, 3 contact shadow, 4 smoke, 5 delivery glint
    pub kind: f32,
}

#[derive(Default)]
pub struct MeshBuilder {
    pub verts: Vec<ActorVertex>,
    pub indices: Vec<u32>,
}

impl MeshBuilder {
    pub fn clear(&mut self) {
        self.verts.clear();
        self.indices.clear();
    }

    pub fn set_range_style(&mut self, start_vert: usize, metallic: f32, flags: f32) {
        for v in &mut self.verts[start_vert..] {
            v.mat[1] = metallic;
            v.mat[3] = flags;
        }
    }

    pub fn add_backside_sphere(&mut self, xf: Mat4, radius: f32, lat: usize, lon: usize, color: Vec3) {
        let start = self.verts.len();
        self.add_sphere(xf, Vec3::splat(radius), lat, lon, color, 0.0, 1.0, 0.0);
        self.set_range_style(start, 0.0, 1.0);
    }

    pub fn add_grass_tuft(&mut self, pos: Vec3, scale: f32, yaw: f32, base_col: Vec3) {
        let tip_col = base_col * 1.18;
        let root_col = base_col * 0.84;
        let (sy, cy) = (yaw.sin(), yaw.cos());
        for (ox, oz, tilt, h, w) in [
            (-0.025, 0.0, 0.08, 0.23, 0.036),
            (0.022, 0.012, -0.09, 0.19, 0.032),
        ] {
            let rx = ox * cy - oz * sy;
            let rz = ox * sy + oz * cy;
            let bx = pos.x + rx;
            let bz = pos.z + rz;
            let tx = bx + tilt * scale * cy;
            let tz = bz + tilt * scale * sy;
            let by = pos.y;
            let ty = pos.y + h * scale;
            let wx = -sy * w * scale;
            let wz = cy * w * scale;
            let n = Vec3::new(cy * 0.22, 1.0, sy * 0.22).normalize_or(Vec3::Y).to_array();
            let base = self.verts.len() as u32;
            self.verts.push(ActorVertex {
                pos: [bx - wx, by, bz - wz],
                normal: n,
                color: [root_col.x, root_col.y, root_col.z, 0.0],
                mat: [0.88, 0.0, 0.0, 0.0],
            });
            self.verts.push(ActorVertex {
                pos: [bx + wx, by, bz + wz],
                normal: n,
                color: [root_col.x, root_col.y, root_col.z, 0.0],
                mat: [0.88, 0.0, 0.0, 0.0],
            });
            self.verts.push(ActorVertex {
                pos: [tx, ty, tz],
                normal: n,
                color: [tip_col.x, tip_col.y, tip_col.z, 0.0],
                mat: [0.88, 0.0, 0.0, 0.0],
            });
            self.indices.extend_from_slice(&[base, base + 1, base + 2]);
        }
    }

    pub fn add_sphere(
        &mut self,
        xf: Mat4,
        radii: Vec3,
        lat: usize,
        lon: usize,
        color: Vec3,
        emissive: f32,
        rough: f32,
        clearcoat: f32,
    ) {
        let base = self.verts.len() as u32;
        let nm = Mat3::from_mat4(xf).inverse().transpose();
        for i in 0..=lat {
            let v = i as f32 / lat as f32;
            let phi = v * PI;
            let sin_p = phi.sin();
            let cos_p = phi.cos();
            for j in 0..=lon {
                let u = j as f32 / lon as f32;
                let th = u * TAU;
                let unit = Vec3::new(sin_p * th.cos(), cos_p, sin_p * th.sin());
                let lp = unit * radii;
                let ln = Vec3::new(
                    unit.x / radii.x.max(1e-4),
                    unit.y / radii.y.max(1e-4),
                    unit.z / radii.z.max(1e-4),
                )
                .normalize_or(Vec3::Y);
                let wp = xf.transform_point3(lp);
                let wn = (nm * ln).normalize_or(Vec3::Y);
                self.verts.push(ActorVertex {
                    pos: wp.to_array(),
                    normal: wn.to_array(),
                    color: [color.x, color.y, color.z, emissive],
                    mat: [rough, 0.0, clearcoat, 0.0],
                });
            }
        }
        let stride = (lon + 1) as u32;
        for i in 0..lat as u32 {
            for j in 0..lon as u32 {
                let a = base + i * stride + j;
                let b = a + stride;
                // Winding matches outward normals (CCW viewed from outside)
                self.indices.extend_from_slice(&[a, a + 1, b, a + 1, b + 1, b]);
            }
        }
    }

    pub fn add_cylinder(
        &mut self,
        xf: Mat4,
        r_top: f32,
        r_bot: f32,
        height: f32,
        segs: usize,
        color: Vec3,
        emissive: f32,
        rough: f32,
        clearcoat: f32,
    ) {
        let base = self.verts.len() as u32;
        let nm = Mat3::from_mat4(xf).inverse().transpose();
        let half = height * 0.5;
        let slope = (r_bot - r_top) / height.max(1e-4);

        for i in 0..=segs {
            let th = (i as f32 / segs as f32) * TAU;
            let (ct, st) = (th.cos(), th.sin());
            let ln = Vec3::new(ct, slope, st).normalize_or(Vec3::Y);
            let wn = (nm * ln).normalize_or(Vec3::Y);
            let top = xf.transform_point3(Vec3::new(ct * r_top, half, st * r_top));
            let bot = xf.transform_point3(Vec3::new(ct * r_bot, -half, st * r_bot));
            self.verts.push(ActorVertex {
                pos: top.to_array(),
                normal: wn.to_array(),
                color: [color.x, color.y, color.z, emissive],
                mat: [rough, 0.0, clearcoat, 0.0],
            });
            self.verts.push(ActorVertex {
                pos: bot.to_array(),
                normal: wn.to_array(),
                color: [color.x, color.y, color.z, emissive],
                mat: [rough, 0.0, clearcoat, 0.0],
            });
        }
        for i in 0..segs as u32 {
            let a = base + i * 2;
            self.indices.extend_from_slice(&[a, a + 2, a + 1, a + 2, a + 3, a + 1]);
        }
        // Caps
        let tc = self.verts.len() as u32;
        let tn = (nm * Vec3::Y).normalize_or(Vec3::Y);
        self.verts.push(ActorVertex {
            pos: xf.transform_point3(Vec3::new(0.0, half, 0.0)).to_array(),
            normal: tn.to_array(),
            color: [color.x, color.y, color.z, emissive],
            mat: [rough, 0.0, clearcoat, 0.0],
        });
        for i in 0..=segs {
            let th = (i as f32 / segs as f32) * TAU;
            self.verts.push(ActorVertex {
                pos: xf
                    .transform_point3(Vec3::new(th.cos() * r_top, half, th.sin() * r_top))
                    .to_array(),
                normal: tn.to_array(),
                color: [color.x, color.y, color.z, emissive],
                mat: [rough, 0.0, clearcoat, 0.0],
            });
        }
        for i in 0..segs as u32 {
            self.indices.extend_from_slice(&[tc, tc + 2 + i, tc + 1 + i]);
        }
    }

    pub fn add_box(
        &mut self,
        xf: Mat4,
        half_ext: Vec3,
        color: Vec3,
        emissive: f32,
        rough: f32,
        clearcoat: f32,
    ) {
        let nm = Mat3::from_mat4(xf).inverse().transpose();
        let faces: [(Vec3, Vec3, Vec3); 6] = [
            (Vec3::X, Vec3::Y, Vec3::Z),
            (-Vec3::X, Vec3::Y, -Vec3::Z),
            (Vec3::Y, -Vec3::Z, Vec3::X),
            (-Vec3::Y, Vec3::Z, Vec3::X),
            (Vec3::Z, Vec3::Y, -Vec3::X),
            (-Vec3::Z, Vec3::Y, Vec3::X),
        ];
        for (n, u, v) in faces {
            let base = self.verts.len() as u32;
            let wn = (nm * n).normalize_or(Vec3::Y);
            for (su, sv) in [(-1.0f32, -1.0f32), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] {
                let lp = (n + u * su + v * sv) * half_ext;
                let wp = xf.transform_point3(lp);
                self.verts.push(ActorVertex {
                    pos: wp.to_array(),
                    normal: wn.to_array(),
                    color: [color.x, color.y, color.z, emissive],
                    mat: [rough, 0.0, clearcoat, 0.0],
                });
            }
            self.indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
        }
    }

    pub fn add_torus(
        &mut self,
        xf: Mat4,
        major_r: f32,
        minor_r: f32,
        major_segs: usize,
        minor_segs: usize,
        arc: f32,
        color: Vec3,
        emissive: f32,
        rough: f32,
        clearcoat: f32,
    ) {
        let base = self.verts.len() as u32;
        let nm = Mat3::from_mat4(xf).inverse().transpose();
        for i in 0..=major_segs {
            let u = (i as f32 / major_segs as f32) * arc;
            let (cu, su) = (u.cos(), u.sin());
            let center = Vec3::new(cu * major_r, 0.0, su * major_r);
            for j in 0..=minor_segs {
                let v = (j as f32 / minor_segs as f32) * TAU;
                let (cv, sv) = (v.cos(), v.sin());
                let ln = Vec3::new(cu * cv, sv, su * cv);
                let lp = center + ln * minor_r;
                self.verts.push(ActorVertex {
                    pos: xf.transform_point3(lp).to_array(),
                    normal: (nm * ln).normalize_or(Vec3::Y).to_array(),
                    color: [color.x, color.y, color.z, emissive],
                    mat: [rough, 0.0, clearcoat, 0.0],
                });
            }
        }
        let stride = (minor_segs + 1) as u32;
        for i in 0..major_segs as u32 {
            for j in 0..minor_segs as u32 {
                let a = base + i * stride + j;
                let b = a + stride;
                self.indices.extend_from_slice(&[a, b, a + 1, a + 1, b, b + 1]);
            }
        }
    }

    pub fn add_tube(
        &mut self,
        xf: Mat4,
        pts: &[Vec3],
        radii: &[f32],
        colors: &[Vec3],
        radial: usize,
        rough: f32,
        clearcoat: f32,
    ) {
        if pts.len() < 2 {
            return;
        }
        let base = self.verts.len() as u32;
        let nm = Mat3::from_mat4(xf).inverse().transpose();
        for (i, p) in pts.iter().enumerate() {
            let tangent = if i == 0 {
                (pts[1] - pts[0]).normalize_or(Vec3::Y)
            } else if i + 1 == pts.len() {
                (pts[i] - pts[i - 1]).normalize_or(Vec3::Y)
            } else {
                (pts[i + 1] - pts[i - 1]).normalize_or(Vec3::Y)
            };
            let ref_up = if tangent.y.abs() > 0.9 { Vec3::X } else { Vec3::Y };
            let right = tangent.cross(ref_up).normalize_or(Vec3::X);
            let up = right.cross(tangent).normalize_or(Vec3::Z);
            let r = radii[i];
            let col = colors[i];
            for j in 0..=radial {
                let th = (j as f32 / radial as f32) * TAU;
                let ln = (right * th.cos() + up * th.sin()).normalize_or(Vec3::Y);
                let lp = *p + ln * r;
                self.verts.push(ActorVertex {
                    pos: xf.transform_point3(lp).to_array(),
                    normal: (nm * ln).normalize_or(Vec3::Y).to_array(),
                    color: [col.x, col.y, col.z, 0.0],
                    mat: [rough, 0.0, clearcoat, 0.0],
                });
            }
        }
        let stride = (radial + 1) as u32;
        for i in 0..(pts.len() - 1) as u32 {
            for j in 0..radial as u32 {
                let a = base + i * stride + j;
                let b = a + stride;
                self.indices.extend_from_slice(&[a, a + 1, b, a + 1, b + 1, b]);
            }
        }
    }
}

pub fn push_fx_quad(
    out: &mut Vec<FxVertex>,
    idxs: &mut Vec<u32>,
    center: Vec3,
    right: Vec3,
    up: Vec3,
    half_w: f32,
    half_h: f32,
    color: [f32; 4],
    kind: f32,
) {
    let base = out.len() as u32;
    let corners = [
        (-1.0f32, -1.0f32, 0.0f32, 0.0f32),
        (1.0, -1.0, 1.0, 0.0),
        (1.0, 1.0, 1.0, 1.0),
        (-1.0, 1.0, 0.0, 1.0),
    ];
    for (sx, sy, u, v) in corners {
        let p = center + right * (sx * half_w) + up * (sy * half_h);
        out.push(FxVertex {
            pos: p.to_array(),
            uv: [u, v],
            color,
            kind,
        });
    }
    idxs.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
}

/// Exact plump round puffball superellipsoid (`p = 2.14`) matching `world-scene/plush.ts`.
pub fn puffball_surface(x: f32, y: f32, z: f32) -> Vec3 {
    let p = 2.14_f32;
    let r = (x.abs().powf(p) + y.abs().powf(p) + z.abs().powf(p)).powf(-1.0 / p);
    Vec3::new(0.268 * r * x, 0.252 * r * y, 0.262 * r * z)
}

pub fn build_puffball_core() -> (Vec<ActorVertex>, Vec<u32>) {
    let lat = 20usize;
    let lon = 28usize;
    let mut verts = Vec::with_capacity((lat + 1) * (lon + 1));
    let mut indices = Vec::with_capacity(lat * lon * 6);
    let signed_pow = |v: f32| v.signum() * v.abs().powf(1.14);

    for i in 0..=lat {
        let phi = (i as f32 / lat as f32) * PI;
        let (sp, cp) = (phi.sin(), phi.cos());
        for j in 0..=lon {
            let th = (j as f32 / lon as f32) * TAU;
            let (ct, st) = (th.cos(), th.sin());
            let (ux, uy, uz) = (sp * ct, cp, sp * st);
            let p = puffball_surface(ux, uy, uz);
            let n = Vec3::new(
                signed_pow(ux) / 0.268,
                signed_pow(uy) / 0.252,
                signed_pow(uz) / 0.262,
            )
            .normalize_or(Vec3::Y);
            verts.push(ActorVertex {
                pos: p.to_array(),
                normal: n.to_array(),
                color: [1.0, 1.0, 1.0, 0.0],
                mat: [0.24, 0.56, 0.0, 0.0],
            });
        }
    }
    let stride = (lon + 1) as u32;
    for i in 0..lat as u32 {
        for j in 0..lon as u32 {
            let a = i * stride + j;
            let b = a + stride;
            indices.extend_from_slice(&[a, a + 1, b, a + 1, b + 1, b]);
        }
    }
    (verts, indices)
}

pub fn build_fur_ribbon() -> (Vec<FurRibbonVertex>, Vec<u16>) {
    let verts = vec![
        FurRibbonVertex { pos: [-1.0, 0.0, 0.0] },
        FurRibbonVertex { pos: [1.0, 0.0, 0.0] },
        FurRibbonVertex { pos: [-1.0, 0.48, 0.0] },
        FurRibbonVertex { pos: [1.0, 0.48, 0.0] },
        FurRibbonVertex { pos: [-1.0, 0.80, 0.0] },
        FurRibbonVertex { pos: [1.0, 0.80, 0.0] },
        FurRibbonVertex { pos: [0.0, 1.0, 0.0] },
    ];
    let indices = vec![0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6];
    (verts, indices)
}

pub fn build_fur_instances(count: usize) -> Vec<FurInstance> {
    let mut out = Vec::with_capacity(count);
    let mut seed = 7821_u32;
    let mut rnd = || {
        seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        ((seed >> 8) as f32) / (u32::MAX >> 8) as f32
    };
    let signed_pow = |v: f32| v.signum() * v.abs().powf(1.14);
    for i in 0..count {
        let y = 2.0 * ((i as f32 * 0.754_877_666_25 + 0.5) % 1.0) - 1.0;
        let phi = TAU * ((i as f32 * 0.569_840_291 + 0.5) % 1.0);
        let radius = (1.0 - y * y).max(0.0).sqrt();
        let x = radius * phi.cos();
        let z = radius * phi.sin();
        let root = puffball_surface(x, y, z);
        let n = Vec3::new(
            signed_pow(x) / 0.268,
            signed_pow(y) / 0.252,
            signed_pow(z) / 0.262,
        )
        .normalize_or(Vec3::Y);
        let swirl = (15.0 * y + 7.0 * z + (23.0 * x).sin()).sin();
        let tuft = (19.0 * x - 8.0 * z + 3.0 * swirl).cos();
        out.push(FurInstance {
            root: root.to_array(),
            _pad0: 0.0,
            outward: n.to_array(),
            _pad1: 0.0,
            comb: [
                0.33 * swirl + 0.52 * x + 0.48 * (rnd() - 0.5),
                -0.63 + 0.35 * tuft + 0.45 * (rnd() - 0.5),
                0.32 * tuft - 0.20 + 0.50 * (rnd() - 0.5),
                rnd(),
            ],
        });
    }
    out
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BifangMood {
    Idle,
    Running,
    Awaiting,
    Done,
    Sleeping,
}

impl BifangMood {
    pub fn from_str(s: &str) -> Self {
        match s {
            "running" => Self::Running,
            "awaiting" => Self::Awaiting,
            "done" => Self::Done,
            "sleeping" => Self::Sleeping,
            _ => Self::Idle,
        }
    }

    pub fn orb_colors(self) -> (Vec3, f32) {
        match self {
            Self::Idle => (hex_to_linear(0xF4F6F5), 0.22),
            Self::Running => (hex_to_linear(0x4F8BFF), 0.62),
            Self::Awaiting => (hex_to_linear(0xF9B84A), 0.68),
            Self::Done => (hex_to_linear(0x22C58B), 0.58),
            Self::Sleeping => (hex_to_linear(0xB8B7B2), 0.10),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CompanionSeries {
    Plush,
    Chibi,
}

impl CompanionSeries {
    pub fn from_str(s: &str) -> Self {
        match s.to_ascii_lowercase().as_str() {
            "chibi" => Self::Chibi,
            _ => Self::Plush,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CharacterSkin {
    BifangMain,
    DeepSeek,
    Gpt,
    Claude,
    Gemini,
    Generic,
}

impl CharacterSkin {
    pub fn from_str(s: &str) -> Self {
        match s.to_ascii_lowercase().as_str() {
            "deepseek" | "whale" => Self::DeepSeek,
            "gpt" | "openai" | "codex" | "dragon" => Self::Gpt,
            "claude" | "scholar" => Self::Claude,
            "gemini" | "starcat" => Self::Gemini,
            "bifang" => Self::BifangMain,
            _ => Self::Generic,
        }
    }

    pub fn from_avatar_str(s: &str) -> Self {
        match s.to_ascii_lowercase().as_str() {
            "whale" | "deepseek" => Self::DeepSeek,
            "dragon" | "gpt" => Self::Gpt,
            "scholar" | "claude" => Self::Claude,
            "starcat" | "gemini" => Self::Gemini,
            _ => Self::BifangMain,
        }
    }

    pub fn ombre_colors(self) -> (Vec3, Vec3) {
        match self {
            Self::DeepSeek => (hex_to_linear(0x2051C6), hex_to_linear(0x28C8F0)),
            Self::Gpt => (hex_to_linear(0xF5F4FB), hex_to_linear(0xC7BCE8)),
            Self::Claude => (hex_to_linear(0xDC6422), hex_to_linear(0xF5B85E)),
            Self::Gemini => (hex_to_linear(0x7D88F6), hex_to_linear(0xEF94D2)),
            Self::Generic | Self::BifangMain => (hex_to_linear(0x54B69D), hex_to_linear(0xA3E4CC)),
        }
    }
}

pub fn bifang_color_hex(key: &str) -> Vec3 {
    match key {
        "ink" | "terminal" => hex_to_linear(0x27292E),
        "amber" | "orange" => hex_to_linear(0xC87E38),
        "teal" | "lake" => hex_to_linear(0x2C8598),
        "violet" | "lavender" => hex_to_linear(0x9C89EC),
        "coral" | "tomato" => hex_to_linear(0xE05E44),
        _ => css_hex_to_linear("#6EBFA9").unwrap_or(hex_to_linear(0x6EBFA9)),
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Gesture {
    pub joy: f32,
    pub squash: f32,
    pub lift: f32,
    pub stretch: f32,
    pub tilt: f32,
    pub flick: f32,
}

fn ramp(t: f32, start: f32, end: f32) -> f32 {
    let a = ((t - start) / (end - start)).clamp(0.0, 1.0);
    a * a * (3.0 - 2.0 * a)
}

fn pulse(t: f32, start: f32, peak: f32, end: f32) -> f32 {
    ramp(t, start, peak) - ramp(t, peak, end)
}

fn arc(t: f32, from: f32, to: f32) -> f32 {
    let u = (t - from) / (to - from);
    (4.0 * u * (1.0 - u)).max(0.0)
}

pub fn sample_gesture(pet_timer: f32, celebrate_timer: f32) -> Gesture {
    let pet = PET_DURATION - pet_timer;
    let cheer = CELEBRATE_DURATION - celebrate_timer;
    let jump = arc(pet, 0.15, 0.66) + 0.21 * arc(pet, 0.74, 0.97);
    let dance =
        arc(cheer, 0.12, 0.65) + 0.72 * arc(cheer, 0.76, 1.22) + 0.46 * arc(cheer, 1.33, 1.72);
    let squash = pulse(pet, 0.0, 0.12, 0.22)
        + 0.85 * pulse(pet, 0.59, 0.7, 0.82)
        + 0.27 * pulse(pet, 0.93, 1.0, PET_DURATION)
        + 0.75
            * (pulse(cheer, 0.0, 0.1, 0.2)
                + pulse(cheer, 0.6, 0.71, 0.83)
                + pulse(cheer, 1.17, 1.27, 1.38)
                + pulse(cheer, 1.68, 1.79, 2.0));
    let joy = (ramp(pet, 0.1, 0.24) - ramp(pet, 0.87, PET_DURATION))
        .max(ramp(cheer, 0.1, 0.24) - ramp(cheer, 1.72, CELEBRATE_DURATION));
    Gesture {
        joy,
        squash,
        lift: jump * 0.41 + dance * 0.47 - squash * 0.083,
        stretch: 0.11 * pulse(pet, 0.15, 0.24, 0.44) + 0.075 * dance - squash * 0.15,
        tilt: -0.18 * jump + 0.21 * dance * (cheer * 7.5).sin(),
        flick: 0.29 * pulse(pet, 0.06, 0.16, 0.32) - 0.18 * pulse(pet, 0.52, 0.68, 0.84),
    }
}

// The local companion reads the task clock, not the scene clock. The first
// beat happens once on entry. Ambient beats are deliberately less insistent.
#[derive(Clone, Copy, Debug, Default)]
struct MoodPose {
    gesture: Gesture,
    yaw: f32,
    pitch: f32,
    look: f32,
    glance: f32,
    chirp: f32,
    blink: f32,
    attention: f32,
}

// Capture the context on contact. A task finishing mid-throw must not
// change the ball's trajectory or skip the new task's entrance animation.
#[derive(Clone, Copy, Debug)]
struct Reaction {
    kind: PetActionKind,
    mood: BifangMood,
    time: TimeOfDay,
    elapsed: f32,
}

impl Reaction {
    fn duration(self) -> f32 {
        match self.kind {
            PetActionKind::Pet => PET_DURATION,
            PetActionKind::Feed => FEED_DURATION,
            PetActionKind::Wave => WAVE_DURATION,
            PetActionKind::Play => PLAY_DURATION,
        }
    }

    fn energy(self) -> f32 {
        let light = match self.time {
            TimeOfDay::Morning => 1.15,
            TimeOfDay::Afternoon => 1.0,
            TimeOfDay::Evening => 0.84,
            TimeOfDay::Night => 0.42,
        };
        light * match self.mood {
            BifangMood::Idle => 1.0,
            BifangMood::Running => 0.54,
            BifangMood::Awaiting => 0.65,
            BifangMood::Done => 1.23,
            BifangMood::Sleeping => 0.28,
        }
    }

    fn pose(self, toward: f32) -> MoodPose {
        let t = self.elapsed;
        let energy = self.energy();
        let quiet = self.time == TimeOfDay::Night || self.mood == BifangMood::Sleeping;
        let mut pose = MoodPose::default();
        let g = &mut pose.gesture;
        let hold = ramp(t, 0.04, 0.28) - ramp(t, 0.81, self.duration());
        match self.kind {
            PetActionKind::Pet => {
                // Match the two strokes of the player's hand, then lean into
                // the palm at night or spring back up in the morning.
                let pat = pulse(t, 0.21, 0.39, 0.56) + pulse(t, 0.56, 0.72, 0.86);
                g.joy = hold;
                g.squash = 0.64 * pat;
                g.lift = 0.102 * arc(t, 0.79, 1.15) - 0.023 * pat;
                g.stretch = -0.06 * pat;
                g.tilt = toward * (0.18 * pat - 0.22 * pulse(t, 0.43, 0.62, 0.96));
                g.flick = 0.26 * pat;
                pose.pitch = 0.14 * pat;
                pose.yaw = -toward * 0.34 * hold;
                pose.chirp = 0.7 * pulse(t, 0.78, 0.92, 1.13);
            }
            PetActionKind::Feed => {
                let bite = pulse(t, 0.65, 0.79, 0.89) + 0.64 * pulse(t, 0.89, 0.99, 1.10);
                g.joy = pulse(t, 0.65, 0.82, 1.29);
                g.lift = 0.125 * arc(t, 0.30, 0.78) + 0.044 * arc(t, 0.88, 1.13);
                g.squash = 0.76 * bite;
                g.tilt = toward * (0.18 * bite - 0.14 * pulse(t, 0.27, 0.52, 0.70));
                g.flick = 0.30 * bite;
                pose.glance = toward * pulse(t, 0.0, 0.35, 0.67);
                pose.pitch = 0.16 * pulse(t, 0.25, 0.5, 0.72) - 0.26 * bite;
                pose.chirp = pulse(t, 0.33, 0.59, 0.76) + 0.56 * pulse(t, 0.78, 0.86, 0.95);
            }
            PetActionKind::Wave => {
                let sway = (t * if quiet { 7.0 } else { 14.0 }).sin() * hold;
                g.joy = pulse(t, 0.16, 0.42, 0.88);
                g.lift = 0.22 * arc(t, 0.15, 0.63) + 0.07 * arc(t, 0.70, 0.97);
                g.squash = 0.78 * pulse(t, 0.0, 0.12, 0.21) + 0.65 * pulse(t, 0.55, 0.65, 0.8);
                g.tilt = 0.33 * sway;
                g.flick = -0.33 * sway;
                pose.look = 0.56 * pulse(t, 0.29, 0.8, 1.18);
                pose.chirp = pulse(t, 0.12, 0.34, 0.55) + 0.7 * pulse(t, 0.58, 0.72, 0.96);
            }
            PetActionKind::Play => {
                // Track the ball on the free side, then follow its bounce.
                let follow = pulse(t, 0.02, 0.42, 0.81) + 0.65 * pulse(t, 0.81, 1.04, 1.36);
                g.joy = pulse(t, 0.58, 0.79, 1.34);
                g.lift = 0.24 * arc(t, 0.19, 0.78) + 0.10 * arc(t, 0.87, 1.30);
                g.squash = 0.74 * (pulse(t, 0.0, 0.14, 0.25) + pulse(t, 0.68, 0.8, 0.95));
                g.tilt = toward * 0.34 * follow;
                g.flick = -0.34 * follow;
                pose.chirp = pulse(t, 0.11, 0.46, 0.75);
                pose.yaw = -toward * (0.75 * hold + 0.32 * follow);
                pose.pitch = -0.37 * hold + 0.4 * follow * energy;
                pose.glance = -toward * follow;
            }
        }
        g.lift *= energy;
        g.tilt *= energy;
        g.flick *= energy;
        g.squash *= 0.35 + 0.58 * energy;
        g.stretch += 0.29 * g.lift - 0.08 * g.squash;
        if quiet {
            g.tilt -= toward * 0.29 * hold;
            g.joy *= 0.46;
            // Keep watching the throw or biscuit until it lands.
            pose.blink = match self.kind {
                PetActionKind::Play | PetActionKind::Feed => pulse(t, 0.60, 0.83, 1.17),
                _ => 0.96 * hold,
            };
            pose.pitch -= 0.22 * hold;
            pose.chirp *= 0.45;
        }
        match self.mood {
            BifangMood::Running => {
                let nod = pulse(t, 0.20, 0.42, 0.68);
                pose.pitch -= 0.32 * nod;
                pose.blink = match self.kind {
                    PetActionKind::Feed | PetActionKind::Play => pulse(t, 0.65, 0.79, 0.96),
                    _ => 0.96 * nod,
                };
                g.joy *= 0.42;
                g.tilt += toward * 0.16 * nod;
            }
            BifangMood::Awaiting => {
                // Keep eye contact and the questioning tilt after the touch.
                let ask = pulse(t, 0.24, 0.67, self.duration());
                g.joy *= 0.22;
                pose.attention = ask;
                pose.glance = toward * ask;
                pose.blink *= 1.0 - ask;
                g.tilt -= toward * 0.42 * ask;
            }
            BifangMood::Done => {
                let encore = pulse(t, 0.73, 0.96, self.duration());
                g.joy = g.joy.max(encore);
                g.lift += 0.105 * energy * encore;
                g.tilt += toward * 0.28 * energy * encore;
                pose.chirp = pose.chirp.max(encore);
            }
            _ => {}
        }
        pose
    }
}

fn mood_pose(mood: BifangMood, t: f32, toward: f32) -> MoodPose {
    let mut pose = MoodPose::default();
    let g = &mut pose.gesture;
    match mood {
        BifangMood::Idle => {
            // Glance off to one side, then check in with the player.
            let u = t % 7.6;
            let peek = pulse(u, 1.46, 2.05, 2.92);
            pose.look = pulse(u, 3.07, 3.92, 5.02);
            pose.yaw = -toward * 0.60 * peek;
            pose.glance = -toward * pulse(u, 1.34, 1.73, 2.47);
            pose.pitch = 0.22 * peek;
            g.tilt = toward * (0.22 * peek - 0.15 * pose.look);
            g.flick = 0.24 * pulse(u, 2.10, 2.25, 2.68);
            g.joy = 0.77 * pulse(u, 3.86, 4.21, 4.75);
            g.stretch = 0.036 * (t * 2.5).sin();
        }
        BifangMood::Running => {
            // Read a line, catch up with a small nod, then scan back.
            let u = t % 2.35;
            let scan = ramp(u, 0.10, 1.47) - ramp(u, 1.59, 1.93);
            let nod = pulse(u, 1.48, 1.70, 1.98) + 0.42 * pulse(u, 1.98, 2.08, 2.26);
            pose.yaw = toward * (0.18 + 0.40 * scan);
            pose.glance = toward * (1.7 * scan - 0.8);
            pose.pitch = -0.14 - 0.12 * nod + 0.042 * (TAU * u / 2.35).sin();
            g.tilt = toward * (0.10 - 0.19 * scan);
            g.squash = 0.44 * nod;
            g.lift = -0.027 * nod;
            g.flick = 0.25 * nod;
            pose.blink = 0.9 * pulse(u, 1.64, 1.72, 1.83);
        }
        BifangMood::Awaiting => {
            let hop = arc(t, 0.15, 0.59) + 0.42 * arc(t, 0.72, 1.01);
            let land = pulse(t, 0.0, 0.11, 0.20) + pulse(t, 0.53, 0.65, 0.77)
                + 0.52 * pulse(t, 0.96, 1.06, 1.22);
            let ask = pulse(t % 5.4, 0.96, 1.53, 3.25);
            pose.attention = ramp(t, 0.0, 0.18) * (0.75 + 0.25 * ask);
            pose.pitch = 0.22 + 0.13 * hop;
            pose.look = 0.38 * ask;
            pose.chirp = 0.68 * hop.max(ask * 0.58);
            g.lift = 0.20 * hop - 0.045 * land;
            g.stretch = 0.085 * hop - 0.085 * land;
            g.squash = 0.64 * land;
            g.tilt = -toward * (0.25 * ask + 0.10 * hop);
            g.flick = 0.29 * (land - hop);
        }
        BifangMood::Done => {
            // Celebrate in view, then travel on the smaller second bounce.
            let leap = arc(t, 0.16, 0.73);
            let skip = arc(t, 0.86, 1.29);
            let land = pulse(t, 0.0, 0.12, 0.23) + pulse(t, 0.65, 0.79, 0.93)
                + 0.56 * pulse(t, 1.22, 1.35, 1.50);
            g.joy = (ramp(t, 0.06, 0.22) - ramp(t, 1.35, 1.78))
                .max(pulse(t % 6.2, 2.04, 2.36, 2.99));
            g.lift = 0.34 * leap + 0.16 * skip - 0.063 * land;
            g.squash = 0.82 * land;
            g.stretch = 0.13 * leap + 0.079 * skip - 0.12 * land;
            g.tilt = toward * (0.31 * leap - 0.25 * skip);
            g.flick = 0.33 * (land - leap);
            pose.pitch = 0.13 + 0.13 * leap;
            pose.chirp = leap.max(0.78 * skip);
            pose.look = 0.78 * pulse(t % 6.2, 1.47, 2.24, 3.44);
        }
        BifangMood::Sleeping => {}
    }
    pose
}

pub struct Expression {
    pub openness: f32,
    pub happy: f32,
    pub width: f32,
    pub raised: f32,
    glance: f32,
    chirp: f32,
}

pub fn sample_expression(
    mood: BifangMood,
    happy: f32,
    blink: f32,
    time: f32,
    drowsiness: f32,
) -> Expression {
    let rest = drowsiness * (1.0 - happy);
    let closed = rest.max(happy).max(blink);
    let focus = if mood == BifangMood::Running {
        0.76 + 0.08 * (time * 4.0).sin()
    } else {
        1.0
    };
    Expression {
        openness: (1.0 - closed) * focus + 0.2 * closed,
        happy,
        width: 1.0 + closed * 0.51,
        glance: 0.0,
        chirp: 0.0,
        raised: if mood == BifangMood::Awaiting {
            0.16 + 0.08 * (time * 3.0).sin()
        } else {
            0.0
        },
    }
}

/// Appends Bifang's face, antenna, mood orb, running arc, awaiting halo, and optional skin accessories.
pub fn build_actor_details(
    mb: &mut MeshBuilder,
    fx_verts: &mut Vec<FxVertex>,
    fx_idxs: &mut Vec<u32>,
    fx_add_verts: &mut Vec<FxVertex>,
    fx_add_idxs: &mut Vec<u32>,
    body_xf: Mat4,
    mood: BifangMood,
    expr: &Expression,
    antenna_tilt: Vec3,
    now_sec: f32,
    skin: CharacterSkin,
    smooth: bool,
    cam_right: Vec3,
    cam_up: Vec3,
    chars: Option<&CharacterLibrary>,
) {
    let porcelain = hex_to_linear(0xFFFEF6);
    let ink = hex_to_linear(0x244554);
    let beak_col = hex_to_linear(0xFFB34A);
    let chrome = hex_to_linear(0xE3E8EE);
    let blush_col = hex_to_linear(0xF58660);

    let face_z = if smooth { 0.258 } else { 0.275 };
    let ant_y = if smooth { 0.245 } else { 0.254 };

    // Echo the porcelain antenna in the catchlight. A dark oval and a
    // softer blue lower edge survive both mint daylight and night shade.
    let eye_h = 0.059 * expr.openness;
    let eye_w = 0.039 * expr.width;
    let eye_y = 0.032 + expr.raised * 0.055;
    for side in [-1.0f32, 1.0] {
        let ex = side * 0.092 + expr.glance * 0.013;
        let start = mb.verts.len();
        if expr.happy > 0.55 || expr.openness < 0.35 {
            // A restful closed eyelid curves down, a smile curves up.
            let arch = if expr.happy > 0.55 { 0.034 } else { -0.016 };
            let pts: [Vec3; 9] = std::array::from_fn(|i| {
                let t = (i as f32 - 4.0) * 0.25;
                Vec3::new(ex + 0.040 * t, eye_y + arch * (0.59 - t * t), face_z + 0.006 - side * t * 0.009)
            });
            mb.add_tube(body_xf, &pts, &[0.003, 0.009, 0.011, 0.012, 0.012, 0.012, 0.011, 0.009, 0.003],
                &[ink; 9], 7, 0.64, 0.0);
        } else {
            let eye = body_xf
                * Mat4::from_translation(Vec3::new(ex, eye_y, face_z - 0.005 - side * expr.glance * 0.003))
                * Mat4::from_rotation_y(side * 0.23)
                * Mat4::from_rotation_z(-side * 0.04);
            mb.add_sphere(eye, Vec3::new(eye_w * 0.91, eye_h, 0.016), 10, 14, ink, 0.0, 0.7, 0.0);
            let reflected = hex_to_linear(0x458599);
            for vertex in &mut mb.verts[start..] {
                let y = (Vec3::from_array(vertex.pos) - eye.w_axis.truncate()).dot(eye.y_axis.truncate());
                let tint = ink.lerp(reflected, ramp(-y, 0.0, eye_h * 0.95));
                vertex.color[..3].copy_from_slice(&tint.to_array());
            }
            if expr.openness > 0.25 {
                let sparkle = eye * Mat4::from_translation(Vec3::new(-0.009 + expr.glance * 0.004, 0.39 * eye_h, 0.015));
                let dot = eye * Mat4::from_translation(Vec3::new(0.010, -0.36 * eye_h, 0.015));
                mb.add_sphere(sparkle, Vec3::splat(0.012), 6, 8, porcelain, 0.14, 0.35, 0.0);
                mb.add_sphere(dot, Vec3::splat(0.005), 4, 6, hex_to_linear(0xABEDFA), 0.0, 0.35, 0.0);
            }
        }
        // Short swept brows distinguish a focused gaze from a sleepy blink.
        if mood == BifangMood::Running && expr.happy < 0.3 {
            let pts: [Vec3; 5] = std::array::from_fn(|i| {
                let u = (i as f32 - 2.0) * 0.5;
                Vec3::new(ex + side * 0.027 * u,
                    eye_y + 0.075 + 0.004 * u - 0.008 * u * u,
                    face_z - 0.017 - u * 0.010)
            });
            mb.add_tube(body_xf, &pts, &[0.003, 0.007, 0.008, 0.006, 0.002],
                &[hex_to_linear(0x457D83); 5], 6, 0.75, 0.0);
        }
        // Use the face-ink lighting path, keeping a clear expression in
        // warm sun, cool shade and the cabin lamps.
        mb.set_range_style(start, 0.0, -5.0);
        // Soft warm cheek blush billboards matching getSoftBlushTexture()
        let blush_world = body_xf.transform_point3(Vec3::new(side * 0.132, -0.048, face_z + 0.004));
        push_fx_quad(
            fx_verts,
            fx_idxs,
            blush_world,
            cam_right,
            cam_up,
            0.070 + expr.happy * 0.018,
            0.040 + expr.happy * 0.012,
            [blush_col.x, blush_col.y, blush_col.z, 0.84],
            2.0,
        );
    }

    // The little beak parts on the upward beat, then settles on landing.
    let open = expr.chirp;
    let beak = body_xf * Mat4::from_translation(Vec3::new(0.0, -0.012, face_z + 0.010));
    if open > 0.01 {
        mb.add_sphere(beak * Mat4::from_translation(Vec3::new(0.0, -0.009 * open, -0.003)),
            Vec3::new(0.029, 0.025 * open, 0.017), 7, 10, hex_to_linear(0x922E27), 0.06, 0.6, 0.0);
        mb.add_sphere(beak * Mat4::from_translation(Vec3::new(0.0, -0.026 * open, -0.003)),
            Vec3::new(0.024, 0.011, 0.019), 7, 10, hex_to_linear(0xF79835), 0.1, 0.5, 0.1);
    }
    mb.add_sphere(beak * Mat4::from_translation(Vec3::Y * 0.010 * open),
        Vec3::new(0.030 + 0.006 * open, 0.022 - 0.009 * open, 0.023), 8, 12, beak_col, 0.18, 0.43, 0.18);

    // Chrome antenna + signature porcelain mood orb
    let ant_base = body_xf
        * Mat4::from_translation(Vec3::new(0.0, ant_y, 0.0))
        * Mat4::from_rotation_x(antenna_tilt.x)
        * Mat4::from_rotation_z(antenna_tilt.z);

    if smooth {
        let cs = mb.verts.len();
        mb.add_cylinder(
            ant_base * Mat4::from_translation(Vec3::new(0.0, 0.008, 0.0)),
            0.070,
            0.082,
            0.018,
            18,
            chrome,
            0.0,
            0.16,
            0.0,
        );
        mb.set_range_style(cs, 0.88, 0.0);
    }
    let stem_start = mb.verts.len();
    mb.add_cylinder(
        ant_base * Mat4::from_translation(Vec3::new(0.0, 0.112, 0.0)),
        0.016,
        0.017,
        0.195,
        14,
        chrome,
        0.0,
        0.16,
        0.0,
    );
    mb.set_range_style(stem_start, 0.88, 0.0);

    let orb_xf = ant_base * Mat4::from_translation(Vec3::new(0.0, 0.30, 0.0));
    let (orb_col, orb_emissive) = mood.orb_colors();
    let orb_start = mb.verts.len();
    mb.add_sphere(orb_xf, Vec3::splat(0.104), 16, 22, orb_col, orb_emissive, 0.16, 0.82);
    mb.set_range_style(orb_start, 0.05, 0.0);
    // Crisp view-independent BackSide white rim shell matching bifang.ts:196-199
    mb.add_backside_sphere(orb_xf, 0.1117, 16, 22, hex_to_linear(0xFAFCFC));

    // Soft additive orb glow
    let orb_world = orb_xf.transform_point3(Vec3::ZERO);
    push_fx_quad(
        fx_add_verts,
        fx_add_idxs,
        orb_world,
        cam_right,
        cam_up,
        0.28,
        0.28,
        [orb_col.x, orb_col.y, orb_col.z, if mood == BifangMood::Sleeping { 0.08 } else if mood == BifangMood::Idle { 0.24 } else { 0.40 }],
        0.0,
    );

    if mood == BifangMood::Running {
        // A bead leads a short, two-tone sweep around the blue orb.
        let ring = orb_xf * Mat4::from_rotation_z(-now_sec * 3.8) * Mat4::from_rotation_x(PI * 0.5);
        mb.add_torus(ring, 0.171, 0.015, 24, 6, PI * 1.18, hex_to_linear(0x2975E4), 0.38, 0.2, 0.4);
        mb.add_sphere(ring * Mat4::from_translation(Vec3::X * 0.171), Vec3::splat(0.032),
            7, 10, hex_to_linear(0x98EFFF), 0.66, 0.25, 0.4);
    } else if mood == BifangMood::Awaiting {
        let breath = 0.5 + 0.5 * (now_sec * 3.65).sin();
        let radius = 0.186 + 0.032 * breath;
        let gold = hex_to_linear(0xFF9D1D);
        mb.add_torus(orb_xf * Mat4::from_rotation_z(0.23) * Mat4::from_rotation_x(0.69),
            radius, 0.016, 30, 7, TAU, gold, 0.42, 0.2, 0.4);
        // A brief pair of ticks, like a call for attention. The halo
        // breathes quietly after they fade.
        let ping = pulse(now_sec, 0.06, 0.30, 1.30);
        if ping > 0.01 {
            for side in [-1.0, 1.0] {
                let ray = orb_xf * Mat4::from_rotation_z(side * 0.67)
                    * Mat4::from_translation(Vec3::Y * (0.20 + 0.065 * ping));
                mb.add_sphere(ray, Vec3::new(0.019, 0.061, 0.019) * ping,
                    7, 8, gold, 0.45, 0.4, 0.1);
            }
        }
    }

    // Companion signature skin accessories
    build_skin_accessories(mb, body_xf, skin, now_sec, chars);
}

fn build_skin_accessories(
    mb: &mut MeshBuilder,
    body_xf: Mat4,
    skin: CharacterSkin,
    now_sec: f32,
    chars: Option<&CharacterLibrary>,
) {
    if let Some(lib) = chars {
        let sway = (now_sec * 2.8).sin() * 0.03;
        let acc_xf = body_xf * Mat4::from_rotation_y(sway);
        match skin {
            CharacterSkin::DeepSeek if !lib.plush_whale.verts.is_empty() => {
                lib.plush_whale.append_transformed(acc_xf, mb);
                return;
            }
            CharacterSkin::Gpt if !lib.plush_dragon.verts.is_empty() => {
                lib.plush_dragon.append_transformed(acc_xf, mb);
                return;
            }
            CharacterSkin::Claude if !lib.plush_scholar.verts.is_empty() => {
                lib.plush_scholar.append_transformed(acc_xf, mb);
                return;
            }
            CharacterSkin::Gemini if !lib.plush_starcat.verts.is_empty() => {
                lib.plush_starcat.append_transformed(acc_xf, mb);
                return;
            }
            _ => {}
        }
    }
    match skin {
        CharacterSkin::BifangMain => {}
        CharacterSkin::DeepSeek => {
            // 10-lobe scalloped lace maid headband + turquoise bow + left-swept whale tail
            let lace = hex_to_linear(0xF6F7FB);
            for i in 0..10 {
                let t = i as f32 / 9.0;
                let a = (t - 0.5) * 1.48;
                let xf = body_xf
                    * Mat4::from_translation(Vec3::new(a.sin() * 0.22, 0.20 + a.cos() * 0.045, 0.12))
                    * Mat4::from_rotation_z(-a);
                mb.add_sphere(xf, Vec3::new(0.038, 0.032, 0.022), 6, 8, lace, 0.05, 0.42, 0.18);
            }
            // Turquoise satin bow on left crown
            let bow = hex_to_linear(0x22C5EC);
            let bow_xf = body_xf
                * Mat4::from_translation(Vec3::new(0.14, 0.20, 0.15))
                * Mat4::from_rotation_z(-0.35);
            mb.add_sphere(
                bow_xf * Mat4::from_translation(Vec3::new(-0.034, 0.0, 0.0)),
                Vec3::new(0.044, 0.026, 0.018),
                6,
                8,
                bow,
                0.08,
                0.28,
                0.45,
            );
            mb.add_sphere(
                bow_xf * Mat4::from_translation(Vec3::new(0.034, 0.0, 0.0)),
                Vec3::new(0.044, 0.026, 0.018),
                6,
                8,
                bow,
                0.08,
                0.28,
                0.45,
            );
            // Swept whale tail
            let wag = (now_sec * 3.0).sin() * 0.08;
            let tail_xf = body_xf * Mat4::from_rotation_y(wag);
            let c_a = hex_to_linear(0x2051C6);
            let c_b = hex_to_linear(0x28C8F0);
            let pts = [
                Vec3::new(-0.20, -0.05, -0.08),
                Vec3::new(-0.30, -0.03, -0.10),
                Vec3::new(-0.37, 0.04, -0.08),
                Vec3::new(-0.39, 0.11, -0.06),
            ];
            let rads = [0.068, 0.052, 0.036, 0.024];
            let cols = [c_a, c_a.lerp(c_b, 0.35), c_a.lerp(c_b, 0.72), c_b];
            mb.add_tube(tail_xf, &pts, &rads, &cols, 10, 0.28, 0.42);
            for s in [-1.0f32, 1.0] {
                let fluke = tail_xf
                    * Mat4::from_translation(Vec3::new(-0.39 + s * 0.05, 0.13, -0.06))
                    * Mat4::from_rotation_z(-s * 0.52);
                mb.add_sphere(fluke, Vec3::new(0.062, 0.024, 0.016), 6, 8, c_b, 0.06, 0.28, 0.45);
            }
        }
        CharacterSkin::Gpt => {
            // Ribbed snow-pearl dragon horns + silver knot brooch + mini lavender winglets
            let h_a = hex_to_linear(0xE8E2F4);
            let h_b = hex_to_linear(0xBEB4DE);
            for side in [-1.0f32, 1.0] {
                let pts = [
                    Vec3::new(side * 0.13, 0.19, 0.03),
                    Vec3::new(side * 0.18, 0.28, 0.0),
                    Vec3::new(side * 0.20, 0.36, -0.02),
                    Vec3::new(side * 0.17, 0.43, 0.01),
                ];
                let rads = [0.044, 0.034, 0.024, 0.010];
                let cols = [h_a, h_a.lerp(h_b, 0.4), h_a.lerp(h_b, 0.75), h_b];
                mb.add_tube(body_xf, &pts, &rads, &cols, 10, 0.30, 0.36);

                // Mini lavender bat/dragon winglet
                let flap = (now_sec * 4.2).sin() * 0.14;
                let wxf = body_xf
                    * Mat4::from_translation(Vec3::new(side * 0.28, 0.04, -0.06))
                    * Mat4::from_rotation_z(side * (0.28 + flap));
                mb.add_sphere(wxf, Vec3::new(0.095, 0.056, 0.014), 6, 8, hex_to_linear(0xD8CFF4), 0.08, 0.32, 0.30);
            }
            // Silver knot brooch
            let kxf = body_xf * Mat4::from_translation(Vec3::new(0.15, 0.13, 0.20));
            let ks = mb.verts.len();
            mb.add_torus(kxf, 0.036, 0.009, 12, 6, TAU, hex_to_linear(0xE2E6F2), 0.08, 0.18, 0.0);
            mb.add_torus(
                kxf * Mat4::from_rotation_z(PI * 0.35),
                0.036,
                0.009,
                12,
                6,
                TAU,
                hex_to_linear(0xCFD6E8),
                0.08,
                0.18,
                0.0,
            );
            mb.set_range_style(ks, 0.88, 0.0);
        }
        CharacterSkin::Claude => {
            // 10-petal terracotta flower + gold stamen + chocolate ribbon & mini leather book
            let petal = hex_to_linear(0xE86F2E);
            let fxf = body_xf
                * Mat4::from_translation(Vec3::new(-0.14, 0.19, 0.16))
                * Mat4::from_rotation_z(0.35);
            for i in 0..8 {
                let a = (i as f32 / 8.0) * TAU;
                let pxf = fxf
                    * Mat4::from_rotation_z(a)
                    * Mat4::from_translation(Vec3::new(0.042, 0.0, 0.0));
                mb.add_sphere(pxf, Vec3::new(0.036, 0.018, 0.012), 5, 8, petal, 0.08, 0.36, 0.25);
            }
            mb.add_sphere(fxf, Vec3::splat(0.022), 6, 8, hex_to_linear(0xF6C652), 0.15, 0.30, 0.35);
            // Mini chocolate ribbon
            mb.add_box(
                fxf * Mat4::from_translation(Vec3::new(-0.025, -0.075, 0.0)) * Mat4::from_rotation_z(-0.22),
                Vec3::new(0.016, 0.056, 0.008),
                hex_to_linear(0x5C3824),
                0.0,
                0.55,
                0.1,
            );
            // Mini leather book with gold star emblem
            let bxf = body_xf
                * Mat4::from_translation(Vec3::new(-0.21, -0.11, 0.15))
                * Mat4::from_rotation_z(0.22)
                * Mat4::from_rotation_y(0.42);
            mb.add_box(bxf, Vec3::new(0.055, 0.068, 0.018), hex_to_linear(0x704328), 0.0, 0.56, 0.18);
            mb.add_sphere(
                bxf * Mat4::from_translation(Vec3::new(0.0, 0.0, 0.020)),
                Vec3::new(0.020, 0.020, 0.006),
                5,
                6,
                hex_to_linear(0xF6C958),
                0.28,
                0.2,
                0.85,
            );
        }
        CharacterSkin::Gemini => {
            // Rounded plush cat ears with pink interior + iridescent 4-pt star + curled cat tail
            let outer = hex_to_linear(0x7F8BF6);
            let inner = hex_to_linear(0xF6B1DC);
            for side in [-1.0f32, 1.0] {
                let exf = body_xf
                    * Mat4::from_translation(Vec3::new(side * 0.15, 0.22, 0.04))
                    * Mat4::from_rotation_z(-side * 0.28);
                mb.add_cylinder(exf, 0.018, 0.080, 0.135, 10, outer, 0.04, 0.72, 0.12);
                mb.add_sphere(
                    exf * Mat4::from_translation(Vec3::new(0.0, -0.008, 0.036)),
                    Vec3::new(0.044, 0.052, 0.014),
                    6,
                    8,
                    inner,
                    0.06,
                    0.65,
                    0.12,
                );
            }
            // Gold-framed iridescent star clip
            let sxf = body_xf
                * Mat4::from_translation(Vec3::new(0.16, 0.15, 0.19))
                * Mat4::from_rotation_z(0.18);
            mb.add_sphere(sxf, Vec3::new(0.058, 0.018, 0.016), 6, 8, hex_to_linear(0x9CEFFF), 0.35, 0.14, 0.92);
            mb.add_sphere(sxf, Vec3::new(0.018, 0.058, 0.016), 6, 8, hex_to_linear(0xFFB5DC), 0.35, 0.14, 0.92);
            // Curled cat tail
            let wag = (now_sec * 3.4).sin() * 0.10;
            let txf = body_xf * Mat4::from_rotation_y(wag);
            let c1 = hex_to_linear(0x7D88F6);
            let c2 = hex_to_linear(0xEF94D2);
            let pts = [
                Vec3::new(0.20, -0.10, -0.10),
                Vec3::new(0.32, -0.07, -0.08),
                Vec3::new(0.37, 0.03, -0.04),
                Vec3::new(0.34, 0.12, -0.02),
            ];
            let rads = [0.042, 0.040, 0.038, 0.034];
            let cols = [c1, c1.lerp(c2, 0.35), c1.lerp(c2, 0.72), c2];
            mb.add_tube(txf, &pts, &rads, &cols, 10, 0.65, 0.12);
        }
        CharacterSkin::Generic => {
            // Warm amber scarf ring + leaf sprout
            mb.add_torus(
                body_xf * Mat4::from_translation(Vec3::new(0.0, -0.12, 0.0)),
                0.23,
                0.032,
                20,
                8,
                TAU,
                hex_to_linear(0xF59E0B),
                0.02,
                0.78,
                0.05,
            );
            mb.add_sphere(
                body_xf
                    * Mat4::from_translation(Vec3::new(0.07, 0.25, 0.05))
                    * Mat4::from_rotation_z(-0.5),
                Vec3::new(0.048, 0.022, 0.012),
                6,
                8,
                hex_to_linear(0x34D399),
                0.06,
                0.55,
                0.15,
            );
        }
    }
}

pub struct ActorDrawItem {
    pub body_xf: Mat4,
    pub tint_top: Vec3,
    pub tint_bottom: Vec3,
    pub sway: Vec3,
    pub strands: u32,
    pub fur_width: f32,
    pub smooth: bool,
}

#[derive(Clone, Debug)]
pub struct AgentEntry {
    pub motion: super::motion::Motion,
    pub id: String,
    pub name: String,
    pub status_label: String,
    pub activity: String,
    pub skin: CharacterSkin,
    pub series: CompanionSeries,
    pub is_subagent: bool,
    pub parent_id: Option<String>,
    pub pos: Vec3,
    pub target: Vec3,
    pub yaw: f32,
    pub facing_yaw: f32,
    pub vel: Vec3,
    pub hop_timer: f32,
    pub phase: f32,
}

/// Shared timing for Bifang and the local player. Each beat eases out
/// before the next one. NPCs and the fitting room use the neutral pose.
#[derive(Clone, Copy, Debug, Default)]
pub struct Exchange {
    pub look: f32,
    pub pat: f32,
    pub offer: f32,
    pub play: f32,
    pub stroke: f32,
}

pub struct BifangSim {
    pub scene_space: SceneSpace,
    pub pos: Vec3,
    pub vel_x: f32,
    pub vel_z: f32,
    pub yaw: f32,
    pub move_target: Option<(f32, f32)>,
    reaction: Option<Reaction>,
    pub celebrate_timer: f32,
    pub blink_timer: f32,
    pub drowsiness: f32,
    mood: BifangMood,
    mood_time: f32,
    pose: MoodPose,
    pub color: Vec3,
    pub avatar: CharacterSkin,
    pub series: CompanionSeries,
    pub smooth: bool,
    pub scale: f32,
    pub antenna_tilt: Vec3,
    pub exchange: Exchange,
    pitch: f32,
    shoulder_side: f32,
    prev_vel_x: f32,
    prev_vel_z: f32,
    pub dust: Vec<(Vec3, Vec3, f32)>,
    pub particles: Vec<PetParticle>,
    dust_timer: f32,
    stuck_timer: f32,
    pub agents: Vec<AgentEntry>,
    agent_positions: HashMap<String, Vec3>,
}

impl Default for BifangSim {
    fn default() -> Self {
        Self {
            scene_space: SceneSpace::Cabin,
            pos: Vec3::new(-0.78, 0.34, 0.58),
            vel_x: 0.0,
            vel_z: 0.0,
            yaw: 0.45,
            move_target: None,
            reaction: None,
            celebrate_timer: 0.0,
            blink_timer: 2.6,
            drowsiness: 0.0,
            mood: BifangMood::Idle,
            mood_time: 0.0,
            pose: MoodPose::default(),
            color: bifang_color_hex("bifang"),
            avatar: CharacterSkin::BifangMain,
            series: CompanionSeries::Plush,
            smooth: false,
            scale: 0.96,
            antenna_tilt: Vec3::ZERO,
            exchange: Exchange::default(),
            pitch: 0.0,
            shoulder_side: 0.0,
            prev_vel_x: 0.0,
            prev_vel_z: 0.0,
            dust: Vec::new(),
            particles: Vec::new(),
            dust_timer: 0.0,
            stuck_timer: 0.0,
            agents: Vec::new(),
            agent_positions: HashMap::new(),
        }
    }
}

impl BifangSim {
    pub(super) fn reacting(&self) -> bool {
        self.reaction.is_some() || self.celebrate_timer > 0.0
    }

    pub fn set_mood(&mut self, mood: BifangMood) {
        // Snapshots can arrive more often than a blink. Only a real
        // transition should restart the attention or delivery beat.
        if self.mood != mood {
            self.mood = mood;
            self.mood_time = 0.0;
            if matches!(mood, BifangMood::Awaiting | BifangMood::Done) {
                self.blink_timer = self.blink_timer.max(1.12);
            }
        }
    }

    pub fn reset_for_space(&mut self, space: SceneSpace) {
        self.scene_space = space;
        self.move_target = None;
        self.vel_x = 0.0;
        self.vel_z = 0.0;
        self.pitch = 0.0;
        self.pose = MoodPose::default();
        self.exchange = Exchange::default();
        self.shoulder_side = 0.0;
        self.reaction = None;
        self.prev_vel_x = 0.0;
        self.prev_vel_z = 0.0;
        self.stuck_timer = 0.0;
        self.dust.clear();
        self.particles.clear();
        match space {
            SceneSpace::Cabin => {
                self.pos = Vec3::new(-0.78, 0.34, 0.58);
                self.yaw = 0.45;
            }
            SceneSpace::Island => {
                let (x, z) = (-1.45_f32, 1.35_f32);
                self.pos = Vec3::new(x, sample_walk_y(x, z) + 0.34, z);
                self.yaw = 0.25;
            }
        }
    }

    fn spawn_burst(&mut self, count: usize, colors: &[Vec3], speed: f32, size: f32) {
        let energy = self.reaction.map_or(1.0, Reaction::energy);
        let count = (count as f32 * energy).round().max(2.0) as usize;
        let size = size * (0.55 + 0.45 * energy);
        for i in 0..count {
            if self.particles.len() >= 40 {
                self.particles.remove(0);
            }
            let a = (i as f32 / count.max(1) as f32) * TAU + (i as f32 * 0.37);
            let vy = 0.85 + (i % 4) as f32 * 0.28;
            let vr = (0.35 + (i % 3) as f32 * 0.22) * speed;
            self.particles.push(PetParticle {
                pos: self.pos + Vec3::new(a.cos() * 0.22, 0.32 + (i % 3) as f32 * 0.08, a.sin() * 0.22),
                vel: Vec3::new(a.cos() * vr, vy, a.sin() * vr),
                age: 0.0,
                max_age: 0.92 + (i % 3) as f32 * 0.16,
                color: colors[i % colors.len()],
                size,
            });
        }
    }

    pub fn trigger_action(&mut self, kind: PetActionKind, time: TimeOfDay) {
        self.reaction = Some(Reaction { kind, mood: self.mood, time, elapsed: 0.0 });
        match kind {
            PetActionKind::Pet => {
                self.spawn_burst(
                    10,
                    &[hex_to_linear(0xFB7185), hex_to_linear(0xFDA4AF), hex_to_linear(0xFFE4E6)],
                    0.85,
                    0.11,
                );
            }
            PetActionKind::Feed => {
                self.spawn_burst(
                    9,
                    &[hex_to_linear(0xFBBF24), hex_to_linear(0xFDE68A), hex_to_linear(0xFB923C)],
                    0.78,
                    0.10,
                );
            }
            PetActionKind::Play => {
                self.spawn_burst(
                    12,
                    &[
                        hex_to_linear(0x38BDF8),
                        hex_to_linear(0x34D399),
                        hex_to_linear(0xFBBF24),
                        hex_to_linear(0xC084FC),
                    ],
                    1.05,
                    0.11,
                );
            }
            PetActionKind::Wave => {
                self.spawn_burst(
                    8,
                    &[hex_to_linear(0xFDE047), hex_to_linear(0x7DD3FC)],
                    0.82,
                    0.10,
                );
                if self.scene_space == SceneSpace::Island {
                    let bp = self.pos;
                    for a in &mut self.agents {
                        if (a.pos.x - bp.x).hypot(a.pos.z - bp.z) <= 3.6 {
                            a.hop_timer = PET_DURATION;
                        }
                    }
                }
            }
        }
    }

    pub fn trigger_celebrate(&mut self) {
        self.celebrate_timer = CELEBRATE_DURATION;
        self.drowsiness = 0.0;
    }

    pub fn walk_to(&mut self, x: f32, z: f32) {
        let (tx, tz) = resolve_movement_in(self.scene_space, x, z, 0.0, 0.0, 0.44);
        if self.move_target.is_none_or(|(px, pz)| (tx - px).hypot(tz - pz) > 0.10) {
            self.stuck_timer = 0.0;
        }
        self.move_target = Some((tx, tz));
    }

    pub fn sync_agents(&mut self, raw: &[serde_json::Value]) {
        let motions: HashMap<_, _> = self.agents.iter().map(|a| (a.id.as_str(), a.motion)).collect();
        let mut next = Vec::with_capacity(raw.len());
        let mut work_idx = 0usize;
        let mut wait_idx = 0usize;
        let mut celeb_idx = 0usize;
        let mut talk_idx = 0usize;
        let mut fail_idx = 0usize;
        let mut rest_idx = 0usize;

        for (i, item) in raw.iter().enumerate() {
            let id = item.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let agent_id = item.get("agentId").and_then(|v| v.as_str()).unwrap_or("");
            let avatar = item.get("avatar").and_then(|v| v.as_str()).unwrap_or("");
            // Main Bifang is rendered by `BifangSim` itself — never spawn a duplicate companion clone.
            if id.is_empty() || id == "bifang" || agent_id == "bifang" || avatar == "bifang" {
                continue;
            }
            let name = item.get("name").and_then(|v| v.as_str()).unwrap_or("Agent").to_string();
            let status_label = item
                .get("statusLabel")
                .and_then(|v| v.as_str())
                .unwrap_or("待命")
                .to_string();
            let activity = item
                .get("activity")
                .and_then(|v| v.as_str())
                .unwrap_or("idle")
                .to_string();
            let is_subagent = item
                .get("isSubagent")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let parent_id = item
                .get("parentNpcId")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let ch_hint = item
                .get("character")
                .and_then(|v| v.as_str())
                .unwrap_or(&name);
            let skin = CharacterSkin::from_str(ch_hint);
            let series = item
                .get("modelSeries")
                .and_then(|v| v.as_str())
                .map(CompanionSeries::from_str)
                .unwrap_or(CompanionSeries::Plush);

            let (tx, tz, facing) = match activity.as_str() {
                "working" => {
                    let s = WORK_SLOTS[work_idx % WORK_SLOTS.len()];
                    work_idx += 1;
                    (s.x, s.z, s.facing_yaw)
                }
                "awaiting_approval" | "delegating" => {
                    let s = AWAITING_SLOTS[wait_idx % AWAITING_SLOTS.len()];
                    wait_idx += 1;
                    s
                }
                "talking" => {
                    let s = MEETING_SLOTS[talk_idx % MEETING_SLOTS.len()];
                    talk_idx += 1;
                    s
                }
                "celebrating" => {
                    let s = CELEBRATING_SLOTS[celeb_idx % CELEBRATING_SLOTS.len()];
                    celeb_idx += 1;
                    s
                }
                "failed" => {
                    let s = FAILED_SLOTS[fail_idx % FAILED_SLOTS.len()];
                    fail_idx += 1;
                    s
                }
                _ => {
                    let s = REST_SLOTS[rest_idx % REST_SLOTS.len()];
                    rest_idx += 1;
                    s
                }
            };
            let (tx, tz) = resolve_movement(tx, tz, 0.0, 0.0, 0.36);
            let target_seat = meeting_seat_lift(tx, tz);
            let target = Vec3::new(tx, sample_walk_y(tx, tz) + 0.31 + target_seat, tz);
            let start_pos = match self.agent_positions.get(&id).copied() {
                Some(p) => {
                    let (rx, rz) = resolve_movement(p.x, p.z, 0.0, 0.0, 0.36);
                    Vec3::new(rx, sample_walk_y(rx, rz) + 0.31 + meeting_seat_lift(rx, rz), rz)
                }
                None => target,
            };

            let motion = motions.get(id.as_str()).copied().unwrap_or_default();
            next.push(AgentEntry {
                motion,
                id,
                name,
                status_label,
                activity,
                skin,
                series,
                is_subagent,
                parent_id,
                pos: start_pos,
                target,
                yaw: facing,
                facing_yaw: facing,
                vel: Vec3::ZERO,
                hop_timer: 0.0,
                phase: i as f32 * 1.47,
            });
        }
        self.agents = next;
    }

    fn action_time(&self, kind: PetActionKind) -> Option<f32> {
        self.reaction.filter(|r| r.kind == kind).map(|r| r.elapsed)
    }

    pub fn update_sidekick(
        &mut self,
        dt: f32,
        now_sec: f32,
        close: bool,
        cam_right: Vec3,
        player_pos: Vec3,
        player_yaw: f32,
        moving: bool,
    ) {
        if let Some(r) = &mut self.reaction {
            r.elapsed += dt;
            if r.elapsed >= r.duration() {
                self.reaction = None;
            }
        }
        self.celebrate_timer = (self.celebrate_timer - dt).max(0.0);
        let interacting = self.reaction.is_some();
        let view = Vec3::new(-cam_right.z, 0.0, cam_right.x);
        let delta = self.pos - player_pos;
        let together = close || interacting;
        let toward = (-delta.dot(cam_right) / 0.38).clamp(-1.0, 1.0);
        let busy = interacting || self.celebrate_timer > 0.0;
        // A state that arrives while being petted gets its own entrance
        // after the hand lifts. Never replay a beat that's already started.
        if !busy || self.mood_time > 0.0 {
            self.mood_time += dt;
        }
        let mut pose = if busy {
            if self.mood == BifangMood::Idle {
                self.mood_time = 0.0;
            }
            if let Some(reaction) = self.reaction {
                reaction.pose(toward)
            } else {
                MoodPose {
                    gesture: sample_gesture(0.0, self.celebrate_timer),
                    ..MoodPose::default()
                }
            }
        } else {
            mood_pose(self.mood, self.mood_time, toward)
        };
        // Ease out of a hop even if the task changes in mid-air.
        let blend = 1.0 - (-23.0 * dt).exp();
        let old = self.pose.gesture;
        let beat = &mut pose.gesture;
        if (old.lift - beat.lift).abs() > f32::EPSILON {
            beat.lift = old.lift + (beat.lift - old.lift) * blend;
        }
        beat.tilt = old.tilt + (beat.tilt - old.tilt) * blend;
        beat.stretch = old.stretch + (beat.stretch - old.stretch) * blend;
        self.pose = pose;
        // Keep the delivery smile in view before returning to the player's
        // free shoulder. Use the same collision checks as the closeup.
        let delivery = self.mood == BifangMood::Done;
        let returning = delivery && self.mood_time >= 0.76;
        let settle = !moving && (together || returning || self.scene_space == SceneSpace::Island);
        if settle {
            // Stay on the same side throughout an orbit. Steer through
            // the ordinary collision solver instead of snapping to a mark.
            if self.shoulder_side == 0.0 {
                self.shoulder_side = if delta.dot(cam_right) > 0.1 { 1.0 } else { -1.0 };
            }
            let spacing = if together { 0.65 } else { 0.87 };
            let center = player_pos + view * 0.085;
            let offset = cam_right * (spacing * self.shoulder_side);
            let mut goal = center + offset;
            // Switch sides only if a wall or furniture blocks this mark
            // and the opposite shoulder is clear. The margin prevents jitter.
            let clearance_error = |p: Vec3| {
                let (x, z) = resolve_movement_in(self.scene_space, p.x, p.z, 0.0, 0.0, 0.44);
                (p.x - x).hypot(p.z - z)
            };
            if clearance_error(goal) > 0.20 && clearance_error(center - offset) < 0.05 {
                self.shoulder_side *= -1.0;
                goal = center - offset;
            }
            let error = (goal.x - self.pos.x).hypot(goal.z - self.pos.z);
            if error > 0.13 {
                self.walk_to(goal.x, goal.z);
            } else if error < 0.07 {
                self.move_target = None;
            }
        } else {
            self.shoulder_side = 0.0;
            if self.scene_space == SceneSpace::Island {
                let right = Vec3::new(player_yaw.cos(), 0.0, -player_yaw.sin());
                let back = Vec3::new(-player_yaw.sin(), 0.0, -player_yaw.cos());
                let desired = player_pos + back * 0.80 - right * 0.68;
                let dist = (desired.x - self.pos.x).hypot(desired.z - self.pos.z);
                if dist > 0.50 {
                    self.walk_to(desired.x, desired.z);
                } else if dist < 0.28 {
                    self.move_target = None;
                }
            } else if self.mood == BifangMood::Awaiting || (delivery && !returning) {
                self.move_target = None;
            } else if self.mood == BifangMood::Running {
                if (1.32 - self.pos.x).hypot(-1.05 - self.pos.z) > 0.35 {
                    self.walk_to(1.32, -1.05);
                }
            } else if (-0.82 - self.pos.x).hypot(0.52 - self.pos.z) > 0.45 && self.move_target.is_none() {
                self.walk_to(-0.82, 0.52);
            }
        }
        // Slide sideways at the desk so the face isn't lost behind the fur.
        let presenting = !moving && self.scene_space == SceneSpace::Cabin
            && matches!(self.mood, BifangMood::Running | BifangMood::Awaiting | BifangMood::Done);
        let face_camera = settle || presenting;
        self.update(dt, now_sec, settle, face_camera);

        let pat = self.action_time(PetActionKind::Pet).unwrap_or(PET_DURATION);
        let feed = self.action_time(PetActionKind::Feed).unwrap_or(FEED_DURATION);
        let play = self.action_time(PetActionKind::Play).unwrap_or(PLAY_DURATION);
        let active = ramp(pat, 0.0, 0.23) - ramp(pat, 0.85, PET_DURATION);
        let offer = ramp(feed, 0.0, 0.35) - ramp(feed, 0.71, 1.20);
        let game = ramp(play, 0.0, 0.25) - ramp(play, 0.98, PLAY_DURATION);
        let distance = (self.pos.x - player_pos.x).hypot(self.pos.z - player_pos.z);
        let near = 1.0 - ramp(distance, 0.78, 1.18);
        let look = active.max(offer).max(game).max(self.pose.look * 0.86) * (1.0 - ramp(distance, 1.4, 2.2));
        // Let the player notice the first hop while Bifang is still
        // facing the viewer. They make eye contact on the next beat.
        let notice = if busy {
            0.0
        } else {
            pulse(self.mood_time, 0.12, 0.62, 1.55)
                * (1.0 - ramp(distance, 1.7, 2.7))
                * self.pose.attention.max(self.pose.gesture.joy)
        };
        self.exchange = Exchange {
            look: look.max(notice * 0.75),
            pat: active * near,
            offer: offer * near,
            play: game,
            stroke: pulse(pat, 0.18, 0.36, 0.53) + pulse(pat, 0.51, 0.69, 0.84),
        };
        let speed = self.vel_x.hypot(self.vel_z);
        let still = 1.0 - ramp(speed, 0.05, 0.62);
        let weight = if face_camera { 1.0 } else { still };
        let pitch = (0.10 + 0.43 * look - 0.12 * self.drowsiness) * still + self.pose.pitch * weight;
        self.pitch += (pitch - self.pitch) * (1.0 - (-8.0 * dt).exp());
        if weight > 0.0 {
            let forward = view.x.atan2(view.z);
            let turn = (player_pos.x - self.pos.x).atan2(player_pos.z - self.pos.z) - forward;
            let target = forward + self.pose.yaw
                + turn.sin().atan2(turn.cos()).clamp(-1.1, 1.1) * (0.09 + 0.74 * look);
            let diff = target - self.yaw;
            self.yaw += diff.sin().atan2(diff.cos()) * (1.0 - (-9.0 * dt * weight).exp());
        }
    }

    fn update(&mut self, dt: f32, now_sec: f32, settle: bool, face_camera: bool) {
        self.particles.retain_mut(|p| {
            p.age += dt;
            p.pos += p.vel * dt;
            p.vel.y -= 0.65 * dt;
            p.age < p.max_age
        });
        self.blink_timer -= dt;
        if self.blink_timer < -0.15 {
            self.blink_timer = 2.4 + ((now_sec * 13.7).sin().abs()) * 2.6;
        }

        let max_speed = if self.scene_space == SceneSpace::Cabin { 2.85_f32 } else { 3.85_f32 };
        let (desired_vx, desired_vz) = if let Some((tx, tz)) = self.move_target {
            let (dx, dz, dist) = steer_toward_in(self.scene_space, self.pos.x, self.pos.z, tx, tz, 0.42);
            let stop = if settle { 0.07 } else { 0.20 };
            if dist < stop {
                self.move_target = None;
                (0.0, 0.0)
            } else {
                let s = if settle { (dist * 5.0).min(max_speed) } else { (dist * 2.6).clamp(1.0, max_speed) };
                (dx * s, dz * s)
            }
        } else {
            (0.0, 0.0)
        };

        let accel = if self.move_target.is_some() { 11.0 } else { 9.0 };
        let k = 1.0 - (-accel * dt).exp();
        self.vel_x += (desired_vx - self.vel_x) * k;
        self.vel_z += (desired_vz - self.vel_z) * k;
        let speed = self.vel_x.hypot(self.vel_z);

        if speed > 0.02 {
            let prev_x = self.pos.x;
            let prev_z = self.pos.z;
            let (nx, nz) = resolve_movement_in(
                self.scene_space,
                self.pos.x,
                self.pos.z,
                self.vel_x * dt,
                self.vel_z * dt,
                0.42,
            );
            self.pos.x = nx;
            self.pos.z = nz;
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
            if !face_camera {
                let target_yaw = self.vel_x.atan2(self.vel_z);
                let diff = target_yaw - self.yaw;
                self.yaw += diff.sin().atan2(diff.cos()) * (dt * 11.0).min(1.0);
            }
        }

        // Soft separation between Bifang and non-subagent NPC companions (island only)
        if self.scene_space == SceneSpace::Island {
            let mut sep_x = 0.0f32;
            let mut sep_z = 0.0f32;
            let min_actor_d = 0.78f32;
            for a in &self.agents {
                if a.is_subagent {
                    continue;
                }
                let ox = self.pos.x - a.pos.x;
                let oz = self.pos.z - a.pos.z;
                let d = ox.hypot(oz);
                if d < min_actor_d && d > 1e-4 {
                    let push = (min_actor_d - d) * 0.35;
                    sep_x += (ox / d) * push;
                    sep_z += (oz / d) * push;
                }
            }
            if sep_x.abs() > 1e-4 || sep_z.abs() > 1e-4 {
                let (sx, sz) = resolve_movement(self.pos.x, self.pos.z, sep_x, sep_z, 0.44);
                self.pos.x = sx;
                self.pos.z = sz;
            }
        }

        let ground_y = sample_walk_y_in(self.scene_space, self.pos.x, self.pos.z);
        let gesture = self.pose.gesture;
        let walking = speed > 0.22;
        let walk_hop = if walking {
            (now_sec * 10.5).sin().abs() * (speed * 0.036).min(0.14)
        } else {
            0.0
        };
        let sleepy = self.mood == BifangMood::Sleeping
            && !walking
            && self.reaction.is_none()
            && self.celebrate_timer <= 0.0;
        self.drowsiness += ((if sleepy { 1.0 } else { 0.0 }) - self.drowsiness)
            * (1.0 - (-(if sleepy { 4.0 } else { 9.0 }) * dt).exp());

        let bob = (now_sec * 2.5).sin() * if sleepy { 0.008 } else { 0.032 };
        let hover = self.scale * (0.31 - 0.05 * self.drowsiness);
        self.pos.y = ground_y + hover + bob + walk_hop + gesture.lift;

        // Antenna spring lag from acceleration
        let ax = (self.vel_x - self.prev_vel_x) / dt.max(0.001);
        let az = (self.vel_z - self.prev_vel_z) / dt.max(0.001);
        self.prev_vel_x = self.vel_x;
        self.prev_vel_z = self.vel_z;
        let target_tx = (az * 0.015 + gesture.flick * 0.6).clamp(-0.35, 0.35);
        let target_tz = (-ax * 0.015 + (now_sec * 1.9).sin() * 0.04).clamp(-0.35, 0.35);
        let ak = 1.0 - (-8.0 * dt).exp();
        self.antenna_tilt.x += (target_tx - self.antenna_tilt.x) * ak;
        self.antenna_tilt.z += (target_tz - self.antenna_tilt.z) * ak;

        // Footstep dust puffs
        if walking {
            self.dust_timer -= dt;
            if self.dust_timer <= 0.0 && self.dust.len() < 12 {
                self.dust_timer = 0.24;
                let rx = ((now_sec * 37.0).sin()) * 0.14;
                let rz = ((now_sec * 53.0).cos()) * 0.14;
                self.dust.push((
                    Vec3::new(self.pos.x + rx, ground_y + 0.08, self.pos.z + rz),
                    Vec3::new(rx * 1.2, 0.55, rz * 1.2),
                    0.46,
                ));
            }
        }
        self.dust.retain_mut(|(p, v, life)| {
            *life -= dt;
            *p += *v * dt;
            *life > 0.0
        });

        // Update companion agents & orbiting fairy wisps
        let parent_pos: HashMap<String, Vec3> = self
            .agents
            .iter()
            .filter(|a| !a.is_subagent)
            .map(|a| (a.id.clone(), a.pos))
            .collect();

        for a in &mut self.agents {
            if a.is_subagent {
                if let Some(pid) = &a.parent_id {
                    if let Some(pp) = parent_pos.get(pid) {
                        let ang = now_sec * 2.1 + a.phase;
                        a.pos = *pp + Vec3::new(ang.cos() * 0.62, 0.72 + (now_sec * 3.1 + a.phase).sin() * 0.08, ang.sin() * 0.62);
                        self.agent_positions.insert(a.id.clone(), a.pos);
                        continue;
                    }
                }
            }
            let prev_pos = a.pos;
            let prev_yaw = a.yaw;
            let (dx, dz, dist) = steer_toward(a.pos.x, a.pos.z, a.target.x, a.target.z, 0.36);
            if dist > 0.18 {
                let spd = (dist * 2.2).clamp(0.9, 2.8);
                let (nx, nz) = resolve_movement(a.pos.x, a.pos.z, dx * spd * dt, dz * spd * dt, 0.36);
                a.pos.x = nx;
                a.pos.z = nz;
                a.vel = Vec3::new(dx * spd, 0.0, dz * spd);
                let ty = dx.atan2(dz);
                let df = ty - a.yaw;
                a.yaw += df.sin().atan2(df.cos()) * (dt * 9.0).min(1.0);
            } else {
                a.vel = Vec3::ZERO;
                let df = a.facing_yaw - a.yaw;
                a.yaw += df.sin().atan2(df.cos()) * (dt * 6.0).min(1.0);
            }
            let moved = (a.pos.x - prev_pos.x).hypot(a.pos.z - prev_pos.z);
            a.motion.advance(dt, moved / dt.max(0.001), a.yaw - prev_yaw);
            let gy = sample_walk_y(a.pos.x, a.pos.z);
            let seat_lift = meeting_seat_lift(a.pos.x, a.pos.z);
            let bounce = if a.activity == "celebrating" {
                (now_sec * 7.2 + a.phase).sin().abs() * 0.22
            } else {
                (now_sec * 2.4 + a.phase).sin() * 0.025
            };
            a.pos.y = gy + 0.31 + seat_lift + bounce;
            if a.hop_timer > 0.0 {
                a.hop_timer = (a.hop_timer - dt).max(0.0);
            }
            self.agent_positions.insert(a.id.clone(), a.pos);
        }
    }

    pub fn build_frame_actors(
        &self,
        now_sec: f32,
        hand: Option<Vec3>,
        close: bool,
        cam_right: Vec3,
        cam_up: Vec3,
        chars: Option<&CharacterLibrary>,
        mb: &mut MeshBuilder,
        fx_verts: &mut Vec<FxVertex>,
        fx_idxs: &mut Vec<u32>,
        fx_add_verts: &mut Vec<FxVertex>,
        fx_add_idxs: &mut Vec<u32>,
    ) -> Vec<ActorDrawItem> {
        let mut draw_list = Vec::with_capacity(1 + self.agents.len());
        let gesture = self.pose.gesture;
        let blink = pulse(-self.blink_timer, 0.0, 0.06, 0.15);
        let mut expr = sample_expression(
            self.mood, gesture.joy, blink.max(self.pose.blink), self.mood_time, self.drowsiness,
        );
        expr.glance = self.pose.glance;
        expr.chirp = self.pose.chirp;
        expr.openness *= 1.0 + 0.18 * self.pose.attention;
        expr.width *= 1.0 + 0.14 * self.pose.attention;
        let walking = self.vel_x.hypot(self.vel_z) > 0.22;

        let extra_spin = match self.reaction {
            Some(Reaction { kind: PetActionKind::Play, mood: BifangMood::Done, time, elapsed })
                if time != TimeOfDay::Night => TAU * ramp(elapsed, 0.46, 1.11),
            _ => 0.0,
        };
        // Let the fluff yield slightly under the palm. Keep this visual
        // response separate from locomotion, picking and the camera target.
        let center = if let Some(palm) = hand {
            let to_hand = palm - self.pos;
            let contact = (to_hand.length() - 0.311 * self.scale).clamp(-0.024, 0.106);
            self.pos + to_hand.normalize_or_zero() * contact * self.exchange.pat
        } else {
            self.pos
        };
        let body_xf = Mat4::from_translation(center)
            * Mat4::from_rotation_y(self.yaw + extra_spin)
            * Mat4::from_rotation_x(if walking { 0.14 } else { 0.0 } + gesture.squash * 0.16 - self.pitch)
            * Mat4::from_rotation_z(
                if walking {
                    (now_sec * 10.5).sin() * 0.07
                } else {
                    (now_sec * 1.7).sin() * 0.035
                } + gesture.tilt,
            )
            * Mat4::from_scale(Vec3::new(
                self.scale * (1.0 + gesture.squash * 0.11),
                self.scale * (1.0 + gesture.stretch - gesture.squash * 0.09),
                self.scale * (1.0 + gesture.squash * 0.11),
            ));

        let sway = Vec3::new(
            (now_sec * 1.65).sin() * 0.075 - (self.vel_x * 0.14).clamp(-0.5, 0.5),
            (now_sec * 2.05).sin() * 0.055 + 0.12 * self.drowsiness,
            (now_sec * 1.45).cos() * 0.075 - (self.vel_z * 0.14).clamp(-0.5, 0.5),
        );

        let gy = sample_walk_y_in(self.scene_space, self.pos.x, self.pos.z);
        let (tint_top, tint_bottom) = if self.avatar == CharacterSkin::BifangMain {
            (self.color, self.color)
        } else {
            self.avatar.ombre_colors()
        };
        draw_list.push(ActorDrawItem {
            body_xf,
            tint_top,
            tint_bottom,
            sway,
            strands: if close { BIFANG_CLOSE_STRANDS } else { BIFANG_NORMAL_STRANDS },
            fur_width: if close { 0.0086 } else { 0.015 },
            smooth: self.smooth,
        });
        build_actor_details(
            mb,
            fx_verts,
            fx_idxs,
            fx_add_verts,
            fx_add_idxs,
            body_xf,
            self.mood,
            &expr,
            self.antenna_tilt,
            self.mood_time,
            self.avatar,
            self.smooth,
            cam_right,
            cam_up,
            chars,
        );

        // Small four-point glints track the two delivery hops, away from
        // the eyes. Use the existing depth-tested sprite pass.
        if self.reaction.is_none() && self.mood == BifangMood::Done && self.pose.gesture.joy > 0.0 {
            for (start, side, rise) in [(0.18, -1.0, 0.25), (0.28, 1.0, 0.12), (0.82, 1.0, 0.33), (0.92, -1.0, 0.09)] {
                let t = (self.mood_time - start) / 0.56;
                let flash = pulse(t, 0.0, 0.32, 1.0);
                if flash > 0.0 {
                    let pos = center + cam_right * (side * (0.30 + t * 0.16)) + cam_up * (rise + t * 0.16);
                    push_fx_quad(fx_verts, fx_idxs, pos, cam_right, cam_up,
                        0.079 * flash, 0.112 * flash, [1.0, 0.65, 0.08, flash.sqrt()], 5.0);
                }
            }
        }

        // Contact shadow beneath Bifang
        let h_above = (self.pos.y - gy - self.scale * 0.31).max(0.0);
        let sr = 0.56 * self.scale * (0.86 - (h_above * 0.4).min(0.28));
        push_fx_quad(
            fx_verts,
            fx_idxs,
            Vec3::new(self.pos.x, gy + 0.03, self.pos.z),
            Vec3::X,
            Vec3::Z,
            sr,
            sr,
            [0.05, 0.04, 0.03, (0.58 - h_above * 0.35).max(0.20)],
            3.0,
        );

        // A dense core under the fluff separates it from pale paving.
        // Lose this patch during a hop but keep the broad penumbra above.
        let contact = 1.0 - ramp(h_above, 0.015, 0.15);
        if contact > 0.0 {
            push_fx_quad(
                fx_verts, fx_idxs, Vec3::new(center.x, gy + 0.015, center.z),
                Vec3::X, Vec3::Z, 0.29 * self.scale, 0.27 * self.scale,
                [0.050, 0.031, 0.047, 0.68 * contact], 3.0,
            );
        }

        // Dust puffs
        for (dp, _, life) in &self.dust {
            let t = 1.0 - (*life / 0.46).clamp(0.0, 1.0);
            let r = 0.06 + t * 0.08;
            push_fx_quad(
                fx_verts,
                fx_idxs,
                *dp,
                cam_right,
                cam_up,
                r,
                r,
                [0.95, 0.92, 0.88, (1.0 - t) * 0.48],
                0.0,
            );
        }

        // Pet action burst sparkles / hearts
        for pt in &self.particles {
            let t = (pt.age / pt.max_age).clamp(0.0, 1.0);
            let alpha = (1.0 - t).powf(1.3) * 0.92;
            let sz = pt.size * (0.85 + t * 0.65);
            push_fx_quad(
                fx_add_verts,
                fx_add_idxs,
                pt.pos,
                cam_right,
                cam_up,
                sz,
                sz,
                [pt.color.x, pt.color.y, pt.color.z, alpha],
                0.0,
            );
        }

        // Carry the biscuit in the animated hand, toss a short arc to
        // the beak, and shrink it on contact. Allow feeding from afar.
        if let Some(t) = self.action_time(PetActionKind::Feed) {
            let flight = ramp(t, 0.38, 0.74);
            let beak = body_xf.transform_point3(Vec3::new(0.0, -0.012, 0.327));
            let from = hand.unwrap_or(beak + Vec3::Y * 0.18) + Vec3::Y * 0.048;
            let pos = from.lerp(beak, flight) + Vec3::Y * (0.30 * flight * (1.0 - flight));
            let size = ramp(t, 0.13, 0.27) - ramp(t, 0.66, 0.81);
            if size > 0.01 {
                let snack = Mat4::from_translation(pos)
                    * Mat4::from_rotation_y(self.yaw)
                    * Mat4::from_rotation_x(0.60 + 0.65 * flight)
                    * Mat4::from_scale(Vec3::splat(size));
                mb.add_sphere(snack, Vec3::new(0.078, 0.033, 0.078),
                    8, 16, hex_to_linear(0xBD632C), 0.06, 0.62, 0.0);
                mb.add_sphere(snack * Mat4::from_translation(Vec3::Y * 0.012),
                    Vec3::new(0.073, 0.030, 0.073), 7, 16, hex_to_linear(0xFFCC72), 0.12, 0.48, 0.0);
                for (x, z) in [(-0.033, 0.017), (0.028, 0.027), (0.006, -0.034)] {
                    mb.add_sphere(snack * Mat4::from_translation(Vec3::new(x, 0.037, z)),
                        Vec3::splat(0.012), 5, 7, hex_to_linear(0x6C3822), 0.02, 0.65, 0.0);
                }
            }
        }
        if let Some(r) = self.reaction.filter(|r| r.kind == PetActionKind::Play) {
            let t = r.elapsed;
            let side = if self.shoulder_side > 0.0 { 1.0 } else { -1.0 };
            let view = Vec3::new(-cam_right.z, 0.0, cam_right.x);
            let bounce = arc(t, 0.06, 0.81) + 0.64 * arc(t, 0.81, 1.36);
            let size = ramp(t, 0.0, 0.15) - ramp(t, 1.26, PLAY_DURATION);
            // Stay on the outside shoulder, clear of the player's face.
            let reach = if close { 0.28 } else { 0.39 };
            let pos = self.pos + cam_right * (side * (0.245 + (reach - 0.245) * bounce))
                + view * 0.34 + Vec3::Y * (-0.04 + 0.44 * r.energy() * bounce);
            if size > 0.01 {
                let ball = Mat4::from_translation(pos) * Mat4::from_rotation_y(view.x.atan2(view.z))
                    * Mat4::from_rotation_z(side * (0.4 + t * TAU))
                    * Mat4::from_scale(Vec3::splat(size));
                mb.add_sphere(ball, Vec3::splat(0.093), 10, 16, hex_to_linear(0x32B9EB), 0.23, 0.36, 0.36);
                mb.add_torus(ball, 0.085, 0.012, 20, 6, TAU, hex_to_linear(0xFFF1C2), 0.24, 0.48, 0.1);
                for sign in [-1.0, 1.0] {
                    mb.add_sphere(ball * Mat4::from_translation(Vec3::Y * (sign * 0.076)),
                        Vec3::new(0.046, 0.021, 0.046), 6, 12, hex_to_linear(0xFF914B), 0.16, 0.52, 0.1);
                }
            }
        }

        // Companions & Subagent fairies (Public Island only)
        if self.scene_space == SceneSpace::Cabin {
            return draw_list;
        }
        for a in &self.agents {
            let act_col = match a.activity.as_str() {
                "working" => hex_to_linear(0x3B82F6),
                "awaiting_approval" => hex_to_linear(0xF59E0B),
                "delegating" => hex_to_linear(0xA78BFA),
                "celebrating" => hex_to_linear(0x22C58E),
                "failed" => hex_to_linear(0xEF4444),
                _ => hex_to_linear(0x79D2B0),
            };
            if a.is_subagent {
                let (top, _) = a.skin.ombre_colors();
                mb.add_sphere(
                    Mat4::from_translation(a.pos),
                    Vec3::splat(0.11),
                    8,
                    12,
                    top,
                    0.55,
                    0.2,
                    0.8,
                );
                push_fx_quad(
                    fx_add_verts,
                    fx_add_idxs,
                    a.pos,
                    cam_right,
                    cam_up,
                    0.24,
                    0.24,
                    [top.x, top.y, top.z, 0.42],
                    0.0,
                );
                continue;
            }
            let (top, bot) = a.skin.ombre_colors();
            let a_mood = match a.activity.as_str() {
                "working" => BifangMood::Running,
                "awaiting_approval" | "failed" => BifangMood::Awaiting,
                "celebrating" => BifangMood::Done,
                "sleeping" | "offline" => BifangMood::Sleeping,
                _ => BifangMood::Idle,
            };
            let a_gest = sample_gesture(a.hop_timer, 0.0);
            let joy = if a_mood == BifangMood::Done {
                a_gest.joy.max(pulse((now_sec + a.phase) % 5.0, 0.0, 0.35, 2.0))
            } else {
                a_gest.joy
            };
            let a_expr = sample_expression(a_mood, joy, 0.0, now_sec + a.phase, 0.0);
            let agy = sample_walk_y(a.pos.x, a.pos.z);
            let seat_lift = meeting_seat_lift(a.pos.x, a.pos.z);
            let a_xf = Mat4::from_translation(a.pos + Vec3::new(0.0, a_gest.lift, 0.0))
                * Mat4::from_rotation_y(a.yaw)
                * Mat4::from_rotation_z((now_sec * 1.9 + a.phase).sin() * 0.035);
            draw_list.push(ActorDrawItem {
                body_xf: a_xf,
                tint_top: top,
                tint_bottom: bot,
                sway: Vec3::new(
                    (now_sec * 1.8 + a.phase).sin() * 0.06,
                    0.03,
                    (now_sec * 1.5 + a.phase).cos() * 0.06,
                ),
                strands: COMPANION_STRANDS,
                fur_width: 0.0165,
                smooth: self.smooth,
            });
            build_actor_details(
                mb,
                fx_verts,
                fx_idxs,
                fx_add_verts,
                fx_add_idxs,
                a_xf,
                a_mood,
                &a_expr,
                Vec3::new((now_sec * 1.7 + a.phase).sin() * 0.05, 0.0, 0.0),
                now_sec + a.phase,
                a.skin,
                self.smooth,
                cam_right,
                cam_up,
                chars,
            );
            let ring_y = agy + if seat_lift > 0.1 { 0.415 } else { 0.03 };
            push_fx_quad(
                fx_verts,
                fx_idxs,
                Vec3::new(a.pos.x, ring_y, a.pos.z),
                Vec3::X,
                Vec3::Z,
                0.44,
                0.44,
                [0.05, 0.04, 0.03, 0.48],
                3.0,
            );
            push_fx_quad(
                fx_verts,
                fx_idxs,
                Vec3::new(a.pos.x, ring_y + 0.012, a.pos.z),
                Vec3::X,
                Vec3::Z,
                0.48,
                0.48,
                [act_col.x, act_col.y, act_col.z, 0.72],
                1.0,
            );
        }

        draw_list
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mood_beats_are_distinct_and_settle_without_repeating_the_alert() {
        let idle = mood_pose(BifangMood::Idle, 2.05, 1.0);
        assert!(idle.yaw < -0.5 && idle.pitch > 0.15);
        assert!(mood_pose(BifangMood::Idle, 3.92, 1.0).look > 0.9);
        let focus = mood_pose(BifangMood::Running, 1.7, 1.0);
        assert!(focus.pitch < -0.22 && focus.blink > 0.5);
        let ask = mood_pose(BifangMood::Awaiting, 0.37, 1.0);
        assert!(ask.attention > 0.6 && ask.gesture.lift > 0.17);
        let cheer = mood_pose(BifangMood::Done, 0.44, 1.0);
        assert!(cheer.gesture.lift > 0.3 && cheer.gesture.joy > 0.9);
        for t in [3.4, 5.77, 6.64, 85.0, 890.0] {
            for mood in [BifangMood::Awaiting, BifangMood::Done, BifangMood::Sleeping] {
                assert_eq!(mood_pose(mood, t, -1.0).gesture.lift, 0.0);
            }
        }
    }

    #[test]
    fn delivery_smiles_before_returning_and_snapshot_refresh_does_not_replay_it() {
        let player = super::super::nav::CABIN_PLAYER_SPAWN;
        let az = super::super::camera::CABIN_END_AZ;
        let right = Vec3::new(az.cos(), 0.0, -az.sin());
        for fps in [24, 60] {
            let mut pet = BifangSim::default();
            let tick = |pet: &mut BifangSim, mood| {
                pet.set_mood(mood);
                pet.update_sidekick(1.0 / fps as f32, 73.0, false, right, player, 0.0, false);
            };
            for _ in 0..3 * fps { tick(&mut pet, BifangMood::Running); }
            for _ in 0..2 * fps { tick(&mut pet, BifangMood::Awaiting); }
            let desk = pet.pos;
            assert!(desk.z < 0.0 && desk.x > 0.8);
            for frame in 1..=4 * fps {
                tick(&mut pet, BifangMood::Done);
                let t = frame as f32 / fps as f32;
                if (0.28..0.58).contains(&t) {
                    assert!(pet.pose.gesture.joy > 0.9 && pet.pos.y > desk.y + 0.10);
                    assert!((pet.pos.x - desk.x).hypot(pet.pos.z - desk.z) < 0.04);
                }
                assert!((pet.yaw - az).cos() > 0.55, "turned away at {t}");
                if t > 1.8 { assert!(pet.pose.gesture.lift.abs() < 0.01); }
            }
            assert!((pet.pos.x - player.x).hypot(pet.pos.z - player.z) < 1.0);
            assert!(pet.move_target.is_none());
        }
    }

    #[test]
    fn action_beats_follow_the_clock_and_task_without_changing_contact_times() {
        for kind in [PetActionKind::Pet, PetActionKind::Feed, PetActionKind::Wave, PetActionKind::Play] {
            let pose = |time, mood, elapsed| Reaction { kind, time, mood, elapsed }.pose(1.0);
            let mut previous = f32::INFINITY;
            for hour in [TimeOfDay::Morning, TimeOfDay::Afternoon, TimeOfDay::Evening, TimeOfDay::Night] {
                let peak = (0..90).map(|i| pose(hour, BifangMood::Idle, i as f32 / 60.0).gesture.lift)
                    .fold(0.0, f32::max);
                assert!(peak > 0.0 && peak < previous);
                previous = peak;
                let focus = pose(hour, BifangMood::Running, 0.42);
                let ask = pose(hour, BifangMood::Awaiting, 0.67);
                let done = pose(hour, BifangMood::Done, 0.96);
                let idle = pose(hour, BifangMood::Idle, 0.42);
                assert!(focus.pitch < idle.pitch - 0.25 && focus.gesture.joy < 0.5);
                assert!(ask.attention > 0.9 && ask.gesture.joy < 0.3 && ask.blink < 0.1);
                assert!(done.gesture.joy > 0.9 && done.gesture.lift > 0.05);
                for mood in [BifangMood::Idle, BifangMood::Running, BifangMood::Awaiting, BifangMood::Done] {
                    let mut pet = BifangSim::default();
                    pet.set_mood(mood);
                    pet.trigger_action(kind, hour);
                    for i in 0..50 {
                        pet.update_sidekick(1.0 / 30.0, i as f32 / 30.0, true, Vec3::X,
                            super::super::nav::CABIN_PLAYER_SPAWN, 0.0, false);
                        assert!(pet.pos.is_finite());
                        if i == 12 {
                            assert_eq!(pet.exchange.pat > 0.9, kind == PetActionKind::Pet);
                            assert_eq!(pet.exchange.offer > 0.9, kind == PetActionKind::Feed);
                            assert_eq!(pet.exchange.play > 0.9, kind == PetActionKind::Play);
                        }
                    }
                    assert_eq!(pet.mood, mood);
                    assert!(pet.reaction.is_none() && pet.mood_time > 0.0);
                }
            }
        }
    }

    #[test]
    fn replacing_an_action_drops_the_old_prop_and_samples_the_latest_context() {
        let mut pet = BifangSim::default();
        pet.set_mood(BifangMood::Running);
        pet.trigger_action(PetActionKind::Play, TimeOfDay::Night);
        pet.set_mood(BifangMood::Awaiting);
        assert_eq!(pet.reaction.unwrap().mood, BifangMood::Running);
        pet.trigger_action(PetActionKind::Feed, TimeOfDay::Morning);
        assert_eq!(pet.action_time(PetActionKind::Play), None);
        assert_eq!(pet.action_time(PetActionKind::Feed), Some(0.0));
        let r = pet.reaction.unwrap();
        assert_eq!(r.mood, BifangMood::Awaiting);
        assert_eq!(r.time, TimeOfDay::Morning);
        pet.reset_for_space(SceneSpace::Island);
        assert!(pet.reaction.is_none());
    }

    #[test]
    fn new_task_during_pat_waits_for_release_and_respects_pause() {
        let mut pet = BifangSim::default();
        let step = |pet: &mut BifangSim, dt| {
            pet.update_sidekick(dt, 120.0, true, Vec3::X, super::super::nav::CABIN_PLAYER_SPAWN, 0.0, false);
        };
        for _ in 0..60 { step(&mut pet, 1.0 / 30.0); }
        pet.trigger_action(PetActionKind::Pet, TimeOfDay::Afternoon);
        pet.set_mood(BifangMood::Done);
        for _ in 0..12 { step(&mut pet, 1.0 / 30.0); }
        assert!(pet.exchange.pat > 0.9);
        assert_eq!(pet.mood_time, 0.0);
        for _ in 0..36 { step(&mut pet, 1.0 / 30.0); }
        let lift = pet.pose.gesture.lift;
        assert!(lift > 0.23);
        step(&mut pet, 0.0);
        assert_eq!(pet.pose.gesture.lift, lift);
        pet.set_mood(BifangMood::Running);
        step(&mut pet, 1.0 / 60.0);
        assert!(pet.pose.gesture.lift > lift * 0.5);
        for _ in 0..60 { step(&mut pet, 1.0 / 30.0); }
        assert!(pet.pose.gesture.lift.abs() < 0.04);
    }

    #[test]
    fn sidekick_crosses_to_the_free_side_by_a_wall() {
        let player = Vec3::new(2.14, 0.0, 1.05);
        let mut pet = BifangSim {
            pos: player + Vec3::new(0.20, 0.32, -0.35),
            ..BifangSim::default()
        };
        for _ in 0..60 {
            pet.update_sidekick(1.0 / 30.0, 1.0, true, Vec3::X, player, 0.0, false);
            assert_eq!(pet.shoulder_side, -1.0);
        }
        assert!((0.50..0.80).contains(&(player.x - pet.pos.x)));
        assert!(pet.move_target.is_none());
    }

    #[test]
    fn sidekick_settles_at_shoulder_and_finishes_each_exchange() {
        for space in [SceneSpace::Cabin, SceneSpace::Island] {
            let mut pet = BifangSim::default();
            pet.reset_for_space(space);
            let player = match space {
                SceneSpace::Cabin => super::super::nav::CABIN_PLAYER_SPAWN,
                SceneSpace::Island => Vec3::new(-0.6, 0.0, 1.8),
            };
            let step = |pet: &mut BifangSim| {
                pet.update_sidekick(1.0 / 30.0, 1.0, true, Vec3::X, player, 0.0, false);
            };
            for _ in 0..60 { step(&mut pet); }
            assert!((0.50..0.80).contains(&(player.x - pet.pos.x)), "{:?}", pet.pos);
            assert!(pet.move_target.is_none());
            for action in [PetActionKind::Pet, PetActionKind::Feed, PetActionKind::Play, PetActionKind::Wave] {
                pet.trigger_action(action, TimeOfDay::Afternoon);
                for _ in 0..13 { step(&mut pet); }
                let beat = pet.exchange;
                match action {
                    PetActionKind::Pet => assert!(beat.pat > 0.90),
                    PetActionKind::Feed => assert!(beat.offer > 0.90),
                    PetActionKind::Play => assert!(beat.play > 0.90),
                    PetActionKind::Wave => assert!(pet.pose.gesture.joy > 0.90),
                }
                for _ in 0..50 { step(&mut pet); }
                assert_eq!(pet.exchange.look, 0.0);
                assert_eq!(pet.pose.gesture.lift, 0.0);
                assert!(pet.pos.is_finite());
            }
        }
    }

    #[test]
    fn puffball_and_fur_buffers_are_valid() {
        let (verts, idxs) = build_puffball_core();
        assert!(!verts.is_empty() && !idxs.is_empty());
        let (rv, ri) = build_fur_ribbon();
        assert_eq!(rv.len(), 7);
        assert_eq!(ri.len(), 15);
        let fur = build_fur_instances(FUR_MAX_INSTANCES);
        assert_eq!(fur.len(), FUR_MAX_INSTANCES);
        assert!(fur.iter().all(|f| f.root[0].is_finite() && f.outward[1].is_finite()));
    }
}
