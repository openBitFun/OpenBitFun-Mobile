//! Orbit/follow/closeup camera rig with 2.25s cinematic startup swoop.
//! Ported from `world-scene/engine/CameraRig.ts`.

use glam::{Mat4, Vec3};

use super::nav::{CABIN_PLAYER_SPAWN, SceneSpace};

pub const INTRO_START_AZ: f32 = 1.52;
pub const INTRO_START_EL: f32 = 0.94;
pub const INTRO_START_DIST: f32 = 18.4;
// Keep the flowering planter outside the pair's sightline on arrival.
pub const INTRO_END_AZ: f32 = 0.77;
pub const INTRO_END_EL: f32 = 0.43;
pub const INTRO_END_DIST: f32 = 10.5;
pub const INTRO_DURATION: f32 = 2.25;

pub const CABIN_START_AZ: f32 = 0.68;
pub const CABIN_START_EL: f32 = 0.62;
pub const CABIN_START_DIST: f32 = 15.5;
// Look diagonally across the rug. This puts the porch further down
// the screen without hiding the desk behind the door frame.
pub const CABIN_END_AZ: f32 = 0.438;
pub const CABIN_END_EL: f32 = 0.58;
pub const CABIN_END_DIST: f32 = 11.5;
const CABIN_CENTER: Vec3 = Vec3::new(0.39, 1.06, 0.335);
const CABIN_OVERVIEW_DIST: f32 = 12.6;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CameraMode {
    Follow,
    Aerial,
    Closeup,
    Focus,
    Creator,
    CreatorFace,
}

impl CameraMode {
    pub fn from_str(s: &str) -> Self {
        match s {
            "aerial" => Self::Aerial,
            "closeup" => Self::Closeup,
            "focus" => Self::Focus,
            "creator" => Self::Creator,
            "creator-face" => Self::CreatorFace,
            _ => Self::Follow,
        }
    }
}

pub struct CameraRig {
    pub mode: CameraMode,
    pub scene_space: SceneSpace,
    azimuth: f32,
    target_azimuth: f32,
    elevation: f32,
    target_elevation: f32,
    distance: f32,
    target_distance: f32,
    visible_ratio: f32,
    smooth_visible_ratio: f32,
    overview_blend: f32,
    pair_padding: f32,
    smooth_target: Vec3,
    focus_pos: Vec3,
    intro_armed: bool,
    intro_active: bool,
    intro_elapsed: f32,
    intro_start_az: f32,
    intro_mid_fired: bool,
    cam_pos: Vec3,
    view: Mat4,
    proj: Mat4,
    vp: Mat4,
    inv_vp: Mat4,
}

impl Default for CameraRig {
    fn default() -> Self {
        Self {
            mode: CameraMode::Follow,
            scene_space: SceneSpace::Cabin,
            azimuth: CABIN_END_AZ,
            target_azimuth: CABIN_END_AZ,
            elevation: CABIN_END_EL,
            target_elevation: CABIN_END_EL,
            distance: CABIN_END_DIST,
            target_distance: CABIN_END_DIST,
            visible_ratio: 0.92,
            smooth_visible_ratio: 0.92,
            overview_blend: 0.0,
            pair_padding: 0.0,
            smooth_target: CABIN_CENTER,
            focus_pos: Vec3::ZERO,
            intro_armed: true,
            intro_active: false,
            intro_elapsed: 0.0,
            intro_start_az: CABIN_START_AZ,
            intro_mid_fired: false,
            cam_pos: Vec3::new(2.6, 3.8, 6.2),
            view: Mat4::IDENTITY,
            proj: Mat4::IDENTITY,
            vp: Mat4::IDENTITY,
            inv_vp: Mat4::IDENTITY,
        }
    }
}

fn damp(current: f32, target: f32, lambda: f32, dt: f32) -> f32 {
    current + (target - current) * (1.0 - (-lambda * dt).exp())
}

fn cabin_target(player: Vec3) -> Vec3 {
    // Keep a little parallax, but don't lose either side of the room
    // when the player walks over to the opposite wall.
    CABIN_CENTER + (player - CABIN_PLAYER_SPAWN).clamp_length_max(1.4) * 0.09
}

