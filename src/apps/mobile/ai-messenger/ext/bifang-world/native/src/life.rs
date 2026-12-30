//! Play the same authored paths as world-scene/cabinLife.ts on the render thread.
use crate::motion::Mood;
use glam::{Mat4, Vec3, vec3};
use serde::Deserialize;
use std::sync::OnceLock;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Read,
    Letter,
    Bed,
    Deliver,
    File,
    Check,
}

#[derive(Deserialize)]
struct Track {
    name: Action,
    #[serde(rename = "loopAt")]
    loop_at: f32,
    frames: Vec<[f32; 26]>,
}
#[derive(Deserialize)]
struct Library {
    rate: f32,
    clips: Vec<Track>,
}

fn library() -> &'static Library {
    static DATA: OnceLock<Library> = OnceLock::new();
    DATA.get_or_init(|| serde_json::from_str(include_str!("baked/life.json")).unwrap())
}

#[derive(Default)]
pub struct Life {
    pub action: Option<Action>,
    pending: Option<(Action, u8, String)>,
    pub bedtime: bool,
    pub idle: f32,
    frame: f32,
    slot: u8,
    pub color: String,
    seq: u64,
}

pub struct Pose {
    pub position: Vec3,
    pub yaw: f32,
    pub pitch: f32,
    pub roll: f32,
    pub rest: f32,
    pub joy: f32,
    pub stretch: f32,
    pub floor: f32,
    pub prop: Mat4,
    pub leaf: Mat4,
    pub size: f32,
    pub grips: [[f32; 4]; 2],
}

impl Life {
    pub fn cue(&mut self, cue: &serde_json::Value) {
        let seq = cue["seq"].as_u64().unwrap_or_default();
        if seq == 0 || self.seq == seq {
            return;
        }
        let action = match cue["kind"].as_str() {
            Some("deliver") => Action::Deliver,
            Some("check") => Action::Check,
            _ => return,
        };
        self.seq = seq;
        self.pending = Some((
            action,
            cue["slot"].as_u64().unwrap_or_default().min(7) as u8,
            cue["color"].as_str().unwrap_or("amber").into(),
        ));
    }

    pub fn moving(&self) -> bool {
        self.pending.is_some()
            || self.action.is_some_and(|a| {
                let track = self.track(a);
                track.loop_at == 0. || self.frame < track.loop_at
            })
    }

