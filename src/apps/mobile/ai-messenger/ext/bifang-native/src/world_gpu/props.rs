//! Dynamic island props: sculpted 4-stage sakura goal tree with wish-lanterns,
//! sticky notes, radio beacon, workbench holo, campfire flames/embers, lazy chimney smoke,
//! 10 additive light halos, 6 world-space screen quads (4 monitors, calendar, arcade),
//! drifting clouds, lush 2-blade meadow tufts, ripples, fireflies & sunlit motes.

use glam::{Mat4, Vec3};
use std::f32::consts::{PI, TAU};

use super::atmosphere::{MoodState, hex_to_linear};
use super::nav::{OBSTACLES, sample_terrain_y, sample_walk_y};
use super::plush::{FxVertex, MeshBuilder, push_fx_quad};

/// Exact Studio desk coordinates and Y rotation matching `NavWorld.ts:STUDIO_DESK_POSITIONS`.
pub const STUDIO_DESK_POSITIONS: [(f32, f32, f32); 4] = [
    (3.6, -4.8, 20.0),
    (6.0, -4.8, -20.0),
    (3.7, -2.4, 25.0),
    (6.1, -2.4, -25.0),
];

pub struct Ripple {
    pub pos: Vec3,
    pub age: f32,
    pub max_age: f32,
    pub color: Vec3,
}

struct MeadowItem {
    pos: Vec3,
    scale: f32,
    yaw: f32,
    color: Vec3,
    is_flower: bool,
}

pub struct WorldProps {
    pub plant_stage: u8,
    pub radio_state: String,
    pub day_of_month: u32,
    pub cartridge: String,
    pub occupied_desks: [bool; 4],
    pub notes: Vec<(String, bool)>,
    pub pending_proposals: u32,
    pub unread_lobby: u32,
    pub unread_dm: u32,
    pub mailbox_alert: bool,
    pub guestbook_alert: bool,
    pub ripples: Vec<Ripple>,
    meadow: Vec<MeadowItem>,
    fireflies: Vec<(f32, f32, f32, f32)>,
    motes: Vec<(f32, f32, f32, f32)>,
    chimney_top: Vec3,
}

impl Default for WorldProps {
    fn default() -> Self {
        let mut seed = 9187_u32;
        let mut rnd = || {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            ((seed >> 8) as f32) / (u32::MAX >> 8) as f32
        };
        let flower_colors = [
            hex_to_linear(0xFFEBD2),
            hex_to_linear(0xFFB3C1),
            hex_to_linear(0xFDE047),
            hex_to_linear(0xC4B5FD),
            hex_to_linear(0x99F6E4),
        ];

        let mut meadow = Vec::with_capacity(165);
        let mut attempts = 0;
        while meadow.len() < 165 && attempts < 1600 {
            attempts += 1;
            let a = rnd() * TAU;
            let r = 5.3 + rnd() * 4.8;
            let x = a.cos() * r;
            let z = a.sin() * r;
            if x.abs() < 1.35 && z > 6.8 {
                continue;
            }
            if (x + 4.6).hypot(z + 4.0) < 3.6 || (x - 4.8).hypot(z + 3.6) < 4.0 {
                continue;
            }
            if OBSTACLES.iter().any(|o| (x - o.x).hypot(z - o.z) < o.r + 0.35) {
                continue;
            }
            let y = sample_terrain_y(x, z);
            if y < -0.06 {
                continue;
            }
            let is_flower = meadow.len() >= 110;
            let color = flower_colors[meadow.len() % flower_colors.len()];
            meadow.push(MeadowItem {
                pos: Vec3::new(x, y, z),
                scale: if is_flower { 0.8 + rnd() * 0.4 } else { 0.78 + rnd() * 0.62 },
                yaw: rnd() * TAU,
                color,
                is_flower,
            });
        }

        let fireflies = (0..34)
            .map(|i| {
                let a = (i as f32 / 34.0) * TAU * 3.1;
                let r = 2.2 + ((i as f32 * 7.3) % 8.4);
                let y = 0.65 + (i % 5) as f32 * 0.42;
                (a.cos() * r, y, a.sin() * r, i as f32 * 1.17)
            })
            .collect();

        let motes = (0..26)
            .map(|i| {
                let a = i as f32 * 2.39996;
                let r = 1.5 + ((i as f32 * 3.7) % 8.5);
                let y = 0.8 + (i % 6) as f32 * 0.52;
                (a.cos() * r, y, a.sin() * r, i as f32 * 0.83)
            })
            .collect();

        // Exact top of Cabin NW stone chimney cap matching InteractiveProps.ts:108-113
        let cab_yaw = 42.0_f32.to_radians();
        let cab_origin_bx = -4.6_f32 - 0.50;
        let cab_origin_by = 4.22_f32;
        let ch_bx = cab_origin_bx + 0.86 * cab_yaw.cos() - 0.82 * cab_yaw.sin();
        let ch_by = cab_origin_by + 0.86 * cab_yaw.sin() + 0.82 * cab_yaw.cos();
        let chimney_top = Vec3::new(ch_bx, 0.28 + 3.76, -ch_by);

        Self {
            plant_stage: 2,
            radio_state: "quiet".to_string(),
            day_of_month: 26,
            cartridge: "board".to_string(),
            occupied_desks: [true, true, false, false],
            notes: vec![("amber".to_string(), false), ("teal".to_string(), false)],
            pending_proposals: 0,
            unread_lobby: 0,
            unread_dm: 0,
            mailbox_alert: false,
            guestbook_alert: false,
            ripples: Vec::new(),
            meadow,
            fireflies,
            motes,
            chimney_top,
        }
    }
}

