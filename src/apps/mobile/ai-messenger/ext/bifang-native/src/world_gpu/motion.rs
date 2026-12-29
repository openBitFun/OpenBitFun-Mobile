//! Pose the modular meshes in bind space. +Y is up, +Z is forward.
use glam::{Mat3, Vec2, Vec3};
use std::f32::consts::{PI, TAU};

// About three heads tall with the bob, keeping the crown near 1.16 world units.
// The outfit and its joints share one transform. Scale the head uniformly so
// eye highlights, hair and headwear all stay registered in bind space.
pub const BODY_SCALE: Vec3 = Vec3::new(0.895, 1.16, 0.95);
pub const HEAD_SCALE: f32 = 0.826;
pub const PREVIEW_SPEED: f32 = 1.08;

#[derive(Clone, Copy, Default, Debug)]
pub struct Motion {
    phase: f32, // one cycle per pair of steps
    speed: f32,
    turn_lag: f32,
    // The two axes track lateral swing and the fabric trailing behind a step.
    cloth: Vec2,
    cloth_velocity: Vec2,
}

impl Motion {
    pub fn advance(&mut self, dt: f32, speed: f32, yaw_delta: f32) {
        // Measure the turn across the ±pi seam. Decay its influence after release.
        let turn = yaw_delta.sin().atan2(yaw_delta.cos());
        self.turn_lag = (self.turn_lag * (-9.0 * dt).exp() + turn).clamp(-0.65, 0.65);
        self.speed += (speed - self.speed) * (1.0 - (-17.0 * dt).exp());
        if self.speed < 0.012 {
            self.speed = 0.0;
        } else {
            self.phase = (self.phase + self.cadence() * dt).fract();
        }

        // A damped spring preserves momentum when turning or coming to rest.
        // Integrate analytically so it also settles across a long frame.
        let travel = (self.speed / PREVIEW_SPEED).min(1.0);
        let target = Vec2::new(
            0.20 * travel * (TAU * self.phase).sin() - 0.58 * self.turn_lag,
            travel,
        );
        let offset = self.cloth - target;
        let decay = (-9.0 * dt).exp();
        let (sin, cos) = (14.0 * dt).sin_cos();
        let tangent = (self.cloth_velocity + 9.0 * offset) / 14.0;
        let next = offset * cos + tangent * sin;
        self.cloth = target + next * decay;
        self.cloth_velocity = (14.0 * (tangent * cos - offset * sin) - 9.0 * next) * decay;
    }

    fn cadence(self) -> f32 {
        1.16 + 0.36 * self.speed
    }

    pub fn pose(self, dip: f32, kick: f32) -> Gait {
        let amount = (self.speed / PREVIEW_SPEED).min(1.0);
        let run = ((self.speed - 1.25) / 2.5).clamp(0.0, 1.0);
        let angle = TAU * self.phase;
        let stride = angle.cos() * amount;
        // Maximum lateral weight transfer happens over a planted foot,
        // a quarter cycle after heel strike. Compress just after contact.
        let weight = angle.sin() * amount;
        // Ease the greeting out as locomotion takes over. Use the same
        // two-bone solve on landing so the supporting boot stays grounded.
        let rise = (0.004 + 0.028 * run) * amount
            - (0.035 + 0.009 * run) * (angle - 0.16).cos().powi(2) * amount
            - dip * (1.0 - amount);
        // During support, backward foot travel cancels forward world travel.
        // At higher speeds the foot spends less time planted.
        // Keep half a cycle in contact until we break into a run.
        const MAX_STEP_LENGTH: f32 = 0.36;
        let support = (MAX_STEP_LENGTH * self.cadence() / self.speed.max(0.01)).min(0.5);
        let span = self.speed * support / (self.cadence() * BODY_SCALE.z);
        let leg = |offset: f32, tuck: f32| {
            let t = (self.phase + offset + 0.25).fract() - 0.5;
            let (forward, lift, pitch) = if t.abs() <= 0.5 * support {
                (-span * t / support, 0.0, 0.0)
            } else {
                let u = (t - 0.5 * support).rem_euclid(1.0) / (1.0 - support);
                let flight = (PI * u).sin().powi(2);
                // Match the stance velocity on both sides of toe-off. A
                // little follow-through lets the heel travel behind the hip.
                let sweep = u * u * (3.0 - 2.0 * u);
                let travel = (1.0 - support) / support;
                // Limit reach in a run without changing contact velocity.
                let follow = (sweep - u) * travel / (1.0 + 2.0 * (travel - 1.0) * flight);
                let forward = span * (sweep - 0.5 + follow);
                // Pick up the toe quickly and let the shin unfold into heel strike.
                let lift = (0.096 + 0.038 * run) * amount * flight * (1.24 - 0.48 * u);
                let pitch = (0.64 + 0.12 * run) * amount * flight * (PI * u).cos();
                (forward, lift, pitch)
            };
            Leg::new(
                forward - 0.113 * tuck,
                lift + 0.121 * tuck,
                pitch + 0.55 * tuck,
                rise,
            )
        };
        Gait {
            legs: [leg(0.0, kick * (1.0 - amount)), leg(0.5, 0.0)],
            stride,
            weight,
            run,
            rise,
            amount,
            swing: -0.52 * self.turn_lag + 0.090 * stride + 0.072 * weight,
            turn: self.turn_lag,
            cloth: self.cloth,
        }
    }
}

