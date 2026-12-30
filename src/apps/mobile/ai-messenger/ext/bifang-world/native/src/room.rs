//! Resolve the material table only when the product snapshot changes.
use serde::Deserialize;
use std::collections::HashMap;

#[derive(Deserialize, Clone, PartialEq, Default)]
#[serde(default)]
pub struct Room {
    pub place: crate::travel::Place,
    pub preset: String,
    pub reduce: bool,
    stage: u8,
    online: bool,
    monitor: String,
    theme: String,
    pub period: String,
    pub bedtime: bool,
    pub delivered: bool,
    day: usize,
    weekday: usize,
    notes: Vec<Note>,
    mail: String,
    radio: String,
    cartridge: String,
}

#[derive(Deserialize, Clone, PartialEq)]
struct Note {
    color: String,
    done: bool,
}

#[derive(Deserialize)]
struct Variant {
    tint: [f32; 3],
    texture: i32,
}

#[derive(Deserialize)]
struct Station {
    key: String,
    value: String,
}

#[derive(Deserialize)]
pub struct Mesh {
    pub zone: String,
    #[serde(default)]
    pub preset: Option<String>,
    stage: Option<u8>,
    #[serde(default)]
    led: bool,
    #[serde(default)]
    monitor: bool,
    station: Option<Station>,
    pub start: u32,
    pub count: u32,
    #[serde(rename = "smoothCount")]
    pub smooth_count: Option<u32>,
    pub mode: u32,
    pub texture: i32,
    pub alpha: bool,
    pub shadow: bool,
    variants: Option<[Variant; 2]>,
    note: Option<usize>,
    pub mail: Option<String>,
    #[serde(default, rename = "checkPaper")]
    check_paper: bool,
    #[serde(default)]
    pub filed: bool,
    #[serde(default)]
    pin: bool,
    #[serde(default)]
    postcard: bool,
}

#[derive(Deserialize)]
pub struct Scene {
    pub draws: Vec<Mesh>,
    pub pins: crate::hit::Pins,
    pub shadow: [f32; 16],
    pub textures: usize,
    sky: [i32; 2],
    pub paper: HashMap<String, [f32; 3]>,
}

impl Scene {
    /// Add the character's coat shell from a Rust parametric surface.  Static
    /// room furniture and the authored facial landmarks remain baked scene
    /// assets, while the body's silhouette is now generated at runtime.
    pub fn add_procedural_body(&mut self, vertices: &mut Vec<f32>) {
        let start = (vertices.len() / 12) as u32;
        let rings = 34_u32;
        let segments = 64_u32;
        let p = 2.92_f32;
        let spow = |v: f32| v.signum() * v.abs().powf(2.0 / p);
        for row in 0..rings {
            let a0 =
                -std::f32::consts::FRAC_PI_2 + std::f32::consts::PI * row as f32 / rings as f32;
            let a1 = -std::f32::consts::FRAC_PI_2
                + std::f32::consts::PI * (row + 1) as f32 / rings as f32;
            for col in 0..segments {
                let b0 = std::f32::consts::TAU * col as f32 / segments as f32;
                let b1 = std::f32::consts::TAU * (col + 1) as f32 / segments as f32;
                let point = |a: f32, b: f32| {
                    let y = a.sin();
                    let r = a.cos();
                    let x = r * b.cos();
                    let z = r * b.sin();
                    let p = [0.258 * spow(x), 0.242 * spow(y), 0.254 * spow(z)];
                    let n = [spow(x) / 0.258, spow(y) / 0.242, spow(z) / 0.254];
                    let length = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt().max(1e-5);
                    [
                        p[0],
                        p[1],
                        p[2],
                        0.,
                        n[0] / length,
                        n[1] / length,
                        n[2] / length,
                        0.,
                        1.,
                        1.,
                        1.,
                        1.,
                    ]
                };
                let v = [
                    point(a0, b0),
                    point(a1, b1),
                    point(a1, b0),
                    point(a0, b0),
                    point(a0, b1),
                    point(a1, b1),
                ];
                for item in v {
                    vertices.extend_from_slice(&item);
                }
            }
        }
        self.draws.push(Mesh {
            station: None,
            zone: "pet".into(),
            preset: None,
            stage: None,
            led: false,
            monitor: false,
            start,
            count: (vertices.len() / 12) as u32 - start,
            smooth_count: None,
            mode: 21,
            texture: -1,
            alpha: false,
            shadow: true,
            variants: None,
            note: None,
            mail: None,
            check_paper: false,
            filed: false,
            pin: false,
            postcard: false,
        });
    }