fn push_screen_quad(
    out: &mut Vec<FxVertex>,
    idxs: &mut Vec<u32>,
    center: Vec3,
    yaw_rad: f32,
    w: f32,
    h: f32,
    u0: f32,
    v0: f32,
    u1: f32,
    v1: f32,
    brightness: f32,
) {
    let right = Vec3::new(yaw_rad.cos(), 0.0, -yaw_rad.sin());
    let up = Vec3::Y;
    let hw = w * 0.5;
    let hh = h * 0.5;
    let base = out.len() as u32;
    let corners = [
        (-1.0f32, -1.0f32, u0, v1),
        (1.0, -1.0, u1, v1),
        (1.0, 1.0, u1, v0),
        (-1.0, 1.0, u0, v0),
    ];
    for (sx, sy, u, v) in corners {
        let p = center + right * (sx * hw) + up * (sy * hh);
        out.push(FxVertex {
            pos: p.to_array(),
            uv: [u, v],
            color: [brightness, brightness, brightness, 1.0],
            kind: 0.0,
        });
    }
    idxs.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
}

impl WorldProps {
    pub fn spawn_ripple_at(&mut self, x: f32, y: f32, z: f32, color: Vec3) {
        if self.ripples.len() >= 6 {
            self.ripples.remove(0);
        }
        self.ripples.push(Ripple {
            pos: Vec3::new(x, y + 0.032, z),
            age: 0.0,
            max_age: 0.78,
            color,
        });
    }

    pub fn spawn_ripple(&mut self, x: f32, z: f32, color: Vec3) {
        let y = sample_walk_y(x, z);
        self.spawn_ripple_at(x, y + 0.013, z, color);
    }

    pub fn update(&mut self, dt: f32) {
        self.ripples.retain_mut(|r| {
            r.age += dt;
            r.age < r.max_age
        });
    }

    /// Emits UV-mapped quads for the Personal Cabin workbench monitor & brass doorplate plaque.
    pub fn build_cabin_screen_quads(&self, out: &mut Vec<FxVertex>, idxs: &mut Vec<u32>, is_dark: bool) {
        let wb_x = 2.18_f32;
        let wb_z = -1.72_f32;
        let wb_rad = (-26.0_f32).to_radians();
        let mon_cx = wb_x - 0.14 * wb_rad.sin() + wb_rad.sin() * 0.032;
        let mon_cz = wb_z - 0.14 * wb_rad.cos() + wb_rad.cos() * 0.032;
        push_screen_quad(
            out,
            idxs,
            Vec3::new(mon_cx, 1.09, mon_cz),
            wb_rad,
            0.78,
            0.40,
            0.0,
            0.0,
            0.25,
            96.0 / 256.0,
            if is_dark { 1.15 } else { 0.96 },
        );

        // Houseplate plaque facing +Z on the upper back-right wall (offset forward from brass bezel z=-2.553)
        push_screen_quad(
            out,
            idxs,
            Vec3::new(2.36, 2.02, -2.542),
            0.0,
            0.60,
            0.25,
            0.50,
            0.50,
            1.0,
            1.0,
            if is_dark { 1.08 } else { 0.98 },
        );
    }

