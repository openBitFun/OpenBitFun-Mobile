use crate::agents::{Activity, AgentNpc, Character, Encounter};
use crate::room::{Room, Scene};
use crate::{groom, motion::Motion};
use glam::{Vec3, vec3};
use nsh_gpu::{
    GpuFrame,
    wgpu::{self as gpu, util::DeviceExt},
};

const DEPTH: gpu::TextureFormat = gpu::TextureFormat::Depth32Float;
const POINT: u64 = 48;
const NPC_POINT: usize = 12;
pub(super) const GEOMETRY: &[u8] = include_bytes!("baked/scene.bin");
const TEXTURES: &[&[u8]] = include!("baked/textures.rs");
const NPC_ATLAS: &[u8] = include_bytes!("baked/npc/atlas.png");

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
    npc_geometry: gpu::Buffer,
    npc_modes: gpu::Buffer,
    npc_billboard_modes: gpu::Buffer,
    npc_capacity: usize,
    npc_vertex_count: u32,
    npc_billboard_vertex_count: u32,
    npc_atlas_material: usize,
    npc_centers: Vec<Vec3>,
    npc_ids: Vec<String>,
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

fn npc_point(out: &mut Vec<f32>, position: Vec3, normal: Vec3, color: [f32; 4]) {
    out.extend_from_slice(&[
        position.x, position.y, position.z, 0., normal.x, normal.y, normal.z, 0., color[0],
        color[1], color[2], color[3],
    ]);
}

fn npc_uv_point(out: &mut Vec<f32>, position: Vec3, normal: Vec3, uv: [f32; 2], color: [f32; 4]) {
    out.extend_from_slice(&[
        position.x, position.y, position.z, uv[0], normal.x, normal.y, normal.z, uv[1], color[0],
        color[1], color[2], color[3],
    ]);
}

fn append_billboard_model(
    out: &mut Vec<f32>,
    character: Character,
    center: Vec3,
    yaw: f32,
    time: f32,
    moving: bool,
) {
    // The atlas is a 2x2 sheet. Store the selected tile's full atlas UVs in
    // the quad so one material bind group can draw every provider.
    let tile = match character {
        Character::Gpt => [0., 0.],
        Character::Claude => [0.5, 0.],
        Character::Gemini => [0., 0.5],
        Character::Deepseek => [0.5, 0.5],
        Character::Generic | Character::Unknown => return,
    };
    let phase = npc_hash(match character {
        Character::Gpt => "gpt",
        Character::Claude => "claude",
        Character::Gemini => "gemini",
        Character::Deepseek => "deepseek",
        Character::Generic | Character::Unknown => return,
    }) * std::f32::consts::TAU;
    let bob = if moving {
        (time * 7.0 + phase).sin() * 0.012
    } else {
        (time * 2.2 + phase).sin() * 0.004
    };
    let height = 0.86;
    let width = 0.69;
    let bottom = center.y - 0.20 + bob;
    let top = bottom + height;
    let half = width * 0.5;
    let right = vec3(yaw.cos(), 0., -yaw.sin());
    let facing = vec3(yaw.sin(), 0., yaw.cos());
    let left_bottom = center + right * -half + vec3(0., bottom - center.y, 0.);
    let right_bottom = center + right * half + vec3(0., bottom - center.y, 0.);
    let left_top = center + right * -half + vec3(0., top - center.y, 0.);
    let right_top = center + right * half + vec3(0., top - center.y, 0.);
    let white = [1., 1., 1., 1.];
    npc_uv_point(out, left_bottom, facing, [tile[0], tile[1] + 0.5], white);
    npc_uv_point(
        out,
        right_bottom,
        facing,
        [tile[0] + 0.5, tile[1] + 0.5],
        white,
    );
    npc_uv_point(out, right_top, facing, [tile[0] + 0.5, tile[1]], white);
    npc_uv_point(out, left_bottom, facing, [tile[0], tile[1] + 0.5], white);
    npc_uv_point(out, right_top, facing, [tile[0] + 0.5, tile[1]], white);
    npc_uv_point(out, left_top, facing, [tile[0], tile[1]], white);
}

fn npc_triangle(out: &mut Vec<f32>, a: Vec3, b: Vec3, c: Vec3, color: [f32; 4]) {
    let normal = (b - a).cross(c - a).normalize_or_zero();
    npc_point(out, a, normal, color);
    npc_point(out, b, normal, color);
    npc_point(out, c, normal, color);
}

