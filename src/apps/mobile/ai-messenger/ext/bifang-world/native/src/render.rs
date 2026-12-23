use crate::agents::{Activity, AgentNpc, Character, Encounter};
use crate::npc_mesh::{self, NPC_STRIDE, NpcPose, SpriteFrame};
use crate::room::{Room, Scene};
use crate::{groom, motion::Motion};
use glam::{Vec3, vec3};
use nsh_gpu::{
    GpuFrame,
    wgpu::{self as gpu, util::DeviceExt},
};

const DEPTH: gpu::TextureFormat = gpu::TextureFormat::Depth32Float;
const POINT: u64 = 48;
pub(super) const GEOMETRY: &[u8] = include_bytes!("baked/scene.bin");
const TEXTURES: &[&[u8]] = include!("baked/textures.rs");
const CHIBI_ATLAS: &[u8] = include_bytes!("sprites/chibi_atlas.png");
const BIFANG_CHIBI: &[u8] = include_bytes!("sprites/bifang_chibi.png");

// Activity-driven multi-agent slot pools (max 6 active ground Agents).
const MAX_VISIBLE_NON_BIFANG: usize = 6;

const WORK_SLOTS: &[(f32, f32, bool)] = &[
    (2.18, -0.78, true),  // Studio main computer desk (clear of swivel chair)
    (1.56, -0.56, false), // Studio aux left
    (2.34, 0.14, false),  // Studio aux front
    (2.46, -0.34, false), // Studio bookshelf side
    (-1.02, -0.22, false), // Cabin tea table left
    (0.36, -0.35, false),  // Cabin tea table right
    (-2.38, -0.42, false), // Cabin corkboard / calendar
    (-1.55, 2.02, false),  // Garden veranda deck
];
const AWAITING_SLOTS: &[(f32, f32)] = &[
    (-0.56, 1.98),
    (0.18, 1.92),
    (1.02, 1.84),
    (0.42, 0.86),
];
const CELEBRATING_SLOTS: &[(f32, f32)] = &[
    (1.42, 1.92),
    (0.68, 2.26),
    (-0.42, 2.24),
    (0.05, 0.72),
];
const REST_SLOTS: &[(f32, f32)] = &[
    (-1.48, -0.28),
    (-0.22, -1.28),
    (1.12, -0.05),
    (-1.05, 0.22),
    (-1.25, 1.88),
    (0.68, 2.26),
    (-0.42, 2.24),
    (1.56, 0.24),
];
const OFFLINE_SLOTS: &[(f32, f32)] = &[
    (-2.55, 1.48),
    (2.52, 0.88),
    (-2.42, 0.15),
    (2.48, 2.48),
];

const OFFICE_WORK_SLOTS: &[(f32, f32, bool)] = &[
    (1.54, 0.72, true),
    (0.28, 0.72, true),
    (1.62, 2.12, true),
    (2.08, -1.18, true),
    (0.95, 1.45, false),
];
const OFFICE_AWAITING_SLOTS: &[(f32, f32)] = &[
    (-0.65, -0.78),
    (-1.85, -0.78),
    (-0.25, -1.55),
    (-2.35, -1.55),
];
const OFFICE_CELEBRATING_SLOTS: &[(f32, f32)] = &[
    (-1.35, 1.65),
    (-0.55, 1.85),
    (-1.95, 2.10),
];
const OFFICE_FAILED_SLOTS: &[(f32, f32)] = &[
    (0.25, 2.08),
    (-0.35, 2.25),
    (2.28, 2.05),
];
const OFFICE_REST_SLOTS: &[(f32, f32)] = &[
    (-1.18, 1.45),
    (0.35, 1.85),
    (-2.35, 2.15),
    (2.35, 2.15),
];
const OFFICE_OFFLINE_SLOTS: &[(f32, f32)] = &[
    (-2.35, 2.15),
    (2.35, 2.15),
    (-0.35, 2.25),
    (0.35, 1.85),
];

fn floor_y_at_preset(x: f32, z: f32, is_office: bool) -> f32 {
    if is_office {
        if (0.46..=1.48).contains(&x) && (-1.42..=-0.50).contains(&z) {
            let t = ((1.48 - x) / (1.48 - 0.46)).clamp(0.0, 1.0);
            return 0.03 + t * (1.62 - 0.03);
        }
        return if x <= 0.45 && z <= -0.35 { 1.62 } else { 0.03 };
    }
    floor_y_at(x, z)
}

fn floor_y_at(x: f32, z: f32) -> f32 {
    if z >= 1.18 {
        0.015
    } else if x > -1.58 && x < 0.68 && z > -1.18 && z < 0.68 {
        0.056 // top of woven rug
    } else {
        0.03
    }
}

pub(crate) struct Renderer {
    scene: Scene,
    last_camera: Option<glam::Mat4>,
    geometry: gpu::Buffer,
    groom: gpu::Buffer,
    groom_count: u32,
    modes: gpu::Buffer,
    room: Option<Room>,
    slots: Vec<Option<usize>>,
    frame: gpu::Buffer,
    uniforms: gpu::BindGroup,
    materials: Vec<gpu::BindGroup>,
    shadow: gpu::TextureView,
    depth: gpu::TextureView,
    backdrop: gpu::RenderPipeline,
    solid: gpu::RenderPipeline,
    thin: gpu::RenderPipeline,
    strands: gpu::RenderPipeline,
    caster: gpu::RenderPipeline,
    caster_sprite: gpu::RenderPipeline,
    npc_geometry: gpu::Buffer,
    npc_solid_modes: gpu::Buffer,
    npc_sprite_modes: gpu::Buffer,
    npc_overlay_modes: gpu::Buffer,
    npc_sprite_material: gpu::BindGroup,
    npc_shadow_material: gpu::BindGroup,
    bifang_sprite_material: gpu::BindGroup,
    bifang_shadow_material: gpu::BindGroup,
    sprite_batches: Vec<(bool, std::ops::Range<u32>)>,
    npc_capacity: usize,
    npc_solid_count: u32,
    npc_ground_end: u32,
    npc_sprite_end: u32,
    npc_top_end: u32,
    npc_shadow_end: u32,
    npc_total_count: u32,
    npc_centers: Vec<Vec3>,
    npc_ids: Vec<String>,
    npc_live_pos: std::collections::HashMap<String, Vec3>,
    npc_last_time: Option<f32>,
    last_agent_markers: Option<String>,
    pub size: (u32, u32),
    pub format: gpu::TextureFormat,
}

fn attachment(device: &gpu::Device, size: (u32, u32), sampled: bool) -> gpu::TextureView {
    let mut usage = gpu::TextureUsages::RENDER_ATTACHMENT;
    if sampled {
        usage |= gpu::TextureUsages::TEXTURE_BINDING;
    }
    device
        .create_texture(&gpu::TextureDescriptor {
            label: Some("cabin depth"),
            size: gpu::Extent3d {
                width: size.0,
                height: size.1,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: gpu::TextureDimension::D2,
            format: DEPTH,
            usage,
            view_formats: &[],
        })
        .create_view(&Default::default())
}

fn depth_pass(
    view: &gpu::TextureView,
    store: gpu::StoreOp,
) -> gpu::RenderPassDepthStencilAttachment<'_> {
    gpu::RenderPassDepthStencilAttachment {
        view,
        depth_ops: Some(gpu::Operations {
            load: gpu::LoadOp::Clear(1.),
            store,
        }),
        stencil_ops: None,
    }
}

fn srgb_to_linear_u8(v: u8) -> f32 {
    let c = v as f32 / 255.0;
    if c <= 0.04045 {
        c / 12.92
    } else {
        ((c + 0.055) / 1.055).powf(2.4)
    }
}

fn linear_to_srgb_u8(v: f32) -> u8 {
    let c = v.clamp(0.0, 1.0);
    let s = if c <= 0.0031308 {
        12.92 * c
    } else {
        1.055 * c.powf(1.0 / 2.4) - 0.055
    };
    (s * 255.0 + 0.5).clamp(0.0, 255.0) as u8
}