// Minimum dolly distance for the three outermost interaction points at
// the resting angle. Keep 6% on each side for taps. Fit the resting shot
// only so panning, walking or pinching never drives a compensating zoom.
fn cabin_follow_distance(aspect: f32, tan_half_fov: f32) -> f32 {
    let (s, c) = CABIN_END_AZ.sin_cos();
    let (up, flat) = CABIN_END_EL.sin_cos();
    let right = Vec3::new(c, 0.0, -s);
    let eye = Vec3::new(s * flat, up, c * flat);
    let half_width = 0.88 * tan_half_fov * aspect.max(0.25);
    let mut distance = CABIN_END_DIST;
    for point in [
        Vec3::new(-2.45, 0.98, 1.15),  // mirror
        Vec3::new(2.36, 2.02, -2.54),  // nameplate
        Vec3::new(3.37, 1.58, 0.81),   // open door
    ] {
        let offset = point - CABIN_CENTER;
        distance = distance.max(offset.dot(eye) + offset.dot(right).abs() / half_width);
    }
    distance
}

impl CameraRig {
    pub fn set_scene_space(&mut self, space: SceneSpace) {
        if self.scene_space == space {
            return;
        }
        self.scene_space = space;
        self.pair_padding = 0.0;
        self.overview_blend = 0.0;
        self.intro_armed = false;
        self.intro_active = false;
        self.mode = CameraMode::Follow;
        match space {
            SceneSpace::Cabin => {
                self.azimuth = CABIN_END_AZ;
                self.target_azimuth = CABIN_END_AZ;
                self.elevation = CABIN_END_EL;
                self.target_elevation = CABIN_END_EL;
                self.distance = CABIN_END_DIST;
                self.target_distance = CABIN_END_DIST;
                self.smooth_target = CABIN_CENTER;
            }
            SceneSpace::Island => {
                self.azimuth = INTRO_END_AZ;
                self.target_azimuth = INTRO_END_AZ;
                self.elevation = INTRO_END_EL;
                self.target_elevation = INTRO_END_EL;
                self.distance = INTRO_END_DIST;
                self.target_distance = INTRO_END_DIST;
                self.smooth_target = Vec3::new(-0.6, 0.72, 1.8);
            }
        }
    }

    pub fn arm_intro(&mut self) {
        let (s_az, s_el, s_d, tgt) = match self.scene_space {
            SceneSpace::Cabin => (CABIN_START_AZ, CABIN_START_EL, CABIN_START_DIST, Vec3::new(0.25, 0.72, -0.15)),
            SceneSpace::Island => (INTRO_START_AZ, INTRO_START_EL, INTRO_START_DIST, Vec3::new(0.0, 0.45, -0.3)),
        };
        self.intro_armed = true;
        self.intro_active = false;
        self.intro_elapsed = 0.0;
        self.intro_mid_fired = false;
        self.azimuth = s_az;
        self.target_azimuth = s_az;
        self.intro_start_az = s_az;
        self.elevation = s_el;
        self.target_elevation = s_el;
        self.distance = s_d;
        self.target_distance = s_d;
        self.smooth_target = tgt;
    }

    pub fn play_intro(&mut self) {
        if matches!(self.mode, CameraMode::Creator | CameraMode::CreatorFace) {
            self.intro_armed = false;
            self.intro_active = false;
            return;
        }
        self.intro_armed = false;
        self.intro_active = true;
        self.intro_elapsed = 0.0;
        self.intro_mid_fired = false;
        self.intro_start_az = self.azimuth;
    }

    pub fn cancel_intro(&mut self) {
        if !self.intro_armed && !self.intro_active {
            return;
        }
        self.intro_armed = false;
        self.intro_active = false;
        self.target_azimuth = self.azimuth;
        self.target_elevation = self.elevation;
        self.target_distance = self.distance;
    }

    pub fn set_immediate_follow(&mut self) {
        if matches!(self.mode, CameraMode::Creator | CameraMode::CreatorFace) {
            self.intro_armed = false;
            self.intro_active = false;
            return;
        }
        self.intro_armed = false;
        self.intro_active = false;
        let (az, el, d) = match self.scene_space {
            SceneSpace::Cabin => (CABIN_END_AZ, CABIN_END_EL, CABIN_END_DIST),
            SceneSpace::Island => (INTRO_END_AZ, INTRO_END_EL, INTRO_END_DIST),
        };
        self.azimuth = az;
        self.target_azimuth = az;
        self.elevation = el;
        self.target_elevation = el;
        self.distance = d;
        self.target_distance = d;
    }