fn npc_uv_sphere(
    out: &mut Vec<f32>,
    center: Vec3,
    radii: Vec3,
    color: [f32; 4],
    rings: usize,
    segments: usize,
) {
    for row in 0..rings {
        let a0 = -std::f32::consts::FRAC_PI_2 + std::f32::consts::PI * row as f32 / rings as f32;
        let a1 =
            -std::f32::consts::FRAC_PI_2 + std::f32::consts::PI * (row + 1) as f32 / rings as f32;
        for col in 0..segments {
            let b0 = std::f32::consts::TAU * col as f32 / segments as f32;
            let b1 = std::f32::consts::TAU * (col + 1) as f32 / segments as f32;
            let vertex = |a: f32, b: f32| {
                let normal = vec3(a.cos() * b.cos(), a.sin(), a.cos() * b.sin());
                (center + normal * radii, normal)
            };
            let (a, an) = vertex(a0, b0);
            let (b, bn) = vertex(a1, b1);
            let (c, cn) = vertex(a1, b0);
            let (d, dn) = vertex(a0, b1);
            npc_point(out, a, an, color);
            npc_point(out, b, bn, color);
            npc_point(out, c, cn, color);
            npc_point(out, a, an, color);
            npc_point(out, d, dn, color);
            npc_point(out, b, bn, color);
        }
    }
}

fn npc_ring(out: &mut Vec<f32>, center: Vec3, radius: f32, color: [f32; 4]) {
    let segments = 18usize;
    let inner = radius * 0.72;
    for index in 0..segments {
        let a0 = std::f32::consts::TAU * index as f32 / segments as f32;
        let a1 = std::f32::consts::TAU * (index + 1) as f32 / segments as f32;
        let p = |angle: f32, r: f32| center + vec3(angle.cos() * r, 0., angle.sin() * r);
        npc_triangle(out, p(a0, radius), p(a1, radius), p(a1, inner), color);
        npc_triangle(out, p(a0, radius), p(a1, inner), p(a0, inner), color);
    }
}

fn npc_rect(out: &mut Vec<f32>, center: Vec3, width: f32, height: f32, color: [f32; 4]) {
    let a = center + vec3(-width * 0.5, 0., 0.);
    let b = center + vec3(width * 0.5, 0., 0.);
    let c = b + vec3(0., height, 0.);
    let d = a + vec3(0., height, 0.);
    let normal = vec3(0., 0., 1.);
    npc_point(out, a, normal, color);
    npc_point(out, b, normal, color);
    npc_point(out, c, normal, color);
    npc_point(out, a, normal, color);
    npc_point(out, c, normal, color);
    npc_point(out, d, normal, color);
}