    /// The original reference asset gives the antenna orb a very large
    /// presence in the portrait camera. Scale only the orb section of mode 6
    /// around the collar so the face remains the visual anchor at phone size.
    pub fn refine_character_landmarks(&self, vertices: &mut [f32]) {
        for item in self
            .draws
            .iter()
            .filter(|item| item.zone == "pet" && item.mode == 6)
        {
            for index in item.start as usize..(item.start + item.count) as usize {
                let base = index * 12;
                let y = vertices[base + 1];
                if y <= 0.43 {
                    continue;
                }
                let scale = 0.84_f32;
                vertices[base] *= scale;
                vertices[base + 1] = 0.244 + (y - 0.244) * scale;
                vertices[base + 2] *= scale;
                // Keep the orb's normal unit length after the non-uniform
                // transform around the collar.
                let nx = vertices[base + 4];
                let ny = vertices[base + 5];
                let nz = vertices[base + 6];
                let length = (nx * nx + ny * ny + nz * nz).sqrt().max(1e-5);
                vertices[base + 4] = nx / length;
                vertices[base + 5] = ny / length;
                vertices[base + 6] = nz / length;
            }
        }
    }
}

#[cfg(test)]
mod character_tests {
    use super::*;
    #[test]
    fn sculpted_body_is_generated_in_native_geometry() {
        let mut scene: Scene = serde_json::from_str(include_str!("baked/scene.json")).unwrap();
        let mut vertices: Vec<f32> = crate::render::GEOMETRY
            .chunks_exact(4)
            .map(|bytes| f32::from_le_bytes(bytes.try_into().unwrap()))
            .collect();
        let previous = vertices.len() / 12;
        scene.add_procedural_body(&mut vertices);
        let body = scene.draws.last().unwrap();
        assert_eq!(body.mode, 21);
        assert_eq!(body.start as usize, previous);
        assert!(body.count > 10_000);
        assert_eq!(vertices.len() % 12, 0);
        assert!(
            vertices[body.start as usize * 12..]
                .iter()
                .all(|v| v.is_finite())
        );
    }
}

impl Scene {
    // The instance record holds the shader mode and either a linear color
    // multiplier or the calendar atlas origin. None skips a hidden mesh.
    pub fn material(&self, item: &Mesh, room: &Room) -> (Option<usize>, [f32; 4]) {
        let mut tex = item.texture;
        let mut tint = [1.; 3];
        let mut visible = item.stage.is_none_or(|s| s == room.stage);
        if item.led && room.online {
            tint = [0.025, 1.7, 0.4];
        }
        if item.monitor {
            tint = match room.monitor.as_str() {
                "waiting" => [2.5, 1., 0.3],
                "running" => [0.5, 1.2, 2.],
                "ready" => [0.3, 1.6, 1.4],
                _ => [1.; 3],
            };
        }
        if let Some(part) = &item.station {
            let selected = match part.key.as_str() {
                "radio" => match room.radio.as_str() {
                    "online" | "busy" | "waiting" => &room.radio,
                    _ => "quiet",
                },
                "cartridge" => match room.cartridge.as_str() {
                    "code" | "star" | "grid" => &room.cartridge,
                    _ => "board",
                },
                _ => return (None, [0.; 4]),
            };
            visible = part.value == selected;
        }
        if item.filed {
            visible = room.delivered;
        }
        if item.check_paper {
            tint[0] = 0.;
        }
        if let Some(part) = item.mail.as_deref() {
            visible = !room.mail.is_empty();
            if part == "seal" {
                tint = match room.mail.as_str() {
                    "waiting" => [0.745, 0.078, 0.028],
                    "running" => [0., 0.209, 0.171],
                    _ => [0.242, 0.141, 0.515],
                };
            }
        } else if item.mode == 10 {
            let index = room.weekday.min(6) * 31 + room.day.clamp(1, 31) - 1;
            tint = [(index % 16) as f32, (index / 16) as f32, 0.];
        } else if item.mode == 2 {
            tex = match room.period.as_str() {
                "morning" => self.sky[0],
                "evening" => self.sky[1],
                _ => tex,
            };
        } else if let Some(i) = item.note {
            if let Some(note) = room.notes.get(i) {
                if item.pin {
                    if note.done {
                        tint = [0.012, 10.6, 5.6];
                    }
                } else {
                    let amber = self.paper["amber"];
                    let paper = self.paper.get(&note.color).unwrap_or(&amber);
                    tint = std::array::from_fn(|i| {
                        paper[i] / amber[i] * if note.done { 0.68 } else { 1. }
                    });
                }
            } else {
                visible = false;
            }
        } else if item.postcard {
            visible = room.notes.len() < 3;
        } else if let Some(ref variants) = item.variants {
            let variant = match room.theme.as_str() {
                "nordic-mist" => Some(&variants[0]),
                "midnight-studio" => Some(&variants[1]),
                _ => None,
            };
            if let Some(v) = variant {
                tint = v.tint;
                tex = v.texture;
            }
        }
        let active_preset = if room.preset == "ai-office" {
            "ai-office"
        } else {
            "cozy-cabin"
        };
        if let Some(p) = item.preset.as_deref()
            && p != active_preset
        {
            visible = false;
        }
        (
            visible.then_some((tex + 1) as usize),
            [item.mode as f32, tint[0], tint[1], tint[2]],
        )
    }
}