    /// Dynamic props & atmospheric lighting for the cutaway seaside Personal Cabin.
    pub fn build_cabin_dynamic_geometry(
        &self,
        now_sec: f32,
        mood: &MoodState,
        cam_right: Vec3,
        cam_up: Vec3,
        mb: &mut MeshBuilder,
        fx_verts: &mut Vec<FxVertex>,
        fx_idxs: &mut Vec<u32>,
        fx_add_verts: &mut Vec<FxVertex>,
        fx_add_idxs: &mut Vec<u32>,
    ) {
        // 1. Animated Porch Mailbox red flag + unread glowing envelope orb
        let mail_up = self.mailbox_alert || self.unread_dm > 0;
        let flag_pivot = Vec3::new(3.71, 1.10, 1.85);
        let flag_rot = if mail_up {
            (now_sec * 3.8).sin() * 0.09
        } else {
            -1.42
        };
        let flag_xf = Mat4::from_translation(flag_pivot) * Mat4::from_rotation_x(flag_rot);
        let flag_red = hex_to_linear(0xEF4444);
        mb.add_box(
            flag_xf * Mat4::from_translation(Vec3::new(0.0, 0.14, 0.0)),
            Vec3::new(0.015, 0.14, 0.018),
            flag_red,
            if mail_up { 0.28 } else { 0.04 },
            0.42,
            0.35,
        );
        mb.add_box(
            flag_xf * Mat4::from_translation(Vec3::new(0.0, 0.26, 0.05)),
            Vec3::new(0.016, 0.055, 0.068),
            flag_red,
            if mail_up { 0.35 } else { 0.05 },
            0.38,
            0.40,
        );
        if mail_up {
            let orb_y = 1.54 + (now_sec * 2.8).sin() * 0.07;
            let gold = hex_to_linear(0xFBBF24);
            mb.add_sphere(
                Mat4::from_translation(Vec3::new(3.55, orb_y, 1.85)),
                Vec3::splat(0.075),
                8,
                12,
                gold,
                0.85,
                0.20,
                0.65,
            );
            push_fx_quad(
                fx_add_verts,
                fx_add_idxs,
                Vec3::new(3.55, orb_y, 1.85),
                cam_right,
                cam_up,
                0.34,
                0.34,
                [gold.x, gold.y, gold.z, 0.55 + (now_sec * 3.4).sin() * 0.18],
                0.0,
            );
        }

        // 2. Subtle floating sparkle above coffee-table Guestbook when unread entries exist
        if self.guestbook_alert {
            let gy = 0.62 + (now_sec * 2.4).sin() * 0.05;
            let rose = hex_to_linear(0xFB7185);
            mb.add_sphere(
                Mat4::from_translation(Vec3::new(-0.04, gy, -0.45)),
                Vec3::splat(0.05),
                8,
                10,
                rose,
                0.85,
                0.20,
                0.65,
            );
            push_fx_quad(
                fx_add_verts,
                fx_add_idxs,
                Vec3::new(-0.04, gy, -0.45),
                cam_right,
                cam_up,
                0.26,
                0.26,
                [rose.x, rose.y, rose.z, 0.48],
                0.0,
            );
        }

        // 3. Dynamic Indoor Goal Plant inside terracotta pot at (0.98, 0.41, -2.26)
        let pot_top = Vec3::new(0.98, 0.41, -2.26);
        let stage = self.plant_stage;
        let trunk_col = hex_to_linear(0x855D3F);
        let leaf_a = hex_to_linear(0x4CAF67);
        let leaf_b = hex_to_linear(0x7EC472);
        let bloom_col = hex_to_linear(0xFFB3C1);
        let sway = (now_sec * 1.4).sin() * 0.03;
        let h_stem = match stage {
            0 => 0.18,
            1 => 0.34,
            2 => 0.52,
            _ => 0.66,
        };
        mb.add_cylinder(
            Mat4::from_translation(pot_top + Vec3::new(sway * 0.3, h_stem * 0.5, 0.0))
                * Mat4::from_rotation_z(-sway),
            0.022,
            0.036,
            h_stem,
            8,
            trunk_col,
            0.0,
            0.85,
            0.0,
        );
        let crown_r = match stage {
            0 => 0.10,
            1 => 0.18,
            2 => 0.25,
            _ => 0.31,
        };
        mb.add_sphere(
            Mat4::from_translation(pot_top + Vec3::new(sway, h_stem + crown_r * 0.45, 0.0)),
            Vec3::new(crown_r, crown_r * 0.78, crown_r),
            8,
            10,
            leaf_a,
            0.04,
            0.78,
            0.05,
        );
        if stage >= 1 {
            mb.add_sphere(
                Mat4::from_translation(pot_top + Vec3::new(sway - 0.12, h_stem + 0.08, 0.08)),
                Vec3::splat(crown_r * 0.62),
                7,
                9,
                leaf_b,
                0.04,
                0.78,
                0.05,
            );
            mb.add_sphere(
                Mat4::from_translation(pot_top + Vec3::new(sway + 0.13, h_stem + 0.04, -0.06)),
                Vec3::splat(crown_r * 0.58),
                7,
                9,
                leaf_b,
                0.04,
                0.78,
                0.05,
            );
        }
        if stage >= 3 {
            for (bx, by, bz) in [(0.14, 0.18, 0.12), (-0.15, 0.22, 0.06), (0.04, 0.29, -0.10)] {
                mb.add_sphere(
                    Mat4::from_translation(pot_top + Vec3::new(sway + bx, h_stem + by, bz)),
                    Vec3::splat(0.055),
                    6,
                    8,
                    bloom_col,
                    0.22,
                    0.55,
                    0.20,
                );
            }
        }

        // 4. Warm interior lamp glow halos (floor lamp, wall sconce, desk lamp)
        let halo_a = (mood.halo_opacity * 0.85).clamp(0.18, 0.62);
        let warm = hex_to_linear(0xFFD584);
        for (pos, sz) in [
            (Vec3::new(-1.75, 1.56, -2.05), 0.72),
            (Vec3::new(-2.72, 1.98, 1.88), 0.52),
            (Vec3::new(1.78, 1.14, -1.60), 0.44),
        ] {
            push_fx_quad(
                fx_add_verts,
                fx_add_idxs,
                pos,
                cam_right,
                cam_up,
                sz,
                sz,
                [warm.x, warm.y, warm.z, halo_a],
                0.0,
            );
        }

        // 5. Gentle sunlit dust motes drifting across the seaside window
        let mote_a = mood.mote_opacity.max(0.22) * 0.75;
        for i in 0..14 {
            let fx = -1.6 + ((i as f32 * 0.67) % 3.2);
            let fz = -2.2 + ((i as f32 * 0.89) % 3.6);
            let fy = 0.75 + ((i as f32 * 0.41) % 1.85) + (now_sec * 0.65 + i as f32).sin() * 0.14;
            push_fx_quad(
                fx_verts,
                fx_idxs,
                Vec3::new(fx, fy, fz),
                cam_right,
                cam_up,
                0.065,
                0.065,
                [1.0, 0.96, 0.86, mote_a],
                0.0,
            );
        }

        // 6. Tap-to-move floor ripples
        for r in &self.ripples {
            let p = (r.age / r.max_age).clamp(0.0, 1.0);
            let rad = 0.18 + p * 0.68;
            push_fx_quad(
                fx_verts,
                fx_idxs,
                r.pos,
                Vec3::X,
                Vec3::Z,
                rad,
                rad,
                [r.color.x, r.color.y, r.color.z, (1.0 - p) * 0.9],
                1.0,
            );
        }
    }

