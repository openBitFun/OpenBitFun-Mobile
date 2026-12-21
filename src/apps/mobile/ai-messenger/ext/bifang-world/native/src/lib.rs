//! Shared NSH GPU surface. The host owns presentation and GPU device lifetime.
mod agents;
mod groom;
mod hit;
mod life;
mod motion;
mod npc_models;
mod render;
mod room;
mod travel;

use nsh_core::{JsonValue, prelude::*};
use nsh_gpu::{GpuContext, GpuFrame, GpuRegistry, GpuRenderer};
use std::sync::mpsc::{SyncSender, sync_channel};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

#[native_module("bifang-world")]
fn native(registry: &mut Registry) {
    registry.gpu_renderer("bifang.cabin", Cabin::default);
}

#[derive(Default)]
struct Cabin {
    renderer: Option<render::Renderer>,
    /// Agent/encounter state is kept at the native boundary even before the
    /// optional NPC draw pass is enabled. This prevents the native surface
    /// from silently losing state when it is switched on.
    agents: Vec<agents::AgentNpc>,
    encounters: Vec<agents::Encounter>,
    motion: motion::Motion,
    room: room::Room,
    last: Option<Duration>,
    paused: bool,
    wake: Option<SyncSender<Instant>>,
    sequence: u64,
    tap: Option<[f32; 2]>,
    last_tap: u64,
}

impl GpuRenderer for Cabin {
    fn prepare(&mut self, cx: &GpuContext<'_>) {
        self.renderer = None;
        self.last = None;
        // Only schedule a successor after drawing. Offscreen views will
        // stop producing frames and dropping the view disconnects the timer.
        let waker = cx.waker();
        let (tx, rx) = sync_channel::<Instant>(1);
        if std::thread::Builder::new()
            .name("cabin-clock".into())
            .spawn(move || {
                while let Ok(next) = rx.recv() {
                    std::thread::sleep(next.saturating_duration_since(Instant::now()));
                    waker.wake();
                }
            })
            .is_ok()
        {
            self.wake = Some(tx);
        }
    }

    fn set_prop(&mut self, name: &str, value: Option<&JsonValue>) {
        let on = value.and_then(JsonValue::as_bool).unwrap_or(false);
        match name {
            "room" => {
                self.room = value
                    .and_then(|v| serde_json::from_value(v.clone()).ok())
                    .unwrap_or_default();
                self.motion.visit(self.room.place, self.room.reduce);
                self.motion.life.bedtime = self.room.bedtime;
            }
            "cue" => {
                if let Some(v) = value {
                    self.motion.life.cue(v);
                }
            }
            "agents" => {
                if let Some(v) = value {
                    if let Ok(next) = serde_json::from_value::<Vec<agents::AgentNpc>>(v.clone()) {
                        self.agents = next;
                    }
                }
            }
            "encounters" => {
                if let Some(v) = value {
                    if let Ok(next) = serde_json::from_value::<Vec<agents::Encounter>>(v.clone()) {
                        self.encounters = next;
                    }
                }
            }
            "near" => self.motion.near = on,
            "night" => self.motion.night = on,
            "sleeping" => self.motion.sleeping = on,
            "smooth" => self.motion.smooth = on,
            "mood" => {
                self.motion.mood = match value.and_then(JsonValue::as_str) {
                    Some("running") => motion::Mood::Working,
                    Some("awaiting") => motion::Mood::Waiting,
                    Some("done") => motion::Mood::Done,
                    _ => motion::Mood::Idle,
                }
            }
            "ratio" => {
                self.motion.target_ratio = value
                    .and_then(JsonValue::as_f64)
                    .map(|v| v.clamp(0.25, 1.) as f32)
            }
            "color" => {
                self.motion.tint = value
                    .and_then(JsonValue::as_str)
                    .and_then(|hex| hex.strip_prefix('#'))
                    .filter(|hex| hex.len() == 6)
                    .and_then(|hex| u32::from_str_radix(hex, 16).ok())
                    .map(|color| {
                        [16u32, 8, 0].map(|shift| {
                            let v = ((color >> shift) & 255) as f32 / 255.;
                            if v <= 0.04045 {
                                v / 12.92
                            } else {
                                ((v + 0.055) / 1.055).powf(2.4)
                            }
                        })
                    });
            }
            "tap" | "orbit" | "stroke" => {
                if let Some(v) = value {
                    let num = |k: &str| v[k].as_f64().unwrap_or_default() as f32;
                    if name == "stroke" {
                        self.motion.finger = [num("x"), num("y")];
                        self.motion.stroking = v["active"].as_bool().unwrap_or(false);
                    } else if name == "orbit" {
                        self.motion.orbit =
                            [num("x").clamp(-0.42, 0.42), num("y").clamp(-0.18, 0.18)];
                    } else {
                        let seq = v["seq"].as_f64().unwrap_or_default() as u64;
                        if seq != 0 && seq != self.last_tap {
                            self.last_tap = seq;
                            self.tap = Some([num("x"), num("y")]);
                        }
                    }
                }
            }
            "paused" => {
                self.paused = on;
                if on {
                    self.motion.stroking = false;
                }
                self.last = None;
            }
            "pet" => {
                let id = value.and_then(JsonValue::as_f64).unwrap_or(0.);
                let seq = id.abs() as u64;
                if seq > 0 && seq != self.sequence {
                    self.motion.pet = 1.18;
                    self.motion.life.idle = 0.;
                    self.motion.celebrate = id < 0.;
                }
                self.sequence = seq;
            }
            _ => {}
        }
    }

