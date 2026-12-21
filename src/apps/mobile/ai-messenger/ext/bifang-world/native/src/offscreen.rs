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
    ] {
        let card = match name {
            "online" => "board",
            "busy" => "code",
            "waiting" => "star",
            _ => "",
        };
        let station = !card.is_empty();
        let scale = if near || station { 2 } else { 1 };
        let width = 448 * scale;
        let height = 960 * scale;
        let settings = if station {
            serde_json::json!({ "radio": name, "cartridge": card })
        } else {
            serde_json::json!({})
        };
        cabin.set_prop("room", Some(&settings));
        if name == "npc" {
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
                        "room": "cabin",
                        "position": { "x": 0.45, "y": 0.62 },
                        "activity": "working",
                        "statusLabel": "正在工作",
                        "focus": "native draw",
                        "speech": null,
                        "progress": 0.5,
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
                        "position": { "x": 0.20, "y": 0.48 },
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
                        "name": "Gemini 娘",
                        "role": "视觉代理",
                        "avatar": "plush",
                        "character": "gemini",
                        "room": "cabin",
                        "position": { "x": 0.74, "y": 0.48 },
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
                        "position": { "x": 0.50, "y": 0.38 },
                        "activity": "working",
                        "statusLabel": "推理中",
                        "focus": "native draw",
                        "speech": null,
                        "progress": 0.66,
                        "targetAgentId": null,
                        "deviceId": null,
                        "sessionId": null,
                        "updatedAt": 1_u64,
                    }
                ])),
            );
            cabin.set_prop("encounters", Some(&serde_json::json!([])));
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
