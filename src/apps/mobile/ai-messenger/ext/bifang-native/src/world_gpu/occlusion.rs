//! The GLB batches trunks, crowns and bulbs by material. Recover the
//! original groups once at load so a whole silhouette can fade together.
use super::nav::{LAMPS, TREES, smoothstep};
use glam::{Vec2, Vec3};

const TREE: usize = 1;
pub const LAMP: usize = TREE + TREES.len();
const WIRE: usize = LAMP + LAMPS.len();
// Endpoints in build_string_lights order, indexed by the collision map.
const SPANS: [(usize, usize); 4] = [(0, 1), (1, 3), (2, 4), (3, 5)];
pub const BLOSSOM: usize = WIRE + SPANS.len();
// Matches six vec4s in the view uniform. Slot zero is always visible.
pub type Visibility = [f32; 24];
pub const ALL_VISIBLE: Visibility = [1.0; 24];

fn post(i: usize) -> Vec2 {
    Vec2::new(LAMPS[i].x, LAMPS[i].z)
}

pub fn group(name: &str, mat: u32, p: Vec3) -> u32 {
    let xz = Vec2::new(p.x, p.z);
    if name == "Env_StringLights" {
        for (i, &(a, b)) in SPANS.iter().enumerate() {
            let edge = post(b) - post(a);
            let t = ((xz - post(a)).dot(edge) / edge.length_squared()).clamp(0.0, 1.0);
            if xz.distance_squared(post(a) + edge * t) < 0.08 * 0.08 {
                return (WIRE + i) as u32;
            }
        }
    } else if name == "Env_NatureAndIslets" {
        if mat == 1 || (matches!(mat, 0 | 2) && p.y > 0.76) {
            for (i, tree) in TREES.iter().enumerate() {
                if xz.distance_squared(Vec2::new(tree.x, tree.z)) < 1.65 * 1.65 {
                    return (TREE + i) as u32;
                }
            }
        } else if matches!(mat, 3 | 4 | 5 | 11) {
            for i in 0..LAMPS.len() {
                if xz.distance_squared(post(i)) < 0.45 * 0.45 {
                    return (LAMP + i) as u32;
                }
            }
        }
    }
    0
}