    pub fn set_mode(&mut self, mode: CameraMode) {
        self.cancel_intro();
        // The fitting room sets its own azimuth. Don't carry that angle
        // into the cabin, or reset a user orbit after a normal closeup.
        if self.scene_space == SceneSpace::Cabin && mode == CameraMode::Follow
            && matches!(self.mode, CameraMode::Creator | CameraMode::CreatorFace)
        {
            self.target_azimuth = CABIN_END_AZ;
        }
        self.mode = mode;
        match (self.scene_space, mode) {
            (_, CameraMode::Creator) => {
                self.target_azimuth = 0.26;
                self.target_elevation = 0.11;
                self.target_distance = 6.40;
            }
            (_, CameraMode::CreatorFace) => {
                self.target_azimuth = 0.26;
                self.target_elevation = 0.06;
                self.target_distance = 2.92;
            }
            (SceneSpace::Cabin, CameraMode::Aerial) => {
                self.target_elevation = 0.78;
                self.target_distance = 13.8;
            }
            (SceneSpace::Cabin, CameraMode::Closeup) => {
                self.target_elevation = 0.22;
                self.target_distance = 2.75;
            }
            (SceneSpace::Cabin, CameraMode::Focus) => {
                self.target_elevation = 0.34;
                self.target_distance = 5.4;
            }
            (SceneSpace::Cabin, CameraMode::Follow) => {
                self.target_elevation = CABIN_END_EL;
                self.target_distance = CABIN_END_DIST;
            }
            (SceneSpace::Island, CameraMode::Aerial) => {
                self.target_elevation = 0.92;
                self.target_distance = 17.6;
            }
            (SceneSpace::Island, CameraMode::Closeup) => {
                self.target_elevation = 0.24;
                self.target_distance = 3.2;
            }
            (SceneSpace::Island, CameraMode::Focus) => {
                self.target_elevation = 0.36;
                self.target_distance = 5.4;
            }
            (SceneSpace::Island, CameraMode::Follow) => {
                self.target_elevation = INTRO_END_EL;
                self.target_distance = INTRO_END_DIST;
            }
        }
    }

    pub fn set_visible_ratio(&mut self, ratio: f32) {
        self.visible_ratio = ratio.clamp(0.32, 0.96);
    }

    pub fn orbit(&mut self, dx: f32, dy: f32) {
        self.cancel_intro();
        if self.scene_space == SceneSpace::Cabin {
            self.target_azimuth = (self.target_azimuth - dx).clamp(-0.14, 1.32);
            self.target_elevation = (self.target_elevation + dy).clamp(0.20, 0.90);
        } else {
            self.target_azimuth -= dx;
            self.target_elevation = (self.target_elevation + dy).clamp(0.16, 1.18);
        }
    }

    pub fn zoom(&mut self, factor: f32) {
        self.cancel_intro();
        let (min_d, max_d) = match (self.scene_space, self.mode) {
            (SceneSpace::Cabin, CameraMode::Closeup) => (2.1, 14.5),
            (SceneSpace::Cabin, _) => (4.2, 16.0),
            (SceneSpace::Island, CameraMode::Closeup) => (2.4, 22.0),
            (SceneSpace::Island, _) => (3.4, 22.0),
        };
        self.target_distance = (self.target_distance * factor).clamp(min_d, max_d);
    }

    pub fn is_moving(&self) -> bool {
        self.intro_armed
            || self.intro_active
            || (self.azimuth - self.target_azimuth).abs() > 0.002
            || (self.elevation - self.target_elevation).abs() > 0.002
            || (self.distance - self.target_distance).abs() > 0.01
            || (self.visible_ratio - self.smooth_visible_ratio).abs() > 0.003
    }

