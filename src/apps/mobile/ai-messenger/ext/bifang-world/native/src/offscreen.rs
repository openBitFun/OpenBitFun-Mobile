use super::*;
use nsh_gpu::{GpuFrameParts, wgpu};
use pollster::block_on;

// Exercise the actual passes, device validation, readback and appearance
// changes. This is opt-in for builders with a GPU.
#[test]
#[ignore = "needs a GPU"]
fn draw_cabin() {
    let instance = wgpu::Instance::default();
    let adapter = block_on(instance.request_adapter(&Default::default())).unwrap();
    let (device, queue) = block_on(adapter.request_device(&Default::default())).unwrap();
    let mut cabin = Cabin::default();
    let format = wgpu::TextureFormat::Rgba8Unorm;
    let mut room = None;
    for (name, near, night, sleeping) in [
        ("room", false, false, false),
        ("east", false, false, false),
        ("west", false, false, false),
        ("studio", false, false, false),
        ("garden", false, false, false),
        ("online", false, false, false),
        ("busy", false, false, false),
        ("waiting", false, false, false),
        ("close", true, false, false),
        ("night", true, true, false),
        ("rest", true, false, true),
        ("read", false, false, false),
        ("letter", false, false, false),
        ("shelf", false, false, false),
        ("wall", false, false, false),
        ("bed", false, true, true),
        ("rub", false, false, true),
        ("close-read", true, false, false),
        ("close-turn", true, false, false),
        ("close-letter", true, false, false),
        ("close-rub", true, false, true),
        ("npc", false, false, false),
        ("npc-close", false, false, false),
        ("npc-lineup", false, false, false),
        ("npc-night", false, true, false),
        ("npc-states", false, false, false),
    ] {
        let card = match name {
            "online" => "board",
            "busy" => "code",
            "waiting" => "star",
            _ => "",
        };
        let station = !card.is_empty();
        let is_npc = name.starts_with("npc");
        let scale = if near || station || name == "npc-close" || name == "npc-lineup" || name == "npc" || name == "npc-states" {
            2
        } else {
            1
        };
        let width = 448 * scale;
        let height = 960 * scale;
        let settings = if station {
            serde_json::json!({ "radio": name, "cartridge": card })
        } else {
            serde_json::json!({})
        };
        cabin.set_prop("room", Some(&settings));
        if name == "npc-states" {
            // 7 non-Bifang agents demonstrating the 6-agent cap (5 non-Bifang + Bifang),
            // priority sorting, front-row awaiting wave, failed storm cloud, desk vs
            // floating holo-terminal working, and garden celebration sparkles.
            cabin.set_prop(
                "agents",
                Some(&serde_json::json!([
                    {
                        "id": "claude", "agentId": "claude", "source": "agent",
                        "name": "Claude 大小姐", "role": "审批等待", "avatar": "plush",
                        "character": "claude", "room": "cabin",
                        "position": { "x": 0.5, "y": 0.8 }, "activity": "awaiting_approval",
                        "statusLabel": "等你确认", "updatedAt": 10_u64,
                    },
                    {
                        "id": "deepseek", "agentId": "deepseek", "source": "agent",
                        "name": "DeepSeek 鲸鱼娘", "role": "推理异常", "avatar": "plush",
                        "character": "deepseek", "room": "cabin",
                        "position": { "x": 0.25, "y": 0.55 }, "activity": "failed",
                        "statusLabel": "遇到问题", "updatedAt": 9_u64,
                    },
                    {
                        "id": "gpt", "agentId": "gpt", "source": "agent",
                        "name": "GPT 龙娘", "role": "主工位", "avatar": "plush",
                        "character": "gpt", "room": "studio",
                        "position": { "x": 0.65, "y": 0.42 }, "activity": "working",
                        "statusLabel": "正在工作", "progress": 0.72, "updatedAt": 8_u64,
                    },
                    {
                        "id": "gemini", "agentId": "gemini", "source": "agent",
                        "name": "Gemini 星娘", "role": "辅助终端", "avatar": "plush",
                        "character": "gemini", "room": "studio",
                        "position": { "x": 0.55, "y": 0.68 }, "activity": "working",
                        "statusLabel": "全息办公", "progress": 0.44, "updatedAt": 7_u64,
                    },
                    {
                        "id": "session:build-ok", "agentId": "deepseek", "source": "remote_session",
                        "name": "构建完成", "role": "已交付", "avatar": "plush",
                        "character": "deepseek", "room": "garden",
                        "position": { "x": 0.72, "y": 0.82 }, "activity": "celebrating",
                        "statusLabel": "刚刚完成", "progress": 1.0, "updatedAt": 6_u64,
                    },
                    {
                        "id": "idle-folded", "agentId": "gpt", "source": "agent",
                        "name": "折叠空闲", "role": "应折叠", "avatar": "plush",
                        "character": "gpt", "room": "garden",
                        "position": { "x": 0.2, "y": 0.2 }, "activity": "idle",
                        "statusLabel": "待命", "updatedAt": 5_u64,
                    },
                    {
                        "id": "offline-folded", "agentId": "claude", "source": "agent",
                        "name": "折叠离线", "role": "应折叠", "avatar": "plush",
                        "character": "claude", "room": "garden",
                        "position": { "x": 0.8, "y": 0.2 }, "activity": "offline",
                        "statusLabel": "离线", "updatedAt": 4_u64,
                    }
                ])),
            );
            cabin.set_prop("encounters", Some(&serde_json::json!([])));
        } else if name == "npc-lineup" {
            // Side-by-side close-up lineup on the open front meadow terrace
            // with Bifang resting back at its window spot so all 4 girls shine.
            cabin.set_prop(
                "agents",
                Some(&serde_json::json!([
                    {
                        "id": "deepseek",
                        "agentId": "deepseek",
                        "source": "agent",
                        "name": "DeepSeek 鲸鱼娘",
                        "role": "推理代理",
                        "avatar": "plush",
                        "character": "deepseek",
                        "room": "garden",
                        "position": { "x": 0.22, "y": 0.90 },
                        "activity": "idle",
                        "statusLabel": "待命",
                        "focus": "lineup",
                        "speech": null,
                        "progress": null,
                        "targetAgentId": null,
                        "deviceId": null,
                        "sessionId": null,
                        "updatedAt": 1_u64,
                    },
                    {
                        "id": "gpt",
                        "agentId": "gpt",
                        "source": "agent",
                        "name": "GPT 龙娘",
                        "role": "构建代理",
                        "avatar": "plush",
                        "character": "gpt",
                        "room": "garden",
                        "position": { "x": 0.42, "y": 0.90 },
                        "activity": "idle",
                        "statusLabel": "待命",
                        "focus": "lineup",
                        "speech": null,
                        "progress": null,
                        "targetAgentId": null,
                        "deviceId": null,
                        "sessionId": null,
                        "updatedAt": 1_u64,
                    },
                    {
                        "id": "claude",
                        "agentId": "claude",
                        "source": "agent",
                        "name": "Claude 大小姐",
                        "role": "研究代理",
                        "avatar": "plush",
                        "character": "claude",
                        "room": "garden",
                        "position": { "x": 0.62, "y": 0.90 },
                        "activity": "idle",
                        "statusLabel": "待命",
                        "focus": "lineup",
                        "speech": null,
                        "progress": null,
                        "targetAgentId": null,
                        "deviceId": null,
                        "sessionId": null,
                        "updatedAt": 1_u64,
                    },
                    {
                        "id": "gemini",
                        "agentId": "gemini",
                        "source": "agent",
                        "name": "Gemini 星娘",
                        "role": "视觉代理",
                        "avatar": "plush",
                        "character": "gemini",
                        "room": "garden",
                        "position": { "x": 0.82, "y": 0.90 },
                        "activity": "idle",
                        "statusLabel": "待命",
                        "focus": "lineup",
                        "speech": null,
                        "progress": null,
                        "targetAgentId": null,
                        "deviceId": null,
                        "sessionId": null,
                        "updatedAt": 1_u64,
                    }
                ])),
            );
            cabin.set_prop("encounters", Some(&serde_json::json!([])));
        } else if is_npc {
            cabin.set_prop(
                "agents",
                Some(&serde_json::json!([
                    {
                        "id": "gpt",
                        "agentId": "gpt",
                        "source": "agent",
                        "name": "GPT 龙娘",
                        "role": "构建代理",
                        "avatar": "plush",
                        "character": "gpt",
                        "room": "studio",
                        "position": { "x": 0.65, "y": 0.42 },
                        "activity": "working",
                        "statusLabel": "正在工作",
                        "focus": "native draw",
                        "speech": null,
                        "progress": 0.58,
                        "targetAgentId": null,
                        "deviceId": null,
                        "sessionId": null,
                        "updatedAt": 1_u64,
                    },
                    {
                        "id": "claude",
                        "agentId": "claude",
                        "source": "agent",
                        "name": "Claude 大小姐",
                        "role": "研究代理",
                        "avatar": "plush",
                        "character": "claude",
                        "room": "cabin",
                        "position": { "x": 0.25, "y": 0.52 },
                        "activity": "talking",
                        "statusLabel": "讨论中",
                        "focus": "native draw",
                        "speech": null,
                        "progress": null,
                        "targetAgentId": null,
                        "deviceId": null,
                        "sessionId": null,
                        "updatedAt": 1_u64,
                    },
                    {
                        "id": "gemini",
                        "agentId": "gemini",
                        "source": "agent",
                        "name": "Gemini 星娘",
                        "role": "视觉代理",
                        "avatar": "plush",
                        "character": "gemini",
                        "room": "garden",
                        "position": { "x": 0.55, "y": 0.72 },
                        "activity": "walking",
                        "statusLabel": "移动中",
                        "focus": "native draw",
                        "speech": null,
                        "progress": null,
                        "targetAgentId": null,
                        "deviceId": null,
                        "sessionId": null,
                        "updatedAt": 1_u64,
                    },
                    {
                        "id": "deepseek",
                        "agentId": "deepseek",
                        "source": "agent",
                        "name": "DeepSeek 鲸鱼娘",
                        "role": "推理代理",
                        "avatar": "plush",
                        "character": "deepseek",
                        "room": "cabin",
                        "position": { "x": 0.62, "y": 0.52 },
                        "activity": "working",
                        "statusLabel": "推理中",
                        "focus": "native draw",
                        "speech": null,
                        "progress": 0.74,
                        "targetAgentId": null,
                        "deviceId": null,
                        "sessionId": null,
                        "updatedAt": 1_u64,
                    }
                ])),
            );
            cabin.set_prop(
                "encounters",
                Some(&serde_json::json!([
                    {
                        "id": "enc-1",
                        "kind": "conversation",
                        "fromAgentId": "claude",
                        "toAgentId": "deepseek",
                        "text": "审阅完成",
                        "room": "cabin",
                        "startedAt": 1_u64,
                        "expiresAt": 0_u64,
                    }
                ])),
            );
        } else {
            cabin.set_prop("agents", Some(&serde_json::json!([])));
            cabin.set_prop("encounters", Some(&serde_json::json!([])));
        }
        let size = wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        };
        let image = device.create_texture(&wgpu::TextureDescriptor {
            label: None,
            size,
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let output = device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: u64::from(width * height * 4),
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let view = image.create_view(&Default::default());
        let mut encoder = device.create_command_encoder(&Default::default());
        for (prop, value) in [("near", near), ("night", night), ("sleeping", sleeping)] {
            cabin.set_prop(prop, Some(&JsonValue::Bool(value)));
        }
        // Capture the settled pose, independently of wall-clock time.
        if !near || name.starts_with("close-") {
            cabin.motion = motion::Motion {
                night,
                sleeping,
                ..Default::default()
            };
        }
        let time = match name {
            "east" | "west" | "studio" | "garden" => {
                use travel::Place;
                let place = if matches!(name, "west" | "studio") {
                    Place::Studio
                } else {
                    Place::Garden
                };
                cabin.motion.visit(Place::Cabin, false);
                cabin.motion.visit(place, false);
                if matches!(name, "east" | "west") {
                    0.78
                } else {
                    1.65
                }
            }
            "read" | "close-read" | "close-turn" => {
                cabin.motion.mood = motion::Mood::Working;
                if name == "close-read" { 2.13 } else { 2.97 }
            }
            "letter" | "close-letter" => {
                cabin.motion.mood = motion::Mood::Waiting;
                2.64
            }
            "shelf" | "wall" => {
                let wall = name == "wall";
                cabin.set_prop("cue", Some(&serde_json::json!({"kind":if wall {"check"} else {"deliver"}, "seq":1, "color":"coral"})));
                if wall { 2.73 } else { 2.54 }
            }
            "bed" => 4.8,
            "rub" | "close-rub" => 3.13,
            _ => 0.5,
        };
        for _ in 0..(time * 60.) as usize {
            cabin.motion.advance(1. / 60.);
        }
        if name == "npc-states" {
            // 7 non-Bifang agents demonstrating the 6-agent cap (5 non-Bifang + Bifang),
            // priority sorting, front-row awaiting wave, failed storm cloud, desk vs
            // floating holo-terminal working, and garden celebration sparkles.
            cabin.set_prop(
                "agents",
                Some(&serde_json::json!([
                    {
                        "id": "claude", "agentId": "claude", "source": "agent",
                        "name": "Claude 大小姐", "role": "审批等待", "avatar": "plush",
                        "character": "claude", "room": "cabin",
                        "position": { "x": 0.5, "y": 0.8 }, "activity": "awaiting_approval",
                        "statusLabel": "等你确认", "updatedAt": 10_u64,
                    },
                    {
                        "id": "deepseek", "agentId": "deepseek", "source": "agent",
                        "name": "DeepSeek 鲸鱼娘", "role": "推理异常", "avatar": "plush",
                        "character": "deepseek", "room": "cabin",
                        "position": { "x": 0.25, "y": 0.55 }, "activity": "failed",
                        "statusLabel": "遇到问题", "updatedAt": 9_u64,
                    },
                    {
                        "id": "gpt", "agentId": "gpt", "source": "agent",
                        "name": "GPT 龙娘", "role": "主工位", "avatar": "plush",
                        "character": "gpt", "room": "studio",
                        "position": { "x": 0.65, "y": 0.42 }, "activity": "working",
                        "statusLabel": "正在工作", "progress": 0.72, "updatedAt": 8_u64,
                    },
                    {
                        "id": "gemini", "agentId": "gemini", "source": "agent",
                        "name": "Gemini 星娘", "role": "辅助终端", "avatar": "plush",
                        "character": "gemini", "room": "studio",
                        "position": { "x": 0.55, "y": 0.68 }, "activity": "working",
                        "statusLabel": "全息办公", "progress": 0.44, "updatedAt": 7_u64,
                    },
                    {
                        "id": "session:build-ok", "agentId": "deepseek", "source": "remote_session",
                        "name": "构建完成", "role": "已交付", "avatar": "plush",
                        "character": "deepseek", "room": "garden",
                        "position": { "x": 0.72, "y": 0.82 }, "activity": "celebrating",
                        "statusLabel": "刚刚完成", "progress": 1.0, "updatedAt": 6_u64,
                    },
                    {
                        "id": "idle-folded", "agentId": "gpt", "source": "agent",
                        "name": "折叠空闲", "role": "应折叠", "avatar": "plush",
                        "character": "gpt", "room": "garden",
                        "position": { "x": 0.2, "y": 0.2 }, "activity": "idle",
                        "statusLabel": "待命", "updatedAt": 5_u64,
                    },
                    {
                        "id": "offline-folded", "agentId": "claude", "source": "agent",
                        "name": "折叠离线", "role": "应折叠", "avatar": "plush",
                        "character": "claude", "room": "garden",
                        "position": { "x": 0.8, "y": 0.2 }, "activity": "offline",
                        "statusLabel": "离线", "updatedAt": 4_u64,
                    }
                ])),
            );
            cabin.set_prop("encounters", Some(&serde_json::json!([])));
        } else if name == "npc-lineup" {
            cabin.motion.zoom = 0.36;
            cabin.motion.orbit = [-0.78, -0.22];
            cabin.motion.travel.go(travel::Place::Cabin, glam::vec3(0.62, 0.735, -1.52), true);
        }
        if name == "npc-close" {
            // Pull closer onto the unified plaza & front garden to inspect all
            // four blind-box chibis, open bookcase, daisies and soft shadows.
            cabin.motion.zoom = 0.42;
            cabin.motion.orbit = [-0.04, -0.04];
        }
        if name.starts_with("close-") {
            cabin.motion.zoom = 1.;
            cabin.motion.near = true;
        }
        cabin.render(&mut GpuFrame::new(GpuFrameParts::new(
            &device,
            &queue,
            &view,
            format,
            (width, height),
            1.,
            Duration::ZERO,
            &mut encoder,
            &mut vec![],
        )));
        encoder.copy_texture_to_buffer(
            image.as_image_copy(),
            wgpu::TexelCopyBufferInfo {
                buffer: &output,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(width * 4),
                    rows_per_image: None,
                },
            },
            size,
        );
        queue.submit([encoder.finish()]);
        output
            .slice(..)
            .map_async(wgpu::MapMode::Read, |result| result.unwrap());
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        let data = output.slice(..).get_mapped_range();
        let luminance = data
            .as_chunks::<4>()
            .0
            .iter()
            .map(|p| u64::from(p[1]))
            .sum::<u64>()
            / u64::from(width * height);
        assert!(
            data.as_chunks::<4>()
                .0
                .iter()
                .filter(|p| p[1] > p[0].saturating_add(18) && p[2] > p[0])
                .count()
                > 500
        );
        if night {
            assert!(luminance < room.unwrap());
        }
        if name == "room" {
            room = Some(luminance);
        }
        if let Some(dir) = std::env::var_os("BIFANG_SNAPSHOTS") {
            image::save_buffer(
                std::path::PathBuf::from(dir).join(format!("{name}.png")),
                &data,
                width,
                height,
                image::ColorType::Rgba8,
            )
            .unwrap();
        }
    }
}