    fn animating(&self) -> bool {
        let now_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |duration| duration.as_millis() as u64);
        let agents_in_motion = self
            .agents
            .iter()
            .filter(|agent| agent.room == self.motion.travel.place)
            .any(|agent| {
                matches!(
                    agent.activity,
                    agents::Activity::Walking
                        | agents::Activity::Working
                        | agents::Activity::Talking
                        | agents::Activity::Delegating
                        | agents::Activity::Celebrating
                )
            });
        !self.paused
            && (self.motion.in_motion()
                || agents_in_motion
                || self.encounters.iter().any(|encounter| {
                    encounter.room == self.motion.travel.place
                        && (encounter.expires_at == 0 || encounter.expires_at > now_ms)
                })
                || self.wake.is_none())
    }

    fn render(&mut self, frame: &mut GpuFrame<'_>) {
        let start = Instant::now();
        if self
            .renderer
            .as_ref()
            .is_none_or(|r| r.format != frame.format())
        {
            self.renderer = Some(render::Renderer::new(frame));
            frame.emit(
                "ready",
                serde_json::json!({ "width":frame.width(), "height":frame.height() }),
            );
        }
        let now = frame.time();
        let dt = self
            .last
            .replace(now)
            .map_or(0., |last| now.saturating_sub(last).as_secs_f32().min(0.1));
        if !self.paused {
            self.motion.advance(dt);
        }
        self.renderer.as_mut().unwrap().draw(
            frame,
            &self.motion,
            &self.room,
            &self.agents,
            &self.encounters,
            self.tap.take(),
        );
        if !self.paused
            && !self.motion.in_motion()
            && let Some(wake) = &self.wake
        {
            let delay = if self.motion.rest >= 0.99 { 60 } else { 30 };
            let _ = wake.try_send(start + Duration::from_millis(delay));
        }
    }
}

#[test]
fn tapping_restarts_only_for_a_new_gesture() {
    let mut view = Cabin::default();
    let press = serde_json::json!(1);
    view.set_prop("pet", Some(&press));
    assert!(view.animating());
    view.motion.pet = 0.5;
    view.set_prop("pet", Some(&press));
    assert_eq!(view.motion.pet, 0.5);
    view.set_prop("paused", Some(&serde_json::json!(true)));
    assert!(!view.animating());
    view.set_prop("pet", Some(&serde_json::json!(2)));
    assert_eq!(view.motion.pet, 1.18);
}

#[test]
fn native_surface_retains_agent_and_encounter_snapshot_state() {
    let mut view = Cabin::default();
    view.set_prop(
        "agents",
        Some(&serde_json::json!([{
            "id": "worker",
            "agentId": "worker",
            "source": "agent",
            "name": "小羽",
            "role": "执行 Agent",
            "avatar": "plush",
            "room": "studio",
            "position": { "x": 0.45, "y": 0.60 },
            "activity": "delegating",
            "statusLabel": "正在派发子任务",
            "focus": "回归测试",
            "speech": null,
            "progress": null,
            "targetAgentId": "runner",
            "deviceId": null,
            "sessionId": null,
            "updatedAt": 123_u64,
        }])),
    );
    view.set_prop(
        "encounters",
        Some(&serde_json::json!([{
            "id": "delegation:p1",
            "kind": "delegation",
            "fromAgentId": "worker",
            "toAgentId": "runner",
            "text": "回归测试",
            "room": "studio",
            "startedAt": 120_u64,
            "expiresAt": 900_u64,
        }])),
    );
    assert_eq!(view.agents.len(), 1);
    assert_eq!(view.agents[0].activity, agents::Activity::Delegating);
    assert_eq!(view.agents[0].target_agent_id.as_deref(), Some("runner"));
    assert_eq!(view.encounters.len(), 1);
    assert_eq!(view.encounters[0].from_agent_id, "worker");
}

#[test]
fn malformed_agent_snapshot_does_not_erase_last_valid_state() {
    let mut view = Cabin::default();
    view.set_prop(
        "agents",
        Some(&serde_json::json!([{
            "id": "worker",
            "room": "studio",
            "activity": "working",
        }])),
    );
    view.set_prop("agents", Some(&serde_json::json!({"invalid": true})));
    assert_eq!(view.agents.len(), 1);
    assert_eq!(view.agents[0].id, "worker");
}

#[test]
fn active_agent_or_encounter_keeps_native_clock_running() {
    let mut view = Cabin::default();
    let (wake, _receiver) = sync_channel(1);
    view.wake = Some(wake);
    assert!(!view.animating());

    view.set_prop(
        "agents",
        Some(&serde_json::json!([{
            "id": "worker",
            "room": "cabin",
            "activity": "working",
        }])),
    );
    assert!(view.animating());

    view.set_prop("agents", Some(&serde_json::json!([])));
    let future_expiry = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_millis() as u64
        + 60_000;
    view.set_prop(
        "encounters",
        Some(&serde_json::json!([{
            "id": "approval:1",
            "kind": "approval",
            "fromAgentId": "bifang",
            "room": "cabin",
            "text": "确认操作",
            "startedAt": 1_u64,
            "expiresAt": future_expiry,
        }])),
    );
    assert!(view.animating());
}

#[cfg(test)]
mod offscreen;