    /// Apply the phone move after the normal rig. The underlying orbit,
    /// framing and zoom keep running and are intact on the return trip.
    pub(super) fn phone_view(&mut self, player: Vec3, progress: f32) {
        use super::motion::smooth;
        let t = smooth(0.0, 0.38, progress);
        if t == 0.0 {
            return;
        }
        // Rise over the crown before settling at eye height. Preserve the
        // viewing direction so the horizon never spins around the player.
        let forward = (self.smooth_target - self.cam_pos).normalize_or(Vec3::NEG_Z);
        let flat = Vec3::new(forward.x, 0.0, forward.z).normalize_or(Vec3::NEG_Z);
        let eye = player + Vec3::Y * 1.00;
        let travel = t * (1.85 - 0.85 * t);
        let clearance = smooth(0.0, 0.22, progress) * (1.0 - smooth(0.28, 0.48, progress));
        self.cam_pos = self.cam_pos.lerp(eye, travel) + Vec3::Y * (0.46 * clearance);
        let tilt = 0.08 + 0.24 * smooth(0.30, 0.72, progress);
        let gaze = forward.lerp(flat - tilt * Vec3::Y, t);
        self.view = Mat4::look_at_rh(self.cam_pos, self.cam_pos + gaze, Vec3::Y);
        self.proj.z_axis.y *= 1.0 - t;
        self.vp = self.proj * self.view;
        self.inv_vp = self.vp.inverse();
    }

    pub fn cam_pos(&self) -> Vec3 {
        self.cam_pos
    }

    pub fn view_proj(&self) -> Mat4 {
        self.vp
    }

    pub fn inv_view_proj(&self) -> Mat4 {
        self.inv_vp
    }

    pub fn right(&self) -> Vec3 {
        Vec3::new(self.view.x_axis.x, self.view.y_axis.x, self.view.z_axis.x)
            .normalize_or(Vec3::X)
    }

    pub fn up(&self) -> Vec3 {
        Vec3::new(self.view.x_axis.y, self.view.y_axis.y, self.view.z_axis.y)
            .normalize_or(Vec3::Y)
    }

    pub fn project_screen(&self, world_pos: Vec3) -> Option<(f32, f32)> {
        let clip = self.vp * world_pos.extend(1.0);
        if clip.w <= 0.001 {
            return None;
        }
        let ndc = clip.truncate() / clip.w;
        if ndc.z < 0.0 || ndc.z > 1.0 {
            return None;
        }
        Some((ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5))
    }