pub struct Gait {
    pub legs: [Leg; 2],
    pub stride: f32,
    pub weight: f32,
    pub run: f32,
    pub rise: f32,
    pub amount: f32,
    pub swing: f32,
    pub turn: f32,
    pub cloth: Vec2,
}

// Hip at 0.35 and ankle at 0.08 in build_chibi_avatar.py.
const ANKLE: Vec3 = Vec3::new(0.0, -0.27, 0.0);

pub struct Leg {
    pub forward: f32,
    pub lift: f32,
    ankle: Vec3,
    thigh: Mat3,
    shin: Mat3,
    shoe: Mat3,
}

impl Leg {
    fn new(forward: f32, lift: f32, pitch: f32, rise: f32) -> Self {
        let ankle = ANKLE + Vec3::new(0.0, (lift - rise) / BODY_SCALE.y, forward);
        let tilt = (-ankle.z).atan2(-ankle.y);
        let reach = ankle.length() / -ANKLE.y;
        // Two equal segments. Fold the knee forward, allowing a little stretch
        // on the longest running stride to keep the supporting shoe flat.
        let bend = reach.clamp(0.0, 1.0).acos();
        let stretch = Mat3::from_diagonal(Vec3::new(1.0, reach.max(1.0), 1.0));
        Self {
            forward,
            lift,
            ankle,
            thigh: Mat3::from_rotation_x(tilt - bend) * stretch,
            shin: Mat3::from_rotation_x(tilt + bend) * stretch,
            shoe: Mat3::from_rotation_x(pitch),
        }
    }

    fn skin(&self, p: Vec3, n: Vec3) -> (Vec3, Vec3) {
        let knee = smooth(0.094, 0.177, -p.y);
        let ankle = smooth(0.206, 0.252, -p.y);
        let upper = self.thigh * p;
        let lower = self.ankle + self.shin * (p - ANKLE);
        let foot = self.ankle + self.shoe * (p - ANKLE);
        let normal = (self.thigh * n)
            .lerp(self.shin * n, knee)
            .lerp(self.shoe * n, ankle);
        // Linear skinning narrows the front-to-back section of the knee
        // when the leg folds. Restore that radius along the bent shin.
        let mut leg = upper.lerp(lower, knee);
        if knee > 0.0 && knee < 1.0 {
            let forward = self.thigh.z_axis.lerp(self.shin.z_axis, knee);
            leg += (forward.normalize_or(Vec3::Z) - forward) * p.z;
        }
        (leg.lerp(foot, ankle), normal)
    }
}

// The bind mesh is a straight arm, angled out 18 degrees in Blender.
// Blend across rings at the elbow and wrist; keep each hand rigid beyond
// its cuff so that the thumb and fingertip spacing survive a wave.
pub struct Arm {
    axis: Vec3,
    elbow: Mat3,
    wrist: Mat3,
}

