use glam::{Mat4, Quat, Vec3, Vec4, vec3};

#[derive(Default)]
pub(crate) struct Motion {
    pub time: f32,
    pub travel: crate::travel::Travel,
    pub life: crate::life::Life,
    pub pet: f32,
    pub near: bool,
    pub zoom: f32,
    pub finger: [f32; 2],
    pub stroking: bool,
    pub pressure: f32,
    pub night: bool,
    pub sleeping: bool,
    pub rest: f32,
    pub ratio: Option<f32>,
    pub target_ratio: Option<f32>,
    pub orbit: [f32; 2],
    pub tint: Option<[f32; 3]>,
    pub smooth: bool,
    pub mood: Mood,
    pub celebrate: bool,
}

#[derive(Default, PartialEq)]
pub(crate) enum Mood {
    #[default]
    Idle,
    Working,
    Waiting,
    Done,
}

fn pulse(t: f32, a: f32, b: f32, c: f32) -> f32 {
    let ramp = |lo: f32, hi: f32| {
        let u = ((t - lo) / (hi - lo)).clamp(0.0, 1.0);
        u * u * (3.0 - 2.0 * u)
    };
    ramp(a, b) - ramp(b, c)
}

fn arc(t: f32, start: f32, end: f32) -> f32 {
    let u = (t - start) / (end - start);
    (4.0 * u * (1.0 - u)).max(0.)
}

// Matches world-scene/paws.ts. Keep palms rigid and vary only sleeve
// length. Zero matrices indicate tucked paws and skip both draw calls.
fn reach(body: Mat4, target: Mat4, side: f32, grip: [f32; 4]) -> [Mat4; 2] {
    let weight = grip[3];
    if weight <= 0.001 || target.x_axis.length_squared() < 1e-9 {
        return [Mat4::ZERO; 2];
    }
    let shoulder = body.transform_point3(vec3(side * 0.207, -0.115, 0.154));
    let delta =
        (target.transform_point3(Vec3::from_slice(&grip)) - shoulder).clamp_length_max(0.695);
    let wrist = shoulder + weight * delta;
    let direction = delta.normalize_or(Vec3::Z);
    let sleeve = Mat4::from_scale_rotation_translation(
        vec3(weight, weight, weight * delta.length()),
        Quat::from_rotation_arc(Vec3::Z, direction),
        shoulder,
    );
    let (_, rotation, _) = target.to_scale_rotation_translation();
    let paw = Mat4::from_scale_rotation_translation(Vec3::splat(weight), rotation, wrist);
    [sleeve, paw]
}

pub const FRAME_VECTORS: usize = 45;

impl Motion {
    pub fn visit(&mut self, place: crate::travel::Place, reduce: bool) {
        let start =
            if self.travel.place == crate::travel::Place::Cabin && self.travel.from.is_none() {
                self.life.pose().position
            } else {
                self.travel.pet()
            };
        if place != self.travel.place {
            self.life = Default::default();
            self.near = false;
            self.stroking = false;
        }
        self.travel.go(place, start, reduce);
    }
    pub fn advance(&mut self, dt: f32) {
        self.travel.advance(dt);
        self.time += dt;
        if !self.near {
            self.stroking = false;
        }
        self.pressure = (self.pressure + dt * if self.stroking { 9. } else { -4. }).clamp(0., 1.);
        self.pet = (self.pet - dt).max(0.);
        let next = self.target_ratio.unwrap_or(0.92);
        let ratio = self.ratio.get_or_insert(next);
        *ratio += (next - *ratio) * (1. - (-12. * dt).exp());
        self.zoom = (self.zoom + if self.near { dt * 2.8 } else { -dt * 2.8 }).clamp(0., 1.);
        if self.travel.place == crate::travel::Place::Cabin && self.travel.from.is_none() {
            self.life.advance(
                dt,
                &self.mood,
                self.pet > 0. || self.near || self.stroking,
                self.sleeping,
            );
        }
        let nap = self.life.pose().rest > 0.32
            || (self.sleeping
                && self.travel.place != crate::travel::Place::Cabin
                && self.travel.from.is_none());
        self.rest = if nap {
            (self.rest + dt * 2.45).min(1.)
        } else {
            (self.rest - dt * 5.).max(0.)
        };
    }