    /// Advances the camera and returns `true` on the single frame the intro hits 52%.
    pub fn update(&mut self, dt: f32, width: f32, height: f32, player: Vec3, buddy: Vec3) -> bool {
        let mut mid_event = false;
        self.smooth_visible_ratio = damp(self.smooth_visible_ratio, self.visible_ratio, 8.5, dt);

        if self.intro_armed {
            let (s_el, s_d, tgt) = match self.scene_space {
                SceneSpace::Cabin => (CABIN_START_EL, CABIN_START_DIST, Vec3::new(0.25, 0.72, -0.15)),
                SceneSpace::Island => (INTRO_START_EL, INTRO_START_DIST, Vec3::new(0.0, 0.45, -0.3)),
            };
            self.azimuth += dt * 0.035;
            if self.scene_space == SceneSpace::Cabin {
                self.azimuth = self.azimuth.clamp(-0.10, 1.15);
            }
            self.target_azimuth = self.azimuth;
            self.elevation = s_el;
            self.distance = s_d;
            self.smooth_target = tgt;
        } else if self.intro_active {
            let (s_el, s_d, e_az, e_el, e_d, start_tgt, end_tgt) = match self.scene_space {
                SceneSpace::Cabin => (
                    CABIN_START_EL,
                    CABIN_START_DIST,
                    CABIN_END_AZ,
                    CABIN_END_EL,
                    CABIN_END_DIST,
                    Vec3::new(0.25, 0.85, -0.20),
                    cabin_target(player),
                ),
                SceneSpace::Island => (
                    INTRO_START_EL,
                    INTRO_START_DIST,
                    INTRO_END_AZ,
                    INTRO_END_EL,
                    INTRO_END_DIST,
                    Vec3::new(0.0, 0.45, -0.3),
                    player + Vec3::new(0.0, 0.45, 0.0),
                ),
            };
            self.intro_elapsed += dt.min(0.05);
            let t = (self.intro_elapsed / INTRO_DURATION).clamp(0.0, 1.0);
            let e = 1.0 - (1.0 - t).powi(3);
            self.azimuth = self.intro_start_az + (e_az - self.intro_start_az) * e;
            self.elevation = s_el + (e_el - s_el) * e;
            self.distance = s_d + (e_d - s_d) * e;
            self.smooth_target = start_tgt.lerp(end_tgt, e);
            if t >= 0.52 && !self.intro_mid_fired {
                self.intro_mid_fired = true;
                mid_event = true;
            }
            if t >= 1.0 {
                self.intro_active = false;
                self.target_azimuth = e_az;
                self.target_elevation = e_el;
                self.target_distance = e_d;
            }
        } else {
            self.azimuth = damp(self.azimuth, self.target_azimuth, 10.0, dt);
            self.elevation = damp(self.elevation, self.target_elevation, 10.0, dt);
            self.distance = damp(self.distance, self.target_distance, 9.0, dt);

            let desired = match (self.scene_space, self.mode) {
                (_, CameraMode::Creator) => player + Vec3::Y * 0.61,
                (_, CameraMode::CreatorFace) => player + Vec3::Y * 0.985,
                (SceneSpace::Cabin, CameraMode::Aerial) => Vec3::new(0.25, 0.72, -0.15),
                // Frame the pair from their feet. A hop or the antenna's
                // secondary movement must not shake the camera.
                (_, CameraMode::Closeup) => player.lerp(buddy, 0.5) + Vec3::Y * 0.59,
                (SceneSpace::Cabin, CameraMode::Focus) => self.focus_pos + Vec3::new(0.0, 0.56, 0.0),
                (SceneSpace::Cabin, CameraMode::Follow) => {
                    cabin_target(player)
                }
                (SceneSpace::Island, CameraMode::Aerial) => Vec3::new(0.0, 0.4, -0.4),
                (SceneSpace::Island, CameraMode::Focus) => self.focus_pos + Vec3::new(0.0, 0.56, 0.0),
                (SceneSpace::Island, CameraMode::Follow) => player + Vec3::new(0.0, 0.45, 0.0),
            };
            let lerp_k = if matches!(self.mode, CameraMode::Closeup | CameraMode::Creator | CameraMode::CreatorFace) {
                12.5
            } else {
                7.5
            };
            self.smooth_target = self.smooth_target.lerp(desired, 1.0 - (-lerp_k * dt).exp());
        }

        let aerial = self.scene_space == SceneSpace::Island && self.mode == CameraMode::Aerial;
        self.overview_blend = damp(self.overview_blend, aerial as u8 as f32, 9.0, dt);
        let aspect = width / height.max(1.0);
        let fov_deg = if aspect < 0.75 && !matches!(self.mode, CameraMode::Creator | CameraMode::CreatorFace) {
            48.0_f32
        } else if matches!(self.mode, CameraMode::CreatorFace) {
            34.0_f32
        } else if matches!(self.mode, CameraMode::Creator | CameraMode::Closeup) {
            36.0_f32
        } else {
            42.0_f32
        };
        let creator = matches!(self.mode, CameraMode::Creator | CameraMode::CreatorFace);
        // The full-length preview also has a walking control under the toolbar.
        let creator_top = if self.mode == CameraMode::Creator { 0.183 } else { 0.166 };
        // Project their separation along the current camera axes. Reserve
        // room for the bob, the fur and the waving hand at phone widths.
        // Fit the default shot, then apply the user's own pinch factor.
        let close = self.mode == CameraMode::Closeup;
        let base = if self.scene_space == SceneSpace::Cabin { 2.75 } else { 3.2 };
        let padding = if close {
            let half = (buddy - player) * 0.5;
            let (s, c) = self.azimuth.sin_cos();
            let span = (half.x * c - half.z * s).abs() + 0.35;
            let depth = (half.x * s + half.z * c).abs();
            let half_fov = (fov_deg.to_radians() * 0.5).tan();
            let fit = (span / (aspect.max(0.22) * 0.87)).max(0.88) / half_fov + depth + 0.16;
            (fit - base).max(0.0)
        } else {
            0.0
        };
        self.pair_padding = damp(self.pair_padding, padding, if padding > self.pair_padding { 12.0 } else { 5.0 }, dt);
        let eff_dist = if close {
            self.distance + self.pair_padding * (self.distance / base).min(1.0)
        } else if creator {
            // The header and the drawer leave about one third of a phone for the model.
            self.distance * (0.33 / (self.visible_ratio - creator_top).clamp(0.20, 0.33))
        } else if self.scene_space == SceneSpace::Cabin && self.mode == CameraMode::Follow {
            let home = cabin_follow_distance(aspect, (fov_deg.to_radians() * 0.5).tan());
            home * (self.distance / CABIN_END_DIST)
        } else if self.scene_space == SceneSpace::Cabin && self.mode == CameraMode::Aerial {
            let half_fov = (fov_deg.to_radians() * 0.5).tan();
            let fit = 3.72 / (half_fov * aspect.max(0.25)) + 1.4;
            self.distance * (fit / CABIN_OVERVIEW_DIST).max(1.0)
        } else if self.scene_space == SceneSpace::Island
            && matches!(self.mode, CameraMode::Aerial | CameraMode::Follow)
        {
            // Blend the portrait fit as well as the distance to avoid snapping on map toggle.
            let fit = 13.9 / ((fov_deg.to_radians() * 0.5).tan() * aspect.clamp(0.30, 1.0));
            let follow = if aspect < 0.75 { 1.18 } else { 1.0 };
            self.distance * (follow + ((fit / 17.6).max(1.0) - follow) * self.overview_blend)
        } else if aspect < 0.75 && !matches!(self.mode, CameraMode::Closeup | CameraMode::Creator | CameraMode::CreatorFace) {
            self.distance * 1.18
        } else {
            self.distance
        };

        let cos_el = self.elevation.cos();
        self.cam_pos = Vec3::new(
            self.smooth_target.x + self.azimuth.sin() * cos_el * eff_dist,
            (self.smooth_target.y + self.elevation.sin() * eff_dist).max(0.55),
            self.smooth_target.z + self.azimuth.cos() * cos_el * eff_dist,
        );

        self.view = Mat4::look_at_rh(self.cam_pos, self.smooth_target, Vec3::Y);
        let mut proj = Mat4::perspective_rh(fov_deg.to_radians(), aspect, 0.2, 160.0);

        if !matches!(self.mode, CameraMode::Closeup) {
            let top_safe = 0.08_f32;
            let center_y = if creator {
                (creator_top + self.visible_ratio) * 0.5
            } else if self.scene_space == SceneSpace::Cabin && self.mode == CameraMode::Follow {
                // Center the cutaway at rest. Move slightly above the
                // midpoint when the keyboard covers the lower floor.
                0.5 - (0.92 - self.smooth_visible_ratio).max(0.0) * 0.54
            } else {
                top_safe + ((self.smooth_visible_ratio - top_safe) * 0.52).max(0.22)
            };
            // Positive ndc_shift moves the rendered island upward when veil/keyboard opens.
            let ndc_shift_y = (0.5 - center_y) * 2.0;
            proj.z_axis.y = -ndc_shift_y;
        }

        self.proj = proj;
        self.vp = self.proj * self.view;
        self.inv_vp = self.vp.inverse();
        mid_event
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn companion_portrait_frames_both_sides_and_allows_manual_zoom() {
        for space in [SceneSpace::Cabin, SceneSpace::Island] {
            for (w, h) in [(320., 844.), (390., 844.), (768., 1024.), (844., 390.)] {
                for side in [-1.0, 1.0] {
                    let mut cam = CameraRig::default();
                    cam.set_scene_space(space);
                    cam.set_immediate_follow();
                    cam.set_mode(CameraMode::Closeup);
                    cam.orbit(0.25, 0.0);
                    let player = Vec3::new(0., 0.02, 1.);
                    let buddy = player + Vec3::new(0.72 * side, 0., 0.14);
                    for _ in 0..60 {
                        cam.update(1.0 / 30.0, w, h, player, buddy);
                    }
                    for center in [player, buddy] {
                        for offset in [-0.31, 0.31] {
                            for y in [0., 1.25] {
                                let point = center + cam.right() * offset + Vec3::Y * y;
                                let (x, y) = cam.project_screen(point).unwrap();
                                assert!((0.03..0.97).contains(&x) && (0.05..0.95).contains(&y),
                                    "{space:?} {w}x{h} {x} {y}");
                            }
                        }
                    }
                    let dist = cam.cam_pos().distance(cam.smooth_target);
                    cam.zoom(0.82);
                    for _ in 0..30 {
                        cam.update(1.0 / 30.0, w, h, player, buddy);
                    }
                    assert!(cam.cam_pos().distance(cam.smooth_target) < dist);
                }
            }
        }
    }

    #[test]
    fn cabin_keeps_interactions_visible_and_pickable() {
        use super::super::nav::{PickHit, pick_world_with_player};
        let pet = Vec3::new(-0.82, 0.36, 0.52);
        for (w, h) in [
            (320.0, 896.0), (375.0, 812.0), (360.0, 800.0), (430.0, 932.0),
            (375.0, 667.0), (768.0, 1024.0), (1180.0, 820.0), (844.0, 390.0),
        ] {
            let mut cam = CameraRig::default();
            cam.set_immediate_follow();
            for _ in 0..40 {
                cam.update(0.05, w, h, CABIN_PLAYER_SPAWN, pet);
            }
            for (label, position) in [
                ("mirror", Vec3::new(-2.45, 0.98, 1.15)),
                ("bookshelf", Vec3::new(-2.52, 1.0, -1.65)),
                ("guestbook", Vec3::new(-0.05, 0.42, -0.45)),
                ("window", Vec3::new(0.0, 1.6, -2.75)),
                ("plant", Vec3::new(0.98, 0.88, -2.26)),
                ("workbench", Vec3::new(2.22, 1.09, -1.82)),
                ("doorplate", Vec3::new(2.36, 2.02, -2.54)),
                ("door", Vec3::new(3.37, 1.58, 0.81)),
                ("mailbox", Vec3::new(3.55, 1.09, 1.85)),
            ] {
                let (x, y) = cam.project_screen(position).unwrap();
                assert!((0.05..0.95).contains(&x) && (0.16..0.80).contains(&y), "{label} at {x}, {y}");
                let hit = pick_world_with_player(
                    SceneSpace::Cabin, x, y, cam.inv_view_proj(), cam.cam_pos(),
                    Some(CABIN_PLAYER_SPAWN), pet, &[],
                );
                assert_eq!(hit, PickHit::Landmark(label), "{label} at {w}x{h}");
            }
        }
    }

    #[test]
    fn cabin_entry_paths_frame_the_same_rug_and_preserve_manual_zoom() {
        let pet = Vec3::new(-0.82, 0.36, 0.52);
        let settle = |cam: &mut CameraRig| {
            for _ in 0..90 {
                cam.update(1.0 / 30.0, 390.0, 844.0, CABIN_PLAYER_SPAWN, pet);
            }
        };
        let mut cam = CameraRig::default();
        cam.set_immediate_follow();
        settle(&mut cam);
        let home = cam.cam_pos();
        let y = |x, y, z| cam.project_screen(Vec3::new(x, y, z)).unwrap().1;
        // On a phone the crown beam to front step should fill just over
        // half the screen. Check the standing avatar separately.
        let top = y(-3.23, 3.26, -2.91);
        let bottom = y(4.14, -0.30, 2.83);
        assert!((0.50..0.57).contains(&(bottom - top)), "{top}..{bottom}");
        assert!(((top + bottom) * 0.5 - 0.5).abs() < 0.025);
        assert!(y(0.68, 0.02, 1.03) - y(0.68, 1.28, 1.03) > 0.073);

        cam.arm_intro();
        cam.play_intro();
        settle(&mut cam);
        assert!(cam.cam_pos().abs_diff_eq(home, 0.001));
        cam.set_scene_space(SceneSpace::Island);
        cam.set_scene_space(SceneSpace::Cabin);
        settle(&mut cam);
        assert!(cam.cam_pos().abs_diff_eq(home, 0.001));
        cam.set_mode(CameraMode::CreatorFace);
        settle(&mut cam);
        cam.set_mode(CameraMode::Follow);
        settle(&mut cam);
        assert!(cam.cam_pos().abs_diff_eq(home, 0.001));
        cam.zoom(0.8);
        settle(&mut cam);
        let ratio = cam.cam_pos().distance(CABIN_CENTER) / home.distance(CABIN_CENTER);
        assert!((ratio - 0.8).abs() < 0.001);
    }

    #[test]
    fn cabin_keyboard_lifts_both_companions_clear_of_the_drawer() {
        let pet = Vec3::new(-0.82, 0.36, 0.52);
        for (w, h) in [(320.0, 896.0), (390.0, 844.0), (768.0, 1024.0)] {
            let mut cam = CameraRig::default();
            cam.set_immediate_follow();
            cam.set_visible_ratio(0.34);
            for _ in 0..60 {
                cam.update(1.0 / 30.0, w, h, CABIN_PLAYER_SPAWN, pet);
            }
            for point in [CABIN_PLAYER_SPAWN, CABIN_PLAYER_SPAWN + Vec3::Y * 1.30,
                          pet - Vec3::Y * 0.30, pet + Vec3::Y * 0.69] {
                let (_, y) = cam.project_screen(point).unwrap();
                assert!((0.08..0.34).contains(&y), "{point:?} at {y}");
            }
        }
    }

    #[test]
    fn island_overview_keeps_landmarks_and_far_ground_reachable() {
        use super::super::nav::{LANDMARK_ANCHORS, PickHit, pick_world_with_player, sample_walk_y};
        let player = Vec3::new(-0.6, 0.057, 1.8);
        for (w, h) in [(360.0, 800.0), (430.0, 932.0), (768.0, 1024.0)] {
            let mut cam = CameraRig::default();
            cam.set_scene_space(SceneSpace::Island);
            cam.set_immediate_follow();
            cam.set_mode(CameraMode::Aerial);
            for _ in 0..48 {
                cam.update(0.05, w, h, player, player - Vec3::X);
            }
            // Keep the whole shoreline, including the mooring, visible on tall phones.
            for i in 0..36 {
                let angle = std::f32::consts::TAU * i as f32 / 36.0;
                let shore = Vec3::new(angle.cos() * 12.6, -0.34, angle.sin() * 12.6);
                let (x, y) = cam.project_screen(shore).unwrap();
                assert!((0.01..0.99).contains(&x) && (0.10..0.94).contains(&y), "{x}, {y}");
            }
            for a in LANDMARK_ANCHORS {
                let pos = Vec3::new(a.x, sample_walk_y(a.x, a.z) + a.hit_height * 0.48, a.z);
                let (x, y) = cam.project_screen(pos).unwrap();
                assert!((0.02..0.98).contains(&x) && (0.15..0.90).contains(&y), "{} {x}, {y}", a.target);
                let hit = pick_world_with_player(
                    SceneSpace::Island, x, y, cam.inv_view_proj(), cam.cam_pos(),
                    Some(player), player - Vec3::X, &[],
                );
                assert_eq!(hit, PickHit::Landmark(a.target));
            }
            let (x, y) = cam.project_screen(Vec3::new(-2.0, sample_walk_y(-2.0, -7.5), -7.5)).unwrap();
            let hit = pick_world_with_player(
                SceneSpace::Island, x, y, cam.inv_view_proj(), cam.cam_pos(), Some(player), player - Vec3::X, &[],
            );
            assert!(matches!(hit, PickHit::Ground(_, z) if (z + 7.5).abs() < 0.1), "{hit:?}");
        }
    }

    #[test]
    fn creator_fits_between_toolbar_and_drawer() {
        for ratio in [0.45, 0.49, 0.56] {
            for mode in [CameraMode::CreatorFace, CameraMode::Creator] {
                let mut cam = CameraRig::default();
                cam.set_visible_ratio(ratio);
                cam.set_mode(mode);
                for _ in 0..40 {
                    cam.update(0.05, 390.0, 844.0, Vec3::ZERO, Vec3::ZERO);
                }
                let low = if mode == CameraMode::Creator { 0.0 } else { 0.76 };
                // Include the beret stem as well as the chin or feet.
                for y in [low, 1.24] {
                    let (_, sy) = cam.project_screen(Vec3::Y * y).unwrap();
                    assert!((0.16..ratio).contains(&sy), "{mode:?} at {sy} for {ratio}");
                }
            }
        }
    }

    #[test]
    fn intro_swoop_reaches_mid_and_settles() {
        let mut cam = CameraRig::default();
        cam.arm_intro();
        cam.play_intro();
        let target = Vec3::new(-0.6, 0.4, 1.8);
        let mut saw_mid = false;
        for _ in 0..80 {
            if cam.update(0.04, 390.0, 844.0, target, Vec3::ZERO) {
                saw_mid = true;
            }
        }
        assert!(saw_mid);
        assert!(!cam.intro_active);
        assert!(cam.project_screen(target).is_some());
    }
}
