//! Intersect a ray through the actual view, including the chat offset and orbit.
use crate::travel::Place;
use glam::{Mat4, Vec3, vec3};

#[derive(serde::Deserialize)]
struct Pin {
    center: [f32; 3],
    size: [f32; 3],
}

impl Pin {
    fn volume(&self, name: &'static str) -> (&'static str, Vec3, Vec3) {
        (name, self.center.into(), self.size.into())
    }
}

#[derive(serde::Deserialize)]
pub struct Pins {
    radio: Pin,
    cartridge: Pin,
    corkboard: Pin,
    workbench: Pin,
    bookshelf: Pin,
}

impl Pins {
    pub fn positions(&self, camera: Mat4, place: Place) -> serde_json::Value {
        let project = |center: [f32; 3]| {
            let p = camera.project_point3(Vec3::from(center));
            serde_json::json!({"x":(1.+p.x)*0.5,"y":(1.-p.y)*0.5})
        };
        serde_json::json!({"room":place.name(),"positions":{
            "corkboard":project(self.corkboard.center),
            "workbench":project(self.workbench.center),
            "bookshelf":project(self.bookshelf.center),
            // Attachment points on the two open edges of the unified plinth.
            "leftExit":project([-1.85, -0.10, 3.42]),
            "rightExit":project([3.42, -0.10, -0.95]),
        }})
    }
}

pub fn pick(pins: &Pins, camera: Mat4, body: Vec3, [x, y]: [f32; 2], _place: Place) -> &'static str {
    let inv = camera.inverse();
    let at = |depth| inv.project_point3(vec3(2. * x - 1., 1. - 2. * y, depth));
    let start = at(0.);
    let ray = (at(1.) - start).normalize();
    let offset = body - start;
    if (offset - ray * offset.dot(ray)).length() < 0.65 {
        return "bifang";
    }
    // Every interactive zone is reachable directly on the unified island.
    let objects = [
        ("mirror", vec3(-2.22, 0.88, 0.90), vec3(0.60, 1.65, 0.78)),
        ("calendar", vec3(-3.05, 1.49, 0.58), vec3(0.28, 0.70, 0.59)),
        pins.radio.volume("radio"),
        pins.cartridge.volume("cartridge"),
        pins.corkboard.volume("corkboard"),
        pins.bookshelf.volume("bookshelf"),
        pins.workbench.volume("workbench"),
        ("window", vec3(0.25, 1.45, -3.06), vec3(1.85, 1.35, 0.25)),
        ("workbench", vec3(2.18, 1.0, -2.25), vec3(1.90, 1.35, 1.15)),
        ("bookshelf", vec3(2.96, 0.56, -0.10), vec3(0.42, 1.10, 1.18)),
        ("plant", vec3(2.12, 0.45, 2.08), vec3(0.76, 0.90, 0.76)),
    ];
    let mut nearest: Option<(&'static str, f32)> = None;
    for &(name, center, extent) in &objects {
        let a = (center - extent * 0.5 - start) / ray;
        let b = (center + extent * 0.5 - start) / ray;
        let t_near = a.min(b).max_element().max(0.);
        let t_far = a.max(b).min_element();
        if t_near <= t_far && nearest.is_none_or(|(_, best)| t_near < best) {
            nearest = Some((name, t_near));
        }
    }
    nearest.map_or("background", |(name, _)| name)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::motion::Motion;
    #[test]
    fn hit_follows_chat_and_orbit() {
        let scene: crate::room::Scene =
            serde_json::from_str(include_str!("baked/scene.json")).unwrap();
        for ratio in [0.34, 0.62, 0.84] {
            for angle in [-0.26, 0., 0.26] {
                let motion = Motion {
                    ratio: Some(ratio),
                    orbit: [angle, 0.04],
                    ..Default::default()
                };
                let data = motion.uniforms(0.46, &[0.; 16], false);
                let cam = Mat4::from_cols_array_2d(data[..4].try_into().unwrap());
                let body = Vec3::from_slice(&data[11]);
                for (name, pos) in [
                    ("bifang", body),
                    ("radio", scene.pins.radio.center.into()),
                    ("cartridge", scene.pins.cartridge.center.into()),
                    ("bookshelf", vec3(-2.14, 1.61, -2.92)),
                    ("workbench", vec3(-0.35, 0.38, -0.25)),
                    ("calendar", vec3(-3.05, 1.49, 0.58)),
                    ("window", vec3(0.25, 1.45, -3.06)),
                    ("mirror", vec3(-2.22, 0.88, 0.90)),
                    ("corkboard", vec3(-3.05, 1.45, -0.45)),
                    ("plant", vec3(2.12, 0.45, 2.08)),
                ] {
                    let p = cam.project_point3(pos);
                    assert_eq!(
                        pick(
                            &scene.pins,
                            cam,
                            body,
                            [0.5 + p.x * 0.5, 0.5 - p.y * 0.5],
                            Place::Cabin
                        ),
                        name,
                        "{ratio} {angle}"
                    );
                }
                assert_eq!(
                    pick(&scene.pins, cam, body, [0.01, 0.97], Place::Cabin),
                    "background"
                );
            }
        }
    }
}
