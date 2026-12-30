//! Analytical island terrain, collision, steering and raycast picking.
//! Exact Rust port of `world-scene/engine/NavWorld.ts`.

use glam::{Mat4, Vec3, Vec4};

pub const ISLAND_WALK_RADIUS: f32 = 10.6;
pub const PIER_HALF_WIDTH: f32 = 0.92;
pub const PIER_Z_START: f32 = 7.4;
pub const PIER_Z_END: f32 = 11.35;

pub const CABIN_PLAYER_SPAWN: Vec3 = Vec3::new(0.68, 0.02, 1.03);
pub const CABIN_WALK_MIN_X: f32 = -2.35;
pub const CABIN_WALK_MAX_X: f32 = 2.38;
pub const CABIN_WALK_MIN_Z: f32 = -2.05;
pub const CABIN_WALK_MAX_Z: f32 = 2.25;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SceneSpace {
    Cabin,
    Island,
}

impl SceneSpace {
    pub fn from_str(s: &str) -> Self {
        match s {
            "island" => Self::Island,
            _ => Self::Cabin,
        }
    }
}

pub const CABIN_LANDMARKS: &[LandmarkAnchor] = &[
    LandmarkAnchor { target: "door", x: 2.98, z: 0.95, hit_radius: 0.92, hit_height: 2.25 },
    LandmarkAnchor { target: "doorplate", x: 2.36, z: -2.55, hit_radius: 0.58, hit_height: 2.02 },
    LandmarkAnchor { target: "mailbox", x: 3.55, z: 1.85, hit_radius: 0.65, hit_height: 1.45 },
    LandmarkAnchor { target: "guestbook", x: 0.05, z: -0.45, hit_radius: 0.68, hit_height: 0.92 },
    LandmarkAnchor { target: "workbench", x: 2.18, z: -1.72, hit_radius: 0.96, hit_height: 1.45 },
    LandmarkAnchor { target: "bookshelf", x: -2.55, z: -1.65, hit_radius: 0.78, hit_height: 1.85 },
    LandmarkAnchor { target: "mirror", x: -2.45, z: 1.15, hit_radius: 0.66, hit_height: 1.72 },
    LandmarkAnchor { target: "plant", x: 0.98, z: -2.26, hit_radius: 0.52, hit_height: 1.25 },
    LandmarkAnchor { target: "window", x: 0.0, z: -2.75, hit_radius: 1.45, hit_height: 2.65 },
];