    fn track(&self, action: Action) -> &'static Track {
        library().clips.iter().find(|c| c.name == action).unwrap()
    }

    pub fn advance(&mut self, dt: f32, mood: &Mood, engaged: bool, sleep: bool) {
        let work = match mood {
            Mood::Working => Some(Action::Read),
            Mood::Waiting => Some(Action::Letter),
            _ => None,
        };
        self.idle = if engaged || work.is_some() || self.pending.is_some() {
            0.
        } else {
            self.idle + dt
        };
        let bed = (sleep || (self.bedtime && self.idle > 14.)).then_some(Action::Bed);
        let desired = self.pending.as_ref().map(|v| v.0).or(work).or(bed);
        if self.action == Some(Action::Read)
            && self.frame >= 1.6 * library().rate
            && desired == Some(Action::Deliver)
        {
            self.action = Some(Action::File);
            self.frame = 0.;
            self.pending = None;
        }
        if self.action.is_none() {
            self.action = desired;
            if let Some((_, slot, color)) = self.pending.take() {
                self.slot = slot;
                self.color = color;
            }
        }
        let Some(action) = self.action else { return };
        let track = self.track(action);
        let step = dt * library().rate;
        let end = (track.frames.len() - 1) as f32;
        if track.loop_at > 0. && desired != self.action {
            self.frame = self.frame.min(track.loop_at) - step * 1.4;
            if self.frame <= 0. {
                self.action = None;
            }
        } else {
            self.frame += step;
            if self.frame >= end {
                if track.loop_at > 0. {
                    self.frame = track.loop_at + (self.frame - end) % (end - track.loop_at);
                } else {
                    self.action = None;
                }
            }
        }
        if self.action.is_none() {
            self.frame = 0.;
        }
    }

    pub fn pose(&self) -> Pose {
        let mut p = [0.; 26];
        if let Some(action) = self.action {
            let frames = &self.track(action).frames;
            let i = self.frame as usize;
            let a = frames[i];
            let b = frames[(i + 1).min(frames.len() - 1)];
            p = std::array::from_fn(|j| a[j] + (b[j] - a[j]) * self.frame.fract());
            if action == Action::Check {
                p[11] -= p[17] * (self.slot / 4) as f32 * 0.28;
                p[12] += p[17] * (self.slot % 4) as f32 * 0.24;
            }
        } else {
            p[0..3].copy_from_slice(&[0.62, 0.735, -1.52]);
        }
        let prop = Mat4::from_translation(vec3(p[10], p[11], p[12]))
            * Mat4::from_rotation_y(p[13])
            * Mat4::from_rotation_x(p[14])
            * Mat4::from_rotation_z(p[15])
            * Mat4::from_scale(Vec3::splat(p[16]));
        Pose {
            position: Vec3::from_slice(&p),
            yaw: p[3],
            pitch: p[4],
            roll: p[5],
            rest: p[6],
            joy: p[7],
            stretch: p[8],
            floor: p[9],
            prop,
            size: p[16],
            grips: [[p[18], p[19], p[20], p[21]], [p[22], p[23], p[24], p[25]]],
            leaf: prop * Mat4::from_translation(Vec3::Z * 0.055) * Mat4::from_rotation_y(p[17]),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn play(life: &mut Life, mood: Mood, seconds: f32) {
        for _ in 0..(seconds * 60.) as usize {
            let before = life.pose().position;
            life.advance(1. / 60., &mood, false, false);
            let after = life.pose().position;
            assert!(before.distance(after) < 0.16, "{before:?} -> {after:?}");
        }
    }

    #[test]
    fn handoff_at_desk_and_no_replay_on_prop_refresh() {
        let mut life = Life::default();
        play(&mut life, Mood::Working, 7.);
        assert_eq!(life.action, Some(Action::Read));
        assert!(life.pose().position.x < 0.);
        let result = json!({"seq":1,"kind":"deliver"});
        life.cue(&result);
        play(&mut life, Mood::Done, 2.9);
        assert_eq!(life.action, Some(Action::File));
        let book = life.pose().prop.transform_point3(Vec3::ZERO);
        assert!(book.distance(vec3(-2.286, 1.645, -2.922)) < 0.02);
        life.cue(&result);
        play(&mut life, Mood::Done, 4.);
        assert!(life.action.is_none());
    }

    #[test]
    fn bedtime_yields_to_work_and_resumes_after_a_quiet_interval() {
        let mut life = Life {
            bedtime: true,
            ..Default::default()
        };
        play(&mut life, Mood::Idle, 13.);
        assert!(life.action.is_none());
        play(&mut life, Mood::Idle, 6.);
        assert_eq!(life.pose().rest, 1.);
        play(&mut life, Mood::Waiting, 6.);
        assert_eq!(life.action, Some(Action::Letter));
        assert_eq!(life.pose().rest, 0.);
        play(&mut life, Mood::Idle, 7.);
        assert!(life.action.is_none());
        play(&mut life, Mood::Idle, 12.);
        assert_eq!(life.action, Some(Action::Bed));
    }

    #[test]
    fn paper_is_removed_from_the_original_slot_then_work_resumes() {
        let mut life = Life::default();
        life.cue(&json!({"seq":1,"kind":"check","slot":6,"color":"teal"}));
        play(&mut life, Mood::Working, 2.);
        assert_eq!(life.action, Some(Action::Check));
        let note = life.pose().prop.transform_point3(Vec3::ZERO);
        assert!(note.distance(vec3(-3.03, 1.31, -0.34)) < 0.01);
        assert_eq!(life.color, "teal");
        play(&mut life, Mood::Working, 6.);
        assert_eq!(life.action, Some(Action::Read));
    }
}