/// Generate premultiplied-alpha-weighted mipmaps for cutout sprite atlases so
/// transparent backgrounds never bleed dark/grey halos at any zoom distance.
fn build_alpha_weighted_mips(src: &image::RgbaImage) -> (Vec<u8>, u32) {
    let (mut w, mut h) = src.dimensions();
    let mut prev: Vec<u8> = src.as_raw().clone();
    let mut all = prev.clone();
    let mut levels = 1u32;
    while w > 1 || h > 1 {
        let nw = (w / 2).max(1);
        let nh = (h / 2).max(1);
        let mut next = vec![0u8; (nw * nh * 4) as usize];
        for y in 0..nh {
            for x in 0..nw {
                let mut sum_r = 0.0_f32;
                let mut sum_g = 0.0_f32;
                let mut sum_b = 0.0_f32;
                let mut sum_a = 0.0_f32;
                let mut avg_r = 0.0_f32;
                let mut avg_g = 0.0_f32;
                let mut avg_b = 0.0_f32;
                let mut cnt = 0.0_f32;
                for dy in 0..2 {
                    let sy = (y * 2 + dy).min(h - 1);
                    for dx in 0..2 {
                        let sx = (x * 2 + dx).min(w - 1);
                        let i = ((sy * w + sx) * 4) as usize;
                        let r = srgb_to_linear_u8(prev[i]);
                        let g = srgb_to_linear_u8(prev[i + 1]);
                        let b = srgb_to_linear_u8(prev[i + 2]);
                        let a = prev[i + 3] as f32 / 255.0;
                        sum_r += r * a;
                        sum_g += g * a;
                        sum_b += b * a;
                        sum_a += a;
                        avg_r += r;
                        avg_g += g;
                        avg_b += b;
                        cnt += 1.0;
                    }
                }
                let o = ((y * nw + x) * 4) as usize;
                let (out_r, out_g, out_b) = if sum_a > 1e-4 {
                    (sum_r / sum_a, sum_g / sum_a, sum_b / sum_a)
                } else {
                    (avg_r / cnt, avg_g / cnt, avg_b / cnt)
                };
                next[o] = linear_to_srgb_u8(out_r);
                next[o + 1] = linear_to_srgb_u8(out_g);
                next[o + 2] = linear_to_srgb_u8(out_b);
                next[o + 3] = ((sum_a / cnt) * 255.0 + 0.5).clamp(0.0, 255.0) as u8;
            }
        }
        all.extend_from_slice(&next);
        prev = next;
        w = nw;
        h = nh;
        levels += 1;
    }
    (all, levels)
}

fn select_agent_frame(activity: Activity, time: f32, phase: f32, blink: f32, is_moving: bool) -> SpriteFrame {
    if is_moving {
        return if (time * 4.6 + phase).fract() < 0.52 {
            SpriteFrame::Walk
        } else {
            SpriteFrame::Idle
        };
    }
    match activity {
        Activity::Sleeping => SpriteFrame::Blink,
        Activity::Working => SpriteFrame::Work,
        Activity::AwaitingApproval | Activity::Delegating | Activity::Talking => SpriteFrame::Wave,
        Activity::Walking => {
            if (time * 4.2 + phase).fract() < 0.52 {
                SpriteFrame::Walk
            } else {
                SpriteFrame::Idle
            }
        }
        Activity::Celebrating => SpriteFrame::Celebrate,
        _ => {
            if blink > 0.35 {
                SpriteFrame::Blink
            } else {
                SpriteFrame::Idle
            }
        }
    }
}

fn select_bifang_frame(motion: &Motion) -> SpriteFrame {
    use crate::life::Action;
    if motion.rest > 0.45 || motion.sleeping || motion.stroking || motion.pet > 0.45 {
        SpriteFrame::Blink
    } else if motion.travel.from.is_some()
        || matches!(motion.life.action, Some(Action::Deliver | Action::File | Action::Check))
    {
        if (motion.time * 4.2).fract() < 0.52 {
            SpriteFrame::Walk
        } else {
            SpriteFrame::Idle
        }
    } else if motion.mood == crate::motion::Mood::Waiting {
        SpriteFrame::Wave
    } else if motion.mood == crate::motion::Mood::Done {
        SpriteFrame::Celebrate
    } else if motion.mood == crate::motion::Mood::Working
        || matches!(motion.life.action, Some(Action::Read | Action::Letter))
    {
        SpriteFrame::Work
    } else if (motion.time % 4.3) > 4.14 {
        SpriteFrame::Blink
    } else {
        SpriteFrame::Idle
    }
}

fn npc_hash(id: &str) -> f32 {
    let mut hash = 2_166_136_261u32;
    for byte in id.as_bytes() {
        hash ^= *byte as u32;
        hash = hash.wrapping_mul(16_777_619);
    }
    (hash as f32 / u32::MAX as f32).fract()
}

fn npc_character(agent: &AgentNpc) -> Character {
    if let Some(character) = agent.character {
        if !matches!(character, Character::Unknown) {
            return character;
        }
    }
    let key = format!("{} {} {}", agent.id, agent.name, agent.role).to_lowercase();
    if key.contains("deepseek") || key.contains("鲸") || key.contains("小鲸") {
        Character::Deepseek
    } else if key.contains("claude") || key.contains("大小姐") || key.contains("克劳德") {
        Character::Claude
    } else if key.contains("gemini") || key.contains("星娘") || key.contains("双子") {
        Character::Gemini
    } else if key.contains("gpt")
        || key.contains("chatgpt")
        || key.contains("openai")
        || key.contains("龙娘")
    {
        Character::Gpt
    } else {
        Character::Generic
    }
}

fn status_color(activity: Activity) -> [f32; 4] {
    match activity {
        Activity::Working => [0.12, 0.45, 0.98, 0.94],
        Activity::AwaitingApproval => [0.96, 0.44, 0.04, 0.96],
        Activity::Delegating => [0.46, 0.24, 0.95, 0.94],
        Activity::Talking => [0.06, 0.65, 0.58, 0.92],
        Activity::Celebrating => [0.08, 0.66, 0.28, 0.94],
        Activity::Failed => [0.92, 0.14, 0.14, 0.94],
        Activity::Offline | Activity::Unknown => [0.30, 0.34, 0.40, 0.65],
        Activity::Sleeping => [0.38, 0.40, 0.56, 0.62],
        _ => [0.22, 0.64, 0.54, 0.80],
    }
}

fn activity_priority(activity: Activity) -> u32 {
    match activity {
        Activity::AwaitingApproval => 100,
        Activity::Failed => 90,
        Activity::Delegating => 80,
        Activity::Talking => 70,
        Activity::Working => 60,
        Activity::Celebrating => 50,
        Activity::Walking => 40,
        Activity::Idle | Activity::Unknown => 30,
        Activity::Sleeping => 20,
        Activity::Offline => 10,
    }
}

fn select_visible_non_bifang<'a>(agents: &'a [AgentNpc]) -> Vec<&'a AgentNpc> {
    let mut non_bifang: Vec<&AgentNpc> = agents
        .iter()
        .filter(|agent| agent.id != "bifang" && agent.avatar != "bifang" && !agent.is_subagent)
        .collect();
    if non_bifang.iter().any(|a| a.focus.as_deref() == Some("lineup")) {
        return non_bifang;
    }
    non_bifang.sort_by(|a, b| {
        activity_priority(b.activity)
            .cmp(&activity_priority(a.activity))
            .then_with(|| b.updated_at.cmp(&a.updated_at))
            .then_with(|| a.id.cmp(&b.id))
    });
    non_bifang.truncate(MAX_VISIBLE_NON_BIFANG);
    non_bifang
}

fn is_slot_clear(x: f32, z: f32, placed: &[(f32, f32)], min_dist: f32, is_office: bool) -> bool {
    if !(-2.85..=2.85).contains(&x) || !(-2.55..=2.75).contains(&z) {
        return false;
    }
    if is_office {
        if x <= 0.45 && z <= -0.35 {
            if (x + 1.35).hypot(z + 1.78) < 0.70 {
                return false;
            }
        } else {
            if (x + 2.54).hypot(z - 1.04) < 0.68 || (x + 1.62).hypot(z - 1.12) < 0.48 {
                return false;
            }
            if (0.45..=1.50).contains(&x) && (-1.45..=-0.45).contains(&z) {
                return false;
            }
            if (0.90..=2.18).contains(&x) && (-0.18..=0.48).contains(&z) {
                return false;
            }
            if (-0.36..=0.88).contains(&x) && (-0.18..=0.48).contains(&z) {
                return false;
            }
            if (0.98..=2.26).contains(&x) && (1.24..=1.90).contains(&z) {
                return false;
            }
            if (1.44..=2.72).contains(&x) && (-2.10..=-1.46).contains(&z) {
                return false;
            }
        }
    } else {
        // Keep away from Bifang's resting spot and central tea table
        if (x - 0.62).hypot(z + 1.52) < 0.72 {
            return false;
        }
        if (x + 0.35).hypot(z + 0.25) < 0.64 {
            return false;
        }
    }
    placed.iter().all(|&(px, pz)| (x - px).hypot(z - pz) >= min_dist)
}