fn npc_line(out: &mut Vec<f32>, from: Vec3, to: Vec3, width: f32, color: [f32; 4]) {
    let delta = to - from;
    let side = vec3(-delta.z, 0., delta.x).normalize_or(vec3(1., 0., 0.)) * width;
    let a = from + side;
    let b = from - side;
    let c = to - side;
    let d = to + side;
    npc_triangle(out, a, b, c, color);
    npc_triangle(out, a, c, d, color);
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

fn npc_colors(agent: &AgentNpc) -> ([f32; 4], [f32; 4]) {
    // These palettes are deliberately compact and high-contrast. The native
    // renderer uses the same low-overhead procedural path as Bifang, while the
    // silhouette accents below identify each provider at phone scale.
    let body = match npc_character(agent) {
        Character::Deepseek => [0.10, 0.48, 0.68, 1.],
        Character::Gpt => [0.77, 0.23, 0.25, 1.],
        Character::Claude => [0.43, 0.34, 0.62, 1.],
        Character::Gemini => [0.20, 0.36, 0.78, 1.],
        Character::Generic | Character::Unknown => [0.18, 0.55, 0.52, 1.],
    };
    let status = match agent.activity {
        Activity::Working => [0.16, 0.56, 1., 0.9],
        Activity::AwaitingApproval => [1., 0.58, 0.12, 0.96],
        Activity::Delegating => [0.70, 0.38, 1., 0.92],
        Activity::Talking => [0.16, 0.82, 0.78, 0.9],
        Activity::Celebrating => [0.16, 0.82, 0.48, 0.94],
        Activity::Failed => [0.96, 0.24, 0.25, 0.94],
        Activity::Offline | Activity::Unknown => [0.42, 0.46, 0.50, 0.58],
        Activity::Sleeping => [0.48, 0.48, 0.62, 0.54],
        _ => [0.38, 0.78, 0.70, 0.72],
    };
    (body, status)
}

fn append_baked_model(
    out: &mut Vec<f32>,
    model: &crate::npc_models::Model,
    origin: Vec3,
    phase: f32,
    time: f32,
    moving: bool,
    yaw: f32,
) {
    out.reserve(model.vertices * 12);
    // The source GLBs are Z-up. Normalize their authored height for the
    // portrait cabin and rotate their front from -Y into native +Z.
    let scale = 0.62 / model.source_height;
    let breath = 1. + (time * 2.1 + phase).sin() * 0.018;
    let bob = if moving {
        (time * 3.0 + phase).sin() * 0.014
    } else {
        0.
    };
    let (sin_yaw, cos_yaw) = yaw.sin_cos();
    for chunk in model.bytes.chunks_exact(48) {
        let f = |offset: usize| f32::from_le_bytes(chunk[offset..offset + 4].try_into().unwrap());
        let local = vec3(f(0), f(4), f(8));
        let normal = vec3(f(16), f(20), f(24));
        let source_z = local.y;
        let p = vec3(
            local.x * cos_yaw + source_z * sin_yaw,
            local.z + bob,
            -local.x * sin_yaw + source_z * cos_yaw,
        ) * (scale * breath)
            + origin;
        let source_nz = normal.y;
        let n = vec3(
            normal.x * cos_yaw + source_nz * sin_yaw,
            normal.z,
            -normal.x * sin_yaw + source_nz * cos_yaw,
        )
        .normalize_or_zero();
        out.extend_from_slice(&[
            p.x,
            p.y,
            p.z,
            0.,
            n.x,
            n.y,
            n.z,
            0.,
            f(32),
            f(36),
            f(40),
            1.,
        ]);
    }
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
        // Embedded byte arrays have alignment 1. Decode explicitly before
        // adding dynamically generated Rust meshes to their vertex stream.
        let mut vertices: Vec<f32> = GEOMETRY
            .chunks_exact(4)
            .map(|bytes| f32::from_le_bytes(bytes.try_into().unwrap()))
            .collect();
        scene.refine_character_landmarks(&mut vertices);
        scene.add_procedural_body(&mut vertices);
        let geometry = vertex_buffer(
            "cabin and Rust sculpted coat",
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
            .chain(std::iter::once(Some(NPC_ATLAS)))
            .map(|png| {
                let rgba = match png {
                    Some(bytes) => {
                        image::load_from_memory_with_format(bytes, image::ImageFormat::Png)
                            .expect("baked PNG")
                            .into_rgba8()
                    }
                    None => image::RgbaImage::from_pixel(1, 1, image::Rgba([255; 4])),
                };
                // Prefilter the textiles and wood grain once, so small patterns
                // do not sparkle in the wide shot. Each mip follows the last.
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
        // NPCs are a small dynamic stream. Their meshes are generated on the
        // CPU from the projected Agent snapshot and uploaded once per frame
        // while an agent is moving. Keeping this separate from the baked room
        // buffer avoids invalidating the room's shadow/material streams.
        let npc_capacity = 32768usize;
        let npc_geometry = device.create_buffer(&gpu::BufferDescriptor {
            label: Some("agent npc geometry"),
            size: (npc_capacity * NPC_POINT * std::mem::size_of::<f32>()) as u64,
            usage: gpu::BufferUsages::VERTEX | gpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let npc_modes = device.create_buffer_init(&gpu::util::BufferInitDescriptor {
            label: Some("agent npc material"),
            contents: bytemuck::cast_slice(&[22f32, 1., 1., 1.]),
            usage: gpu::BufferUsages::VERTEX,
        });
        let npc_atlas_material = materials.len() - 1;
        let npc_billboard_modes = device.create_buffer_init(&gpu::util::BufferInitDescriptor {
            label: Some("agent npc billboard material"),
            contents: bytemuck::cast_slice(&[23f32, 0., 0., 1.]),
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
            npc_geometry,
            npc_modes,
            npc_billboard_modes,
            npc_capacity,
            npc_vertex_count: 0,
            npc_billboard_vertex_count: 0,
            npc_atlas_material,
            npc_centers: Vec::new(),
            npc_ids: Vec::new(),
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
            // Cull only beyond the edge of the view, including on a direct
            // studio-to-garden trip and when the user is orbiting.
            use crate::travel::Place;
            let zone = match item.zone.as_str() {
                "studio" => Place::Studio,
                "garden" => Place::Garden,
                "cabin" => Place::Cabin,
                _ => motion.travel.place,
            };
            // Adjacent rooms are useful while crossing the shared shoreline,
            // but their cutaway floor and wall shells project as bright wedges
            // once the destination is settled. Keep the common water/passage
            // meshes in every room and draw the neighbouring room only during
            // the hand-off animation.
            if motion.travel.from.is_none() && item.zone != "water" && zone != motion.travel.place {
                continue;
            }
            // The exporter also contains an opaque water bed under the
            // translucent shoreline. Its mode-30 fade is meant for blending,
            // so writing it through the opaque pass creates a white triangular
            // leak at the edge of portrait cameras. The translucent surface
            // remains and supplies the animated water and bridge context.
            if item.zone == "water" && item.mode == 30 && !item.alpha {
                continue;
            }
            if self.size.0 < self.size.1
                && zone != motion.travel.place
                // Keep the nearest neighbouring room in the portrait frame.
                // The old cutoff hid every adjacent island and made each room
                // read as a separate card. The shared passage now provides a
                // visible shoreline and bridge, so only the far room is culled.
                && (motion.travel.camera().x - zone.origin().x).abs() > 8.4
                && motion.orbit[0].abs() < 0.1
            {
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
    ) {
        let place = motion.travel.place;
        let mut visible: Vec<(&AgentNpc, Vec3)> = Vec::new();
        let origin = place.origin();
        // The cabin's central tea table occupies the normalized middle anchor
        // used by the product projection. Put worker NPCs on the near floor
        // band so their silhouettes remain readable instead of appearing to
        // stand on the tabletop. The studio and garden have open work floors.
        let room_depth_bias = if place == crate::travel::Place::Cabin {
            -0.52
        } else {
            0.0
        };
        for agent in agents
            .iter()
            .filter(|agent| agent.room == place && agent.id != "bifang" && agent.avatar != "bifang")
        {
            // The product projection gives a normalized room anchor. Keep
            // characters on the open floor, away from the baked furniture,
            // and add a deterministic idle drift so they feel alive even
            // while their backing task is quiet.
            let phase = npc_hash(&agent.id) * std::f32::consts::TAU;
            let base = origin
                + vec3(
                    (agent.position.x.clamp(0., 1.) - 0.5) * 2.25,
                    // Baked room floors sit at roughly y=0.31. The body
                    // radius is 0.20, so this keeps the feet on the floor
                    // instead of letting the lower half disappear behind it.
                    0.50,
                    (agent.position.y.clamp(0., 1.) - 0.60) * 1.75 + 0.18 + room_depth_bias,
                );
            let moving = matches!(
                agent.activity,
                Activity::Walking | Activity::Working | Activity::Delegating | Activity::Talking
            );
            let amplitude = if matches!(agent.activity, Activity::Walking) {
                0.40
            } else if moving {
                0.12
            } else {
                0.035
            };
            let speed = if matches!(agent.activity, Activity::Walking) {
                0.9
            } else {
                0.58
            };
            let t = motion.time * speed + phase;
            let center = base
                + vec3(
                    t.sin() * amplitude,
                    (t * 1.8).sin() * 0.012,
                    t.cos() * amplitude * 0.28,
                );
            visible.push((agent, center));
        }

        let mut billboards = Vec::<f32>::with_capacity(visible.len() * 6 * NPC_POINT);
        let mut vertices = Vec::<f32>::with_capacity(visible.len() * 1800 + encounters.len() * 36);
        self.npc_centers.clear();
        self.npc_ids.clear();
        let mut centers = std::collections::HashMap::<&str, Vec3>::new();
        // Delivery encounters target the primary Bifang companion. Keep its
        // live travel position in the same lookup as projected agents so the
        // native handoff line reaches the character across all three rooms.
        if motion.travel.place == place {
            centers.insert("bifang", motion.travel.pet());
        }
        for (agent, center) in &visible {
            let phase = npc_hash(&agent.id) * std::f32::consts::TAU;
            self.npc_centers.push(*center);
            self.npc_ids.push(agent.id.clone());
            centers.insert(agent.id.as_str(), *center);
            let (body, status) = npc_colors(agent);
            let head = [
                (body[0] * 1.16).min(1.),
                (body[1] * 1.16).min(1.),
                (body[2] * 1.12).min(1.),
                body[3],
            ];
            let bob = if agent.activity == Activity::Sleeping {
                -0.012
            } else {
                0.0
            };
            let body_center = *center + vec3(0., bob, 0.);
            let character = npc_character(agent);
            let moving = matches!(
                agent.activity,
                Activity::Walking | Activity::Working | Activity::Delegating | Activity::Talking
            );
            if crate::npc_models::USE_BAKED_BILLBOARDS {
                if crate::npc_models::for_character(character).is_some() {
                    append_billboard_model(
                        &mut billboards,
                        character,
                        *center,
                        std::f32::consts::FRAC_PI_4 + motion.orbit[0] + std::f32::consts::PI,
                        motion.time,
                        moving,
                    );
                    npc_rect(
                        &mut vertices,
                        body_center + vec3(0., 0.40, 0.17),
                        0.29,
                        0.018,
                        [0.03, 0.07, 0.09, 0.75],
                    );
                    let progress = agent
                        .progress
                        .unwrap_or_else(|| {
                            if matches!(agent.activity, Activity::Working | Activity::Delegating) {
                                (motion.time * 0.32 + phase).sin() * 0.32 + 0.52
                            } else {
                                0.
                            }
                        })
                        .clamp(0., 1.);
                    if progress > 0.01 {
                        npc_rect(
                            &mut vertices,
                            body_center + vec3(-0.145 + 0.145 * progress, 0.40, 0.172),
                            0.29 * progress,
                            0.018,
                            status,
                        );
                    }
                    continue;
                }
            }
            if crate::npc_models::USE_BAKED_MODELS {
                if let Some(model) = crate::npc_models::for_character(character) {
                    // The native mesh remains available as a fallback when
                    // the billboard LOD is disabled for a device profile.
                    append_baked_model(
                        &mut vertices,
                        model,
                        *center + vec3(0., -0.20 + bob, 0.),
                        phase,
                        motion.time,
                        moving,
                        std::f32::consts::FRAC_PI_4 + motion.orbit[0] + std::f32::consts::PI,
                    );
                    continue;
                }
            }
            npc_uv_sphere(
                &mut vertices,
                body_center + vec3(0., -0.025, 0.),
                vec3(0.13, 0.16, 0.105),
                body,
                8,
                14,
            );
            npc_uv_sphere(
                &mut vertices,
                body_center + vec3(0., 0.125, 0.),
                vec3(0.065, 0.055, 0.06),
                body,
                6,
                10,
            );
            npc_uv_sphere(
                &mut vertices,
                body_center + vec3(0., 0.275, 0.006),
                vec3(0.14, 0.14, 0.13),
                head,
                7,
                14,
            );
            let hair = match character {
                Character::Deepseek => [0.04, 0.22, 0.34, 1.],
                Character::Gpt => [0.36, 0.07, 0.10, 1.],
                Character::Claude => [0.12, 0.08, 0.22, 1.],
                Character::Gemini => [0.08, 0.18, 0.50, 1.],
                Character::Generic | Character::Unknown => [0.12, 0.22, 0.24, 1.],
            };
            npc_uv_sphere(
                &mut vertices,
                body_center + vec3(0., 0.365, 0.025),
                vec3(0.135, 0.055, 0.115),
                hair,
                6,
                12,
            );
            npc_triangle(
                &mut vertices,
                body_center + vec3(-0.12, 0.35, 0.145),
                body_center + vec3(-0.015, 0.36, 0.145),
                body_center + vec3(-0.075, 0.275, 0.145),
                hair,
            );
            npc_triangle(
                &mut vertices,
                body_center + vec3(0.12, 0.35, 0.145),
                body_center + vec3(0.015, 0.36, 0.145),
                body_center + vec3(0.075, 0.275, 0.145),
                hair,
            );
            // Provider accents stay procedural so the native path can render
            // them with the same wgpu buffers and animation clock as Bifang.
            // They are intentionally broad shapes that remain readable on a
            // phone without a texture atlas or a second material pipeline.
            match character {
                Character::Deepseek => {
                    // Whale tail and side fins for the DeepSeek chibi.
                    npc_triangle(
                        &mut vertices,
                        body_center + vec3(-0.03, -0.15, -0.12),
                        body_center + vec3(-0.15, -0.08, -0.13),
                        body_center + vec3(-0.13, -0.23, -0.13),
                        [0.12, 0.66, 0.82, 1.],
                    );
                    npc_triangle(
                        &mut vertices,
                        body_center + vec3(0.03, -0.15, -0.12),
                        body_center + vec3(0.15, -0.08, -0.13),
                        body_center + vec3(0.13, -0.23, -0.13),
                        [0.12, 0.66, 0.82, 1.],
                    );
                    npc_uv_sphere(
                        &mut vertices,
                        body_center + vec3(-0.17, 0.04, -0.01),
                        vec3(0.04, 0.10, 0.05),
                        [0.14, 0.60, 0.76, 1.],
                        5,
                        8,
                    );
                    npc_uv_sphere(
                        &mut vertices,
                        body_center + vec3(0.17, 0.04, -0.01),
                        vec3(0.04, 0.10, 0.05),
                        [0.14, 0.60, 0.76, 1.],
                        5,
                        8,
                    );
                }
                Character::Gpt => {
                    // Dragon horns and compact wings make GPT distinct while
                    // preserving the rounded toy proportions.
                    let horn = [0.96, 0.68, 0.25, 1.];
                    npc_triangle(
                        &mut vertices,
                        body_center + vec3(-0.10, 0.31, 0.155),
                        body_center + vec3(-0.02, 0.32, 0.155),
                        body_center + vec3(-0.08, 0.49, 0.155),
                        horn,
                    );
                    npc_triangle(
                        &mut vertices,
                        body_center + vec3(0.10, 0.31, 0.155),
                        body_center + vec3(0.02, 0.32, 0.155),
                        body_center + vec3(0.08, 0.49, 0.155),
                        horn,
                    );
                    let wing = [0.94, 0.34, 0.30, 0.88];
                    npc_triangle(
                        &mut vertices,
                        body_center + vec3(-0.12, 0.10, -0.10),
                        body_center + vec3(-0.35, 0.18, -0.10),
                        body_center + vec3(-0.28, -0.12, -0.10),
                        wing,
                    );
                    npc_triangle(
                        &mut vertices,
                        body_center + vec3(0.12, 0.10, -0.10),
                        body_center + vec3(0.35, 0.18, -0.10),
                        body_center + vec3(0.28, -0.12, -0.10),
                        wing,
                    );
                }
                Character::Claude => {
                    // A dark cape and collar give Claude the requested
                    // "大小姐" silhouette without adding a cloth simulation.
                    let cape = [0.22, 0.17, 0.36, 0.92];
                    npc_triangle(
                        &mut vertices,
                        body_center + vec3(-0.14, 0.22, -0.11),
                        body_center + vec3(-0.31, 0.05, -0.11),
                        body_center + vec3(-0.23, -0.20, -0.11),
                        cape,
                    );
                    npc_triangle(
                        &mut vertices,
                        body_center + vec3(0.14, 0.22, -0.11),
                        body_center + vec3(0.31, 0.05, -0.11),
                        body_center + vec3(0.23, -0.20, -0.11),
                        cape,
                    );
                    npc_uv_sphere(
                        &mut vertices,
                        body_center + vec3(0., 0.14, 0.155),
                        vec3(0.09, 0.022, 0.018),
                        [0.93, 0.78, 0.98, 1.],
                        4,
                        8,
                    );
                }
                Character::Gemini => {
                    // Gemini uses star-like ear ornaments and a small crown
                    // point to keep its identity clear in the same camera.
                    let star = [0.45, 0.74, 1., 1.];
                    for side in [-1., 1.] {
                        npc_triangle(
                            &mut vertices,
                            body_center + vec3(side * 0.125, 0.28, 0.155),
                            body_center + vec3(side * 0.22, 0.32, 0.155),
                            body_center + vec3(side * 0.15, 0.39, 0.155),
                            star,
                        );
                        npc_triangle(
                            &mut vertices,
                            body_center + vec3(side * 0.15, 0.31, 0.155),
                            body_center + vec3(side * 0.13, 0.42, 0.155),
                            body_center + vec3(side * 0.06, 0.34, 0.155),
                            star,
                        );
                    }
                    npc_triangle(
                        &mut vertices,
                        body_center + vec3(-0.045, 0.31, 0.155),
                        body_center + vec3(0.045, 0.31, 0.155),
                        body_center + vec3(0., 0.47, 0.155),
                        [0.86, 0.90, 1., 0.92],
                    );
                }
                Character::Generic | Character::Unknown => {}
            }
            // Rounded faces keep the family language shared with Bifang, while
            // activity still drives status color and motion.
            // White eyes keep the native NPCs in the same visual family as
            // Bifang. A tiny pupil and cheek tint make the direction of the
            // gaze legible at phone scale. Sleeping characters narrow their
            // eyes instead of losing the face entirely.
            let eye_scale = if agent.activity == Activity::Sleeping {
                0.25
            } else {
                1.0
            };
            let eye = [0.96, 0.98, 0.94, 1.];
            let pupil = [0.11, 0.16, 0.19, 0.95];
            let look = if matches!(
                agent.activity,
                Activity::Talking | Activity::AwaitingApproval
            ) {
                (motion.time * 0.85 + phase).sin() * 0.008
            } else {
                0.0
            };
            for side in [-1., 1.] {
                npc_uv_sphere(
                    &mut vertices,
                    body_center + vec3(side * 0.058, 0.295, 0.122),
                    vec3(0.032, 0.038 * eye_scale, 0.018),
                    eye,
                    5,
                    8,
                );
                if eye_scale > 0.3 {
                    npc_uv_sphere(
                        &mut vertices,
                        body_center + vec3(side * 0.058 + look, 0.295, 0.138),
                        vec3(0.012, 0.016, 0.006),
                        pupil,
                        4,
                        7,
                    );
                }
            }
            let cheek = [1.0, 0.47, 0.52, 0.68];
            for side in [-1., 1.] {
                npc_uv_sphere(
                    &mut vertices,
                    body_center + vec3(side * 0.082, 0.252, 0.128),
                    vec3(0.021, 0.013, 0.006),
                    cheek,
                    4,
                    7,
                );
            }
            npc_uv_sphere(
                &mut vertices,
                body_center + vec3(0., 0.25, 0.135),
                vec3(0.010, 0.008, 0.005),
                pupil,
                4,
                7,
            );
            npc_rect(
                &mut vertices,
                body_center + vec3(0., 0.235, 0.138),
                0.028,
                0.006,
                pupil,
            );
            // A small belly patch, mitten-like arms and feet give agents a
            // grounded toy-like weight. Their colors are derived from the
            // body, so different agents remain distinct without textures.
            let patch = [
                (body[0] * 0.68 + 0.30).min(1.),
                (body[1] * 0.68 + 0.30).min(1.),
                (body[2] * 0.68 + 0.30).min(1.),
                0.9,
            ];
            npc_uv_sphere(
                &mut vertices,
                body_center + vec3(0., -0.035, 0.102),
                vec3(0.075, 0.10, 0.018),
                patch,
                5,
                10,
            );
            for side in [-1., 1.] {
                let swing = if matches!(
                    agent.activity,
                    Activity::Walking
                        | Activity::Working
                        | Activity::Delegating
                        | Activity::Talking
                ) {
                    (motion.time * 2.4 + phase).sin() * 0.018
                } else {
                    0.0
                };
                npc_uv_sphere(
                    &mut vertices,
                    body_center + vec3(side * 0.145, -0.015 + swing, 0.008),
                    vec3(0.035, 0.095, 0.040),
                    body,
                    5,
                    8,
                );
                npc_uv_sphere(
                    &mut vertices,
                    body_center + vec3(side * 0.058, -0.225, 0.035),
                    vec3(0.043, 0.09, 0.043),
                    body,
                    5,
                    8,
                );
                npc_uv_sphere(
                    &mut vertices,
                    body_center + vec3(side * 0.058, -0.315, 0.052),
                    vec3(0.065, 0.035, 0.075),
                    head,
                    5,
                    8,
                );
            }
            npc_uv_sphere(
                &mut vertices,
                body_center + vec3(0.154, 0.015, -0.115),
                vec3(0.075, 0.080, 0.070),
                body,
                5,
                8,
            );
            // A small antenna bead gives the plush avatar a readable crown
            // silhouette without adding another shader or texture.
            npc_uv_sphere(
                &mut vertices,
                body_center + vec3(0., 0.39 + 0.012 * (motion.time * 3. + phase).sin(), 0.),
                vec3(0.035, 0.035, 0.035),
                status,
                5,
                8,
            );
            npc_ring(
                &mut vertices,
                body_center + vec3(0., -0.19, 0.),
                0.235,
                status,
            );
            // A dark backing and a colored progress fill make running and
            // awaiting states legible at phone scale. Idle NPCs retain a tiny
            // status dash so offline/available agents are still discoverable.
            let progress = agent
                .progress
                .unwrap_or_else(|| {
                    if matches!(agent.activity, Activity::Working | Activity::Delegating) {
                        (motion.time * 0.32 + phase).sin() * 0.32 + 0.52
                    } else {
                        0.0
                    }
                })
                .clamp(0., 1.);
            let bar_z = body_center.z + 0.125;
            npc_rect(
                &mut vertices,
                body_center + vec3(0., 0.48, bar_z - body_center.z),
                0.29,
                0.018,
                [0.03, 0.07, 0.09, 0.75],
            );
            if progress > 0.01 {
                npc_rect(
                    &mut vertices,
                    body_center
                        + vec3(
                            -0.145 + 0.145 * progress,
                            0.48,
                            bar_z - body_center.z + 0.002,
                        ),
                    0.29 * progress,
                    0.018,
                    status,
                );
            }
            if matches!(agent.activity, Activity::Talking | Activity::Delegating) {
                let dot_color = [0.93, 0.97, 0.96, 0.88];
                for (index, dx) in [-0.055, 0., 0.055].iter().enumerate() {
                    let lift = 0.54
                        + index as f32 * 0.018
                        + (motion.time * 4. + phase).sin().abs() * 0.012;
                    npc_uv_sphere(
                        &mut vertices,
                        body_center + vec3(*dx, lift, 0.125),
                        vec3(0.018, 0.018, 0.01),
                        dot_color,
                        4,
                        7,
                    );
                }
            }
        }
        // Encounter links are intentionally geometry-only. This keeps the
        // handoff visible in native mode while text and full conversation
        // remain in the host sheet after tapping a character.
        for encounter in encounters
            .iter()
            .filter(|encounter| encounter.room == place)
        {
            let Some(from) = centers.get(encounter.from_agent_id.as_str()).copied() else {
                continue;
            };
            // A null endpoint is a reply to the user in a primary/topic
            // thread. Give it a stable near-field anchor so native shows the
            // same speaking-to-you gesture as the WebView scene.
            let to = encounter
                .to_agent_id
                .as_deref()
                .and_then(|to_id| centers.get(to_id).copied())
                .unwrap_or_else(|| place.origin() + vec3(0., 0.54, -1.35));
            let color = match encounter.kind.as_str() {
                "approval" => [1., 0.58, 0.12, 0.82],
                "delivery" => [0.16, 0.82, 0.48, 0.82],
                "delegation" => [0.70, 0.38, 1., 0.82],
                _ => [0.16, 0.82, 0.78, 0.72],
            };
            npc_line(
                &mut vertices,
                from + vec3(0., 0.22, 0.),
                to + vec3(0., 0.22, 0.),
                0.012,
                color,
            );
        }
        let billboard_count = billboards.len() / NPC_POINT;
        billboards.extend_from_slice(&vertices);
        let vertices = billboards;
        let count = vertices.len() / NPC_POINT;
        if count > self.npc_capacity {
            self.npc_geometry = frame.device().create_buffer(&gpu::BufferDescriptor {
                label: Some("agent npc geometry resized"),
                size: (count.next_power_of_two() * NPC_POINT * std::mem::size_of::<f32>()) as u64,
                usage: gpu::BufferUsages::VERTEX | gpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
            self.npc_capacity = count.next_power_of_two();
        }
        if !vertices.is_empty() {
            frame
                .queue()
                .write_buffer(&self.npc_geometry, 0, bytemuck::cast_slice(&vertices));
        }
        self.npc_vertex_count = count as u32;
        self.npc_billboard_vertex_count = billboard_count as u32;
    }

    fn pick_npc(&self, camera: glam::Mat4, point: [f32; 2]) -> Option<&str> {
        let mut nearest = None;
        let mut distance = f32::MAX;
        for (index, center) in self.npc_centers.iter().enumerate() {
            let p = camera.project_point3(*center + vec3(0., 0.18, 0.));
            let dx = 0.5 + p.x * 0.5 - point[0];
            let dy = 0.5 - p.y * 0.5 - point[1];
            let d2 = dx * dx + dy * dy;
            if d2 < 0.085 * 0.085 && d2 < distance {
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
        self.update_npcs(frame, motion, agents, encounters);
        // Native cannot draw text inside WGSL. Emit a sparse, quantized marker
        // stream for the host overlay instead. Positions move in hundredths
        // of the viewport so active NPCs do not cause a 30 Hz layout update.
        let mut marker_rows = Vec::with_capacity(self.npc_centers.len());
        for (index, center) in self.npc_centers.iter().enumerate() {
            let Some(id) = self.npc_ids.get(index) else {
                continue;
            };
            let Some(agent) = agents.iter().find(|agent| &agent.id == id) else {
                continue;
            };
            let projected = camera.project_point3(*center + vec3(0., 0.50, 0.));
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
        // No marker traffic while idle, stroking or in the close camera.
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
        if self.npc_vertex_count > self.npc_billboard_vertex_count {
            pass.set_vertex_buffer(0, self.npc_geometry.slice(..));
            pass.set_vertex_buffer(1, self.npc_modes.slice(..));
            pass.set_bind_group(1, &self.materials[0], &[]);
            pass.draw(self.npc_billboard_vertex_count..self.npc_vertex_count, 0..1);
        }
        if self.npc_billboard_vertex_count > 0 {
            pass.set_pipeline(&self.thin);
            pass.set_vertex_buffer(0, self.npc_geometry.slice(..));
            pass.set_vertex_buffer(1, self.npc_billboard_modes.slice(..));
            pass.set_bind_group(1, &self.materials[self.npc_atlas_material], &[]);
            pass.draw(0..self.npc_billboard_vertex_count, 0..1);
            pass.set_pipeline(&self.solid);
        }
        if !motion.smooth {
            pass.set_pipeline(&self.strands);
            pass.set_bind_group(1, &self.materials[0], &[]);
            pass.set_vertex_buffer(0, self.groom.slice(..));
            let count = 9400 + (22600. * motion.zoom) as u32;
            pass.draw(0..7, 0..count.min(self.groom_count));
        }
        // Draw at far depth so opaque room fragments occlude the sky.
        pass.set_pipeline(&self.backdrop);
        pass.draw(0..3, 0..1);
        pass.set_pipeline(&self.thin);
        self.meshes(&mut pass, motion, Some(true), joint, paws);
    }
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
