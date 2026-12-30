//! First-person phone. Distances are in handset widths, in camera space.
use super::atmosphere::hex_to_linear;
use super::motion::smooth;
use super::player::PlayerAppearance;
use super::plush::{ActorVertex, MeshBuilder};
use glam::{Mat4, Vec3};
use std::f32::consts::FRAC_PI_2;

const RAISE_SECS: f32 = 2.20;
// Pull away from the glass, lower the wrists, then give the camera its
// own last second to return to the stored orbit.
const LOWER_SECS: f32 = 2.50;
const HANDS_DOWN: f32 = 0.39;
const READ: f32 = 0.80;

pub(super) fn advance(progress: f32, dt: f32, raised: bool) -> f32 {
    if raised {
        (progress + dt / RAISE_SECS).min(1.0)
    } else {
        (progress - dt / LOWER_SECS).max(0.0)
    }
}

pub(super) fn build(
    mb: &mut MeshBuilder,
    p: f32,
    raised: bool,
    aspect: f32,
    style: PlayerAppearance,
) {
    let low = if raised { 0.31 } else { HANDS_DOWN };
    if p <= low {
        return;
    }
    // On the way down the screen starts flush with the viewport. Keep the
    // wake image lit while the phone pulls away, never reverse the flash.
    let screen = if raised { p } else { p.min(READ) };
    let lift = smooth(low, if raised { 0.76 } else { 0.82 }, p);
    let settle = if raised {
        smooth(0.47, READ, p)
    } else {
        smooth(0.52, 0.86, p)
    };
    let approach = smooth(0.72, 0.985, p);
    // Start just below the lower edge. Ease in projected size, keeping
    // the glass larger than the viewport at the hand-off on every aspect.
    let read = (1.57 / aspect).max(3.22);
    let near = (0.88 / aspect).min(1.83);
    let distance = ((1.0 - approach) / (read + 0.75 * (1.0 - lift)) + approach / near).recip();
    let center = Vec3::new(
        0.50 * (1.0 - lift) - 0.045 * (lift - settle),
        -(distance * 0.50 + 1.12) * (1.0 - lift) - 0.10 * (1.0 - settle),
        -distance,
    );
    let xf = Mat4::from_translation(center)
        * Mat4::from_rotation_z(-0.23 * (1.0 - lift) + 0.041 * (lift - settle))
        * Mat4::from_rotation_y(-0.31 * (1.0 - settle))
        * Mat4::from_rotation_x(-0.54 * (1.0 - settle) - 0.075 * (1.0 - approach));
    handset(mb, xf, screen);

    let skin = hex_to_linear(style.skin_hex);
    let cloth = hex_to_linear(style.top_hex);
    let cuff = cloth.lerp(hex_to_linear(0xFFF1D3), 0.64);
    for side in [-1.0, 1.0] {
        // The supporting hand joins the grip a little after the lifting hand.
        let lag = if side < 0.0 {
            // Open the left grip slightly ahead of the right wrist dropping.
            1.0 - if raised {
                smooth(0.44, 0.72, p)
            } else {
                smooth(0.54, 0.80, p)
            }
        } else {
            0.0
        };
        let hand = xf
            * Mat4::from_translation(Vec3::new(
                side * (0.53 + lag * 0.16),
                -0.51 - lag * 0.86,
                -0.085,
            ));
        let mut oval = |x, y, z, angle, radii, color| {
            let model = hand
                * Mat4::from_translation(Vec3::new(side * x, y, z))
                * Mat4::from_rotation_z(side * angle);
            mb.add_sphere(model, radii, 16, 24, color, screen, 0.0, 0.0);
        };
        oval(
            0.21,
            -1.02,
            0.12,
            0.22,
            Vec3::new(0.256, 0.78, 0.235),
            cloth,
        );
        oval(
            0.123,
            -0.523,
            0.104,
            0.24,
            Vec3::new(0.222, 0.132, 0.224),
            cuff,
        );
        oval(
            0.052,
            -0.156,
            0.033,
            0.22,
            Vec3::new(0.174, 0.383, 0.159),
            skin,
        );
        for i in 0..3 {
            oval(
                -0.046,
                0.31 - i as f32 * 0.136,
                -0.017,
                -0.12,
                Vec3::new(0.147, 0.081, 0.102),
                skin,
            );
        }
        let curl = smooth(0.54, 0.79, p);
        oval(
            0.036,
            -0.075,
            0.132,
            0.39,
            Vec3::new(0.140, 0.27, 0.120),
            skin,
        );
        oval(
            -0.043,
            0.070 + 0.052 * curl,
            0.184,
            0.20 + 0.39 * curl,
            Vec3::new(0.093, 0.194, 0.094),
            skin,
        );
    }
}