/// Returns `(x, z, uses_desk)`.
fn assign_agent_slot(
    agent: &AgentNpc,
    placed: &mut Vec<(f32, f32)>,
    partner_positions: &std::collections::HashMap<&str, (f32, f32)>,
    is_office: bool,
) -> (f32, f32, bool) {
    let min_dist = if is_office { 0.96_f32 } else { 0.80_f32 };
    let (work_slots, awaiting_slots, celebrating_slots, rest_slots, offline_slots) = if is_office {
        (OFFICE_WORK_SLOTS, OFFICE_AWAITING_SLOTS, OFFICE_CELEBRATING_SLOTS, OFFICE_REST_SLOTS, OFFICE_OFFLINE_SLOTS)
    } else {
        (WORK_SLOTS, AWAITING_SLOTS, CELEBRATING_SLOTS, REST_SLOTS, OFFLINE_SLOTS)
    };
    // Dynamic pairing for delegating or agent-to-agent talking
    if matches!(agent.activity, Activity::Delegating | Activity::Talking)
        && let Some(target_id) = agent.target_agent_id.as_deref()
        && let Some(&(tx, tz)) = partner_positions.get(target_id)
    {
        for i in 0..8 {
            let ang = i as f32 * (std::f32::consts::TAU / 8.0) + 0.35;
            let cx = tx + ang.cos() * 0.88;
            let cz = tz + ang.sin() * 0.88;
            if is_slot_clear(cx, cz, placed, min_dist, is_office) {
                placed.push((cx, cz));
                return (cx, cz, false);
            }
        }
    }

    match agent.activity {
        Activity::Working => {
            for &(x, z, uses_desk) in work_slots {
                if is_slot_clear(x, z, placed, min_dist, is_office) {
                    placed.push((x, z));
                    return (x, z, uses_desk);
                }
            }
        }
        Activity::AwaitingApproval => {
            for &(x, z) in awaiting_slots {
                if is_slot_clear(x, z, placed, min_dist, is_office) {
                    placed.push((x, z));
                    return (x, z, false);
                }
            }
        }
        Activity::Celebrating => {
            for &(x, z) in celebrating_slots {
                if is_slot_clear(x, z, placed, min_dist, is_office) {
                    placed.push((x, z));
                    return (x, z, false);
                }
            }
        }
        Activity::Failed if is_office => {
            for &(x, z) in OFFICE_FAILED_SLOTS {
                if is_slot_clear(x, z, placed, min_dist, is_office) {
                    placed.push((x, z));
                    return (x, z, false);
                }
            }
        }
        Activity::Offline => {
            for &(x, z) in offline_slots {
                if is_slot_clear(x, z, placed, min_dist, is_office) {
                    placed.push((x, z));
                    return (x, z, false);
                }
            }
        }
        _ => {}
    }

    // Fallback pool: prefer rest_slots rotated by hash, then all other pools.
    let start = ((npc_hash(&agent.id) * rest_slots.len() as f32) as usize) % rest_slots.len();
    for offset in 0..rest_slots.len() {
        let (x, z) = rest_slots[(start + offset) % rest_slots.len()];
        if is_slot_clear(x, z, placed, min_dist, is_office) {
            placed.push((x, z));
            return (x, z, false);
        }
    }
    for &(x, z, uses_desk) in work_slots {
        if is_slot_clear(x, z, placed, min_dist, is_office) {
            placed.push((x, z));
            return (x, z, uses_desk);
        }
    }
    for list in [awaiting_slots, celebrating_slots, offline_slots] {
        for &(x, z) in list {
            if is_slot_clear(x, z, placed, min_dist, is_office) {
                placed.push((x, z));
                return (x, z, false);
            }
        }
    }
    let fallback = rest_slots[start];
    placed.push(fallback);
    (fallback.0, fallback.1, false)
}