    /// Emits UV-mapped quads for the 4 Studio monitors, Cabin Calendar, and Arcade cartridge screen.
    pub fn build_screen_quads(&self, out: &mut Vec<FxVertex>, idxs: &mut Vec<u32>, is_dark: bool) {
        let mon_b = if is_dark { 1.15 } else { 0.96 };
        // 4 Studio IDE monitors: atlas row 0, tile (idx * 128, 0, 128, 96) out of 512x256
        for (idx, (dx, dz, rot_deg)) in STUDIO_DESK_POSITIONS.iter().enumerate() {
            let dy = sample_terrain_y(*dx, *dz);
            let rad = rot_deg.to_radians();
            let center = Vec3::new(*dx + rad.sin() * 0.198, dy + 0.88, *dz + rad.cos() * 0.198);
            let u0 = (idx as f32) * 0.25;
            let u1 = u0 + 0.25;
            push_screen_quad(out, idxs, center, rad, 0.80, 0.38, u0, 0.0, u1, 96.0 / 256.0, mon_b);
        }

        // Cabin Calendar: atlas (0, 128, 128, 128)
        let cal_y = sample_terrain_y(-5.8, -5.2);
        let cal_center = Vec3::new(-5.8 + 0.046, cal_y + 1.02, -5.2 + 0.072);
        push_screen_quad(
            out,
            idxs,
            cal_center,
            32.0_f32.to_radians(),
            0.76,
            0.90,
            0.0,
            0.5,
            0.25,
            1.0,
            if is_dark { 0.82 } else { 0.95 },
        );

        // Arcade Kiosk cartridge screen: atlas (128, 128, 128, 128)
        let ak_y = sample_terrain_y(6.2, 2.2);
        let ak_rot = (-52.0_f32).to_radians();
        let ak_center = Vec3::new(6.2 - ak_rot.sin() * 0.432, ak_y + 0.99, 2.2 - ak_rot.cos() * 0.432);
        push_screen_quad(
            out,
            idxs,
            ak_center,
            ak_rot + PI,
            0.68,
            0.54,
            0.25,
            0.5,
            0.50,
            1.0,
            if is_dark { 1.15 } else { 0.95 },
        );
    }