pub const CABIN_OBSTACLES: &[ObstacleCircle] = &[
    ObstacleCircle { x: -0.35, z: -1.78, r: 0.95 },
    ObstacleCircle { x: -1.75, z: -2.05, r: 0.34 },
    ObstacleCircle { x: 0.05, z: -0.45, r: 0.62 },
    ObstacleCircle { x: -2.55, z: -1.65, r: 0.62 },
    ObstacleCircle { x: -2.45, z: 1.15, r: 0.46 },
    ObstacleCircle { x: 2.18, z: -1.72, r: 0.88 },
    ObstacleCircle { x: 0.98, z: -2.26, r: 0.40 },
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RoomZone {
    Cabin,
    Studio,
    Garden,
}

impl RoomZone {
    pub fn from_str(s: &str) -> Self {
        match s {
            "studio" => Self::Studio,
            "garden" => Self::Garden,
            _ => Self::Cabin,
        }
    }

    pub fn center(self) -> (f32, f32) {
        match self {
            Self::Cabin => (-3.2, -2.2),
            Self::Studio => (4.8, -1.1),
            Self::Garden => (-0.6, 3.8),
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct ObstacleCircle {
    pub x: f32,
    pub z: f32,
    pub r: f32,
}

#[derive(Clone, Copy, Debug)]
pub struct LandmarkAnchor {
    pub target: &'static str,
    pub x: f32,
    pub z: f32,
    pub hit_radius: f32,
    pub hit_height: f32,
}

#[derive(Clone, Copy, Debug)]
pub struct AgentWorkSlot {
    pub x: f32,
    pub z: f32,
    pub facing_yaw: f32,
}

pub const LANDMARK_ANCHORS: &[LandmarkAnchor] = &[
    LandmarkAnchor { target: "corkboard", x: -6.3, z: -2.5, hit_radius: 0.95, hit_height: 1.7 },
    LandmarkAnchor { target: "calendar", x: -5.8, z: -5.2, hit_radius: 0.72, hit_height: 1.8 },
    LandmarkAnchor { target: "bookshelf", x: -3.2, z: -5.8, hit_radius: 0.92, hit_height: 1.9 },
    LandmarkAnchor { target: "mirror", x: -2.0, z: -3.9, hit_radius: 0.72, hit_height: 1.8 },
    LandmarkAnchor { target: "radio", x: -6.8, z: 1.8, hit_radius: 0.85, hit_height: 2.2 },
    LandmarkAnchor { target: "workbench", x: 1.6, z: -1.6, hit_radius: 1.25, hit_height: 2.0 },
    LandmarkAnchor { target: "cartridge", x: 6.2, z: 2.2, hit_radius: 0.82, hit_height: 1.9 },
    LandmarkAnchor { target: "plant", x: 0.4, z: 5.2, hit_radius: 1.35, hit_height: 2.2 },
    LandmarkAnchor { target: "meeting", x: -4.4, z: 4.5, hit_radius: 1.85, hit_height: 2.3 },
    LandmarkAnchor { target: "window", x: 0.0, z: 11.0, hit_radius: 0.75, hit_height: 1.6 },
];

// Shared with ground-contact rendering, in Rock_0..Rock_7 export order.
pub const BOULDERS: &[ObstacleCircle] = &[
    ObstacleCircle { x: -10.2, z: 0.5, r: 0.98 },
    ObstacleCircle { x: 10.4, z: 1.0, r: 1.08 },
    ObstacleCircle { x: -5.8, z: 8.5, r: 1.18 },
    ObstacleCircle { x: 7.1, z: 7.1, r: 0.95 },
    ObstacleCircle { x: -9.6, z: -4.4, r: 0.88 },
    ObstacleCircle { x: 9.8, z: -4.2, r: 1.05 },
    ObstacleCircle { x: 2.8, z: 9.2, r: 0.92 },
    ObstacleCircle { x: -3.3, z: -9.6, r: 1.12 },
];

pub const TREES: &[ObstacleCircle] = &[
    ObstacleCircle { x: -8.9, z: -2.4, r: 0.55 },
    ObstacleCircle { x: -8.2, z: -5.8, r: 0.55 },
    ObstacleCircle { x: -5.2, z: -8.8, r: 0.6 },
    ObstacleCircle { x: -1.2, z: -9.2, r: 0.55 },
    ObstacleCircle { x: 2.4, z: -8.9, r: 0.55 },
    ObstacleCircle { x: 8.4, z: -6.2, r: 0.6 },
    ObstacleCircle { x: 9.2, z: -1.6, r: 0.55 },
    ObstacleCircle { x: 8.6, z: 3.8, r: 0.52 },
    ObstacleCircle { x: 5.2, z: 7.6, r: 0.55 },
    ObstacleCircle { x: -6.8, z: 6.2, r: 0.58 },
    ObstacleCircle { x: -8.8, z: 3.8, r: 0.52 },
    ObstacleCircle { x: -3.0, z: 8.2, r: 0.52 },
];

pub const LAMPS: &[ObstacleCircle] = &[
    ObstacleCircle { x: -1.32, z: -1.86, r: 0.26 },
    ObstacleCircle { x: 2.6, z: -0.8, r: 0.26 },
    ObstacleCircle { x: -2.8, z: 2.2, r: 0.26 },
    ObstacleCircle { x: 2.8, z: 2.6, r: 0.26 },
    ObstacleCircle { x: -1.4, z: 6.2, r: 0.26 },
    ObstacleCircle { x: 2.2, z: 5.4, r: 0.26 },
];

pub const OBSTACLES: &[ObstacleCircle] = &[
    ObstacleCircle { x: 1.6, z: -1.6, r: 1.05 },
    ObstacleCircle { x: 0.4, z: 5.2, r: 1.48 },
    // Meeting Pavilion round table & 4 corner posts
    ObstacleCircle { x: -4.4, z: 4.5, r: 0.90 },
    ObstacleCircle { x: -3.08, z: 3.18, r: 0.18 },
    ObstacleCircle { x: -5.72, z: 3.18, r: 0.18 },
    ObstacleCircle { x: -5.72, z: 5.82, r: 0.18 },
    ObstacleCircle { x: -3.08, z: 5.82, r: 0.18 },
    ObstacleCircle { x: -5.5, z: -5.1, r: 0.9 },
    ObstacleCircle { x: -6.3, z: -2.5, r: 0.72 },
    ObstacleCircle { x: -5.8, z: -5.2, r: 0.56 },
    ObstacleCircle { x: -3.2, z: -5.8, r: 0.78 },
    ObstacleCircle { x: -2.0, z: -3.9, r: 0.56 },
    ObstacleCircle { x: -4.25, z: -3.65, r: 0.52 },
    ObstacleCircle { x: -6.8, z: 1.8, r: 0.78 },
    ObstacleCircle { x: 6.2, z: 2.2, r: 0.76 },
    ObstacleCircle { x: 2.45, z: -5.75, r: 0.28 },
    ObstacleCircle { x: 7.15, z: -5.75, r: 0.28 },
    ObstacleCircle { x: 2.45, z: -1.45, r: 0.28 },
    ObstacleCircle { x: 7.15, z: -1.45, r: 0.28 },
    ObstacleCircle { x: 3.6, z: -4.8, r: 0.72 },
    ObstacleCircle { x: 6.0, z: -4.8, r: 0.72 },
    ObstacleCircle { x: 3.7, z: -2.4, r: 0.72 },
    ObstacleCircle { x: 6.1, z: -2.4, r: 0.72 },
    ObstacleCircle { x: 0.0, z: 11.0, r: 0.56 },
    TREES[0], TREES[1], TREES[2], TREES[3],
    TREES[4], TREES[5], TREES[6], TREES[7],
    TREES[8], TREES[9], TREES[10], TREES[11],
    BOULDERS[0], BOULDERS[1], BOULDERS[2], BOULDERS[3],
    BOULDERS[4], BOULDERS[5], BOULDERS[6], BOULDERS[7],
    // Island lampposts
    LAMPS[0], LAMPS[1], LAMPS[2], LAMPS[3],
    LAMPS[4], LAMPS[5],
    // Crossroads signpost
    ObstacleCircle { x: -3.37, z: -0.28, r: 0.26 },
    // Low sculpted bushes
    ObstacleCircle { x: -7.4, z: -3.5, r: 0.52 },
    ObstacleCircle { x: -7.0, z: -4.6, r: 0.45 },
    ObstacleCircle { x: -1.4, z: -6.2, r: 0.48 },
    ObstacleCircle { x: 1.6, z: -6.4, r: 0.52 },
    ObstacleCircle { x: 7.6, z: -2.6, r: 0.48 },
    ObstacleCircle { x: 7.2, z: 0.8, r: 0.46 },
    ObstacleCircle { x: -6.1, z: 7.2, r: 0.48 },
    ObstacleCircle { x: 2.8, z: 6.8, r: 0.52 },
    ObstacleCircle { x: -1.6, z: 7.6, r: 0.45 },
    // Wooden fence runs (posts + rail midpoints)
    ObstacleCircle { x: -8.0, z: 0.6, r: 0.34 },
    ObstacleCircle { x: -8.25, z: 1.2, r: 0.34 },
    ObstacleCircle { x: -8.5, z: 1.8, r: 0.34 },
    ObstacleCircle { x: -8.4, z: 2.4, r: 0.34 },
    ObstacleCircle { x: -8.3, z: 3.0, r: 0.34 },
    ObstacleCircle { x: -7.6, z: -6.2, r: 0.34 },
    ObstacleCircle { x: -7.15, z: -6.7, r: 0.34 },
    ObstacleCircle { x: -6.7, z: -7.2, r: 0.34 },
    ObstacleCircle { x: -6.15, z: -7.5, r: 0.34 },
    ObstacleCircle { x: -5.6, z: -7.8, r: 0.34 },
];

pub const WORK_SLOTS: &[AgentWorkSlot] = &[
    AgentWorkSlot { x: 3.88, z: -3.86, facing_yaw: std::f32::consts::PI + 0.35 },
    AgentWorkSlot { x: 5.72, z: -3.86, facing_yaw: std::f32::consts::PI - 0.35 },
    AgentWorkSlot { x: 4.02, z: -1.48, facing_yaw: std::f32::consts::PI + 0.44 },
    AgentWorkSlot { x: 5.78, z: -1.48, facing_yaw: std::f32::consts::PI - 0.44 },
    AgentWorkSlot { x: 4.85, z: -3.55, facing_yaw: std::f32::consts::PI * 0.9 },
    AgentWorkSlot { x: 4.9, z: -0.95, facing_yaw: std::f32::consts::PI },
];

pub const AWAITING_SLOTS: &[(f32, f32, f32)] = &[
    (0.45, 0.55, 0.2),
    (-0.95, 0.72, 0.4),
    (2.35, 0.05, -0.4),
    (-0.25, 1.95, 0.0),
];

pub const MEETING_SLOTS: &[(f32, f32, f32)] = &[
    (-3.48, 3.58, -std::f32::consts::FRAC_PI_4),
    (-5.32, 3.58, std::f32::consts::FRAC_PI_4),
    (-5.32, 5.42, 3.0 * std::f32::consts::FRAC_PI_4),
    (-3.48, 5.42, -3.0 * std::f32::consts::FRAC_PI_4),
];

pub const CELEBRATING_SLOTS: &[(f32, f32, f32)] = &[
    (-3.48, 3.58, -std::f32::consts::FRAC_PI_4),
    (-5.32, 3.58, std::f32::consts::FRAC_PI_4),
    (-5.32, 5.42, 3.0 * std::f32::consts::FRAC_PI_4),
    (-3.48, 5.42, -3.0 * std::f32::consts::FRAC_PI_4),
];

pub const FAILED_SLOTS: &[(f32, f32, f32)] = &[
    (-1.9, 1.4, 0.5),
    (1.5, 2.2, -0.3),
    (-0.4, 2.6, 0.0),
];

pub const REST_SLOTS: &[(f32, f32, f32)] = &[
    (-3.45, -3.05, 0.65),
    (-4.85, -2.25, 0.8),
    (-1.85, 4.15, -1.0),
    (2.65, 3.65, -0.5),
];

pub fn smoothstep(edge0: f32, edge1: f32, x: f32) -> f32 {
    let t = ((x - edge0) / (edge1 - edge0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

pub fn sample_terrain_y(x: f32, z: f32) -> f32 {
    let r = x.hypot(z);
    let angle = z.atan2(x);
    let shore_warp = 0.35 * (angle * 3.0 + 0.6).sin() + 0.22 * (angle * 5.0 - 0.8).cos();
    let eff_r = r + shore_warp;

    let cabin_d = (x + 4.6).hypot(z + 4.0);
    let studio_d = (x - 4.8).hypot(z + 3.6);
    let cabin_t = 1.0 - smoothstep(3.15, 4.15, cabin_d);
    let studio_t = 1.0 - smoothstep(3.45, 4.55, studio_d);
    let terrace = cabin_t.max(studio_t) * 0.28;

    let mut garden_t = 0.0;
    if z > 2.4 {
        let plaza_clear = smoothstep(4.2, 6.2, r);
        garden_t = 0.04 * plaza_clear * (0.5 + 0.5 * (x * 0.45).sin() * (z * 0.35).cos());
    }

    let rim_drop = smoothstep(10.8, 12.6, eff_r) * 0.34;
    let cliff_drop = smoothstep(12.2, 15.0, eff_r) * 1.15;

    if x.abs() < 1.55 && z > 7.4 && z < 12.2 {
        let pier_blend = 1.0 - smoothstep(1.15, 1.55, x.abs());
        let base = terrace + garden_t - rim_drop - cliff_drop;
        let k = pier_blend * smoothstep(7.4, 8.2, z);
        return base * (1.0 - k) - 0.12 * k;
    }

    terrace + garden_t - rim_drop - cliff_drop
}

pub fn sample_walk_y(x: f32, z: f32) -> f32 {
    if x.abs() <= 1.22 && (7.65..=11.9).contains(&z) {
        return 0.14;
    }
    let base = sample_terrain_y(x, z);
    let r = x.hypot(z);
    if r <= 5.05 {
        return base.max(if r <= 2.29 { 0.057 } else { 0.042 });
    }
    if (x + 4.6).hypot(z + 4.0) <= 3.35 {
        return base.max(0.29);
    }
    if (x - 4.8).hypot(z + 3.6) <= 3.72 {
        return base.max(0.29);
    }
    if (x + 4.4).hypot(z - 4.5) <= 1.92 {
        return base + 0.22;
    }
    base
}

/// Extra vertical lift so NPCs seated on the Meeting Pavilion stools rest cleanly on the cushion.
pub fn meeting_seat_lift(x: f32, z: f32) -> f32 {
    let mut min_d = f32::MAX;
    for &(sx, sz, _) in MEETING_SLOTS {
        let d = (x - sx).hypot(z - sz);
        if d < min_d {
            min_d = d;
        }
    }
    0.42 * (1.0 - smoothstep(0.18, 0.42, min_d))
}

pub fn is_on_pier(x: f32, z: f32) -> bool {
    x.abs() <= PIER_HALF_WIDTH && (PIER_Z_START..=PIER_Z_END).contains(&z)
}

pub fn clamp_to_walkable(x: f32, z: f32) -> (f32, f32) {
    if is_on_pier(x, z) {
        return (x, z);
    }
    let r = x.hypot(z);
    if r <= ISLAND_WALK_RADIUS {
        return (x, z);
    }
    if z > 0.0 && x.abs() <= PIER_HALF_WIDTH && z <= PIER_Z_END {
        return (x, z.min(PIER_Z_END));
    }
    if z > PIER_Z_START && x.abs() < 1.8 {
        return (x.clamp(-PIER_HALF_WIDTH, PIER_HALF_WIDTH), z.min(PIER_Z_END));
    }
    let s = ISLAND_WALK_RADIUS / r.max(1e-6);
    (x * s, z * s)
}

pub fn resolve_movement(x: f32, z: f32, dx: f32, dz: f32, radius: f32) -> (f32, f32) {
    let mut nx = x + dx;
    let mut nz = z + dz;
    for _ in 0..4 {
        for obs in OBSTACLES {
            let ox = nx - obs.x;
            let oz = nz - obs.z;
            let dist = ox.hypot(oz);
            let min_d = obs.r + radius;
            if dist < min_d {
                if dist > 1e-5 {
                    let push = min_d - dist;
                    nx += (ox / dist) * push;
                    nz += (oz / dist) * push;
                } else {
                    nx += min_d;
                }
            }
        }
        let (cx, cz) = clamp_to_walkable(nx, nz);
        nx = cx;
        nz = cz;
    }
    (nx, nz)
}

pub fn steer_toward(from_x: f32, from_z: f32, to_x: f32, to_z: f32, radius: f32) -> (f32, f32, f32) {
    let vx = to_x - from_x;
    let vz = to_z - from_z;
    let dist = vx.hypot(vz);
    if dist < 1e-4 {
        return (0.0, 0.0, 0.0);
    }
    let mut dir_x = vx / dist;
    let mut dir_z = vz / dist;

    for obs in OBSTACLES {
        let ox = obs.x - from_x;
        let oz = obs.z - from_z;
        let proj = ox * dir_x + oz * dir_z;
        let avoid_range = obs.r + radius + 1.05;
        if proj <= 0.0 || proj > avoid_range {
            continue;
        }
        let perp_x = ox - dir_x * proj;
        let perp_z = oz - dir_z * proj;
        let perp_d = perp_x.hypot(perp_z);
        let clear_d = obs.r + radius + 0.18;
        if perp_d < clear_d {
            let sign = if dir_x * oz - dir_z * ox >= 0.0 {
                -1.0
            } else {
                1.0
            };
            let weight = (1.0 - perp_d / clear_d) * (1.0 - proj / avoid_range) * 1.35;
            dir_x += -dir_z * sign * weight;
            dir_z += dir_x * sign * weight;
        }
    }

    let len = dir_x.hypot(dir_z).max(1e-6);
    (dir_x / len, dir_z / len, dist)
}

#[derive(Clone, Debug, PartialEq)]
pub enum PickHit {
    Player,
    Bifang,
    Agent(String),
    Landmark(&'static str),
    Ground(f32, f32),
    Background,
}

fn ray_sphere(origin: Vec3, dir: Vec3, center: Vec3, radius: f32) -> Option<f32> {
    let oc = origin - center;
    let b = oc.dot(dir);
    let c = oc.dot(oc) - radius * radius;
    let disc = b * b - c;
    if disc < 0.0 {
        return None;
    }
    let t = -b - disc.sqrt();
    if t > 0.05 {
        Some(t)
    } else {
        None
    }
}

pub fn sample_walk_y_in(space: SceneSpace, x: f32, z: f32) -> f32 {
    match space {
        SceneSpace::Cabin => {
            let radius = (x - 0.05).hypot(z - 0.35);
            let rug = 0.020 * (1.0 - smoothstep(1.43, 1.61, radius));
            let mat = (x - 2.42).abs().max((z - 0.95).abs() * 0.65);
            rug.max(0.028 * (1.0 - smoothstep(0.28, 0.36, mat)))
        }
        SceneSpace::Island => sample_walk_y(x, z),
    }
}

pub fn resolve_movement_in(space: SceneSpace, x: f32, z: f32, dx: f32, dz: f32, radius: f32) -> (f32, f32) {
    match space {
        SceneSpace::Island => resolve_movement(x, z, dx, dz, radius),
        SceneSpace::Cabin => {
            let mut nx = x + dx;
            let mut nz = z + dz;
            for _ in 0..4 {
                for obs in CABIN_OBSTACLES {
                    let ox = nx - obs.x;
                    let oz = nz - obs.z;
                    let dist = ox.hypot(oz);
                    let min_d = obs.r + radius;
                    if dist < min_d {
                        if dist > 1e-5 {
                            let push = min_d - dist;
                            nx += (ox / dist) * push;
                            nz += (oz / dist) * push;
                        } else {
                            nx += min_d;
                        }
                    }
                }
                nx = nx.clamp(CABIN_WALK_MIN_X, CABIN_WALK_MAX_X);
                nz = nz.clamp(CABIN_WALK_MIN_Z, CABIN_WALK_MAX_Z);
            }
            (nx, nz)
        }
    }
}

pub fn steer_toward_in(
    space: SceneSpace,
    from_x: f32,
    from_z: f32,
    to_x: f32,
    to_z: f32,
    radius: f32,
) -> (f32, f32, f32) {
    match space {
        SceneSpace::Island => steer_toward(from_x, from_z, to_x, to_z, radius),
        SceneSpace::Cabin => {
            let vx = to_x - from_x;
            let vz = to_z - from_z;
            let dist = vx.hypot(vz);
            if dist < 1e-4 {
                return (0.0, 0.0, 0.0);
            }
            let mut dir_x = vx / dist;
            let mut dir_z = vz / dist;
            for obs in CABIN_OBSTACLES {
                let ox = obs.x - from_x;
                let oz = obs.z - from_z;
                let proj = ox * dir_x + oz * dir_z;
                let avoid_range = obs.r + radius + 0.85;
                if proj <= 0.0 || proj > avoid_range {
                    continue;
                }
                let perp_x = ox - dir_x * proj;
                let perp_z = oz - dir_z * proj;
                let perp_d = perp_x.hypot(perp_z);
                let clear_d = obs.r + radius + 0.14;
                if perp_d < clear_d {
                    let sign = if dir_x * oz - dir_z * ox >= 0.0 {
                        -1.0
                    } else {
                        1.0
                    };
                    let weight = (1.0 - perp_d / clear_d) * (1.0 - proj / avoid_range) * 1.25;
                    dir_x += -dir_z * sign * weight;
                    dir_z += dir_x * sign * weight;
                }
            }
            let len = dir_x.hypot(dir_z).max(1e-6);
            (dir_x / len, dir_z / len, dist)
        }
    }
}

pub fn pick_world(
    norm_x: f32,
    norm_y: f32,
    inv_vp: Mat4,
    cam_pos: Vec3,
    bifang_pos: Vec3,
    agents: &[(String, Vec3)],
) -> PickHit {
    pick_world_in(SceneSpace::Island, norm_x, norm_y, inv_vp, cam_pos, bifang_pos, agents)
}

pub fn pick_world_in(
    space: SceneSpace,
    norm_x: f32,
    norm_y: f32,
    inv_vp: Mat4,
    cam_pos: Vec3,
    bifang_pos: Vec3,
    agents: &[(String, Vec3)],
) -> PickHit {
    pick_world_with_player(space, norm_x, norm_y, inv_vp, cam_pos, None, bifang_pos, agents)
}

#[allow(clippy::too_many_arguments)]
pub fn pick_world_with_player(
    space: SceneSpace,
    norm_x: f32,
    norm_y: f32,
    inv_vp: Mat4,
    cam_pos: Vec3,
    player_pos: Option<Vec3>,
    bifang_pos: Vec3,
    agents: &[(String, Vec3)],
) -> PickHit {
    let ndc_x = norm_x * 2.0 - 1.0;
    let ndc_y = 1.0 - norm_y * 2.0;
    let far4 = inv_vp * Vec4::new(ndc_x, ndc_y, 1.0, 1.0);
    if far4.w.abs() < 1e-6 {
        return PickHit::Background;
    }
    let far = far4.truncate() / far4.w;
    let dir = (far - cam_pos).normalize_or_zero();
    if dir.length_squared() < 1e-6 {
        return PickHit::Background;
    }

    let mut best_t = f32::INFINITY;
    let mut best_hit = PickHit::Background;

    if let Some(pp) = player_pos {
        if let Some(t) = ray_sphere(cam_pos, dir, pp + Vec3::new(0.0, 0.54, 0.0), 0.46) {
            if t < best_t {
                best_t = t;
                best_hit = PickHit::Player;
            }
        }
    }

    if let Some(t) = ray_sphere(cam_pos, dir, bifang_pos + Vec3::new(0.0, 0.12, 0.0), 0.50) {
        if t < best_t {
            best_t = t;
            best_hit = PickHit::Bifang;
        }
    }

    if space == SceneSpace::Island {
        for (id, pos) in agents {
            if let Some(t) = ray_sphere(cam_pos, dir, *pos + Vec3::new(0.0, 0.15, 0.0), 0.48) {
                if t < best_t {
                    best_t = t;
                    best_hit = PickHit::Agent(id.clone());
                }
            }
        }
    }

    let anchors = match space {
        SceneSpace::Cabin => CABIN_LANDMARKS,
        SceneSpace::Island => LANDMARK_ANCHORS,
    };
    for anchor in anchors {
        // The panoramic window is a plane behind the furniture. A sphere this
        // wide extends through the plant and steals taps from its leaves.
        if space == SceneSpace::Cabin && anchor.target == "window" {
            if dir.z < -1e-5 {
                let t = (anchor.z - cam_pos.z) / dir.z;
                let point = cam_pos + t * dir;
                if t > 0.05 && t < best_t && point.x.abs() <= 1.65
                    && (0.44..=2.62).contains(&point.y)
                {
                    best_t = t;
                    best_hit = PickHit::Landmark(anchor.target);
                }
            }
            continue;
        }
        let base_y = sample_walk_y_in(space, anchor.x, anchor.z);
        let center_y = if space == SceneSpace::Cabin && anchor.target == "doorplate" {
            2.02
        } else {
            base_y + anchor.hit_height * 0.48
        };
        let center = Vec3::new(anchor.x, center_y, anchor.z);
        let rad = if space == SceneSpace::Cabin {
            anchor.hit_radius
        } else {
            anchor.hit_radius.max(anchor.hit_height * 0.42)
        };
        if let Some(t) = ray_sphere(cam_pos, dir, center, rad) {
            if t < best_t {
                best_t = t;
                best_hit = PickHit::Landmark(anchor.target);
            }
        }
    }

    if !matches!(best_hit, PickHit::Background) {
        return best_hit;
    }

    if space == SceneSpace::Cabin {
        if dir.y < -0.02 {
            let t = -cam_pos.y / dir.y;
            if t > 0.2 && t < 36.0 {
                let hit = cam_pos + dir * t;
                if hit.x >= CABIN_WALK_MIN_X - 0.55
                    && hit.x <= CABIN_WALK_MAX_X + 0.55
                    && hit.z >= CABIN_WALK_MIN_Z - 0.55
                    && hit.z <= CABIN_WALK_MAX_Z + 0.55
                {
                    let (cx, cz) = resolve_movement_in(SceneSpace::Cabin, hit.x, hit.z, 0.0, 0.0, 0.40);
                    return PickHit::Ground(cx, cz);
                }
            }
        }
        return PickHit::Background;
    }

    // Ray-march against walkable island height field
    if dir.y < -0.02 {
        let mut t = 1.0f32;
        // The portrait overview can be farther than 48 m from the far shore.
        let march_limit = cam_pos.length() + PIER_Z_END + 1.0;
        while t < march_limit {
            let p = cam_pos + dir * t;
            let ground = sample_walk_y(p.x, p.z);
            if p.y <= ground {
                let mut lo = (t - 0.6).max(0.5);
                let mut hi = t;
                for _ in 0..5 {
                    let mid = 0.5 * (lo + hi);
                    let mp = cam_pos + dir * mid;
                    if mp.y <= sample_walk_y(mp.x, mp.z) {
                        hi = mid;
                    } else {
                        lo = mid;
                    }
                }
                let hit = cam_pos + dir * hi;
                if is_on_pier(hit.x, hit.z) || hit.x.hypot(hit.z) <= ISLAND_WALK_RADIUS + 0.5 {
                    let (cx, cz) = clamp_to_walkable(hit.x, hit.z);
                    return PickHit::Ground(cx, cz);
                }
                break;
            }
            t += 0.55;
        }
    }

    PickHit::Background
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cabin_spawn_and_landmarks_are_valid() {
        let bifang_r = 0.42;
        for (px, pz) in [(CABIN_PLAYER_SPAWN.x, CABIN_PLAYER_SPAWN.z), (-0.78_f32, 0.58_f32)] {
            for obs in CABIN_OBSTACLES {
                let d = (px - obs.x).hypot(pz - obs.z);
                assert!(
                    d >= obs.r + bifang_r - 1e-3,
                    "Cabin spawn ({px},{pz}) overlaps obs ({},{}) d={d:.3}",
                    obs.x,
                    obs.z
                );
            }
        }
        let (rx, rz) = resolve_movement_in(SceneSpace::Cabin, 5.0, -5.0, 0.0, 0.0, bifang_r);
        assert!(rx <= CABIN_WALK_MAX_X && rz >= CABIN_WALK_MIN_Z);
        for a in CABIN_LANDMARKS {
            assert!(a.x.is_finite() && a.z.is_finite() && a.hit_radius > 0.0);
        }
    }

    #[test]
    fn terrain_and_walk_bounds_are_valid() {
        assert!(sample_terrain_y(0.0, 0.0).is_finite());
        assert!(sample_terrain_y(-4.6, -4.0) > 0.2);
        assert!(is_on_pier(0.0, 9.5));
        let (cx, cz) = clamp_to_walkable(20.0, 0.0);
        assert!((cx.hypot(cz) - ISLAND_WALK_RADIUS).abs() < 0.05);
        let (rx, rz) = resolve_movement(1.6, -1.6, 0.0, 0.0, 0.42);
        assert!((rx - 1.6).hypot(rz + 1.6) >= 1.4);
        let (dx, dz, dist) = steer_toward(-3.0, -2.0, 4.0, -1.0, 0.42);
        assert!((dx.hypot(dz) - 1.0).abs() < 1e-4 && dist > 6.0);
        for a in LANDMARK_ANCHORS {
            assert!(sample_walk_y(a.x, a.z).is_finite());
        }
    }

    #[test]
    fn boulders_and_props_block_actors_and_slots_are_clear() {
        let radius = 0.44;
        // Rocks & lampposts push actors cleanly outside
        for (ox, oz, orad) in [
            (-10.2, 0.5, 0.98),
            (10.4, 1.0, 1.08),
            (-5.8, 8.5, 1.18),
            (7.1, 7.1, 0.95),
            (-9.6, -4.4, 0.88),
            (9.8, -4.2, 1.05),
            (2.8, 9.2, 0.92),
            (-3.3, -9.6, 1.12),
            (-1.32, -1.86, 0.26),
            (2.6, -0.8, 0.26),
            (-2.8, 2.2, 0.26),
            (2.8, 2.6, 0.26),
            (-1.4, 6.2, 0.26),
            (2.2, 5.4, 0.26),
        ] {
            let (rx, rz) = resolve_movement(ox, oz, 0.0, 0.0, radius);
            let dist = (rx - ox).hypot(rz - oz);
            let expected = orad + radius - 1e-3;
            assert!(
                dist >= expected || (rx.hypot(rz) - ISLAND_WALK_RADIUS).abs() < 0.05,
                "rock/lamp ({ox},{oz}) dist={dist} < {expected}"
            );
        }

        // Bifang spawn and all NPC slots stay clear of every obstacle
        let bifang_r = 0.44;
        for obs in OBSTACLES {
            let d = (-0.6 - obs.x).hypot(1.8 - obs.z);
            assert!(d >= obs.r + bifang_r - 1e-3, "Bifang spawn overlaps obs ({},{})", obs.x, obs.z);
        }
        let npc_r = 0.36;
        for s in WORK_SLOTS {
            for obs in OBSTACLES {
                let is_desk = (obs.r - 0.72).abs() < 1e-4 && obs.x > 3.0 && obs.z < -1.5;
                let min_d = if is_desk { 0.90 } else { obs.r + npc_r - 1e-3 };
                let d = (s.x - obs.x).hypot(s.z - obs.z);
                assert!(d >= min_d, "WORK_SLOT ({},{}) overlaps ({},{}) d={d:.3} < {min_d:.3}", s.x, s.z, obs.x, obs.z);
            }
        }
        for group in [AWAITING_SLOTS, MEETING_SLOTS, CELEBRATING_SLOTS, FAILED_SLOTS, REST_SLOTS] {
            for &(sx, sz, _) in group {
                for obs in OBSTACLES {
                    let d = (sx - obs.x).hypot(sz - obs.z);
                    assert!(d >= obs.r + npc_r - 1e-3, "slot ({sx},{sz}) overlaps ({},{})", obs.x, obs.z);
                }
            }
        }
        for &(sx, sz, yaw) in MEETING_SLOTS {
            let tx = -4.4 - sx;
            let tz = 4.5 - sz;
            let dot = (yaw.sin() * tx + yaw.cos() * tz) / tx.hypot(tz);
            assert!(dot > 0.99, "MEETING_SLOT ({sx},{sz}) yaw={yaw:.3} not facing table (dot={dot:.3})");
            assert!(meeting_seat_lift(sx, sz) > 0.35, "MEETING_SLOT ({sx},{sz}) missing seat lift");
        }
    }
}