#[test]
fn calendar_and_note_layers_follow_product_data() {
    let scene: Scene = serde_json::from_str(include_str!("baked/scene.json")).unwrap();
    let room: Room =
        serde_json::from_str(r#"{"day":31,"weekday":6,"notes":[{"color":"teal","done":false}]}"#)
            .unwrap();
    let note_parts = scene
        .draws
        .iter()
        .filter(|m| m.note.is_some() && scene.material(m, &room).0.is_some())
        .count();
    assert_eq!(note_parts, 2);
    let date = scene.draws.iter().find(|m| m.mode == 10).unwrap();
    assert_eq!(scene.material(date, &room).1, [10., 8., 13., 0.]);
}

#[test]
fn scene_preset_switches_mutually_exclusively_between_cabin_and_office() {
    let scene: Scene = serde_json::from_str(include_str!("baked/scene.json")).unwrap();
    let cabin_room: Room = serde_json::from_str(r#"{"preset":"cozy-cabin"}"#).unwrap();
    let office_room: Room = serde_json::from_str(r#"{"preset":"ai-office"}"#).unwrap();

    let cabin_office_visible = scene
        .draws
        .iter()
        .filter(|m| m.preset.as_deref() == Some("ai-office") && scene.material(m, &cabin_room).0.is_some())
        .count();
    let office_visible = scene
        .draws
        .iter()
        .filter(|m| m.preset.as_deref() == Some("ai-office") && scene.material(m, &office_room).0.is_some())
        .count();
    let office_cabin_visible = scene
        .draws
        .iter()
        .filter(|m| m.preset.as_deref() == Some("cozy-cabin") && scene.material(m, &office_room).0.is_some())
        .count();
    assert_eq!(cabin_office_visible, 0);
    assert!(office_visible > 0, "ai-office preset should render baked office meshes");
    assert_eq!(office_cabin_visible, 0);
}

#[test]
fn stations_render_one_lamp_and_one_screen_for_each_snapshot() {
    let scene: Scene = serde_json::from_str(include_str!("baked/scene.json")).unwrap();
    for (radio, cartridge) in [
        ("quiet", "board"),
        ("online", "code"),
        ("busy", "star"),
        ("waiting", "grid"),
    ] {
        let room = Room {
            radio: radio.into(),
            cartridge: cartridge.into(),
            ..Default::default()
        };
        let parts: Vec<_> = scene
            .draws
            .iter()
            .filter(|mesh| scene.material(mesh, &room).0.is_some())
            .filter_map(|mesh| mesh.station.as_ref())
            .map(|part| (part.key.as_str(), part.value.as_str()))
            .collect();
        assert_eq!(parts.len(), 2);
        assert!(parts.contains(&("radio", radio)));
        assert!(parts.contains(&("cartridge", cartridge)));
    }
}