impl Arm {
    pub fn new(side: f32, bend: f32, raise: f32, flick: f32) -> Self {
        let axis = Mat3::from_rotation_z(side * PI / 10.0) * Vec3::NEG_Y;
        Self {
            axis,
            elbow: Mat3::from_rotation_z(side * raise) * Mat3::from_rotation_x(-bend),
            wrist: Mat3::from_rotation_z(side * flick),
        }
    }

    /// Hand anchor in the same shoulder space and pose as the skinned palm.
    pub fn palm(&self) -> Vec3 {
        self.skin(self.axis * 0.251, Vec3::Z).0
    }

    fn skin(&self, p: Vec3, n: Vec3) -> (Vec3, Vec3) {
        let distance = p.dot(self.axis);
        let forearm = smooth(0.091, 0.156, distance);
        let hand = smooth(0.185, 0.213, distance);
        let elbow = self.axis * 0.124;
        let wrist = self.axis * 0.202;
        let q = p.lerp(wrist + self.wrist * (p - wrist), hand);
        let normal = n.lerp(self.wrist * n, hand);
        let mut arm = p.lerp(elbow + self.elbow * (q - elbow), forearm);
        if forearm > 0.0 && forearm < 1.0 {
            // Keep the curved cross-section of the sleeve and forearm as
            // the hand goes up. The cuff and the palm are outside this band.
            let radial = p - self.axis * distance;
            let bent = radial.lerp(self.elbow * radial, forearm);
            arm += bent.normalize_or_zero() * radial.length() - bent;
        }
        (arm, n.lerp(self.elbow * normal, forearm))
    }
}

pub(super) fn smooth(a: f32, b: f32, x: f32) -> f32 {
    let k = ((x - a) / (b - a)).clamp(0.0, 1.0);
    k * k * (3.0 - 2.0 * k)
}

