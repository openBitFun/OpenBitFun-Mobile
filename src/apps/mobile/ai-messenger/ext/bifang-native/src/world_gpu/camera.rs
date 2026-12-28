//! Orbit/follow/closeup camera rig with 2.25s cinematic startup swoop.
//! Ported from `world-scene/engine/CameraRig.ts`.

use glam::{Mat4, Vec3};

use super::nav::SceneSpace;

pub const INTRO_START_AZ: f32 = 1.52;
pub const INTRO_START_EL: f32 = 0.94;
pub const INTRO_START_DIST: f32 = 18.4;
pub const INTRO_END_AZ: f32 = 0.62;
pub const INTRO_END_EL: f32 = 0.44;
pub const INTRO_END_DIST: f32 = 8.4;
pub const INTRO_DURATION: f32 = 2.25;

pub const CABIN_START_AZ: f32 = 0.68;
pub const CABIN_START_EL: f32 = 0.62;
pub const CABIN_START_DIST: f32 = 15.8;
pub const CABIN_END_AZ: f32 = 0.22;
pub const CABIN_END_EL: f32 = 0.42;
pub const CABIN_END_DIST: f32 = 12.6;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CameraMode {
    Follow,
    Aerial,
    Closeup,
    Focus,
    Phone,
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
            smooth_target: Vec3::new(0.25, 0.72, -0.15),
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

impl CameraRig {
    pub fn set_scene_space(&mut self, space: SceneSpace) {
        if self.scene_space == space {
            return;
        }
        self.scene_space = space;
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
                self.smooth_target = Vec3::new(0.25, 0.72, -0.15);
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
        self.mode = mode;
        match (self.scene_space, mode) {
            (_, CameraMode::Phone) => {
                self.target_elevation = 0.16;
                self.target_distance = 2.65;
            }
            (_, CameraMode::Creator) => {
                self.target_azimuth = 0.26;
                self.target_elevation = 0.11;
                self.target_distance = 3.45;
            }
            (_, CameraMode::CreatorFace) => {
                self.target_azimuth = 0.26;
                self.target_elevation = 0.08;
                self.target_distance = 2.65;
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
    pub fn update(&mut self, dt: f32, width: f32, height: f32, bifang_pos: Vec3) -> bool {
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
                    Vec3::new(0.25, 0.72, -0.15).lerp(bifang_pos + Vec3::new(0.0, 0.42, 0.0), 0.45),
                ),
                SceneSpace::Island => (
                    INTRO_START_EL,
                    INTRO_START_DIST,
                    INTRO_END_AZ,
                    INTRO_END_EL,
                    INTRO_END_DIST,
                    Vec3::new(0.0, 0.45, -0.3),
                    bifang_pos + Vec3::new(0.0, 0.45, 0.0),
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
                (_, CameraMode::Phone) => bifang_pos + Vec3::new(0.0, 0.68, 0.0),
                (_, CameraMode::Creator) => bifang_pos + Vec3::new(0.0, 0.56, 0.0),
                (_, CameraMode::CreatorFace) => bifang_pos + Vec3::new(0.0, 0.78, 0.0),
                (SceneSpace::Cabin, CameraMode::Aerial) => Vec3::new(0.25, 0.72, -0.15),
                (SceneSpace::Cabin, CameraMode::Closeup) => bifang_pos + Vec3::new(0.0, 0.16, 0.0),
                (SceneSpace::Cabin, CameraMode::Focus) => self.focus_pos + Vec3::new(0.0, 0.56, 0.0),
                (SceneSpace::Cabin, CameraMode::Follow) => {
                    Vec3::new(0.18, 0.82, -0.05).lerp(bifang_pos + Vec3::new(0.0, 0.42, 0.0), 0.22)
                }
                (SceneSpace::Island, CameraMode::Aerial) => Vec3::new(0.0, 0.4, -0.4),
                (SceneSpace::Island, CameraMode::Closeup) => bifang_pos + Vec3::new(0.0, 0.2, 0.0),
                (SceneSpace::Island, CameraMode::Focus) => self.focus_pos + Vec3::new(0.0, 0.56, 0.0),
                (SceneSpace::Island, CameraMode::Follow) => bifang_pos + Vec3::new(0.0, 0.45, 0.0),
            };
            let lerp_k = if matches!(self.mode, CameraMode::Closeup | CameraMode::Phone | CameraMode::Creator | CameraMode::CreatorFace) {
                12.5
            } else {
                7.5
            };
            self.smooth_target = self.smooth_target.lerp(desired, 1.0 - (-lerp_k * dt).exp());
        }

        let aspect = width / height.max(1.0);
        let fov_deg = if aspect < 0.75 && !matches!(self.mode, CameraMode::Creator | CameraMode::CreatorFace) {
            48.0_f32
        } else if matches!(self.mode, CameraMode::CreatorFace) {
            34.0_f32
        } else if matches!(self.mode, CameraMode::Creator | CameraMode::Closeup | CameraMode::Phone) {
            36.0_f32
        } else {
            42.0_f32
        };
        let eff_dist = if aspect < 0.75 && !matches!(self.mode, CameraMode::Closeup | CameraMode::Phone | CameraMode::Creator | CameraMode::CreatorFace) {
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

        if !matches!(self.mode, CameraMode::Closeup | CameraMode::Phone) {
            let top_safe = 0.08_f32;
            let center_y = top_safe + ((self.smooth_visible_ratio - top_safe) * 0.52).max(0.22);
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
    fn intro_swoop_reaches_mid_and_settles() {
        let mut cam = CameraRig::default();
        cam.arm_intro();
        cam.play_intro();
        let target = Vec3::new(-0.6, 0.4, 1.8);
        let mut saw_mid = false;
        for _ in 0..80 {
            if cam.update(0.04, 390.0, 844.0, target) {
                saw_mid = true;
            }
        }
        assert!(saw_mid);
        assert!(!cam.intro_active);
        assert!(cam.project_screen(target).is_some());
    }
}