// Distance of a prop to the line of sight. Objects behind the subject
// remain visible. In front, include the player's feet and the antenna.
pub fn visibility(eye: Vec3, player: Vec3, pet: Vec3) -> Visibility {
    let mut vis = ALL_VISIBLE;
    let center = player + Vec3::Y * 0.64;
    let antenna = pet + Vec3::Y * 0.17;
    let axis = (eye - center).normalize_or_zero();
    let pet_axis = (eye - antenna).normalize_or_zero();
    let line = |delta: Vec3, ray: Vec3, radius: f32, feather: f32| {
        let depth = delta.dot(ray);
        let gap = (delta - ray * depth).length();
        1.0 - smoothstep(0.10, 0.55, depth) * (1.0 - smoothstep(radius, radius + feather, gap))
    };
    let clearance = |p: Vec3, radius: f32| {
        line(p - center, axis, radius + 0.62, 0.32).min(line(
            p - antenna,
            pet_axis,
            radius + 0.44,
            0.32,
        ))
    };
    for (i, tree) in TREES.iter().enumerate() {
        let crown = Vec3::new(tree.x, 1.94, tree.z);
        // A very near crown fills the lower screen even before it
        // crosses the player. Keep it out of the walking view.
        let near = smoothstep(3.8, 5.6, (crown - center).dot(axis));
        vis[TREE + i] = (1.0 - near).min(clearance(crown, 1.09));
    }
    for i in 0..LAMPS.len() {
        let at = |x, y| Vec3::new(LAMPS[i].x + x, y, LAMPS[i].z);
        vis[LAMP + i] = clearance(at(0.24, 1.61), 0.10)
            .min(clearance(at(0.0, 0.97), 0.0))
            .min(clearance(at(0.0, 0.37), 0.0));
    }
    for (i, &(a, b)) in SPANS.iter().enumerate() {
        let mut span = vis[LAMP + a].min(vis[LAMP + b]);
        for k in 0..=8 {
            let t = k as f32 / 8.0;
            let xz = post(a).lerp(post(b), t);
            span = span.min(clearance(
                Vec3::new(xz.x, 1.85 - 1.68 * t * (1.0 - t), xz.y),
                0.22,
            ));
        }
        vis[WIRE + i] = span;
    }
    // Lower the flowering canopy toward the planter rather than leave
    // an empty pot. Ease across a wider margin than the thin wires.
    let crown = Vec3::new(0.4, 1.91, 5.2);
    vis[BLOSSOM] =
        line(crown - center, axis, 0.38, 1.16).min(line(crown - antenna, pet_axis, 0.38, 1.16));
    vis
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::world_gpu::glb::{parse_world_cabin, parse_world_island};

    #[test]
    fn scenery_groups_are_complete_and_do_not_split_triangles() {
        let map = parse_world_island().unwrap();
        let mut counts = [0; 24];
        for v in &map.opaque_vertices {
            counts[v.occluder as usize] += 1;
        }
        assert!(counts[1..BLOSSOM].iter().all(|&v| v > 0), "{counts:?}");
        assert_eq!(BLOSSOM, 23);
        let verts = &map.opaque_vertices;
        for face in map.opaque_indices.chunks_exact(3) {
            let first = &verts[face[0] as usize];
            for i in &face[1..] {
                let next = &verts[*i as usize];
                assert_eq!(
                    first.occluder, next.occluder,
                    "material {} at {:?}..{:?}",
                    first.mat_id, first.pos, next.pos
                );
            }
        }
        assert!(
            parse_world_cabin()
                .unwrap()
                .opaque_vertices
                .iter()
                .all(|v| v.occluder == 0)
        );
    }

    #[test]
    fn cable_and_bulbs_fade_together_only_in_front() {
        let (a, b) = SPANS[2];
        let midpoint = post(a).lerp(post(b), 0.5);
        let cable = Vec3::new(midpoint.x, 1.43, midpoint.y);
        let player = Vec3::new(0.0, 0.0, 1.8);
        let center = player + Vec3::Y * 0.64;
        let eye = center + 3.0 * (cable - center);
        let pet = player + Vec3::X;
        assert_eq!(visibility(eye, player, pet)[WIRE + 2], 0.0);
        let reverse = center - (eye - center) + Vec3::Y * 5.0;
        assert_eq!(visibility(reverse, player, pet)[WIRE + 2], 1.0);
        for step in 0..360 {
            let (sin, cos) = (step as f32).to_radians().sin_cos();
            let view = center + Vec3::new(sin * 9.5, 3.0, cos * 9.5);
            let vis = visibility(view, player, pet);
            assert!(vis.iter().all(|v| (0.0..=1.0).contains(v)));
            for (i, (a, b)) in SPANS.into_iter().enumerate() {
                assert!(vis[WIRE + i] <= vis[LAMP + a].min(vis[LAMP + b]));
            }
        }
    }

    #[test]
    fn near_crowns_give_way_and_the_background_stays_intact() {
        let player = Vec3::new(-0.6, 0.06, 1.8);
        let pet = Vec3::new(-1.1, 0.37, 2.48);
        let eye = player + Vec3::new(7.8, 5.8, 8.05);
        let visible = visibility(eye, player, pet);
        assert_eq!(visible[TREE + 8], 0.0);
        assert_eq!(visible[TREE + 2], 1.0);
        assert_eq!(visible[0], 1.0);
        let reverse = visibility(player * 2.0 - eye + Vec3::Y * 11.6, player, pet);
        assert_eq!(reverse[TREE + 8], 1.0);
        let through_tree = visibility(player + Vec3::new(3.62, 4.6, 11.2), player, pet);
        assert_eq!(through_tree[BLOSSOM], 0.0);
        assert_eq!(reverse[BLOSSOM], 1.0);
    }
}