    pub fn build_dynamic_geometry(
        &self,
        now_sec: f32,
        mood: &MoodState,
        grass_col: Vec3,
        cam_right: Vec3,
        cam_up: Vec3,
        mb: &mut MeshBuilder,
        fx_verts: &mut Vec<FxVertex>,
        fx_idxs: &mut Vec<u32>,
        fx_add_verts: &mut Vec<FxVertex>,
        fx_add_idxs: &mut Vec<u32>,
    ) {
        // 1. Sculpted 4-stage Goal Tree in garden planter (0.4, y, 5.2)
        let tree_base = Vec3::new(0.4, sample_terrain_y(0.4, 5.2) + 0.38, 5.2);
        let trunk_col = hex_to_linear(0x7A5438);
        let leaf_a = hex_to_linear(0x4BA862);
        let leaf_b = hex_to_linear(0x76CC78);
        let sakura_a = hex_to_linear(0xF498B3);
        let sakura_b = hex_to_linear(0xFFC2D4);
        let lantern_col = hex_to_linear(0xFFE08A);
        let cap_wood = hex_to_linear(0x5C3A24);

        let stage = self.plant_stage.min(3);
        let sway_z = (now_sec * 1.15).sin() * 0.018;
        let tree_xf = Mat4::from_translation(tree_base) * Mat4::from_rotation_z(sway_z);

        if stage == 0 {
            mb.add_cylinder(
                tree_xf * Mat4::from_translation(Vec3::new(0.0, 0.14, 0.0)),
                0.03,
                0.045,
                0.28,
                8,
                leaf_a,
                0.0,
                0.82,
                0.0,
            );
            for side in [-1.0f32, 1.0] {
                let lxf = tree_xf
                    * Mat4::from_translation(Vec3::new(side * 0.12, 0.28, 0.0))
                    * Mat4::from_rotation_z(-side * 0.42);
                mb.add_sphere(lxf, Vec3::new(0.18, 0.05, 0.09), 7, 10, leaf_b, 0.0, 0.78, 0.0);
            }
        } else {
            let sc = if stage == 1 { 0.68 } else if stage == 2 { 0.84 } else { 0.98 };
            mb.add_cylinder(
                tree_xf
                    * Mat4::from_translation(Vec3::new(0.0, 0.60 * sc, 0.0))
                    * Mat4::from_rotation_z(0.06),
                0.08 * sc,
                0.16 * sc,
                1.24 * sc,
                10,
                trunk_col,
                0.0,
                0.86,
                0.0,
            );
            for i in 0..3 {
                let a = (i as f32 / 3.0) * TAU + 0.4;
                let bxf = tree_xf
                    * Mat4::from_translation(Vec3::new(a.cos() * 0.24 * sc, 0.98 * sc, a.sin() * 0.24 * sc))
                    * Mat4::from_rotation_z(-a.cos() * 0.60)
                    * Mat4::from_rotation_x(a.sin() * 0.60);
                mb.add_cylinder(bxf, 0.038 * sc, 0.07 * sc, 0.72 * sc, 7, trunk_col, 0.0, 0.86, 0.0);
            }
            let crown_specs: [(f32, f32, f32, f32, Vec3); 8] = [
                (0.0, 1.48, 0.0, 0.50, if stage >= 2 { sakura_a } else { leaf_a }),
                (-0.44, 1.22, 0.20, 0.36, if stage >= 2 { sakura_b } else { leaf_b }),
                (0.44, 1.26, -0.18, 0.38, if stage >= 2 { sakura_a } else { leaf_b }),
                (0.16, 1.22, 0.40, 0.34, if stage >= 2 { sakura_b } else { leaf_a }),
                (-0.20, 1.32, -0.38, 0.33, if stage >= 2 { sakura_a } else { leaf_b }),
                (0.24, 1.66, -0.12, 0.32, if stage >= 2 { sakura_b } else { leaf_b }),
                (-0.22, 1.64, 0.14, 0.30, if stage >= 2 { sakura_a } else { leaf_b }),
                (0.0, 1.82, 0.04, 0.24, if stage >= 2 { sakura_b } else { leaf_b }),
            ];
            for (ox, oy, oz, rad, col) in crown_specs {
                let v_shade = 0.82 + ((oy - 1.20) / 0.65).clamp(0.0, 1.0) * 0.22;
                let pxf = tree_xf * Mat4::from_translation(Vec3::new(ox * sc, oy * sc, oz * sc));
                mb.add_sphere(
                    pxf,
                    Vec3::new(1.12, 0.78, 1.06) * (rad * sc),
                    8,
                    12,
                    col * v_shade,
                    0.0,
                    0.78,
                    0.0,
                );
            }
            // Crafted miniature hanging wish-lanterns
            if stage >= 2 {
                let n = if stage == 2 { 4 } else { 6 };
                for i in 0..n {
                    let a = (i as f32 / n as f32) * TAU + 0.35;
                    let lp = Vec3::new(
                        a.cos() * 0.58 * sc,
                        (0.94 + (i % 2) as f32 * 0.12) * sc,
                        a.sin() * 0.58 * sc,
                    );
                    let lxf = tree_xf * Mat4::from_translation(lp);
                    mb.add_cylinder(
                        lxf * Mat4::from_translation(Vec3::new(0.0, 0.155 * sc, 0.0)),
                        0.008 * sc,
                        0.008 * sc,
                        0.18 * sc,
                        6,
                        cap_wood,
                        0.0,
                        0.78,
                        0.0,
                    );
                    mb.add_cylinder(lxf, 0.056 * sc, 0.050 * sc, 0.145 * sc, 10, lantern_col, 1.4, 0.35, 0.0);
                    mb.add_cylinder(
                        lxf * Mat4::from_translation(Vec3::new(0.0, 0.075 * sc, 0.0)),
                        0.068 * sc,
                        0.068 * sc,
                        0.022 * sc,
                        10,
                        cap_wood,
                        0.0,
                        0.78,
                        0.0,
                    );
                    mb.add_cylinder(
                        lxf * Mat4::from_translation(Vec3::new(0.0, -0.075 * sc, 0.0)),
                        0.068 * sc,
                        0.068 * sc,
                        0.022 * sc,
                        10,
                        cap_wood,
                        0.0,
                        0.78,
                        0.0,
                    );
                    let l_world = lxf.transform_point3(Vec3::ZERO);
                    push_fx_quad(
                        fx_add_verts,
                        fx_add_idxs,
                        l_world,
                        cam_right,
                        cam_up,
                        0.23 * sc,
                        0.23 * sc,
                        [lantern_col.x, lantern_col.y, lantern_col.z, 0.42],
                        0.0,
                    );
                }
            }
            // Gently drifting sakura petals strictly around planter
            let petal_col = hex_to_linear(0xFFB8CC);
            for i in 0..8 {
                let speed = 0.20 + (i % 4) as f32 * 0.05;
                let phase = i as f32 * 0.78;
                let cyc = (now_sec * speed + phase * 0.14).rem_euclid(1.0);
                let a = now_sec * 0.65 + phase * 2.0;
                let rad = (0.45 + (i % 3) as f32 * 0.24) * (0.6 + cyc * 0.7);
                let pp = Vec3::new(0.4 + a.cos() * rad, tree_base.y + 2.0 - cyc * 1.9, 5.2 + a.sin() * rad);
                push_fx_quad(
                    fx_verts,
                    fx_idxs,
                    pp,
                    cam_right,
                    cam_up,
                    0.048,
                    0.032,
                    [petal_col.x, petal_col.y, petal_col.z, 0.88],
                    0.0,
                );
            }
        }

        // 2. Central workbench floating hologram rings & crystal (1.6, y, -1.6)
        let wb_y = sample_terrain_y(1.6, -1.6);
        let wb_base = Vec3::new(1.6, wb_y + 1.56, -1.6);
        let holo_col = hex_to_linear(0x38BDF8);
        let bob = (now_sec * 2.0).sin() * 0.06;
        mb.add_sphere(
            Mat4::from_translation(wb_base + Vec3::new(0.0, bob, 0.0)) * Mat4::from_rotation_y(now_sec * 0.9),
            Vec3::new(0.16, 0.24, 0.16),
            4,
            4,
            hex_to_linear(0xC4B5FD),
            1.35,
            0.15,
            0.7,
        );
        mb.add_torus(
            Mat4::from_translation(wb_base + Vec3::new(0.0, bob, 0.0))
                * Mat4::from_rotation_x(PI * 0.42)
                * Mat4::from_rotation_z(now_sec * 0.85),
            0.42,
            0.015,
            24,
            6,
            TAU,
            hex_to_linear(0x67E8F9),
            1.2,
            0.2,
            0.5,
        );
        mb.add_torus(
            Mat4::from_translation(wb_base + Vec3::new(0.0, bob * 0.6, 0.0))
                * Mat4::from_rotation_x(PI * 0.28)
                * Mat4::from_rotation_z(-now_sec * 0.6),
            0.54,
            0.011,
            28,
            5,
            TAU,
            hex_to_linear(0xA78BFA),
            0.95,
            0.2,
            0.5,
        );

        // 3. Radio beacon orb (-6.8, y, 1.8) + unread DM indicator
        let radio_col = if self.unread_dm > 0 {
            if (now_sec * 3.8).sin() > 0.0 {
                hex_to_linear(0x22D3EE)
            } else {
                hex_to_linear(0xFB7185)
            }
        } else {
            match self.radio_state.as_str() {
                "online" => hex_to_linear(0x22C55E),
                "busy" => hex_to_linear(0x3B82F6),
                "waiting" => hex_to_linear(0xF59E0B),
                _ => hex_to_linear(0x94A3B8),
            }
        };
        let radio_top = Vec3::new(-6.8, sample_terrain_y(-6.8, 1.8) + 2.24, 1.8);
        mb.add_sphere(Mat4::from_translation(radio_top), Vec3::splat(0.11), 8, 12, radio_col, if self.unread_dm > 0 { 1.7 } else { 1.25 }, 0.2, 0.7);
        push_fx_quad(
            fx_add_verts,
            fx_add_idxs,
            radio_top,
            cam_right,
            cam_up,
            0.30 + (now_sec * 3.0).sin().abs() * 0.12 + if self.unread_dm > 0 { 0.14 } else { 0.0 },
            0.30 + (now_sec * 3.0).sin().abs() * 0.12 + if self.unread_dm > 0 { 0.14 } else { 0.0 },
            [radio_col.x, radio_col.y, radio_col.z, if self.unread_dm > 0 { 0.65 } else { 0.40 }],
            0.0,
        );
        if self.unread_dm > 0 {
            for i in 0..3 {
                let ph = (now_sec * 0.65 + i as f32 * 0.42).rem_euclid(1.25);
                let a = now_sec * 1.9 + i as f32 * 2.09;
                let mp = radio_top + Vec3::new(a.cos() * 0.18, 0.12 + ph * 0.78, a.sin() * 0.18);
                push_fx_quad(
                    fx_add_verts,
                    fx_add_idxs,
                    mp,
                    cam_right,
                    cam_up,
                    0.068,
                    0.052,
                    [0.35, 0.90, 1.0, (1.0 - ph / 1.25) * 0.9],
                    0.0,
                );
            }
        }

        // 4. Corkboard sticky notes (-6.3, y, -2.5) + pending proposal alert orb
        let cb_y = sample_terrain_y(-6.3, -2.5);
        let cb_base = Vec3::new(-6.22, cb_y + 0.92, -2.42);
        for (i, (col_name, done)) in self.notes.iter().take(6).enumerate() {
            let nc = match col_name.as_str() {
                "teal" => hex_to_linear(0x81E6D9),
                "coral" => hex_to_linear(0xFEB2B2),
                "lavender" => hex_to_linear(0xD6BCFA),
                _ => hex_to_linear(0xFBD38D),
            };
            let row = (i / 3) as f32;
            let col = (i % 3) as f32;
            let p = cb_base + Vec3::new((col - 1.0) * 0.28, (0.5 - row) * 0.28, 0.14);
            let xf = Mat4::from_translation(p)
                * Mat4::from_rotation_y(52.0_f32.to_radians())
                * Mat4::from_rotation_z(((i % 3) as f32 - 1.0) * 0.08);
            mb.add_box(xf, Vec3::new(0.11, 0.11, 0.012), if *done { nc * 0.65 } else { nc }, 0.05, 0.85, 0.0);
        }
        if self.pending_proposals > 0 {
            let alert_pos = Vec3::new(-6.3, cb_y + 1.78, -2.5);
            let pulse = 0.88 + (now_sec * 4.2).sin().abs() * 0.25;
            let alert_col = hex_to_linear(0xFB7185);
            mb.add_sphere(Mat4::from_translation(alert_pos), Vec3::splat(0.11 * pulse), 8, 10, alert_col, 1.8, 0.2, 0.7);
            push_fx_quad(
                fx_add_verts,
                fx_add_idxs,
                alert_pos,
                cam_right,
                cam_up,
                0.38 * pulse,
                0.38 * pulse,
                [alert_col.x, alert_col.y, alert_col.z, 0.58],
                0.0,
            );
        }

        // 5. Meeting Pavilion holographic agenda/chat projection (-4.4, y, 4.5)
        let mp_y = sample_terrain_y(-4.4, 4.5);
        let mp_base = Vec3::new(-4.4, mp_y + 1.24, 4.5);
        let mp_active = self.unread_lobby > 0;
        let mp_bob = (now_sec * (if mp_active { 2.8 } else { 1.7 })).sin() * 0.05;
        let mp_col = if mp_active {
            hex_to_linear(0xFBBF24)
        } else {
            hex_to_linear(0x38BDF8)
        };
        let mp_ring2 = if mp_active {
            hex_to_linear(0xFB923C)
        } else {
            hex_to_linear(0xA78BFA)
        };
        mb.add_sphere(
            Mat4::from_translation(mp_base + Vec3::new(0.0, mp_bob, 0.0)) * Mat4::from_rotation_y(now_sec * 0.85),
            Vec3::new(0.13, 0.19, 0.13),
            5,
            6,
            mp_col,
            if mp_active { 1.85 } else { 1.25 },
            0.15,
            0.72,
        );
        mb.add_torus(
            Mat4::from_translation(mp_base + Vec3::new(0.0, mp_bob * 0.7, 0.0))
                * Mat4::from_rotation_x(PI * 0.45)
                * Mat4::from_rotation_z(now_sec * 0.9),
            0.40,
            0.015,
            24,
            6,
            TAU,
            mp_col,
            if mp_active { 1.55 } else { 1.15 },
            0.2,
            0.5,
        );
        mb.add_torus(
            Mat4::from_translation(mp_base + Vec3::new(0.0, -0.04 + mp_bob * 0.4, 0.0))
                * Mat4::from_rotation_x(PI * 0.28)
                * Mat4::from_rotation_z(-now_sec * 0.65),
            0.54,
            0.012,
            28,
            5,
            TAU,
            mp_ring2,
            if mp_active { 1.3 } else { 0.95 },
            0.2,
            0.5,
        );
        for i in 0..6 {
            let speed = if mp_active { 0.75 } else { 0.42 };
            let ph = (now_sec * speed + i as f32 * 0.28).rem_euclid(1.3);
            let a = now_sec * 1.4 + i as f32 * (TAU / 6.0);
            let rad = 0.24 + (i % 3) as f32 * 0.09;
            let ep = Vec3::new(-4.4 + a.cos() * rad, mp_y + 0.95 + ph * 0.85, 4.5 + a.sin() * rad);
            push_fx_quad(
                fx_add_verts,
                fx_add_idxs,
                ep,
                cam_right,
                cam_up,
                0.044,
                0.044,
                [mp_col.x, mp_col.y, mp_col.z, (1.0 - ph / 1.3) * if mp_active { 0.85 } else { 0.52 }],
                0.0,
            );
        }

        // 5b. Lazy rising translucent cream smoke puffs from Cabin stone chimney
        let smoke_col = hex_to_linear(0xF7F1E6);
        for i in 0..6 {
            let phase = i as f32 / 6.0;
            let speed = 0.20 + (i % 3) as f32 * 0.03;
            let drift_x = 0.45 + (i % 2) as f32 * 0.25;
            let drift_z = -0.25 - (i % 3) as f32 * 0.14;
            let cyc = (now_sec * speed + phase).rem_euclid(1.0);
            let sway = (now_sec * 1.1 + phase * TAU).sin() * 0.14 * cyc;
            let sp = Vec3::new(
                self.chimney_top.x + drift_x * cyc + sway,
                self.chimney_top.y + cyc * 2.15,
                self.chimney_top.z + drift_z * cyc + sway * 0.6,
            );
            let r = 0.18 * (0.55 + cyc * 1.85);
            let alpha = (cyc * PI).sin() * 0.34;
            push_fx_quad(
                fx_verts,
                fx_idxs,
                sp,
                cam_right,
                cam_up,
                r,
                r,
                [smoke_col.x, smoke_col.y, smoke_col.z, alpha],
                4.0,
            );
        }

        // 5c. 11 Soft additive light halos (lamps, pier lanterns, meeting pavilion & workbench)
        let halo_a = (mood.halo_opacity * 0.65).clamp(0.05, 0.72);
        let warm_halo = hex_to_linear(0xFFD480);
        let halo_defs: [(f32, f32, f32, Vec3, f32); 11] = [
            (-2.36, sample_terrain_y(-2.6, -1.2) + 1.56, -1.2, warm_halo, 0.68),
            (2.84, sample_terrain_y(2.6, -0.8) + 1.56, -0.8, warm_halo, 0.68),
            (-2.56, sample_terrain_y(-2.8, 2.2) + 1.56, 2.2, warm_halo, 0.68),
            (3.04, sample_terrain_y(2.8, 2.6) + 1.56, 2.6, warm_halo, 0.68),
            (-1.16, sample_terrain_y(-1.4, 6.2) + 1.56, 6.2, warm_halo, 0.68),
            (2.44, sample_terrain_y(2.2, 5.4) + 1.56, 5.4, warm_halo, 0.68),
            (-1.04, 0.65, 11.45, warm_halo, 0.56),
            (1.04, 0.65, 11.45, warm_halo, 0.56),
            (-4.4, mp_y + 1.94, 4.5, warm_halo, 0.78),
            (-4.4, mp_y + 1.24, 4.5, mp_col, if mp_active { 1.05 } else { 0.80 }),
            (1.6, wb_y + 1.56, -1.6, holo_col, 0.90),
        ];
        for (hx, hy, hz, col, half_sz) in halo_defs {
            push_fx_quad(
                fx_add_verts,
                fx_add_idxs,
                Vec3::new(hx, hy, hz),
                cam_right,
                cam_up,
                half_sz,
                half_sz,
                [col.x, col.y, col.z, halo_a],
                0.0,
            );
        }

        // 6. Stylized drifting clouds
        for i in 0..8 {
            let ang = (i as f32 / 8.0) * TAU + now_sec * (0.014 + (i % 3) as f32 * 0.005);
            let rad = 26.0 + (i % 3) as f32 * 8.0;
            let base = Vec3::new(ang.cos() * rad, 13.5 + (i % 3) as f32 * 2.6, ang.sin() * rad);
            let cxf = Mat4::from_translation(base) * Mat4::from_rotation_y(-ang);
            mb.add_sphere(cxf, Vec3::new(2.2, 1.0, 1.35), 7, 10, mood.cloud_color, 0.14, 0.94, 0.0);
            mb.add_sphere(
                cxf * Mat4::from_translation(Vec3::new(-1.5, -0.2, 0.15)),
                Vec3::new(1.35, 0.72, 1.05),
                6,
                9,
                mood.cloud_color,
                0.14,
                0.94,
                0.0,
            );
            mb.add_sphere(
                cxf * Mat4::from_translation(Vec3::new(1.4, -0.15, -0.15)),
                Vec3::new(1.45, 0.80, 1.10),
                6,
                9,
                mood.cloud_color,
                0.14,
                0.94,
                0.0,
            );
        }

        // 7. Lush soft 2-blade meadow grass tufts & pastel wildflowers
        let wind = (now_sec * 1.9).sin() * 0.04;
        for item in &self.meadow {
            if item.is_flower {
                mb.add_sphere(
                    Mat4::from_translation(item.pos + Vec3::new(0.0, 0.075, 0.0)),
                    Vec3::new(0.062, 0.030, 0.062) * item.scale,
                    5,
                    7,
                    item.color,
                    0.06,
                    0.68,
                    0.0,
                );
            } else {
                mb.add_grass_tuft(item.pos, item.scale, item.yaw + wind, grass_col);
            }
        }

        // 8. Tap-to-move expanding plaza ripples
        for r in &self.ripples {
            let p = (r.age / r.max_age).clamp(0.0, 1.0);
            let rad = 0.24 + p * 0.82;
            push_fx_quad(
                fx_verts,
                fx_idxs,
                r.pos,
                Vec3::X,
                Vec3::Z,
                rad,
                rad,
                [r.color.x, r.color.y, r.color.z, (1.0 - p) * 0.9],
                1.0,
            );
        }

        // 9. Night fireflies (additive) & sunlit motes (alpha)
        if mood.firefly_opacity > 0.02 {
            for (x, y, z, ph) in &self.fireflies {
                let fy = y + (now_sec * 1.3 + ph).sin() * 0.22;
                let glow = 0.55 + 0.45 * (now_sec * 2.6 + ph).sin();
                push_fx_quad(
                    fx_add_verts,
                    fx_add_idxs,
                    Vec3::new(*x, fy, *z),
                    cam_right,
                    cam_up,
                    0.18,
                    0.18,
                    [mood.firefly_color.x, mood.firefly_color.y, mood.firefly_color.z, mood.firefly_opacity * glow],
                    0.0,
                );
            }
        }
        if mood.mote_opacity > 0.02 {
            for (x, y, z, ph) in &self.motes {
                let my = y + (now_sec * 0.75 + ph).sin() * 0.16;
                push_fx_quad(
                    fx_verts,
                    fx_idxs,
                    Vec3::new(*x, my, *z),
                    cam_right,
                    cam_up,
                    0.11,
                    0.11,
                    [1.0, 0.97, 0.88, mood.mote_opacity],
                    0.0,
                );
            }
        }
    }
}