    pub fn in_motion(&self) -> bool {
        self.travel.from.is_some()
            || self.pet > 0.
            || self.pressure != self.stroking as u8 as f32
            || self.zoom != self.near as u8 as f32
            || self.life.moving()
            || (self.rest > 0. && self.rest < 1.)
            || (self.ratio.unwrap_or(0.92) - self.target_ratio.unwrap_or(0.92)).abs() > 0.001
    }

    // Exactly 45 vec4s in WGSL. The shadow camera comes from the exporter in GL clip space.
    pub fn uniforms(
        &self,
        aspect: f32,
        light: &[f32; 16],
        manual_gamma: bool,
    ) -> [[f32; 4]; FRAME_VECTORS] {
        let time = self.time;
        let mut path = self.life.pose();
        let travel = &self.travel;
        if travel.from.is_some() || travel.place != crate::travel::Place::Cabin {
            path.position = travel.pet();
            path.yaw = travel.turn() * 0.55;
            path.roll = -travel.turn() * 0.13;
            path.floor = if travel.place == crate::travel::Place::Garden {
                0.045
            } else {
                0.
            };
        }
        let t = 1.18 - self.pet;
        let squash = pulse(t, 0., 0.12, 0.22)
            + 0.85 * pulse(t, 0.59, 0.70, 0.82)
            + 0.27 * pulse(t, 0.93, 1., 1.18);
        let height = if self.celebrate { 1.26 } else { 1. };
        let jump = height * arc(t, 0.15, 0.66) + 0.21 * arc(t, 0.74, 0.97);
        let smile = pulse(t.min(0.24) + (t - 0.87).max(0.), 0.1, 0.24, 0.55).max(path.joy);
        let rest = self.rest * self.rest * (3. - 2. * self.rest) * (1. - smile);
        // A glance at the window, then a quick double blink and a head tilt.
        // Keep the breathing phase continuous through the sleep transition.
        let cycle = time % 11.7;
        let look = pulse(cycle, 1.55, 2.18, 3.6) - pulse(cycle, 6.3, 7.25, 8.77);
        let blink = pulse(cycle, 1.46, 1.53, 1.67)
            .max(pulse(cycle, 5.04, 5.12, 5.26))
            .max(pulse(cycle, 5.32, 5.38, 5.48))
            .max(pulse(cycle, 9.26, 9.32, 9.48))
            .max(rest);
        let breath = (time * 2.48).sin() * (1. - rest) + (time * 1.45).sin() * rest;
        let attention = (1. - rest) * (1. - smile);
        let (nod, tilt, grin) = match self.mood {
            Mood::Working => (0.025 * (time * 6.).sin(), 0., 0.),
            Mood::Waiting => (-0.04, 0.04, 0.),
            Mood::Done => (0., -0.05, 0.62 * pulse(time % 5., 0., 0.35, 2.)),
            Mood::Idle => (0., 0., 0.),
        };
        let stretch = path.stretch + 0.023 * breath + 0.11 * pulse(t, 0.15, 0.24, 0.44)
            - 0.15 * squash
            - 0.08 * rest;
        let pos = path.position
            + vec3(
                0.034 * look * attention,
                (0.034 - 0.023 * rest) * breath + jump * 0.41 - squash * 0.083 - 0.103 * rest,
                0.,
            );
        let z = self.zoom * self.zoom * (3. - 2. * self.zoom);
        let ratio = self.ratio.unwrap_or(0.92);
        let az = std::f32::consts::FRAC_PI_4 + self.orbit[0];
        let el = 0.50 + self.orbit[1];
        // Frame the unified 6.60 × 6.60 island cleanly on portrait phones with
        // generous margin on left and right edges above the dialogue composer.
        let wide = 18.4_f32.max(11.6 / aspect) * (1. + 0.14 * (0.62 - ratio).max(0.));
        let zone_zoom = if travel.place == crate::travel::Place::Cabin {
            1.0
        } else {
            0.80
        };
        let wide = wide * zone_zoom;
        let close = 4.65_f32.max(2.68 / aspect);
        // Interpolate logarithmic distance for an even change in apparent size.
        let dist = (1. + 0.045 * travel.strength()) * wide * (close / wide).powf(z);
        let hold = if self.life.action == Some(crate::life::Action::Bed) {
            0.
        } else {
            path.grips[0][3].max(path.grips[1][3])
        };
        let focus_y = if travel.place == crate::travel::Place::Garden {
            0.52
        } else {
            0.72
        };
        let at = (travel.camera() + vec3(0., focus_y, 0.))
            .lerp(vec3(pos.x, path.position.y + 0.34 - hold * 0.2, pos.z), z);
        let portrait = vec3(0.15, 0.23, 1.).lerp(vec3(0.68, 0.38, 0.74), hold);
        let dir = vec3(az.sin() * el.cos(), el.sin(), az.cos() * el.cos()).lerp(portrait, z);
        let fov = 42. - 8. * z;
        let offset = (1. - ratio) * (1. - z) + (0.92 - ratio).clamp(0., 0.14) * z;
        let eye = at + dir * dist;
        let mut projection = Mat4::perspective_rh(fov.to_radians(), aspect, 0.5, 110.);
        projection.z_axis.y = -offset;
        let camera = projection * Mat4::look_at_rh(eye, at, Vec3::Y);
        let glance = (time * 1.25).sin() * 0.065 + look * 0.32;
        let facing = (eye.x - pos.x).atan2(eye.z - pos.z);
        let acting = self.life.action.is_some();
        let yaw = facing
            + path.yaw * (1. - z)
            + attention
                * (if acting { glance * 0.18 } else { glance - 0.12 } + (0.18 - 0.18 * hold) * z);
        let pitch = -0.31
            + (1. - z) * path.pitch
            + 0.21 * z
            + (time * 2.).sin() * 0.032
            + nod * attention
            + squash * 0.24
            + rest * 0.33
            - 0.095 * jump;
        let settle = pulse(t, 0.66, 0.81, 1.18);
        let roll = path.roll + 0.036 * (time * 1.8).sin() + (tilt + 0.16 * look) * attention
            - 0.21 * jump
            + 0.11 * settle
            - 0.14 * rest;
        let size = 1. - stretch * 0.48;
        // A slightly taller, narrower chest reads as a small bird-like body
        // in the medium shot while keeping the soft rounded silhouette.
        let body = Mat4::from_translation(pos)
            * Mat4::from_rotation_y(yaw)
            * Mat4::from_rotation_x(pitch)
            * Mat4::from_rotation_z(roll)
            * Mat4::from_scale(vec3(size * 0.94, (1. + stretch) * 1.08, size * 0.94) * 1.78);
        // The antenna trails takeoff and swings forward after both landings.
        let spring = |start: f32| {
            let age = (t - start).max(0.);
            (age * 19.).sin() * (-age * 6.5).exp()
        };
        // A local contact point follows the curved coat. Resolve the finger
        // once per frame, independent of the number of visible strands.
        let mut contact = Vec4::ZERO;
        if self.pressure > 0. {
            let inv = (camera * body).inverse();
            let [x, y] = self.finger;
            let point = |depth| inv.project_point3(vec3(x * 2. - 1., 1. - y * 2., depth));
            let start = point(0.);
            let ray = (point(1.) - start).normalize();
            let center = start - ray * start.dot(ray);
            let r2 = center.length_squared();
            if r2 < 0.33 * 0.33 {
                let dir = (center - ray * (0.31 * 0.31 - r2).max(0.).sqrt()).normalize();
                contact = dir.extend(self.pressure);
            }
        }
        let wobble = (time * 2.4).sin() * 0.042 - roll * 0.46
            + (0.44 * spring(0.09) - 0.32 * spring(0.65) + 0.12 * spring(0.96))
                * (1. - pulse(t, 1., 1.18, 1.19));
        let correction = Mat4::from_cols(Vec4::X, Vec4::Y, Vec4::Z * 0.5, Vec4::W + Vec4::Z * 0.5);
        let mut data = [[0.; 4]; FRAME_VECTORS];
        data[..4].copy_from_slice(&camera.to_cols_array_2d());
        data[4..8].copy_from_slice(
            &(correction * Mat4::from_cols_array(light)).to_cols_array_2d(),
        );
        data[8..12].copy_from_slice(&body.to_cols_array_2d());
        data[12] = eye.extend(self.night as u8 as f32).to_array();
        data[13] = [
            blink,
            (smile + grin * attention).max(0.91 * contact.w) - rest * 0.88,
            wobble,
            0.0058 - 0.00315 * z,
        ];
        let [r, g, b] = self.tint.unwrap_or([0.028, 0.262, 0.238]);
        data[14] = [r, g, b, manual_gamma as u8 as f32];
        let orb = match self.mood {
            Mood::Idle => vec3(0.79, 0.91, 0.87),
            Mood::Working => vec3(0.055, 0.25, 1.),
            Mood::Waiting => vec3(1., 0.45, 0.04),
            Mood::Done => vec3(0.035, 0.73, 0.35),
        }
        .lerp(vec3(0.41, 0.38, 0.34), rest);
        data[15] = orb
            .extend(0.04 * breath + 0.46 * smile + 0.22 * jump)
            .to_array();
        data[16] = contact.to_array();
        data[17] = [aspect, (1. - offset) * 0.5, z, 0.];
        data[18..22].copy_from_slice(&path.prop.to_cols_array_2d());
        data[22..26].copy_from_slice(&path.leaf.to_cols_array_2d());
        let target = if self.life.action == Some(crate::life::Action::Bed) {
            body
        } else {
            path.prop
        };
        for (i, grip) in path.grips.into_iter().enumerate() {
            let side = if i == 0 { -1. } else { 1. };
            for (j, joint) in reach(body, target, side, grip).into_iter().enumerate() {
                let start = 28 + 8 * i + 4 * j;
                data[start..start + 4].copy_from_slice(&joint.to_cols_array_2d());
            }
        }

        data[44] = [
            travel.camera().x,
            travel.strength(),
            travel.turn(),
            self.time,
        ];
        data[26] = [pos.x, path.floor + 0.032, pos.z + 0.04, path.size];
        data
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mittens_reach_both_corners_and_tuck_away_after_rubbing() {
        let mut pose = Motion::default();
        let sample = |m: &Motion| m.uniforms(0.46, &[0.; 16], false);
        assert!(sample(&pose)[28..44].iter().flatten().all(|v| *v == 0.));
        pose.mood = Mood::Working;
        for _ in 0..126 {
            pose.advance(1. / 60.);
        }
        let data = sample(&pose);
        let path = pose.life.pose();
        for i in 0..2 {
            let start = 28 + 8 * i;
            let arm = Mat4::from_cols_array_2d(data[start..start + 4].try_into().unwrap());
            let palm = Mat4::from_cols_array_2d(data[start + 4..start + 8].try_into().unwrap());
            let grip = path.prop.transform_point3(Vec3::from_slice(&path.grips[i]));
            assert!(palm.transform_point3(Vec3::ZERO).distance(grip) < 0.005);
            assert!(arm.transform_point3(Vec3::Z).distance(grip) < 0.005);
            assert!((palm.determinant() - 1.).abs() < 1e-4);
        }
        pose = Motion {
            sleeping: true,
            ..Default::default()
        };
        for _ in 0..186 {
            pose.advance(1. / 60.);
        }
        let data = sample(&pose);
        let body = Mat4::from_cols_array_2d(data[8..12].try_into().unwrap());
        for (index, sign) in [(35, -1.), (43, 1.)] {
            let at = body
                .inverse()
                .transform_point3(Vec3::from_slice(&data[index]));
            assert!(at.distance(vec3(0.092 * sign, 0.032, 0.328)) < 0.055);
        }
        for _ in 0..65 {
            pose.advance(1. / 60.);
        }
        assert!(sample(&pose)[28..44].iter().flatten().all(|v| *v == 0.));
    }

    #[test]
    fn stroke_follows_projection_and_softly_releases() {
        let mut pose = Motion {
            near: true,
            stroking: true,
            finger: [0.5, 0.57],
            ..Default::default()
        };
        pose.advance(0.5);
        let uniforms = pose.uniforms(0.46, &[0.; 16], false);
        assert_eq!(uniforms[16][3], 1.);
        assert!(uniforms[16][2] > 0.7 && uniforms[13][1] > 0.8);
        pose.stroking = false;
        pose.advance(0.12);
        assert!(pose.in_motion() && pose.pressure > 0.);
        pose.advance(0.2);
        assert!(!pose.in_motion());
        assert_eq!(pose.uniforms(0.46, &[0.; 16], false)[16], [0.; 4]);
    }

    #[test]
    fn anticipation_jump_landing_and_rest() {
        let pose = |t: f32| {
            Motion {
                pet: 1.18 - t,
                ..Default::default()
            }
            .uniforms(0.45, &[0.; 16], false)
        };
        let rest = pose(1.18);
        assert!(pose(0.12)[11][1] < rest[11][1]);
        assert!(pose(0.40)[11][1] > rest[11][1] + 0.39);
        assert!(pose(0.40)[13][1] > 0.9);
        assert!(pose(0.70)[11][1] < rest[11][1]);
        assert_eq!(rest[13][1], 0.);
    }
}
