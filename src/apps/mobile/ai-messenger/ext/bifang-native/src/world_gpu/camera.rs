//! Orbit/follow/closeup camera rig with 2.25s cinematic startup swoop.
//! Ported from `world-scene/engine/CameraRig.ts`.

use glam::{Mat4, Vec3};

pub const INTRO_START_AZ: f32 = 1.52;
pub const INTRO_START_EL: f32 = 0.94;
pub const INTRO_START_DIST: f32 = 18.4;
pub const INTRO_END_AZ: f32 = 0.62;
pub const INTRO_END_EL: f32 = 0.44;
pub const INTRO_END_DIST: f32 = 8.4;
pub const INTRO_DURATION: f32 = 2.25;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CameraMode {
    Follow,
    Aerial,
    Closeup,
    Focus,
}

impl CameraMode {
    pub fn from_str(s: &str) -> Self {
        match s {
            "aerial" => Self::Aerial,
            "closeup" => Self::Closeup,
            "focus" => Self::Focus,
            _ => Self::Follow,
        }
    }
}

pub struct CameraRig {
    pub mode: CameraMode,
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
            azimuth: INTRO_END_AZ,
            target_azimuth: INTRO_END_AZ,
            elevation: INTRO_END_EL,
            target_elevation: INTRO_END_EL,
            distance: INTRO_END_DIST,
            target_distance: INTRO_END_DIST,
            visible_ratio: 0.92,
            smooth_visible_ratio: 0.92,
            smooth_target: Vec3::new(-0.6, 0.72, 1.8),
            focus_pos: Vec3::ZERO,
            intro_armed: true,
            intro_active: false,
            intro_elapsed: 0.0,
            intro_start_az: INTRO_START_AZ,
            intro_mid_fired: false,
            cam_pos: Vec3::new(4.0, 6.0, 12.0),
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
    pub fn arm_intro(&mut self) {
        self.intro_armed = true;
        self.intro_active = false;
        self.intro_elapsed = 0.0;
        self.intro_mid_fired = false;
        self.azimuth = INTRO_START_AZ;
        self.target_azimuth = INTRO_START_AZ;
        self.intro_start_az = INTRO_START_AZ;
        self.elevation = INTRO_START_EL;
        self.target_elevation = INTRO_START_EL;
        self.distance = INTRO_START_DIST;
        self.target_distance = INTRO_START_DIST;
        self.smooth_target = Vec3::new(0.0, 0.45, -0.3);
    }

    pub fn play_intro(&mut self) {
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
        self.intro_armed = false;
        self.intro_active = false;
        self.azimuth = INTRO_END_AZ;
        self.target_azimuth = INTRO_END_AZ;
        self.elevation = INTRO_END_EL;
        self.target_elevation = INTRO_END_EL;
        self.distance = INTRO_END_DIST;
        self.target_distance = INTRO_END_DIST;
    }

    pub fn set_mode(&mut self, mode: CameraMode) {
        self.cancel_intro();
        self.mode = mode;
        match mode {
            CameraMode::Aerial => {
                self.target_elevation = 0.92;
                self.target_distance = 17.6;
            }
            CameraMode::Closeup => {
                self.target_elevation = 0.24;
                self.target_distance = 3.2;
            }
            CameraMode::Focus => {
                self.target_elevation = 0.36;
                self.target_distance = 5.4;
            }
            CameraMode::Follow => {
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
        self.target_azimuth -= dx;
        self.target_elevation = (self.target_elevation + dy).clamp(0.16, 1.18);
    }

    pub fn zoom(&mut self, factor: f32) {
        self.cancel_intro();
        let min_d = if self.mode == CameraMode::Closeup { 2.4 } else { 3.4 };
        self.target_distance = (self.target_distance * factor).clamp(min_d, 22.0);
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
            self.azimuth += dt * 0.045;
            self.target_azimuth = self.azimuth;
            self.elevation = INTRO_START_EL;
            self.distance = INTRO_START_DIST;
            self.smooth_target = Vec3::new(0.0, 0.45, -0.3);
        } else if self.intro_active {
            self.intro_elapsed += dt.min(0.05);
            let t = (self.intro_elapsed / INTRO_DURATION).clamp(0.0, 1.0);
            let e = 1.0 - (1.0 - t).powi(3);
            self.azimuth = self.intro_start_az + (INTRO_END_AZ - self.intro_start_az) * e;
            self.elevation = INTRO_START_EL + (INTRO_END_EL - INTRO_START_EL) * e;
            self.distance = INTRO_START_DIST + (INTRO_END_DIST - INTRO_START_DIST) * e;
            self.smooth_target = Vec3::new(0.0, 0.45, -0.3)
                .lerp(bifang_pos + Vec3::new(0.0, 0.45, 0.0), e);
            if t >= 0.52 && !self.intro_mid_fired {
                self.intro_mid_fired = true;
                mid_event = true;
            }
            if t >= 1.0 {
                self.intro_active = false;
                self.target_azimuth = INTRO_END_AZ;
                self.target_elevation = INTRO_END_EL;
                self.target_distance = INTRO_END_DIST;
            }
        } else {
            self.azimuth = damp(self.azimuth, self.target_azimuth, 10.0, dt);
            self.elevation = damp(self.elevation, self.target_elevation, 10.0, dt);
            self.distance = damp(self.distance, self.target_distance, 9.0, dt);

            let desired = match self.mode {
                CameraMode::Aerial => Vec3::new(0.0, 0.4, -0.4),
                CameraMode::Closeup => bifang_pos + Vec3::new(0.0, 0.2, 0.0),
                CameraMode::Focus => self.focus_pos + Vec3::new(0.0, 0.56, 0.0),
                CameraMode::Follow => bifang_pos + Vec3::new(0.0, 0.45, 0.0),
            };
            let lerp_k = if self.mode == CameraMode::Closeup { 12.0 } else { 7.5 };
            self.smooth_target = self.smooth_target.lerp(desired, 1.0 - (-lerp_k * dt).exp());
        }

        let aspect = width / height.max(1.0);
        let fov_deg = if aspect < 0.75 {
            48.0_f32
        } else if self.mode == CameraMode::Closeup {
            36.0_f32
        } else {
            42.0_f32
        };
        let eff_dist = if aspect < 0.75 && self.mode != CameraMode::Closeup {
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

        if self.mode != CameraMode::Closeup {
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