fn handset(mb: &mut MeshBuilder, xf: Mat4, p: f32) {
    const STEPS: u32 = 8;
    const RING: u32 = (STEPS + 1) * 4;
    let start = mb.verts.len() as u32;
    let case = hex_to_linear(0x469B99).extend(p).to_array();
    // Continuous rounded corners around the case, polished rim and glass.
    for (layer, (radius, z, slope)) in [
        (0.105, -0.071, 0.0),
        (0.105, 0.030, 0.0),
        (0.092, 0.051, 0.78),
        (0.079, 0.057, 1.0),
    ]
    .into_iter()
    .enumerate()
    {
        for i in 0..RING {
            let corner = i / (STEPS + 1);
            let angle = (corner as f32 + (i % (STEPS + 1)) as f32 / STEPS as f32) * FRAC_PI_2;
            let dir = Vec3::new(angle.cos(), angle.sin(), 0.0);
            let x = if corner == 0 || corner == 3 {
                0.395
            } else {
                -0.395
            };
            let y = if corner < 2 { 0.895 } else { -0.895 };
            let pos = Vec3::new(x, y, z) + radius * dir;
            mb.verts.push(ActorVertex {
                pos: xf.transform_point3(pos).to_array(),
                normal: xf
                    .transform_vector3(dir.lerp(Vec3::Z, slope).normalize())
                    .to_array(),
                color: case,
                mat: [pos.x, pos.y, 0.0, 0.0],
            });
            if layer > 0 {
                let prev = start + (layer as u32 - 1) * RING;
                let (a, b) = (prev + i, prev + (i + 1) % RING);
                mb.indices
                    .extend_from_slice(&[a, b, b + RING, a, b + RING, a + RING]);
            }
        }
    }
    let rim = start + 3 * RING;
    let face = rim + RING;
    for i in 0..RING {
        let mut v = mb.verts[(rim + i) as usize];
        v.mat[3] = 1.0;
        mb.verts.push(v);
        if i > 1 {
            mb.indices
                .extend_from_slice(&[face, face + i - 1, face + i]);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::world_gpu::{camera::CameraRig, nav::CABIN_PLAYER_SPAWN};

    #[test]
    fn eye_level_precedes_the_handset_and_the_orbit_survives() {
        let mut camera = CameraRig::default();
        camera.set_immediate_follow();
        let pos = CABIN_PLAYER_SPAWN;
        let update = |camera: &mut CameraRig| {
            camera.update(0.05, 390.0, 844.0, pos, Vec3::ZERO);
        };
        for _ in 0..80 {
            update(&mut camera);
        }
        let start = camera.cam_pos();
        let mut mb = MeshBuilder::default();
        build(&mut mb, 0.30, true, 0.46, PlayerAppearance::default());
        assert!(mb.indices.is_empty());
        camera.phone_view(pos, 0.52);
        assert!(camera.cam_pos().distance(pos + Vec3::Y) < 0.001);
        assert!(camera.view_proj().is_finite());
        update(&mut camera);
        camera.phone_view(pos, 0.0);
        assert!(camera.cam_pos().distance(start) < 0.001);
    }

    #[test]
    fn raise_is_frame_rate_independent_and_lowering_skips_the_flash() {
        for fps in [20, 30, 60, 120] {
            let dt = 1.0 / fps as f32;
            let mut p = 0.0;
            let mut frames = 0;
            while p < 1.0 {
                let next = advance(p, dt, true);
                assert!(next > p);
                frames += 1;
                p = next;
            }
            assert!((frames as f32 * dt - RAISE_SECS).abs() <= dt + 0.001);
            assert_eq!(advance(p, 0.0, true), 1.0);
            let mut mb = MeshBuilder::default();
            build(&mut mb, p, false, 0.46, PlayerAppearance::default());
            assert!(mb.verts.iter().all(|v| v.color[3] <= READ));
            let mut elapsed = 0.0;
            while p > 0.0 {
                let next = advance(p, dt, false);
                assert!(next < p);
                elapsed += dt;
                p = next;
            }
            assert!((elapsed - LOWER_SECS).abs() <= dt + 0.001);
            assert_eq!(p, 0.0);
        }
    }

    #[test]
    fn phone_leaves_the_frame_before_the_camera_pulls_back() {
        let mut mb = MeshBuilder::default();
        let mut camera = CameraRig::default();
        let pos = CABIN_PLAYER_SPAWN;
        camera.set_immediate_follow();
        camera.update(0.05, 390.0, 844.0, pos, Vec3::ZERO);
        camera.phone_view(pos, HANDS_DOWN);
        build(
            &mut mb,
            HANDS_DOWN,
            false,
            0.46,
            PlayerAppearance::default(),
        );
        assert!(mb.indices.is_empty());
        let eye = camera.cam_pos() - pos;
        assert!(eye.x.abs() < 0.001 && eye.z.abs() < 0.001);
        build(&mut mb, 0.70, false, 0.46, PlayerAppearance::default());
        assert!(!mb.indices.is_empty());
    }

    #[test]
    fn glass_covers_the_viewport_before_handoff() {
        for aspect in [0.43, 0.56, 0.75, 1.0, 2.16] {
            let mut mb = MeshBuilder::default();
            build(&mut mb, 1.0, true, aspect, PlayerAppearance::default());
            assert!(mb.indices.iter().all(|&i| (i as usize) < mb.verts.len()));
            // One point of the rounded glass must extend beyond each corner.
            for x in [-1.0, 1.0] {
                for y in [-1.0, 1.0] {
                    assert!(mb.verts.iter().any(|v| {
                        let [px, py, pz] = v.pos;
                        v.mat[3] == 1.0 && px * 2.1 * x > -pz * aspect && py * 2.1 * y > -pz
                    }));
                }
            }
        }
    }
}