pub enum Pose<'a> {
    Rest,
    Head(&'a [f32]),
    Face {
        gaze: Vec2,
        blink: f32,
        smile: f32,
    },
    Arm(Arm),
    Leg(&'a Leg),
    Hair {
        rotation: Mat3,
        lift: f32,
        tuck: bool,
    },
    Hem {
        rotation: Mat3,
        lift: f32,
        stride: f32,
        trail: Vec2,
    },
}

impl Pose<'_> {
    pub fn deform(&self, p: Vec3, n: Vec3) -> (Vec3, Vec3) {
        let mut p = p;
        match self {
            Self::Rest | Self::Head(_) | Self::Face { .. } => (p, n),
            Self::Arm(arm) => arm.skin(p, n),
            Self::Leg(leg) => leg.skin(p, n),
            Self::Hair {
                rotation,
                lift,
                tuck,
            } => {
                // Tuck the buns under fitted headwear without moving the bangs.
                if *tuck && p.y > 0.31 {
                    let k = smooth(0.31, 0.435, p.y);
                    p.x *= 1.0 - k * 0.32;
                    p.y -= (p.y - 0.31) * 0.46;
                }
                // Let the nape and tails trail the head.
                let back = 1.0 - smooth(-0.08, 0.10, p.z);
                let length = 1.0 - smooth(-0.10, 0.26, p.y);
                // The free tips of cheek locks respond gently, without
                // tugging on the rooted bangs or the pinned headband.
                let tips = (1.0 - smooth(0.04, 0.20, p.y)) * smooth(0.13, 0.24, p.x.abs());
                // Only the loose ends over the brow follow the swing. Keep
                // their movement much smaller than the locks at the nape.
                let fringe = smooth(0.17, 0.24, p.z) * (1.0 - smooth(0.175, 0.22, p.y));
                let weight = (length * back).max(0.54 * tips).max(0.09 * fringe);
                let swung = *rotation * p + Vec3::Y * *lift;
                (p.lerp(swung, weight), n.lerp(*rotation * n, weight))
            }
            Self::Hem {
                rotation,
                lift,
                stride,
                trail,
            } => {
                // The belt stays sewn to the torso. Shift the free edge
                // sideways, opening only the panel over the advancing knee.
                let drop = 1.0 - smooth(-0.105, 0.135, p.y);
                if drop == 0.0 {
                    return (p, n);
                }
                let front = smooth(0.015, 0.165, p.z);
                let knee = front * (p.x * 8.0 * stride).clamp(0.0, 1.0);
                let drift = Vec3::new(
                    0.11 * trail.x,
                    lift * p.z.abs() * 3.8 + 0.038 * knee - 0.40 * trail.x * p.x,
                    0.040 * knee - 0.022 * trail.y * (1.0 - front),
                );
                let moved = *rotation * p + drift;
                // Match the normal to the sideways slope of the hanging cloth.
                let normal = *rotation * n + Vec3::Y * (0.60 * trail.x * n.x);
                (p.lerp(moved, drop), n.lerp(normal, drop))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn planted_shoe_tracks_ground_and_cancels_forward_travel() {
        for speed in [0.35, PREVIEW_SPEED, 2.75, 3.75] {
            let mut motion = Motion {
                speed,
                phase: 0.25,
                ..Motion::default()
            };
            let gait = motion.pose(0.0, 0.0);
            let dt = 1.0 / 60.0;
            motion.advance(dt, speed, 0.0);
            let next = motion.pose(0.0, 0.0);
            let world_step =
                (next.legs[0].forward - gait.legs[0].forward) * BODY_SCALE.z + dt * speed;
            assert!(world_step.abs() < 1e-5);
            for i in 0..100 {
                motion.phase = i as f32 / 100.0;
                let pose = motion.pose(0.0, 0.0);
                if speed <= PREVIEW_SPEED {
                    assert!(pose.legs.iter().any(|leg| leg.lift < 1e-5));
                }
                for leg in &pose.legs {
                    assert!(leg.forward.abs() < 0.26, "overextended stride at {speed}");
                    for z in [-0.052, 0.094] {
                        let (sole, normal) = leg.skin(Vec3::new(0.0, -0.35, z), Vec3::NEG_Y);
                        let height = (sole.y + 0.35) * BODY_SCALE.y + pose.rise;
                        assert!(height >= -1e-5 && normal.is_finite());
                        if leg.lift == 0.0 {
                            assert!(height.abs() < 1e-5);
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn greeting_bends_the_support_knee_without_sinking_the_boot() {
        let motion = Motion::default();
        for kick in [0.0, 0.25, 0.75, 1.0] {
            let pose = motion.pose(0.023, kick);
            for z in [-0.052, 0.094] {
                let point = Vec3::new(0.0, -0.35, z);
                let sole = |leg: &Leg| {
                    (leg.skin(point, Vec3::NEG_Y).0.y + 0.35) * BODY_SCALE.y + pose.rise
                };
                assert!(sole(&pose.legs[0]) >= 0.05 * kick - 1e-5);
                assert!(sole(&pose.legs[1]).abs() < 1e-5);
            }
        }
    }

    #[test]
    fn skirt_trails_a_stop_and_settles_at_different_frame_rates() {
        let stop = |fps| {
            let mut motion = Motion::default();
            let dt = 1.0 / fps as f32;
            for _ in 0..fps {
                motion.advance(dt, PREVIEW_SPEED, 0.0);
            }
            for _ in 0..fps / 10 {
                motion.advance(dt, 0.0, 0.0);
            }
            let trail = motion.pose(0.0, 0.0).cloth;
            assert!(trail.y > motion.pose(0.0, 0.0).amount + 0.2);
            for _ in 0..fps * 2 {
                motion.advance(dt, 0.0, 0.0);
            }
            assert!(motion.pose(0.0, 0.0).cloth.length() < 1e-5);
            trail
        };
        assert!(stop(30).distance(stop(60)) < 0.1);
    }

    #[test]
    fn advancing_knee_lifts_only_its_own_panel_below_the_belt() {
        for stride in [-1.0, 1.0] {
            let hem = Pose::Hem {
                rotation: Mat3::IDENTITY,
                lift: 0.0,
                stride,
                trail: Vec2::ZERO,
            };
            let front = Vec3::new(stride * 0.085, -0.035, 0.18);
            let lifted = hem.deform(front, Vec3::Z).0;
            assert!(lifted.y > front.y && lifted.z > front.z);
            for fixed in [
                front * Vec3::new(-1.0, 1.0, 1.0),
                front * Vec3::new(1.0, 1.0, -1.0),
                Vec3::new(0.07, 0.15, 0.12),
            ] {
                assert_eq!(hem.deform(fixed, Vec3::Z).0, fixed);
            }
        }
    }

    #[test]
    fn bent_joints_keep_their_cross_section() {
        for side in [-1.0, 1.0] {
            let arm = Arm::new(side, 0.42, 1.26, 0.35);
            let at = arm.axis * 0.124;
            for dir in [Vec3::Z, arm.axis.cross(Vec3::Z)] {
                let a = arm.skin(at + dir * 0.032, dir).0;
                let b = arm.skin(at - dir * 0.032, -dir).0;
                assert!((a.distance(b) - 0.064).abs() < 1e-5);
            }
        }
        let leg = Leg::new(-0.046, 0.12, 0.16, 0.013);
        let a = leg.skin(Vec3::new(0.0, -0.135, 0.038), Vec3::Z).0;
        let b = leg.skin(Vec3::new(0.0, -0.135, -0.038), Vec3::NEG_Z).0;
        assert!((a.distance(b) - 0.076).abs() < 1e-5);
    }

    #[test]
    fn wave_keeps_the_upper_sleeve_fixed_and_the_hand_rigid() {
        for side in [-1.0, 1.0] {
            let arm = Arm::new(side, 0.17, 1.2, 0.56);
            let sleeve = arm.axis * 0.07;
            assert_eq!(arm.skin(sleeve, Vec3::Z), (sleeve, Vec3::Z));
            let palm = arm.axis * 0.234;
            let tip = arm.axis * 0.289;
            let (hand, normal) = arm.skin(palm, Vec3::Z);
            let (finger, _) = arm.skin(tip, Vec3::Z);
            assert!(finger.distance(tip) > 0.1);
            assert!((finger.distance(hand) - tip.distance(palm)).abs() < 1e-5);
            assert!((normal.length() - 1.0).abs() < 1e-5);
        }
    }

    #[test]
    fn turn_wraps_and_settles_without_moving_hair_roots_or_collar() {
        let mut motion = Motion::default();
        motion.advance(0.016, PREVIEW_SPEED, 0.15 - TAU);
        assert!((motion.pose(0.0, 0.0).turn - 0.15).abs() < 1e-5);
        let rotation = Mat3::from_rotation_y(0.3);
        let hair = Pose::Hair {
            rotation,
            lift: 0.025,
            tuck: false,
        };
        let hem = Pose::Hem {
            rotation,
            lift: 0.025,
            stride: 0.8,
            trail: Vec2::ONE,
        };
        let bang = Vec3::new(0.15, 0.22, 0.22);
        let collar = Vec3::new(0.04, 0.27, -0.04);
        assert_eq!(hair.deform(bang, Vec3::Z).0, bang);
        let fringe_tip = Vec3::new(0.02, 0.19, 0.25);
        let drift = hair.deform(fringe_tip, Vec3::Z).0.distance(fringe_tip);
        assert!((0.001..0.007).contains(&drift), "fringe tip drift: {drift}");
        let curl = Vec3::new(0.23, 0.04, 0.07);
        let curl_drift = hair.deform(curl, Vec3::Z).0.distance(curl);
        assert!(curl_drift > drift && curl_drift < 0.045);
        assert_eq!(hem.deform(collar, Vec3::Z).0, collar);
        let tail = Vec3::new(0.1, -0.12, -0.20);
        assert_ne!(hair.deform(tail, Vec3::Z).0, tail);
        for _ in 0..90 {
            motion.advance(1.0 / 60.0, 0.0, 0.0);
        }
        assert_eq!(motion.pose(0.0, 0.0).amount, 0.0);
        assert!(motion.pose(0.0, 0.0).turn.abs() < 1e-5);
    }
}