impl Renderer {
    pub fn new(frame: &GpuFrame<'_>) -> Self {
        use gpu::{BindingType, ShaderStages, TextureSampleType};
        let mut scene: Scene =
            serde_json::from_str(include_str!("baked/scene.json")).expect("baked cabin");
        let device = frame.device();
        let format = frame.format();
        let size = (frame.width(), frame.height());
        let vertex_buffer = |label, contents| {
            device.create_buffer_init(&gpu::util::BufferInitDescriptor {
                label: Some(label),
                contents,
                usage: gpu::BufferUsages::VERTEX,
            })
        };
        let mut vertices: Vec<f32> = GEOMETRY
            .chunks_exact(4)
            .map(|bytes| f32::from_le_bytes(bytes.try_into().unwrap()))
            .collect();
        scene.refine_character_landmarks(&mut vertices);
        scene.add_procedural_body(&mut vertices);
        let geometry = vertex_buffer(
            "unified island and Rust sculpted coat",
            bytemuck::cast_slice(&vertices),
        );
        let procedural_groom = groom::roots();
        let groom_count = groom::ROOT_COUNT as u32;
        let groom = vertex_buffer(
            "procedural follicles",
            bytemuck::cast_slice(&procedural_groom),
        );
        let modes = device.create_buffer(&gpu::BufferDescriptor {
            label: Some("room materials"),
            size: (scene.draws.len() * 16) as u64,
            usage: gpu::BufferUsages::VERTEX | gpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let buffer = device.create_buffer(&gpu::BufferDescriptor {
            label: Some("camera and pose"),
            size: crate::motion::FRAME_VECTORS as u64 * 16,
            usage: gpu::BufferUsages::UNIFORM | gpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let shadow = attachment(device, (1024, 1024), true);
        let depth = attachment(device, size, false);
        let layout = |entries: &[gpu::BindGroupLayoutEntry]| {
            device.create_bind_group_layout(&gpu::BindGroupLayoutDescriptor {
                label: None,
                entries,
            })
        };
        let frame_layout = layout(&[gpu::BindGroupLayoutEntry {
            binding: 0,
            visibility: ShaderStages::VERTEX_FRAGMENT,
            ty: BindingType::Buffer {
                ty: gpu::BufferBindingType::Uniform,
                has_dynamic_offset: false,
                min_binding_size: None,
            },
            count: None,
        }]);
        let uniforms = device.create_bind_group(&gpu::BindGroupDescriptor {
            label: Some("frame"),
            layout: &frame_layout,
            entries: &[gpu::BindGroupEntry {
                binding: 0,
                resource: buffer.as_entire_binding(),
            }],
        });
        let fragment = |binding, ty| gpu::BindGroupLayoutEntry {
            binding,
            visibility: ShaderStages::FRAGMENT,
            ty,
            count: None,
        };
        let tex = |sample_type| BindingType::Texture {
            sample_type,
            view_dimension: gpu::TextureViewDimension::D2,
            multisampled: false,
        };
        let material_layout = layout(&[
            fragment(0, tex(TextureSampleType::Float { filterable: true })),
            fragment(1, BindingType::Sampler(gpu::SamplerBindingType::Filtering)),
            fragment(2, tex(TextureSampleType::Depth)),
            fragment(3, BindingType::Sampler(gpu::SamplerBindingType::Comparison)),
        ]);
        let tile = device.create_sampler(&gpu::SamplerDescriptor {
            address_mode_u: gpu::AddressMode::Repeat,
            address_mode_v: gpu::AddressMode::Repeat,
            mipmap_filter: gpu::MipmapFilterMode::Linear,
            mag_filter: gpu::FilterMode::Linear,
            min_filter: gpu::FilterMode::Linear,
            ..Default::default()
        });
        let soft = device.create_sampler(&gpu::SamplerDescriptor {
            compare: Some(gpu::CompareFunction::LessEqual),
            mag_filter: gpu::FilterMode::Linear,
            min_filter: gpu::FilterMode::Linear,
            ..Default::default()
        });
        // Slot zero is solid white, then the exported textures and the night sky.
        let materials: Vec<gpu::BindGroup> = std::iter::once(None)
            .chain(TEXTURES.iter().copied().map(Some))
            .map(|png| {
                let rgba = match png {
                    Some(bytes) => {
                        image::load_from_memory_with_format(bytes, image::ImageFormat::Png)
                            .expect("baked PNG")
                            .into_rgba8()
                    }
                    None => image::RgbaImage::from_pixel(1, 1, image::Rgba([255; 4])),
                };
                let (width, height) = rgba.dimensions();
                let mut levels = 1;
                let mut source = rgba;
                let mut pixels = source.as_raw().clone();
                while source.width() > 1 || source.height() > 1 {
                    source = image::imageops::thumbnail(
                        &source,
                        (source.width() / 2).max(1),
                        (source.height() / 2).max(1),
                    );
                    pixels.extend_from_slice(source.as_raw());
                    levels += 1;
                }
                let view = device
                    .create_texture_with_data(
                        frame.queue(),
                        &gpu::TextureDescriptor {
                            label: Some("cabin albedo"),
                            size: gpu::Extent3d {
                                width,
                                height,
                                depth_or_array_layers: 1,
                            },
                            mip_level_count: levels,
                            sample_count: 1,
                            dimension: gpu::TextureDimension::D2,
                            format: gpu::TextureFormat::Rgba8UnormSrgb,
                            usage: gpu::TextureUsages::TEXTURE_BINDING,
                            view_formats: &[],
                        },
                        gpu::util::TextureDataOrder::LayerMajor,
                        &pixels,
                    )
                    .create_view(&Default::default());
                use gpu::BindingResource::{Sampler, TextureView};
                device.create_bind_group(&gpu::BindGroupDescriptor {
                    label: Some("material"),
                    layout: &material_layout,
                    entries: &[
                        gpu::BindGroupEntry {
                            binding: 0,
                            resource: TextureView(&view),
                        },
                        gpu::BindGroupEntry {
                            binding: 1,
                            resource: Sampler(&tile),
                        },
                        gpu::BindGroupEntry {
                            binding: 2,
                            resource: TextureView(&shadow),
                        },
                        gpu::BindGroupEntry {
                            binding: 3,
                            resource: Sampler(&soft),
                        },
                    ],
                })
            })
            .collect();
        let shader = device.create_shader_module(gpu::include_wgsl!("cabin.wgsl"));
        let pipeline = |name: &'static str, blend: bool| {
            let hair = name == "strand";
            let caster = name == "depth";
            let backdrop = name == "backdrop";
            let layouts = [Some(&frame_layout), Some(&material_layout)];
            let layout = device.create_pipeline_layout(&gpu::PipelineLayoutDescriptor {
                label: Some(name),
                bind_group_layouts: &layouts[..if caster || backdrop { 1 } else { 2 }],
                immediate_size: 0,
            });
            let buffers = [
                gpu::VertexBufferLayout {
                    array_stride: POINT,
                    step_mode: if hair {
                        gpu::VertexStepMode::Instance
                    } else {
                        gpu::VertexStepMode::Vertex
                    },
                    attributes: &gpu::vertex_attr_array![0=>Float32x4,1=>Float32x4,2=>Float32x4],
                },
                gpu::VertexBufferLayout {
                    array_stride: 16,
                    step_mode: gpu::VertexStepMode::Instance,
                    attributes: &gpu::vertex_attr_array![3=>Float32x4],
                },
            ];
            let targets = [Some(gpu::ColorTargetState {
                format,
                blend: blend.then_some(gpu::BlendState::ALPHA_BLENDING),
                write_mask: gpu::ColorWrites::ALL,
            })];
            device.create_render_pipeline(&gpu::RenderPipelineDescriptor {
                label: Some(name),
                layout: Some(&layout),
                vertex: gpu::VertexState {
                    module: &shader,
                    entry_point: Some(name),
                    buffers: &buffers[..if backdrop {
                        0
                    } else if hair {
                        1
                    } else {
                        2
                    }],
                    compilation_options: Default::default(),
                },
                primitive: gpu::PrimitiveState {
                    topology: if hair {
                        gpu::PrimitiveTopology::TriangleStrip
                    } else {
                        gpu::PrimitiveTopology::TriangleList
                    },
                    ..Default::default()
                },
                depth_stencil: Some(gpu::DepthStencilState {
                    format: DEPTH,
                    depth_write_enabled: Some(!blend),
                    depth_compare: Some(gpu::CompareFunction::LessEqual),
                    stencil: Default::default(),
                    bias: Default::default(),
                }),
                fragment: (!caster).then_some(gpu::FragmentState {
                    module: &shader,
                    entry_point: Some(if backdrop { "sky" } else { "shade" }),
                    targets: &targets,
                    compilation_options: Default::default(),
                }),
                multisample: Default::default(),
                multiview_mask: None,
                cache: None,
            })
        };
        let clamp_sampler = device.create_sampler(&gpu::SamplerDescriptor {
            address_mode_u: gpu::AddressMode::ClampToEdge,
            address_mode_v: gpu::AddressMode::ClampToEdge,
            mipmap_filter: gpu::MipmapFilterMode::Linear,
            mag_filter: gpu::FilterMode::Linear,
            min_filter: gpu::FilterMode::Linear,
            ..Default::default()
        });
        let chibi_img = image::load_from_memory_with_format(CHIBI_ATLAS, image::ImageFormat::Png)
            .expect("chibi atlas PNG")
            .into_rgba8();
        let (atlas_w, atlas_h) = chibi_img.dimensions();
        let (atlas_pixels, atlas_levels) = build_alpha_weighted_mips(&chibi_img);
        let chibi_view = device
            .create_texture_with_data(
                frame.queue(),
                &gpu::TextureDescriptor {
                    label: Some("hd2d chibi atlas"),
                    size: gpu::Extent3d {
                        width: atlas_w,
                        height: atlas_h,
                        depth_or_array_layers: 1,
                    },
                    mip_level_count: atlas_levels,
                    sample_count: 1,
                    dimension: gpu::TextureDimension::D2,
                    format: gpu::TextureFormat::Rgba8UnormSrgb,
                    usage: gpu::TextureUsages::TEXTURE_BINDING,
                    view_formats: &[],
                },
                gpu::util::TextureDataOrder::LayerMajor,
                &atlas_pixels,
            )
            .create_view(&Default::default());
        let npc_sprite_material = device.create_bind_group(&gpu::BindGroupDescriptor {
            label: Some("hd2d chibi atlas material"),
            layout: &material_layout,
            entries: &[
                gpu::BindGroupEntry {
                    binding: 0,
                    resource: gpu::BindingResource::TextureView(&chibi_view),
                },
                gpu::BindGroupEntry {
                    binding: 1,
                    resource: gpu::BindingResource::Sampler(&clamp_sampler),
                },
                gpu::BindGroupEntry {
                    binding: 2,
                    resource: gpu::BindingResource::TextureView(&shadow),
                },
                gpu::BindGroupEntry {
                    binding: 3,
                    resource: gpu::BindingResource::Sampler(&soft),
                },
            ],
        });
        let shadow_sprite_layout = layout(&[
            fragment(0, tex(TextureSampleType::Float { filterable: true })),
            fragment(1, BindingType::Sampler(gpu::SamplerBindingType::Filtering)),
        ]);
        let npc_shadow_material = device.create_bind_group(&gpu::BindGroupDescriptor {
            label: Some("hd2d chibi shadow atlas"),
            layout: &shadow_sprite_layout,
            entries: &[
                gpu::BindGroupEntry {
                    binding: 0,
                    resource: gpu::BindingResource::TextureView(&chibi_view),
                },
                gpu::BindGroupEntry {
                    binding: 1,
                    resource: gpu::BindingResource::Sampler(&clamp_sampler),
                },
            ],
        });
        let bifang_img = image::load_from_memory_with_format(BIFANG_CHIBI, image::ImageFormat::Png)
            .expect("bifang chibi PNG")
            .into_rgba8();
        let (bf_w, bf_h) = bifang_img.dimensions();
        let (bf_pixels, bf_levels) = build_alpha_weighted_mips(&bifang_img);
        let bifang_view = device
            .create_texture_with_data(
                frame.queue(),
                &gpu::TextureDescriptor {
                    label: Some("hd2d bifang chibi"),
                    size: gpu::Extent3d {
                        width: bf_w,
                        height: bf_h,
                        depth_or_array_layers: 1,
                    },
                    mip_level_count: bf_levels,
                    sample_count: 1,
                    dimension: gpu::TextureDimension::D2,
                    format: gpu::TextureFormat::Rgba8UnormSrgb,
                    usage: gpu::TextureUsages::TEXTURE_BINDING,
                    view_formats: &[],
                },
                gpu::util::TextureDataOrder::LayerMajor,
                &bf_pixels,
            )
            .create_view(&Default::default());
        let bifang_sprite_material = device.create_bind_group(&gpu::BindGroupDescriptor {
            label: Some("hd2d bifang sprite material"),
            layout: &material_layout,
            entries: &[
                gpu::BindGroupEntry {
                    binding: 0,
                    resource: gpu::BindingResource::TextureView(&bifang_view),
                },
                gpu::BindGroupEntry {
                    binding: 1,
                    resource: gpu::BindingResource::Sampler(&clamp_sampler),
                },
                gpu::BindGroupEntry {
                    binding: 2,
                    resource: gpu::BindingResource::TextureView(&shadow),
                },
                gpu::BindGroupEntry {
                    binding: 3,
                    resource: gpu::BindingResource::Sampler(&soft),
                },
            ],
        });
        let bifang_shadow_material = device.create_bind_group(&gpu::BindGroupDescriptor {
            label: Some("hd2d bifang shadow material"),
            layout: &shadow_sprite_layout,
            entries: &[
                gpu::BindGroupEntry {
                    binding: 0,
                    resource: gpu::BindingResource::TextureView(&bifang_view),
                },
                gpu::BindGroupEntry {
                    binding: 1,
                    resource: gpu::BindingResource::Sampler(&clamp_sampler),
                },
            ],
        });
        let caster_sprite = {
            let cs_layout = device.create_pipeline_layout(&gpu::PipelineLayoutDescriptor {
                label: Some("caster_sprite"),
                bind_group_layouts: &[Some(&frame_layout), Some(&shadow_sprite_layout)],
                immediate_size: 0,
            });
            let buffers = [
                gpu::VertexBufferLayout {
                    array_stride: POINT,
                    step_mode: gpu::VertexStepMode::Vertex,
                    attributes: &gpu::vertex_attr_array![0=>Float32x4,1=>Float32x4,2=>Float32x4],
                },
                gpu::VertexBufferLayout {
                    array_stride: 16,
                    step_mode: gpu::VertexStepMode::Instance,
                    attributes: &gpu::vertex_attr_array![3=>Float32x4],
                },
            ];
            device.create_render_pipeline(&gpu::RenderPipelineDescriptor {
                label: Some("caster_sprite"),
                layout: Some(&cs_layout),
                vertex: gpu::VertexState {
                    module: &shader,
                    entry_point: Some("depth_sprite"),
                    buffers: &buffers,
                    compilation_options: Default::default(),
                },
                primitive: gpu::PrimitiveState {
                    topology: gpu::PrimitiveTopology::TriangleList,
                    ..Default::default()
                },
                depth_stencil: Some(gpu::DepthStencilState {
                    format: DEPTH,
                    depth_write_enabled: Some(true),
                    depth_compare: Some(gpu::CompareFunction::LessEqual),
                    stencil: Default::default(),
                    bias: Default::default(),
                }),
                fragment: Some(gpu::FragmentState {
                    module: &shader,
                    entry_point: Some("depth_cutout"),
                    targets: &[],
                    compilation_options: Default::default(),
                }),
                multisample: Default::default(),
                multiview_mask: None,
                cache: None,
            })
        };
        let npc_capacity = 65536usize;
        let npc_geometry = device.create_buffer(&gpu::BufferDescriptor {
            label: Some("agent chibi geometry"),
            size: (npc_capacity * NPC_STRIDE * std::mem::size_of::<f32>()) as u64,
            usage: gpu::BufferUsages::VERTEX | gpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let npc_solid_modes = device.create_buffer_init(&gpu::util::BufferInitDescriptor {
            label: Some("agent chibi solid mode"),
            contents: bytemuck::cast_slice(&[22f32, 1., 1., 1.]),
            usage: gpu::BufferUsages::VERTEX,
        });
        let npc_sprite_modes = device.create_buffer_init(&gpu::util::BufferInitDescriptor {
            label: Some("agent chibi sprite mode"),
            contents: bytemuck::cast_slice(&[25f32, 1., 1., 1.]),
            usage: gpu::BufferUsages::VERTEX,
        });
        let npc_overlay_modes = device.create_buffer_init(&gpu::util::BufferInitDescriptor {
            label: Some("agent chibi overlay mode"),
            contents: bytemuck::cast_slice(&[24f32, 1., 1., 1.]),
            usage: gpu::BufferUsages::VERTEX,
        });
        Self {
            scene,
            last_camera: None,
            geometry,
            groom,
            groom_count,
            modes,
            room: None,
            slots: Vec::new(),
            frame: buffer,
            uniforms,
            materials,
            shadow,
            depth,
            backdrop: pipeline("backdrop", false),
            solid: pipeline("solid", false),
            thin: pipeline("solid", true),
            strands: pipeline("strand", false),
            caster: pipeline("depth", false),
            caster_sprite,
            npc_geometry,
            npc_solid_modes,
            npc_sprite_modes,
            npc_overlay_modes,
            npc_sprite_material,
            npc_shadow_material,
            bifang_sprite_material,
            bifang_shadow_material,
            sprite_batches: Vec::new(),
            npc_capacity,
            npc_solid_count: 0,
            npc_ground_end: 0,
            npc_sprite_end: 0,
            npc_top_end: 0,
            npc_shadow_end: 0,
            npc_total_count: 0,
            npc_centers: Vec::new(),
            npc_ids: Vec::new(),
            npc_live_pos: std::collections::HashMap::new(),
            npc_last_time: None,
            last_agent_markers: None,
            size,
            format,
        }
    }

    fn meshes(
        &self,
        pass: &mut gpu::RenderPass<'_>,
        motion: &Motion,
        alpha: Option<bool>,
        joint: u32,
        paws: [bool; 2],
    ) {
        pass.set_vertex_buffer(0, self.geometry.slice(..));
        pass.set_vertex_buffer(1, self.modes.slice(..));
        for (i, item) in self.scene.draws.iter().enumerate() {
            // Skip the opaque water bed under the translucent animated surface.
            if item.zone == "water" && item.mode == 30 && !item.alpha {
                continue;
            }
            // Route B: Bifang is rendered as a unified 2.5D chibi steward sprite;
            // hide the legacy 3D fur-ball body, face, contact shadow, and paws
            // while keeping room furniture and held props (modes 11..=15).
            if matches!(item.mode, 4 | 5 | 6 | 7 | 8 | 16 | 17..=21) {
                continue;
            }
            if (17..=20).contains(&item.mode) && !paws[((item.mode - 17) / 2) as usize] {
                continue;
            }
            if (11..=15).contains(&item.mode)
                && item.mode != joint
                && !(joint == 11 && item.mode == 12)
            {
                continue;
            }
            if (matches!(joint, 11 | 13) && item.mail.is_some()) || (joint == 14 && item.filed) {
                continue;
            }
            let Some(slot) = self.slots[i] else {
                continue;
            };
            if let Some(alpha) = alpha {
                if item.alpha != alpha {
                    continue;
                }
                let index = if motion.night && item.mode == 2 && slot == (item.texture + 1) as usize
                {
                    self.scene.textures + 1
                } else {
                    slot
                };
                pass.set_bind_group(1, &self.materials[index], &[]);
            } else if !item.shadow {
                continue;
            }
            let count = if motion.smooth {
                item.smooth_count.unwrap_or(item.count)
            } else {
                item.count
            };
            pass.draw(item.start..item.start + count, i as u32..i as u32 + 1);
        }
    }

    fn update_npcs(
        &mut self,
        frame: &GpuFrame<'_>,
        motion: &Motion,
        agents: &[AgentNpc],
        encounters: &[Encounter],
        bifang_pos: Vec3,
        bifang_floor_y: f32,
    ) {
        let mut solid = Vec::<f32>::new();
        let mut ground = Vec::<f32>::with_capacity((agents.len() + 1) * 240 * NPC_STRIDE);
        let mut top = Vec::<f32>::with_capacity(agents.len() * 120 * NPC_STRIDE);
        struct SpriteDraw {
            depth_key: f32,
            is_bifang: bool,
            character: Character,
            frame: SpriteFrame,
            origin: Vec3,
            yaw_offset: f32,
            flip_x: bool,
            tint: [f32; 4],
            pose: NpcPose,
        }
        let mut sprite_draws = Vec::<SpriteDraw>::with_capacity(agents.len() + 1);
        let mut placed: Vec<(f32, f32)> = Vec::new();
        let mut centers = std::collections::HashMap::<&str, Vec3>::new();
        let is_office = self.room.as_ref().is_some_and(|r| r.preset == "ai-office");
        let show_bifang = agents.is_empty()
            || agents
                .iter()
                .any(|a| a.id == "bifang" || a.avatar == "bifang");
        let bifang_origin = if is_office {
            vec3(-0.92, 0.03, 1.15)
        } else {
            vec3(bifang_pos.x, bifang_floor_y, bifang_pos.z)
        };
        if show_bifang {
            centers.insert("bifang", bifang_origin);
        }

        self.npc_centers.clear();
        self.npc_ids.clear();

        let az = std::f32::consts::FRAC_PI_4 + motion.orbit[0];
        let camera_right = vec3(az.cos(), 0., -az.sin()).normalize();
        let camera_facing = vec3(az.sin(), 0., az.cos()).normalize();
        let plaza_center = vec3(0.0, 0.0, 0.15);

        if show_bifang {
            // Emit Bifang Chibi Steward in the same 2.5D depth-sorted pass as the active agents.
            let bf_sleeping = motion.rest > 0.5 || motion.sleeping;
            let bf_jump = (bifang_pos.y - (bifang_floor_y + 0.703)).clamp(0.0, 0.48);
            let bf_idle_bob = if bf_sleeping {
                -0.012
            } else {
                (motion.time * 2.1).sin() * 0.010
            };
            let bf_tilt = if motion.stroking || motion.pet > 0.0 {
                (motion.time * 9.0).sin() * 0.075
            } else if motion.life.action.is_some() {
                (motion.time * 2.2).sin() * 0.05
            } else {
                (motion.time * 1.35).sin() * 0.032
            };
            let bf_pose = NpcPose {
                bob: bf_jump + bf_idle_bob,
                arm_swing: if bf_sleeping { 0.0 } else { (motion.time * 1.7).sin() * 0.12 },
                head_tilt: bf_tilt,
                head_nod: if motion.mood == crate::motion::Mood::Working {
                    (motion.time * 3.0).sin() * 0.055
                } else {
                    0.0
                },
                blink: 0.0,
                happy_eyes: motion.pet > 0.0 || motion.mood == crate::motion::Mood::Done,
                sleeping: bf_sleeping,
                time: motion.time,
                phase: 0.35,
            };
            let bf_tint = if bf_sleeping {
                [0.86, 0.88, 0.96, 1.0]
            } else {
                [1.0, 1.0, 1.0, 1.0]
            };
            let bf_yaw = ((plaza_center - bifang_origin).dot(camera_right) * 0.06).clamp(-0.14, 0.14)
                + (motion.time * 0.75).sin() * 0.04;
            npc_mesh::append_chibi_ground_overlay(
                &mut ground,
                bifang_origin,
                [0.22, 0.64, 0.54, 0.0],
                Activity::Idle,
                motion.time,
                0.35,
            );
            let bf_frame = select_bifang_frame(motion);
            sprite_draws.push(SpriteDraw {
                depth_key: bifang_origin.dot(-camera_facing),
                is_bifang: true,
                character: Character::Generic,
                frame: bf_frame,
                origin: bifang_origin,
                yaw_offset: bf_yaw,
                flip_x: false,
                tint: bf_tint,
                pose: bf_pose,
            });
        }

        let dt = self
            .npc_last_time
            .map(|prev| (motion.time - prev).clamp(0.0, 0.12))
            .unwrap_or(0.0);
        self.npc_last_time = Some(motion.time);

        let visible_agents = select_visible_non_bifang(agents);
        let mut partner_positions = std::collections::HashMap::<&str, (f32, f32)>::new();
        partner_positions.insert("bifang", (bifang_origin.x, bifang_origin.z));

        for agent in &visible_agents {
            let phase = npc_hash(&agent.id) * std::f32::consts::TAU;
            let (base_x, base_z, uses_desk) = if agent.focus.as_deref() == Some("lineup") {
                let x = -2.1 + agent.position.x.clamp(0., 1.) * 4.2;
                let z = -2.1 + agent.position.y.clamp(0., 1.) * 4.8;
                placed.push((x, z));
                (x, z, false)
            } else {
                assign_agent_slot(agent, &mut placed, &partner_positions, is_office)
            };
            partner_positions.insert(agent.id.as_str(), (base_x, base_z));
            let uses_holo_terminal = agent.activity == Activity::Working && !uses_desk;

            let roam_amp = if agent.activity == Activity::Walking { 0.18 } else { 0.0 };
            let t = motion.time * 1.1 + phase;
            let goal_x = base_x + t.sin() * roam_amp;
            let goal_z = base_z + t.cos() * roam_amp * 0.45;
            let goal = vec3(goal_x, floor_y_at_preset(goal_x, goal_z, is_office), goal_z);

            let (origin, is_moving, vx, vz) = if dt <= 0.0 || agent.focus.as_deref() == Some("lineup") {
                self.npc_live_pos.insert(agent.id.clone(), goal);
                (goal, false, 0.0_f32, 0.0_f32)
            } else {
                let cur = self.npc_live_pos.entry(agent.id.clone()).or_insert(goal);
                let mut diff = vec3(goal.x - cur.x, 0.0, goal.z - cur.z);
                let dist = diff.length();
                if dist > 0.08 {
                    diff /= dist;
                    // Gently steer around the central coffee table at (-0.35, -0.25)
                    let to_table = vec3(cur.x + 0.35, 0.0, cur.z + 0.25);
                    if to_table.length() < 0.72 && to_table.dot(diff) < 0.0 {
                        let tangent = vec3(-diff.z, 0.0, diff.x);
                        let steer = if tangent.dot(to_table) >= 0.0 { tangent } else { -tangent };
                        diff = (diff + steer * 0.85).normalize();
                    }
                    let step = (dt * 0.78).min(dist);
                    cur.x += diff.x * step;
                    cur.z += diff.z * step;
                    cur.y = floor_y_at(cur.x, cur.z);
                    (*cur, true, diff.x, diff.z)
                } else {
                    *cur = goal;
                    (goal, false, 0.0, 0.0)
                }
            };

            self.npc_centers.push(origin);
            self.npc_ids.push(agent.id.clone());
            centers.insert(agent.id.as_str(), origin);

            let character = npc_character(agent);
            let status = status_color(agent.activity);
            let yaw = if is_moving || agent.activity == Activity::Walking {
                (t.cos() * 0.35) + az * 0.85
            } else {
                az + (motion.time * 0.7 + phase).sin() * 0.10
            };
            let bob = if is_moving || agent.activity == Activity::Walking {
                (motion.time * 5.8 + phase).sin().abs() * 0.024
            } else if agent.activity == Activity::AwaitingApproval {
                (motion.time * 5.2 + phase).sin().abs() * 0.042
            } else if agent.activity == Activity::Celebrating {
                let c = (motion.time * 2.2 + phase).fract();
                if c < 0.35 {
                    (c / 0.35 * std::f32::consts::PI).sin() * 0.095
                } else if c < 0.62 {
                    ((c - 0.35) / 0.27 * std::f32::consts::PI).sin() * 0.055
                } else if c < 0.82 {
                    ((c - 0.62) / 0.20 * std::f32::consts::PI).sin() * 0.026
                } else {
                    0.0
                }
            } else if agent.activity == Activity::Failed {
                -0.026
            } else if agent.activity == Activity::Sleeping {
                -0.015
            } else {
                (motion.time * 2.1 + phase).sin() * 0.008
            };
            let arm_swing = if is_moving || agent.activity == Activity::Walking {
                (motion.time * 5.8 + phase).sin() * 0.65
            } else {
                (motion.time * 1.8 + phase).sin() * 0.10
            };
            let blink_cycle = (motion.time + phase * 1.7) % 4.6;
            let blink = if blink_cycle > 4.44 {
                ((blink_cycle - 4.44) / 0.16 * std::f32::consts::PI).sin()
            } else {
                0.0
            };
            let pose = NpcPose {
                bob,
                arm_swing,
                head_tilt: if agent.activity == Activity::Failed {
                    (motion.time * 2.8 + phase).sin() * 0.075
                } else {
                    (motion.time * 1.4 + phase).sin()
                        * if matches!(agent.activity, Activity::Talking | Activity::AwaitingApproval) {
                            0.085
                        } else {
                            0.035
                        }
                },
                head_nod: if agent.activity == Activity::Working {
                    (motion.time * 3.0 + phase).sin() * 0.06
                } else {
                    0.0
                },
                blink,
                happy_eyes: matches!(agent.activity, Activity::Celebrating),
                sleeping: agent.activity == Activity::Sleeping,
                time: motion.time,
                phase,
            };
            if npc_mesh::sprite_row(character).is_some() {
                // Default sprites face slightly left (-camera_right).
                let flip_x = if agent.focus.as_deref() == Some("lineup") {
                    false
                } else if is_moving {
                    vec3(vx, 0.0, vz).dot(camera_right) > 0.001
                } else if agent.activity == Activity::AwaitingApproval {
                    false
                } else if let Some(tid) = agent.target_agent_id.as_deref()
                    && let Some(&(px, pz)) = partner_positions.get(tid)
                {
                    vec3(px - origin.x, 0.0, pz - origin.z).dot(camera_right) > 0.0
                } else {
                    (plaza_center - origin).dot(camera_right) > 0.25
                };
                let tint = match agent.activity {
                    Activity::Failed => [0.82, 0.85, 0.94, 1.0],
                    Activity::Sleeping => [0.84, 0.86, 0.94, 1.0],
                    Activity::Offline => [0.65, 0.68, 0.75, 0.58],
                    _ => [1.0, 1.0, 1.0, 1.0],
                };
                let yaw_offset = if agent.focus.as_deref() == Some("lineup") {
                    ((0.52 - agent.position.x) * 0.42).clamp(-0.18, 0.18)
                } else {
                    let live_turn = (motion.time * 0.9 + phase).sin() * 0.05;
                    let base_turn = if is_moving {
                        (vx * 0.35 + vz * 0.15).clamp(-0.22, 0.22)
                    } else {
                        ((plaza_center - origin).dot(camera_right) * 0.08).clamp(-0.18, 0.18)
                    };
                    (base_turn + live_turn).clamp(-0.26, 0.26)
                };
                let frame = select_agent_frame(agent.activity, motion.time, phase, blink, is_moving);
                sprite_draws.push(SpriteDraw {
                    depth_key: origin.dot(-camera_facing),
                    is_bifang: false,
                    character,
                    frame,
                    origin,
                    yaw_offset,
                    flip_x,
                    tint,
                    pose,
                });
            } else {
                npc_mesh::append_chibi_solid(&mut solid, character, origin, yaw, &pose);
            }
            npc_mesh::append_chibi_ground_overlay(
                &mut ground,
                origin,
                status,
                agent.activity,
                motion.time,
                phase,
            );
            npc_mesh::append_chibi_top_overlay(
                &mut top,
                origin,
                camera_right,
                camera_facing,
                status,
                agent.activity,
                agent.progress,
                uses_holo_terminal,
                motion.time,
                phase,
            );
        }

        // Attach floating subagent fairies orbiting their visible parent NPC (Plan B)
        let mut sib_counts = std::collections::HashMap::<&str, usize>::new();
        for sub in agents.iter().filter(|a| a.is_subagent) {
            let parent_key = sub
                .parent_npc_id
                .as_deref()
                .or(sub.target_agent_id.as_deref())
                .unwrap_or("bifang");
            let Some(&parent_origin) = centers.get(parent_key) else {
                continue;
            };
            let idx = sib_counts.entry(parent_key).or_insert(0);
            let sib_idx = *idx;
            *idx += 1;
            let phase = npc_hash(&sub.id) * std::f32::consts::TAU;
            let ang = motion.time * 1.15 + sib_idx as f32 * 2.094 + phase * 0.2;
            let fairy_pos = vec3(
                parent_origin.x + ang.cos() * 0.48,
                parent_origin.y + 1.32 + (motion.time * 2.8 + phase).sin() * 0.065,
                parent_origin.z + ang.sin() * 0.48,
            );
            let character = npc_character(sub);
            npc_mesh::append_subagent_fairy(
                &mut top,
                fairy_pos,
                parent_origin,
                character,
                camera_right,
                camera_facing,
                motion.time,
                phase,
            );
            self.npc_centers.push(fairy_pos);
            self.npc_ids.push(sub.id.clone());
        }

        // Back-to-front sorting so closer HD-2D sprites cleanly occlude farther ones.
        sprite_draws.sort_by(|a, b| {
            b.depth_key
                .partial_cmp(&a.depth_key)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        let mut sprites = Vec::<f32>::with_capacity(sprite_draws.len() * 144 * NPC_STRIDE);
        let mut npc_casters = Vec::<f32>::with_capacity(sprite_draws.len() * 6 * NPC_STRIDE);
        let mut bf_casters = Vec::<f32>::with_capacity(6 * NPC_STRIDE);
        self.sprite_batches.clear();
        let mut cursor = 0u32;
        for item in sprite_draws {
            let start = cursor;
            if item.is_bifang {
                npc_mesh::append_bifang_sprite(
                    &mut sprites,
                    item.frame,
                    item.origin,
                    camera_right,
                    camera_facing,
                    item.yaw_offset,
                    item.flip_x,
                    item.tint,
                    &item.pose,
                );
                npc_mesh::append_bifang_shadow_caster(
                    &mut bf_casters,
                    item.frame,
                    item.origin,
                    item.flip_x,
                    item.pose.bob,
                );
            } else {
                npc_mesh::append_chibi_sprite(
                    &mut sprites,
                    item.character,
                    item.frame,
                    item.origin,
                    camera_right,
                    camera_facing,
                    item.yaw_offset,
                    item.flip_x,
                    item.tint,
                    &item.pose,
                );
                npc_mesh::append_chibi_shadow_caster(
                    &mut npc_casters,
                    item.character,
                    item.frame,
                    item.origin,
                    item.flip_x,
                    item.pose.bob,
                );
            }
            let end = (sprites.len() / NPC_STRIDE) as u32;
            if let Some((last_bf, last_range)) = self.sprite_batches.last_mut() {
                if *last_bf == item.is_bifang {
                    last_range.end = end;
                } else {
                    self.sprite_batches.push((item.is_bifang, start..end));
                }
            } else {
                self.sprite_batches.push((item.is_bifang, start..end));
            }
            cursor = end;
        }

        // Elevated curved dotted ribbons connecting communicating agents.
        for encounter in encounters {
            let Some(from) = centers.get(encounter.from_agent_id.as_str()).copied() else {
                continue;
            };
            let to = encounter
                .to_agent_id
                .as_deref()
                .and_then(|to_id| centers.get(to_id).copied())
                .unwrap_or_else(|| vec3(0., 0.03, 1.4));
            let color = match encounter.kind.as_str() {
                "approval" => [0.96, 0.44, 0.04, 0.88],
                "delivery" => [0.08, 0.66, 0.28, 0.88],
                "delegation" => [0.46, 0.24, 0.95, 0.88],
                _ => [0.06, 0.65, 0.58, 0.82],
            };
            npc_mesh::append_encounter_arc(&mut top, from, to, color, motion.time);
        }
        npc_mesh::append_ambient_motes(
            &mut top,
            camera_right,
            camera_facing,
            motion.time,
            motion.night,
        );

        let solid_count = solid.len() / NPC_STRIDE;
        solid.extend_from_slice(&ground);
        let ground_end = solid.len() / NPC_STRIDE;
        solid.extend_from_slice(&sprites);
        let sprite_end = solid.len() / NPC_STRIDE;
        solid.extend_from_slice(&top);
        let top_end = solid.len() / NPC_STRIDE;
        solid.extend_from_slice(&npc_casters);
        let npc_shadow_end = solid.len() / NPC_STRIDE;
        solid.extend_from_slice(&bf_casters);
        let total_count = solid.len() / NPC_STRIDE;
        if total_count > self.npc_capacity {
            let next_cap = total_count.next_power_of_two();
            self.npc_geometry = frame.device().create_buffer(&gpu::BufferDescriptor {
                label: Some("agent chibi geometry resized"),
                size: (next_cap * NPC_STRIDE * std::mem::size_of::<f32>()) as u64,
                usage: gpu::BufferUsages::VERTEX | gpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
            self.npc_capacity = next_cap;
        }
        if !solid.is_empty() {
            frame
                .queue()
                .write_buffer(&self.npc_geometry, 0, bytemuck::cast_slice(&solid));
        }
        self.npc_solid_count = solid_count as u32;
        self.npc_ground_end = ground_end as u32;
        self.npc_sprite_end = sprite_end as u32;
        self.npc_top_end = top_end as u32;
        self.npc_shadow_end = npc_shadow_end as u32;
        self.npc_total_count = total_count as u32;
    }

    fn pick_npc(&self, camera: glam::Mat4, point: [f32; 2]) -> Option<&str> {
        let mut nearest = None;
        let mut distance = f32::MAX;
        for (index, center) in self.npc_centers.iter().enumerate() {
            let p = camera.project_point3(*center + vec3(0., 0.45, 0.));
            let dx = 0.5 + p.x * 0.5 - point[0];
            let dy = 0.5 - p.y * 0.5 - point[1];
            let d2 = dx * dx + dy * dy;
            if d2 < 0.08 * 0.08 && d2 < distance {
                distance = d2;
                nearest = self.npc_ids.get(index).map(String::as_str);
            }
        }
        nearest
    }

    pub fn draw(
        &mut self,
        frame: &mut GpuFrame<'_>,
        motion: &Motion,
        room: &Room,
        agents: &[AgentNpc],
        encounters: &[Encounter],
        tap: Option<[f32; 2]>,
    ) {
        let size = (frame.width(), frame.height());
        if self.size != size {
            self.depth = attachment(frame.device(), size, false);
            self.size = size;
        }
        if self.room.as_ref() != Some(room) {
            let (mut slots, records): (Vec<_>, Vec<_>) = self
                .scene
                .draws
                .iter()
                .map(|item| self.scene.material(item, room))
                .unzip();
            for (slot, item) in slots.iter_mut().zip(&self.scene.draws) {
                if item.mode == 4 {
                    *slot = None;
                }
            }
            self.slots = slots;
            frame
                .queue()
                .write_buffer(&self.modes, 0, bytemuck::cast_slice(&records));
            self.room = Some(room.clone());
        }
        let mut data = motion.uniforms(
            size.0 as f32 / size.1 as f32,
            &self.scene.shadow,
            !self.format.is_srgb(),
        );
        data[17][3] = match room.period.as_str() {
            "morning" => -1.,
            "evening" => 1.,
            _ => 0.,
        };
        use crate::life::Action;
        let joint = match motion.life.action {
            Some(Action::Read) => 11,
            Some(Action::Letter) if data[26][3] > 0.35 => 13,
            Some(Action::Deliver | Action::File) => 14,
            Some(Action::Check) => 15,
            _ => 0,
        };
        if let Some(rgb) = self.scene.paper.get(&motion.life.color) {
            data[27][..3].copy_from_slice(rgb);
        } else {
            data[27] = [1., 0.72, 0.27, 1.];
        }
        let camera = glam::Mat4::from_cols_array_2d(data[..4].try_into().unwrap());
        let bifang_pos = glam::Vec3::from_slice(&data[11]);
        let bifang_floor_y = data[26][1];
        self.update_npcs(frame, motion, agents, encounters, bifang_pos, bifang_floor_y);
        let mut marker_rows = Vec::with_capacity(self.npc_centers.len());
        for (index, center) in self.npc_centers.iter().enumerate() {
            let Some(id) = self.npc_ids.get(index) else {
                continue;
            };
            let Some(agent) = agents.iter().find(|agent| &agent.id == id) else {
                continue;
            };
            let projected = camera.project_point3(*center + vec3(0., 1.12, 0.));
            if !projected.is_finite() || projected.z > 1.0 {
                continue;
            }
            let quantize = |value: f32| (value * 100.).round() / 100.;
            marker_rows.push(serde_json::json!({
                "id": agent.id,
                "name": agent.name,
                "status": if agent.status_label.is_empty() { agent.activity.label() } else { agent.status_label.as_str() },
                "activity": agent.activity.wire_name(),
                "progress": agent.progress,
                "x": quantize((0.5 + projected.x * 0.5).clamp(0., 1.)),
                "y": quantize((0.5 - projected.y * 0.5).clamp(0., 1.)),
            }));
        }
        let marker_signature = serde_json::to_string(&marker_rows).unwrap_or_default();
        if self.last_agent_markers.as_deref() != Some(marker_signature.as_str()) {
            frame.emit("agentMarkers", serde_json::json!({ "agents": marker_rows }));
            self.last_agent_markers = Some(marker_signature);
        }
        if motion.travel.from.is_some() {
            self.last_camera = None;
        } else if motion.zoom == 0. && self.last_camera != Some(camera) {
            frame.emit(
                "markers",
                self.scene.pins.positions(camera, motion.travel.place),
            );
            self.last_camera = Some(camera);
        }
        if let Some(pt) = tap.filter(|_| motion.travel.from.is_none()) {
            if let Some(agent_id) = self.pick_npc(camera, pt) {
                frame.emit(
                    "interact",
                    serde_json::json!({"target":"agent", "agentId": agent_id}),
                );
            } else {
                let target = crate::hit::pick(
                    &self.scene.pins,
                    camera,
                    glam::Vec3::from_slice(&data[11]),
                    pt,
                    motion.travel.place,
                );
                frame.emit("interact", serde_json::json!({"target":target}));
            }
        }
        frame
            .queue()
            .write_buffer(&self.frame, 0, bytemuck::cast_slice(&data));
        let paws = [data[31][3] > 0., data[39][3] > 0.];
        let output = frame.target().clone();
        let encoder = frame.encoder();
        {
            let mut pass = encoder.begin_render_pass(&gpu::RenderPassDescriptor {
                label: Some("sunlight"),
                depth_stencil_attachment: Some(depth_pass(&self.shadow, gpu::StoreOp::Store)),
                ..Default::default()
            });
            pass.set_pipeline(&self.caster);
            pass.set_bind_group(0, &self.uniforms, &[]);
            self.meshes(&mut pass, motion, None, joint, paws);
            if self.npc_solid_count > 0 {
                pass.set_vertex_buffer(0, self.npc_geometry.slice(..));
                pass.set_vertex_buffer(1, self.npc_solid_modes.slice(..));
                pass.draw(0..self.npc_solid_count, 0..1);
            }
            if self.npc_total_count > self.npc_top_end {
                pass.set_pipeline(&self.caster_sprite);
                pass.set_bind_group(0, &self.uniforms, &[]);
                pass.set_vertex_buffer(0, self.npc_geometry.slice(..));
                pass.set_vertex_buffer(1, self.npc_sprite_modes.slice(..));
                if self.npc_shadow_end > self.npc_top_end {
                    pass.set_bind_group(1, &self.npc_shadow_material, &[]);
                    pass.draw(self.npc_top_end..self.npc_shadow_end, 0..1);
                }
                if self.npc_total_count > self.npc_shadow_end {
                    pass.set_bind_group(1, &self.bifang_shadow_material, &[]);
                    pass.draw(self.npc_shadow_end..self.npc_total_count, 0..1);
                }
            }
        }
        let mut pass = encoder.begin_render_pass(&gpu::RenderPassDescriptor {
            label: Some("cabin"),
            color_attachments: &[Some(gpu::RenderPassColorAttachment {
                view: &output,
                depth_slice: None,
                resolve_target: None,
                ops: gpu::Operations {
                    load: gpu::LoadOp::Clear(gpu::Color::BLACK),
                    store: gpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: Some(depth_pass(&self.depth, gpu::StoreOp::Discard)),
            ..Default::default()
        });
        pass.set_bind_group(0, &self.uniforms, &[]);
        pass.set_pipeline(&self.solid);
        self.meshes(&mut pass, motion, Some(false), joint, paws);
        if self.npc_solid_count > 0 {
            pass.set_vertex_buffer(0, self.npc_geometry.slice(..));
            pass.set_vertex_buffer(1, self.npc_solid_modes.slice(..));
            pass.set_bind_group(1, &self.materials[0], &[]);
            pass.draw(0..self.npc_solid_count, 0..1);
        }
        // Route B: legacy 3D fur strands are replaced by the unified 2.5D Bifang chibi sprite.
        let _ = (&self.strands, &self.groom, self.groom_count);
        // Draw at far depth so opaque room fragments occlude the sky.
        pass.set_pipeline(&self.backdrop);
        pass.draw(0..3, 0..1);
        pass.set_pipeline(&self.thin);
        self.meshes(&mut pass, motion, Some(true), joint, paws);
        if self.npc_total_count > self.npc_solid_count {
            pass.set_vertex_buffer(0, self.npc_geometry.slice(..));
            if self.npc_ground_end > self.npc_solid_count {
                pass.set_vertex_buffer(1, self.npc_overlay_modes.slice(..));
                pass.set_bind_group(1, &self.materials[0], &[]);
                pass.draw(self.npc_solid_count..self.npc_ground_end, 0..1);
            }
            if !self.sprite_batches.is_empty() {
                pass.set_vertex_buffer(1, self.npc_sprite_modes.slice(..));
                for &(is_bifang, ref range) in &self.sprite_batches {
                    let mat = if is_bifang {
                        &self.bifang_sprite_material
                    } else {
                        &self.npc_sprite_material
                    };
                    pass.set_bind_group(1, mat, &[]);
                    pass.draw(self.npc_ground_end + range.start..self.npc_ground_end + range.end, 0..1);
                }
            }
            if self.npc_top_end > self.npc_sprite_end {
                pass.set_vertex_buffer(1, self.npc_overlay_modes.slice(..));
                pass.set_bind_group(1, &self.materials[0], &[]);
                pass.draw(self.npc_sprite_end..self.npc_top_end, 0..1);
            }
        }
    }
}

#[test]
fn multi_agent_slot_pools_cap_at_five_and_prioritize_awaiting() {
    let make = |id: &str, activity: Activity, updated_at: u64| AgentNpc {
        id: id.into(),
        agent_id: id.into(),
        activity,
        updated_at,
        ..Default::default()
    };
    let agents = vec![
        make("off-1", Activity::Offline, 10),
        make("sleep-1", Activity::Sleeping, 9),
        make("idle-1", Activity::Idle, 8),
        make("work-1", Activity::Working, 7),
        make("work-2", Activity::Working, 6),
        make("done-1", Activity::Celebrating, 5),
        make("fail-1", Activity::Failed, 4),
        make("ask-1", Activity::AwaitingApproval, 3),
    ];
    let visible = select_visible_non_bifang(&agents);
    assert_eq!(visible.len(), 6);
    assert_eq!(visible[0].id, "ask-1");
    assert_eq!(visible[1].id, "fail-1");

    let mut placed = Vec::new();
    let partners = std::collections::HashMap::new();
    let mut work_desk_count = 0;
    for agent in &visible {
        let (x, z, uses_desk) = assign_agent_slot(agent, &mut placed, &partners, false);
        if agent.activity == Activity::AwaitingApproval {
            assert!(z > 0.8, "awaiting agent should stand in front row, got ({x}, {z})");
        }
        if uses_desk {
            work_desk_count += 1;
        }
    }
    assert_eq!(work_desk_count, 1, "only the first working agent should take the main desk");
    for i in 0..placed.len() {
        for j in i + 1..placed.len() {
            let d = (placed[i].0 - placed[j].0).hypot(placed[i].1 - placed[j].1);
            assert!(d >= 0.79, "slots {i} and {j} overlapped: dist={d}");
        }
    }

    // Verify AI Office slots seat multiple working agents at separate desks
    let mut office_placed = Vec::new();
    let mut office_desks = 0;
    for agent in [
        make("w1", Activity::Working, 3),
        make("w2", Activity::Working, 2),
        make("w3", Activity::Working, 1),
    ] {
        let (_, _, uses_desk) = assign_agent_slot(&agent, &mut office_placed, &partners, true);
        if uses_desk {
            office_desks += 1;
        }
    }
    assert_eq!(office_desks, 3, "ai-office should seat all 3 working agents at desks");

    // Verify subagents do not consume ground slots
    let mut with_sub = agents;
    with_sub.push(AgentNpc {
        id: "sub-1".into(),
        agent_id: "sub-1".into(),
        activity: Activity::Working,
        is_subagent: true,
        parent_npc_id: Some("work-1".into()),
        updated_at: 99,
        ..Default::default()
    });
    assert!(!select_visible_non_bifang(&with_sub).iter().any(|a| a.id == "sub-1"));
}

#[test]
fn scene_ranges_match_baked_data() {
    let scene: Scene = serde_json::from_str(include_str!("baked/scene.json")).unwrap();
    assert_eq!(scene.textures + 1, TEXTURES.len());
    assert!(
        scene
            .draws
            .iter()
            .any(|m| m.zone == "water" && m.mode == 30 && m.alpha && !m.shadow)
    );
    for m in scene.draws {
        assert!(
            (m.mode < 9 || (10..=21).contains(&m.mode) || m.mode == 30)
                && (-1..scene.textures as i32).contains(&m.texture)
        );
        assert!((m.start + m.count) as u64 * POINT <= GEOMETRY.len() as u64);
    }
}
