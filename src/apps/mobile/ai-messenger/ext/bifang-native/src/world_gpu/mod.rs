//! Native Rust + wgpu 3D Island game engine for NSH `gpuView("bifang.island")`.

pub mod atmosphere;
pub mod camera;
pub mod glb;
mod motion;
mod occlusion;
mod pacing;
mod phone;
pub mod nav;
pub mod player;
pub mod plush;
pub mod props;
pub mod textures;

use std::time::Duration;

use bytemuck::{Pod, Zeroable};
use glam::{Mat3, Mat4, Vec3};
use nsh_core::JsonValue;
use nsh_gpu::{
    GpuContext, GpuFrame, GpuRenderer,
    wgpu::{self as gpu, util::DeviceExt},
};
use serde_json::json;

use atmosphere::{
    IslandTheme, MaterialGpu, MoodState, ScenePreset, TimeOfDay, build_material_palette,
    grass_tuft_color, hex_to_linear,
};
use camera::{CameraMode, CameraRig};
use glb::{
    CharacterLibrary, IslandVertex, MATERIAL_COUNT, ParsedIsland, PlayerAvatarLibrary,
    parse_character_library, parse_player_avatars, parse_world_cabin, parse_world_island,
};
use nav::{PickHit, RoomZone, SceneSpace, pick_world_with_player};
use player::{AccessoryStyle, FaceStyle, HairStyle, OutfitStyle, PlayerSim, parse_hex_color};
use plush::{
    ActorDrawItem, ActorVertex, BifangMood, BifangSim, CharacterSkin, CompanionSeries,
    FUR_MAX_INSTANCES, FurInstance, FurRibbonVertex, FxVertex, MeshBuilder, PetActionKind,
    bifang_color_hex, build_fur_instances, build_fur_ribbon, build_puffball_core,
};
use props::WorldProps;
use textures::{ScreenAtlas, build_stylized_texture_arrays, SCREEN_H, SCREEN_W};

const SHADER_SRC: &str = include_str!("shader.wgsl");
const SHADOW_SIZE: u32 = 2048;
const MSAA_SAMPLES: u32 = 4;
const MAX_ACTOR_SLOTS: usize = 8;

// A resident and their plush share an IM identity but stand next to one another.
// Keep drawing, speech anchors and picking on the same terrain sample.
fn resident_position(id: &str, plush: Vec3) -> Option<Vec3> {
    if !id.starts_with("community:") || id == "community:staff" || id.starts_with("community:job:") {
        return None;
    }
    let (x, z) = (plush.x + 0.56, plush.z + 0.22);
    Some(Vec3::new(x, nav::sample_walk_y(x, z), z))
}

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
struct FrameUniforms {
    vp: [[f32; 4]; 4],
    inv_vp: [[f32; 4]; 4],
    light_vp: [[f32; 4]; 4],
    cam_pos: [f32; 4],
    sun_dir: [f32; 4],
    sun_color: [f32; 4],
    hemi_sky: [f32; 4],
    hemi_ground: [f32; 4],
    fog_color: [f32; 4],
    sky_top: [f32; 4],
    sky_mid: [f32; 4],
    sky_bot: [f32; 4],
    water_color: [f32; 4],
    water_foam: [f32; 4],
    lamp_pos: [f32; 4],
    lamp_color: [f32; 4],
    rim_color: [f32; 4],
    local_lights: [f32; 4],
    cam_right: [f32; 4],
    cam_up: [f32; 4],
    scene: [f32; 4],
    subject: [f32; 4],
    companion: [f32; 4],
    visibility: occlusion::Visibility,
}

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
struct ActorUniforms {
    body: [[f32; 4]; 4],
    tint_top: [f32; 4],
    tint_bottom: [f32; 4],
    sway: [f32; 4],
    scale: [f32; 4],
}

fn build_ocean_disc(radius: f32, rings: usize, segs: usize) -> (Vec<[f32; 3]>, Vec<u32>) {
    let mut verts = Vec::with_capacity(1 + rings * segs);
    let mut idxs = Vec::with_capacity(segs * 3 + (rings - 1) * segs * 6);
    verts.push([0.0, -0.34, 0.0]);
    for r in 1..=rings {
        let rr = (r as f32 / rings as f32) * radius;
        for s in 0..segs {
            let a = (s as f32 / segs as f32) * std::f32::consts::TAU;
            verts.push([a.cos() * rr, -0.34, a.sin() * rr]);
        }
    }
    for s in 0..segs as u32 {
        let next = (s + 1) % segs as u32;
        idxs.extend_from_slice(&[0, 1 + next, 1 + s]);
    }
    for r in 1..rings as u32 {
        let base_a = 1 + (r - 1) * segs as u32;
        let base_b = 1 + r * segs as u32;
        for s in 0..segs as u32 {
            let next = (s + 1) % segs as u32;
            idxs.extend_from_slice(&[
                base_a + s,
                base_a + next,
                base_b + s,
                base_a + next,
                base_b + next,
                base_b + s,
            ]);
        }
    }
    (verts, idxs)
}

struct GpuResources {
    format: gpu::TextureFormat,
    size: (u32, u32),
    msaa_view: gpu::TextureView,
    depth_view: gpu::TextureView,
    shadow_view: gpu::TextureView,
    screen_tex: gpu::Texture,
    frame_buf: gpu::Buffer,
    mats_buf: gpu::Buffer,
    palette_key: Option<(ScenePreset, IslandTheme, TimeOfDay)>,
    materials: [MaterialGpu; MATERIAL_COUNT],
    uploaded_indices: Vec<u32>,
    shadow_bg: gpu::BindGroup,
    frame_bg: gpu::BindGroup,
    actor_bufs: Vec<gpu::Buffer>,
    actor_bgs: Vec<gpu::BindGroup>,

    island_vbuf: gpu::Buffer,
    island_ibuf: gpu::Buffer,
    island_idx_count: u32,
    island_shadow_ibuf: gpu::Buffer,
    island_shadow_idx_count: u32,
    glass_vbuf: Option<gpu::Buffer>,
    glass_ibuf: Option<gpu::Buffer>,
    glass_idx_count: u32,

    cabin_vbuf: Option<gpu::Buffer>,
    cabin_ibuf: Option<gpu::Buffer>,
    cabin_idx_count: u32,
    cabin_shadow_ibuf: Option<gpu::Buffer>,
    cabin_shadow_idx_count: u32,
    cabin_glass_vbuf: Option<gpu::Buffer>,
    cabin_glass_ibuf: Option<gpu::Buffer>,
    cabin_glass_idx_count: u32,

    ocean_vbuf: gpu::Buffer,
    ocean_ibuf: gpu::Buffer,
    ocean_idx_count: u32,

    core_vbuf: gpu::Buffer,
    core_ibuf: gpu::Buffer,
    core_idx_count: u32,
    fur_ribbon_vbuf: gpu::Buffer,
    fur_ribbon_ibuf: gpu::Buffer,
    fur_ribbon_idx_count: u32,
    fur_inst_buf: gpu::Buffer,

    dyn_actor_vbuf: gpu::Buffer,
    dyn_actor_ibuf: gpu::Buffer,
    screen_vbuf: gpu::Buffer,
    screen_ibuf: gpu::Buffer,
    screen_vcap: usize,
    screen_icap: usize,
    fx_vbuf: gpu::Buffer,
    fx_ibuf: gpu::Buffer,
    fx_vcap: usize,
    fx_icap: usize,
    fx_add_vbuf: gpu::Buffer,
    fx_add_ibuf: gpu::Buffer,
    fx_add_vcap: usize,
    fx_add_icap: usize,

    sky_pipe: gpu::RenderPipeline,
    shadow_island_pipe: gpu::RenderPipeline,
    shadow_actor_pipe: gpu::RenderPipeline,
    shadow_plush_pipe: gpu::RenderPipeline,
    island_pipe: gpu::RenderPipeline,
    screen_pipe: gpu::RenderPipeline,
    glass_pipe: gpu::RenderPipeline,
    ocean_pipe: gpu::RenderPipeline,
    actor_pipe: gpu::RenderPipeline,
    phone_pipe: gpu::RenderPipeline,
    ink_pipe: gpu::RenderPipeline,
    plush_core_pipe: gpu::RenderPipeline,
    plush_fur_pipe: gpu::RenderPipeline,
    fx_pipe: gpu::RenderPipeline,
    fx_add_pipe: gpu::RenderPipeline,
}

// A styled peer may add thousands of vertices. Keep the common single-player
// allocation, then grow whole buffers instead of truncating a mesh mid-triangle.
fn fit_actor_buffer(
    device: &gpu::Device, buffer: &mut gpu::Buffer, bytes: usize, label: &'static str,
) {
    if bytes as u64 > buffer.size() {
        *buffer = device.create_buffer(&gpu::BufferDescriptor {
            label: Some(label),
            size: bytes.next_power_of_two() as u64,
            usage: buffer.usage(),
            mapped_at_creation: false,
        });
    }
}

fn create_depth_texture(
    device: &gpu::Device,
    w: u32,
    h: u32,
    label: &str,
    sampled: bool,
    sample_count: u32,
) -> gpu::TextureView {
    let usage = if sampled {
        gpu::TextureUsages::RENDER_ATTACHMENT | gpu::TextureUsages::TEXTURE_BINDING
    } else {
        gpu::TextureUsages::RENDER_ATTACHMENT | gpu::TextureUsages::TRANSIENT_ATTACHMENT
    };
    let tex = device.create_texture(&gpu::TextureDescriptor {
        label: Some(label),
        size: gpu::Extent3d {
            width: w.max(1),
            height: h.max(1),
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count,
        dimension: gpu::TextureDimension::D2,
        format: gpu::TextureFormat::Depth32Float,
        usage,
        view_formats: &[],
    });
    tex.create_view(&gpu::TextureViewDescriptor::default())
}

fn create_msaa_color(
    device: &gpu::Device,
    w: u32,
    h: u32,
    format: gpu::TextureFormat,
    sample_count: u32,
) -> gpu::TextureView {
    let tex = device.create_texture(&gpu::TextureDescriptor {
        label: Some("island-msaa-color"),
        size: gpu::Extent3d {
            width: w.max(1),
            height: h.max(1),
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count,
        dimension: gpu::TextureDimension::D2,
        format,
        usage: gpu::TextureUsages::RENDER_ATTACHMENT | gpu::TextureUsages::TRANSIENT_ATTACHMENT,
        view_formats: &[],
    });
    tex.create_view(&gpu::TextureViewDescriptor::default())
}

fn build_resources(
    device: &gpu::Device,
    queue: &gpu::Queue,
    format: gpu::TextureFormat,
    size: (u32, u32),
    island: &ParsedIsland,
    cabin: Option<&ParsedIsland>,
    screen_atlas: &ScreenAtlas,
) -> GpuResources {
    let shader = device.create_shader_module(gpu::ShaderModuleDescriptor {
        label: Some("bifang-island-wgsl"),
        source: gpu::ShaderSource::Wgsl(SHADER_SRC.into()),
    });

    let shadow_bgl = device.create_bind_group_layout(&gpu::BindGroupLayoutDescriptor {
        label: Some("island-shadow-bgl"),
        entries: &[gpu::BindGroupLayoutEntry {
            binding: 0,
            visibility: gpu::ShaderStages::VERTEX,
            ty: gpu::BindingType::Buffer {
                ty: gpu::BufferBindingType::Uniform,
                has_dynamic_offset: false,
                min_binding_size: None,
            },
            count: None,
        }],
    });

    let frame_bgl = device.create_bind_group_layout(&gpu::BindGroupLayoutDescriptor {
        label: Some("island-frame-bgl"),
        entries: &[
            gpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: gpu::ShaderStages::VERTEX_FRAGMENT,
                ty: gpu::BindingType::Buffer {
                    ty: gpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            },
            gpu::BindGroupLayoutEntry {
                binding: 1,
                visibility: gpu::ShaderStages::FRAGMENT,
                ty: gpu::BindingType::Buffer {
                    ty: gpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            },
            gpu::BindGroupLayoutEntry {
                binding: 2,
                visibility: gpu::ShaderStages::FRAGMENT,
                ty: gpu::BindingType::Texture {
                    sample_type: gpu::TextureSampleType::Depth,
                    view_dimension: gpu::TextureViewDimension::D2,
                    multisampled: false,
                },
                count: None,
            },
            gpu::BindGroupLayoutEntry {
                binding: 3,
                visibility: gpu::ShaderStages::FRAGMENT,
                ty: gpu::BindingType::Sampler(gpu::SamplerBindingType::Comparison),
                count: None,
            },
            gpu::BindGroupLayoutEntry {
                binding: 4,
                visibility: gpu::ShaderStages::FRAGMENT,
                ty: gpu::BindingType::Texture {
                    sample_type: gpu::TextureSampleType::Float { filterable: true },
                    view_dimension: gpu::TextureViewDimension::D2Array,
                    multisampled: false,
                },
                count: None,
            },
            gpu::BindGroupLayoutEntry {
                binding: 5,
                visibility: gpu::ShaderStages::FRAGMENT,
                ty: gpu::BindingType::Texture {
                    sample_type: gpu::TextureSampleType::Float { filterable: true },
                    view_dimension: gpu::TextureViewDimension::D2Array,
                    multisampled: false,
                },
                count: None,
            },
            gpu::BindGroupLayoutEntry {
                binding: 6,
                visibility: gpu::ShaderStages::FRAGMENT,
                ty: gpu::BindingType::Sampler(gpu::SamplerBindingType::Filtering),
                count: None,
            },
            gpu::BindGroupLayoutEntry {
                binding: 7,
                visibility: gpu::ShaderStages::FRAGMENT,
                ty: gpu::BindingType::Texture {
                    sample_type: gpu::TextureSampleType::Float { filterable: true },
                    view_dimension: gpu::TextureViewDimension::D2,
                    multisampled: false,
                },
                count: None,
            },
        ],
    });

    let actor_bgl = device.create_bind_group_layout(&gpu::BindGroupLayoutDescriptor {
        label: Some("island-actor-bgl"),
        entries: &[gpu::BindGroupLayoutEntry {
            binding: 0,
            visibility: gpu::ShaderStages::VERTEX_FRAGMENT,
            ty: gpu::BindingType::Buffer {
                ty: gpu::BufferBindingType::Uniform,
                has_dynamic_offset: false,
                min_binding_size: None,
            },
            count: None,
        }],
    });

    let shadow_view = create_depth_texture(device, SHADOW_SIZE, SHADOW_SIZE, "island-shadow", true, 1);
    let depth_view = create_depth_texture(device, size.0, size.1, "island-depth", false, MSAA_SAMPLES);
    let msaa_view = create_msaa_color(device, size.0, size.1, format, MSAA_SAMPLES);
    let (albedo_arr_view, normal_arr_view, tex_sampler) = build_stylized_texture_arrays(device, queue);
    let screen_tex = device.create_texture(&gpu::TextureDescriptor {
        label: Some("island-screen-atlas"),
        size: gpu::Extent3d {
            width: SCREEN_W,
            height: SCREEN_H,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: gpu::TextureDimension::D2,
        format: gpu::TextureFormat::Rgba8UnormSrgb,
        usage: gpu::TextureUsages::TEXTURE_BINDING | gpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    screen_atlas.upload(queue, &screen_tex);
    let screen_view = screen_tex.create_view(&gpu::TextureViewDescriptor::default());

    let shadow_sampler = device.create_sampler(&gpu::SamplerDescriptor {
        label: Some("island-shadow-cmp"),
        mag_filter: gpu::FilterMode::Linear,
        min_filter: gpu::FilterMode::Linear,
        compare: Some(gpu::CompareFunction::LessEqual),
        ..Default::default()
    });

    let frame_buf = device.create_buffer(&gpu::BufferDescriptor {
        label: Some("island-frame-ubo"),
        size: std::mem::size_of::<FrameUniforms>() as u64,
        usage: gpu::BufferUsages::UNIFORM | gpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let mats_buf = device.create_buffer(&gpu::BufferDescriptor {
        label: Some("island-mats-ubo"),
        size: (std::mem::size_of::<MaterialGpu>() * MATERIAL_COUNT) as u64,
        usage: gpu::BufferUsages::UNIFORM | gpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let shadow_bg = device.create_bind_group(&gpu::BindGroupDescriptor {
        label: Some("island-shadow-bg"),
        layout: &shadow_bgl,
        entries: &[gpu::BindGroupEntry { binding: 0, resource: frame_buf.as_entire_binding() }],
    });
    let frame_bg = device.create_bind_group(&gpu::BindGroupDescriptor {
        label: Some("island-frame-bg"),
        layout: &frame_bgl,
        entries: &[
            gpu::BindGroupEntry { binding: 0, resource: frame_buf.as_entire_binding() },
            gpu::BindGroupEntry { binding: 1, resource: mats_buf.as_entire_binding() },
            gpu::BindGroupEntry { binding: 2, resource: gpu::BindingResource::TextureView(&shadow_view) },
            gpu::BindGroupEntry { binding: 3, resource: gpu::BindingResource::Sampler(&shadow_sampler) },
            gpu::BindGroupEntry { binding: 4, resource: gpu::BindingResource::TextureView(&albedo_arr_view) },
            gpu::BindGroupEntry { binding: 5, resource: gpu::BindingResource::TextureView(&normal_arr_view) },
            gpu::BindGroupEntry { binding: 6, resource: gpu::BindingResource::Sampler(&tex_sampler) },
            gpu::BindGroupEntry { binding: 7, resource: gpu::BindingResource::TextureView(&screen_view) },
        ],
    });

    let mut actor_bufs = Vec::with_capacity(MAX_ACTOR_SLOTS);
    let mut actor_bgs = Vec::with_capacity(MAX_ACTOR_SLOTS);
    for i in 0..MAX_ACTOR_SLOTS {
        let b = device.create_buffer(&gpu::BufferDescriptor {
            label: Some(&format!("actor-ubo-{i}")),
            size: std::mem::size_of::<ActorUniforms>() as u64,
            usage: gpu::BufferUsages::UNIFORM | gpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let bg = device.create_bind_group(&gpu::BindGroupDescriptor {
            label: Some(&format!("actor-bg-{i}")),
            layout: &actor_bgl,
            entries: &[gpu::BindGroupEntry { binding: 0, resource: b.as_entire_binding() }],
        });
        actor_bufs.push(b);
        actor_bgs.push(bg);
    }

    let layout_shadow = device.create_pipeline_layout(&gpu::PipelineLayoutDescriptor {
        label: Some("island-layout-shadow"),
        bind_group_layouts: &[Some(&shadow_bgl)],
        immediate_size: 0,
    });
    let layout_shadow_actor = device.create_pipeline_layout(&gpu::PipelineLayoutDescriptor {
        label: Some("island-layout-shadow-actor"),
        bind_group_layouts: &[Some(&shadow_bgl), Some(&actor_bgl)],
        immediate_size: 0,
    });
    let layout_1 = device.create_pipeline_layout(&gpu::PipelineLayoutDescriptor {
        label: Some("island-layout-1"),
        bind_group_layouts: &[Some(&frame_bgl)],
        immediate_size: 0,
    });
    let layout_2 = device.create_pipeline_layout(&gpu::PipelineLayoutDescriptor {
        label: Some("island-layout-2"),
        bind_group_layouts: &[Some(&frame_bgl), Some(&actor_bgl)],
        immediate_size: 0,
    });

    let target_opaque = [Some(gpu::ColorTargetState {
        format,
        blend: None,
        write_mask: gpu::ColorWrites::ALL,
    })];
    let target_alpha = [Some(gpu::ColorTargetState {
        format,
        blend: Some(gpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING),
        write_mask: gpu::ColorWrites::ALL,
    })];
    let target_add = [Some(gpu::ColorTargetState {
        format,
        blend: Some(gpu::BlendState {
            color: gpu::BlendComponent {
                src_factor: gpu::BlendFactor::SrcAlpha,
                dst_factor: gpu::BlendFactor::One,
                operation: gpu::BlendOperation::Add,
            },
            alpha: gpu::BlendComponent {
                src_factor: gpu::BlendFactor::One,
                dst_factor: gpu::BlendFactor::One,
                operation: gpu::BlendOperation::Add,
            },
        }),
        write_mask: gpu::ColorWrites::ALL,
    })];
    let msaa_state = gpu::MultisampleState {
        count: MSAA_SAMPLES,
        mask: !0,
        alpha_to_coverage_enabled: false,
    };

    let depth_rw = Some(gpu::DepthStencilState {
        format: gpu::TextureFormat::Depth32Float,
        depth_write_enabled: Some(true),
        depth_compare: Some(gpu::CompareFunction::LessEqual),
        stencil: gpu::StencilState::default(),
        bias: gpu::DepthBiasState::default(),
    });
    let depth_ro = Some(gpu::DepthStencilState {
        format: gpu::TextureFormat::Depth32Float,
        depth_write_enabled: Some(false),
        depth_compare: Some(gpu::CompareFunction::LessEqual),
        stencil: gpu::StencilState::default(),
        bias: gpu::DepthBiasState::default(),
    });

    let island_attrs = gpu::vertex_attr_array![
        0 => Float32x3,
        1 => Float32x3,
        2 => Float32x2,
        3 => Float32x3,
        4 => Uint32,
        5 => Uint32,
    ];
    let island_vlayout = [Some(gpu::VertexBufferLayout {
        array_stride: std::mem::size_of::<IslandVertex>() as u64,
        step_mode: gpu::VertexStepMode::Vertex,
        attributes: &island_attrs,
    })];
    let island_pos_only_attr = gpu::vertex_attr_array![0 => Float32x3];
    let island_shadow_vlayout = [Some(gpu::VertexBufferLayout {
        array_stride: std::mem::size_of::<IslandVertex>() as u64,
        step_mode: gpu::VertexStepMode::Vertex,
        attributes: &island_pos_only_attr,
    })];

    let actor_attrs = gpu::vertex_attr_array![
        0 => Float32x3,
        1 => Float32x3,
        2 => Float32x4,
        3 => Float32x4,
    ];
    let actor_vlayout = [Some(gpu::VertexBufferLayout {
        array_stride: std::mem::size_of::<ActorVertex>() as u64,
        step_mode: gpu::VertexStepMode::Vertex,
        attributes: &actor_attrs,
    })];
    let actor_shadow_vlayout = [Some(gpu::VertexBufferLayout {
        array_stride: std::mem::size_of::<ActorVertex>() as u64,
        step_mode: gpu::VertexStepMode::Vertex,
        attributes: &island_pos_only_attr,
    })];

    let ocean_attr = gpu::vertex_attr_array![0 => Float32x3];
    let ocean_vlayout = [Some(gpu::VertexBufferLayout {
        array_stride: 12,
        step_mode: gpu::VertexStepMode::Vertex,
        attributes: &ocean_attr,
    })];

    let fur_rib_attr = gpu::vertex_attr_array![0 => Float32x3];
    let fur_vlayouts = [
        Some(gpu::VertexBufferLayout {
            array_stride: std::mem::size_of::<FurRibbonVertex>() as u64,
            step_mode: gpu::VertexStepMode::Vertex,
            attributes: &fur_rib_attr,
        }),
        Some(gpu::VertexBufferLayout {
            array_stride: std::mem::size_of::<FurInstance>() as u64,
            step_mode: gpu::VertexStepMode::Instance,
            attributes: &[
                gpu::VertexAttribute { format: gpu::VertexFormat::Float32x3, offset: 0, shader_location: 1 },
                gpu::VertexAttribute { format: gpu::VertexFormat::Float32x3, offset: 16, shader_location: 2 },
                gpu::VertexAttribute { format: gpu::VertexFormat::Float32x4, offset: 32, shader_location: 3 },
            ],
        }),
    ];

    let fx_attrs = gpu::vertex_attr_array![
        0 => Float32x3,
        1 => Float32x2,
        2 => Float32x4,
        3 => Float32,
    ];
    let fx_vlayout = [Some(gpu::VertexBufferLayout {
        array_stride: std::mem::size_of::<FxVertex>() as u64,
        step_mode: gpu::VertexStepMode::Vertex,
        attributes: &fx_attrs,
    })];

    let cull_back = gpu::PrimitiveState {
        cull_mode: Some(gpu::Face::Back),
        front_face: gpu::FrontFace::Ccw,
        ..Default::default()
    };
    let cull_none = gpu::PrimitiveState {
        cull_mode: None,
        ..Default::default()
    };

    let sky_pipe = device.create_render_pipeline(&gpu::RenderPipelineDescriptor {
        label: Some("sky-pipe"),
        layout: Some(&layout_1),
        vertex: gpu::VertexState {
            module: &shader,
            entry_point: Some("vs_sky"),
            buffers: &[],
            compilation_options: gpu::PipelineCompilationOptions::default(),
        },
        primitive: cull_none,
        depth_stencil: depth_ro.clone(),
        multisample: msaa_state,
        fragment: Some(gpu::FragmentState {
            module: &shader,
            entry_point: Some("fs_sky"),
            targets: &target_opaque,
            compilation_options: gpu::PipelineCompilationOptions::default(),
        }),
        multiview_mask: None,
        cache: None,
    });

    let shadow_depth = Some(gpu::DepthStencilState {
        format: gpu::TextureFormat::Depth32Float,
        depth_write_enabled: Some(true),
        depth_compare: Some(gpu::CompareFunction::LessEqual),
        stencil: gpu::StencilState::default(),
        bias: gpu::DepthBiasState { constant: 2, slope_scale: 1.5, clamp: 0.0 },
    });

    let shadow_island_pipe = device.create_render_pipeline(&gpu::RenderPipelineDescriptor {
        label: Some("shadow-island-pipe"),
        layout: Some(&layout_shadow),
        vertex: gpu::VertexState {
            module: &shader,
            entry_point: Some("vs_shadow_island"),
            buffers: &island_shadow_vlayout,
            compilation_options: gpu::PipelineCompilationOptions::default(),
        },
        primitive: cull_back,
        depth_stencil: shadow_depth.clone(),
        multisample: gpu::MultisampleState::default(),
        fragment: None,
        multiview_mask: None,
        cache: None,
    });

    let shadow_actor_pipe = device.create_render_pipeline(&gpu::RenderPipelineDescriptor {
        label: Some("shadow-actor-pipe"),
        layout: Some(&layout_shadow),
        vertex: gpu::VertexState {
            module: &shader,
            entry_point: Some("vs_shadow_actor"),
            buffers: &actor_shadow_vlayout,
            compilation_options: gpu::PipelineCompilationOptions::default(),
        },
        primitive: cull_none,
        depth_stencil: shadow_depth.clone(),
        multisample: gpu::MultisampleState::default(),
        fragment: None,
        multiview_mask: None,
        cache: None,
    });

    let shadow_plush_pipe = device.create_render_pipeline(&gpu::RenderPipelineDescriptor {
        label: Some("shadow-plush-pipe"),
        layout: Some(&layout_shadow_actor),
        vertex: gpu::VertexState {
            module: &shader,
            entry_point: Some("vs_shadow_plush"),
            buffers: &actor_shadow_vlayout,
            compilation_options: gpu::PipelineCompilationOptions::default(),
        },
        primitive: cull_back,
        depth_stencil: shadow_depth,
        multisample: gpu::MultisampleState::default(),
        fragment: None,
        multiview_mask: None,
        cache: None,
    });

    let island_pipe = device.create_render_pipeline(&gpu::RenderPipelineDescriptor {
        label: Some("island-pipe"),
        layout: Some(&layout_1),
        vertex: gpu::VertexState {
            module: &shader,
            entry_point: Some("vs_island"),
            buffers: &island_vlayout,
            compilation_options: gpu::PipelineCompilationOptions::default(),
        },
        primitive: cull_back,
        depth_stencil: depth_rw.clone(),
        multisample: msaa_state,
        fragment: Some(gpu::FragmentState {
            module: &shader,
            entry_point: Some("fs_island"),
            targets: &target_opaque,
            compilation_options: gpu::PipelineCompilationOptions::default(),
        }),
        multiview_mask: None,
        cache: None,
    });

    let screen_pipe = device.create_render_pipeline(&gpu::RenderPipelineDescriptor {
        label: Some("screen-pipe"),
        layout: Some(&layout_1),
        vertex: gpu::VertexState {
            module: &shader,
            entry_point: Some("vs_screen"),
            buffers: &fx_vlayout,
            compilation_options: gpu::PipelineCompilationOptions::default(),
        },
        primitive: cull_none,
        depth_stencil: depth_rw.clone(),
        multisample: msaa_state,
        fragment: Some(gpu::FragmentState {
            module: &shader,
            entry_point: Some("fs_screen"),
            targets: &target_opaque,
            compilation_options: gpu::PipelineCompilationOptions::default(),
        }),
        multiview_mask: None,
        cache: None,
    });

    let glass_pipe = device.create_render_pipeline(&gpu::RenderPipelineDescriptor {
        label: Some("glass-pipe"),
        layout: Some(&layout_1),
        vertex: gpu::VertexState {
            module: &shader,
            entry_point: Some("vs_island"),
            buffers: &island_vlayout,
            compilation_options: gpu::PipelineCompilationOptions::default(),
        },
        primitive: cull_none,
        depth_stencil: depth_ro.clone(),
        multisample: msaa_state,
        fragment: Some(gpu::FragmentState {
            module: &shader,
            entry_point: Some("fs_island"),
            targets: &target_alpha,
            compilation_options: gpu::PipelineCompilationOptions::default(),
        }),
        multiview_mask: None,
        cache: None,
    });

    let ocean_pipe = device.create_render_pipeline(&gpu::RenderPipelineDescriptor {
        label: Some("ocean-pipe"),
        layout: Some(&layout_1),
        vertex: gpu::VertexState {
            module: &shader,
            entry_point: Some("vs_ocean"),
            buffers: &ocean_vlayout,
            compilation_options: gpu::PipelineCompilationOptions::default(),
        },
        primitive: cull_none,
        depth_stencil: depth_ro.clone(),
        multisample: msaa_state,
        fragment: Some(gpu::FragmentState {
            module: &shader,
            entry_point: Some("fs_ocean"),
            targets: &target_alpha,
            compilation_options: gpu::PipelineCompilationOptions::default(),
        }),
        multiview_mask: None,
        cache: None,
    });

    let mut actor_desc = gpu::RenderPipelineDescriptor {
        label: Some("actor-pipe"),
        layout: Some(&layout_1),
        vertex: gpu::VertexState {
            module: &shader,
            entry_point: Some("vs_actor"),
            buffers: &actor_vlayout,
            compilation_options: gpu::PipelineCompilationOptions::default(),
        },
        primitive: cull_none,
        depth_stencil: depth_rw.clone(),
        multisample: msaa_state,
        fragment: Some(gpu::FragmentState {
            module: &shader,
            entry_point: Some("fs_actor"),
            targets: &target_opaque,
            compilation_options: gpu::PipelineCompilationOptions::default(),
        }),
        multiview_mask: None,
        cache: None,
    };
    let actor_pipe = device.create_render_pipeline(&actor_desc);

    actor_desc.label = Some("first-person-phone");
    actor_desc.vertex.entry_point = Some("vs_phone");
    actor_desc.fragment.as_mut().unwrap().entry_point = Some("fs_phone");
    let phone_pipe = device.create_render_pipeline(&actor_desc);

    // Draw the reverse side of the same deformed meshes against the solid
    // depth buffer. Neither shadow maps nor props receive the ink shell.
    actor_desc.label = Some("avatar-ink");
    actor_desc.vertex.entry_point = Some("vs_ink");
    actor_desc.primitive.cull_mode = Some(gpu::Face::Front);
    actor_desc.fragment = Some(gpu::FragmentState {
        module: &shader,
        entry_point: Some("fs_ink"),
        targets: &target_alpha,
        compilation_options: gpu::PipelineCompilationOptions::default(),
    });
    let ink_pipe = device.create_render_pipeline(&actor_desc);

    let plush_core_pipe = device.create_render_pipeline(&gpu::RenderPipelineDescriptor {
        label: Some("plush-core-pipe"),
        layout: Some(&layout_2),
        vertex: gpu::VertexState {
            module: &shader,
            entry_point: Some("vs_plush_core"),
            buffers: &actor_vlayout,
            compilation_options: gpu::PipelineCompilationOptions::default(),
        },
        primitive: cull_none,
        depth_stencil: depth_rw,
        multisample: msaa_state,
        fragment: Some(gpu::FragmentState {
            module: &shader,
            entry_point: Some("fs_plush"),
            targets: &target_opaque,
            compilation_options: gpu::PipelineCompilationOptions::default(),
        }),
        multiview_mask: None,
        cache: None,
    });

    let plush_fur_pipe = device.create_render_pipeline(&gpu::RenderPipelineDescriptor {
        label: Some("plush-fur-pipe"),
        layout: Some(&layout_2),
        vertex: gpu::VertexState {
            module: &shader,
            entry_point: Some("vs_plush_fur"),
            buffers: &fur_vlayouts,
            compilation_options: gpu::PipelineCompilationOptions::default(),
        },
        primitive: cull_none,
        depth_stencil: Some(gpu::DepthStencilState {
            format: gpu::TextureFormat::Depth32Float,
            depth_write_enabled: Some(true),
            depth_compare: Some(gpu::CompareFunction::LessEqual),
            stencil: gpu::StencilState::default(),
            bias: gpu::DepthBiasState::default(),
        }),
        multisample: msaa_state,
        fragment: Some(gpu::FragmentState {
            module: &shader,
            entry_point: Some("fs_plush"),
            targets: &target_opaque,
            compilation_options: gpu::PipelineCompilationOptions::default(),
        }),
        multiview_mask: None,
        cache: None,
    });

    let fx_pipe = device.create_render_pipeline(&gpu::RenderPipelineDescriptor {
        label: Some("fx-pipe"),
        layout: Some(&layout_1),
        vertex: gpu::VertexState {
            module: &shader,
            entry_point: Some("vs_fx"),
            buffers: &fx_vlayout,
            compilation_options: gpu::PipelineCompilationOptions::default(),
        },
        primitive: cull_none,
        depth_stencil: depth_ro.clone(),
        multisample: msaa_state,
        fragment: Some(gpu::FragmentState {
            module: &shader,
            entry_point: Some("fs_fx"),
            targets: &target_alpha,
            compilation_options: gpu::PipelineCompilationOptions::default(),
        }),
        multiview_mask: None,
        cache: None,
    });

    let fx_add_pipe = device.create_render_pipeline(&gpu::RenderPipelineDescriptor {
        label: Some("fx-add-pipe"),
        layout: Some(&layout_1),
        vertex: gpu::VertexState {
            module: &shader,
            entry_point: Some("vs_fx"),
            buffers: &fx_vlayout,
            compilation_options: gpu::PipelineCompilationOptions::default(),
        },
        primitive: cull_none,
        depth_stencil: depth_ro,
        multisample: msaa_state,
        fragment: Some(gpu::FragmentState {
            module: &shader,
            entry_point: Some("fs_fx_add"),
            targets: &target_add,
            compilation_options: gpu::PipelineCompilationOptions::default(),
        }),
        multiview_mask: None,
        cache: None,
    });

    // Static geometry uploads
    let island_vbuf = device.create_buffer_init(&gpu::util::BufferInitDescriptor {
        label: Some("island-vbuf"),
        contents: bytemuck::cast_slice(&island.opaque_vertices),
        usage: gpu::BufferUsages::VERTEX,
    });
    let island_ibuf = device.create_buffer_init(&gpu::util::BufferInitDescriptor {
        label: Some("island-ibuf"),
        contents: bytemuck::cast_slice(&island.opaque_indices),
        usage: gpu::BufferUsages::INDEX,
    });
    let island_shadow_ibuf = device.create_buffer_init(&gpu::util::BufferInitDescriptor {
        label: Some("island-shadow-ibuf"),
        contents: bytemuck::cast_slice(&island.shadow_indices),
        usage: gpu::BufferUsages::INDEX,
    });

    let (glass_vbuf, glass_ibuf, glass_idx_count) = if !island.glass_indices.is_empty() {
        (
            Some(device.create_buffer_init(&gpu::util::BufferInitDescriptor {
                label: Some("glass-vbuf"),
                contents: bytemuck::cast_slice(&island.glass_vertices),
                usage: gpu::BufferUsages::VERTEX,
            })),
            Some(device.create_buffer_init(&gpu::util::BufferInitDescriptor {
                label: Some("glass-ibuf"),
                contents: bytemuck::cast_slice(&island.glass_indices),
                usage: gpu::BufferUsages::INDEX,
            })),
            island.glass_indices.len() as u32,
        )
    } else {
        (None, None, 0)
    };

    let (
        cabin_vbuf,
        cabin_ibuf,
        cabin_idx_count,
        cabin_shadow_ibuf,
        cabin_shadow_idx_count,
        cabin_glass_vbuf,
        cabin_glass_ibuf,
        cabin_glass_idx_count,
    ) = if let Some(cab) = cabin {
        let gv = if !cab.glass_indices.is_empty() {
            Some(device.create_buffer_init(&gpu::util::BufferInitDescriptor {
                label: Some("cabin-glass-vbuf"),
                contents: bytemuck::cast_slice(&cab.glass_vertices),
                usage: gpu::BufferUsages::VERTEX,
            }))
        } else {
            None
        };
        let gi = if !cab.glass_indices.is_empty() {
            Some(device.create_buffer_init(&gpu::util::BufferInitDescriptor {
                label: Some("cabin-glass-ibuf"),
                contents: bytemuck::cast_slice(&cab.glass_indices),
                usage: gpu::BufferUsages::INDEX,
            }))
        } else {
            None
        };
        (
            Some(device.create_buffer_init(&gpu::util::BufferInitDescriptor {
                label: Some("cabin-vbuf"),
                contents: bytemuck::cast_slice(&cab.opaque_vertices),
                usage: gpu::BufferUsages::VERTEX,
            })),
            Some(device.create_buffer_init(&gpu::util::BufferInitDescriptor {
                label: Some("cabin-ibuf"),
                contents: bytemuck::cast_slice(&cab.opaque_indices),
                usage: gpu::BufferUsages::INDEX,
            })),
            cab.opaque_indices.len() as u32,
            Some(device.create_buffer_init(&gpu::util::BufferInitDescriptor {
                label: Some("cabin-shadow-ibuf"),
                contents: bytemuck::cast_slice(&cab.shadow_indices),
                usage: gpu::BufferUsages::INDEX,
            })),
            cab.shadow_indices.len() as u32,
            gv,
            gi,
            cab.glass_indices.len() as u32,
        )
    } else {
        (None, None, 0, None, 0, None, None, 0)
    };

    let (ocean_v, ocean_i) = build_ocean_disc(82.0, 20, 56);
    let ocean_vbuf = device.create_buffer_init(&gpu::util::BufferInitDescriptor {
        label: Some("ocean-vbuf"),
        contents: bytemuck::cast_slice(&ocean_v),
        usage: gpu::BufferUsages::VERTEX,
    });
    let ocean_ibuf = device.create_buffer_init(&gpu::util::BufferInitDescriptor {
        label: Some("ocean-ibuf"),
        contents: bytemuck::cast_slice(&ocean_i),
        usage: gpu::BufferUsages::INDEX,
    });

    let (core_v, core_i) = build_puffball_core();
    let core_vbuf = device.create_buffer_init(&gpu::util::BufferInitDescriptor {
        label: Some("puffball-core-vbuf"),
        contents: bytemuck::cast_slice(&core_v),
        usage: gpu::BufferUsages::VERTEX,
    });
    let core_ibuf = device.create_buffer_init(&gpu::util::BufferInitDescriptor {
        label: Some("puffball-core-ibuf"),
        contents: bytemuck::cast_slice(&core_i),
        usage: gpu::BufferUsages::INDEX,
    });

    let (rib_v, rib_i) = build_fur_ribbon();
    let fur_ribbon_vbuf = device.create_buffer_init(&gpu::util::BufferInitDescriptor {
        label: Some("fur-ribbon-vbuf"),
        contents: bytemuck::cast_slice(&rib_v),
        usage: gpu::BufferUsages::VERTEX,
    });
    let fur_ribbon_ibuf = device.create_buffer_init(&gpu::util::BufferInitDescriptor {
        label: Some("fur-ribbon-ibuf"),
        contents: bytemuck::cast_slice(&rib_i),
        usage: gpu::BufferUsages::INDEX,
    });
    let fur_inst = build_fur_instances(FUR_MAX_INSTANCES);
    let fur_inst_buf = device.create_buffer_init(&gpu::util::BufferInitDescriptor {
        label: Some("fur-inst-buf"),
        contents: bytemuck::cast_slice(&fur_inst),
        usage: gpu::BufferUsages::VERTEX,
    });

    let dyn_actor_vcap = 32_000usize;
    let dyn_actor_icap = 96_000usize;
    let dyn_actor_vbuf = device.create_buffer(&gpu::BufferDescriptor {
        label: Some("dyn-actor-vbuf"),
        size: (dyn_actor_vcap * std::mem::size_of::<ActorVertex>()) as u64,
        usage: gpu::BufferUsages::VERTEX | gpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let dyn_actor_ibuf = device.create_buffer(&gpu::BufferDescriptor {
        label: Some("dyn-actor-ibuf"),
        size: (dyn_actor_icap * 4) as u64,
        usage: gpu::BufferUsages::INDEX | gpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });

    let screen_vcap = 64usize;
    let screen_icap = 96usize;
    let screen_vbuf = device.create_buffer(&gpu::BufferDescriptor {
        label: Some("screen-vbuf"),
        size: (screen_vcap * std::mem::size_of::<FxVertex>()) as u64,
        usage: gpu::BufferUsages::VERTEX | gpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let screen_ibuf = device.create_buffer(&gpu::BufferDescriptor {
        label: Some("screen-ibuf"),
        size: (screen_icap * 4) as u64,
        usage: gpu::BufferUsages::INDEX | gpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });

    let fx_vcap = 2_048usize;
    let fx_icap = 3_072usize;
    let fx_vbuf = device.create_buffer(&gpu::BufferDescriptor {
        label: Some("fx-vbuf"),
        size: (fx_vcap * std::mem::size_of::<FxVertex>()) as u64,
        usage: gpu::BufferUsages::VERTEX | gpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let fx_ibuf = device.create_buffer(&gpu::BufferDescriptor {
        label: Some("fx-ibuf"),
        size: (fx_icap * 4) as u64,
        usage: gpu::BufferUsages::INDEX | gpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });

    let fx_add_vcap = 2_048usize;
    let fx_add_icap = 3_072usize;
    let fx_add_vbuf = device.create_buffer(&gpu::BufferDescriptor {
        label: Some("fx-add-vbuf"),
        size: (fx_add_vcap * std::mem::size_of::<FxVertex>()) as u64,
        usage: gpu::BufferUsages::VERTEX | gpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let fx_add_ibuf = device.create_buffer(&gpu::BufferDescriptor {
        label: Some("fx-add-ibuf"),
        size: (fx_add_icap * 4) as u64,
        usage: gpu::BufferUsages::INDEX | gpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });

    GpuResources {
        format,
        size,
        msaa_view,
        depth_view,
        shadow_view,
        screen_tex,
        frame_buf,
        mats_buf,
        palette_key: None,
        materials: [MaterialGpu::zeroed(); MATERIAL_COUNT],
        uploaded_indices: Vec::new(),
        shadow_bg,
        frame_bg,
        actor_bufs,
        actor_bgs,
        island_vbuf,
        island_ibuf,
        island_idx_count: island.opaque_indices.len() as u32,
        island_shadow_ibuf,
        island_shadow_idx_count: island.shadow_indices.len() as u32,
        glass_vbuf,
        glass_ibuf,
        glass_idx_count,
        cabin_vbuf,
        cabin_ibuf,
        cabin_idx_count,
        cabin_shadow_ibuf,
        cabin_shadow_idx_count,
        cabin_glass_vbuf,
        cabin_glass_ibuf,
        cabin_glass_idx_count,
        ocean_vbuf,
        ocean_ibuf,
        ocean_idx_count: ocean_i.len() as u32,
        core_vbuf,
        core_ibuf,
        core_idx_count: core_i.len() as u32,
        fur_ribbon_vbuf,
        fur_ribbon_ibuf,
        fur_ribbon_idx_count: rib_i.len() as u32,
        fur_inst_buf,
        dyn_actor_vbuf,
        dyn_actor_ibuf,
        screen_vbuf,
        screen_ibuf,
        screen_vcap,
        screen_icap,
        fx_vbuf,
        fx_ibuf,
        fx_vcap,
        fx_icap,
        fx_add_vbuf,
        fx_add_ibuf,
        fx_add_vcap,
        fx_add_icap,
        sky_pipe,
        shadow_island_pipe,
        shadow_actor_pipe,
        shadow_plush_pipe,
        island_pipe,
        screen_pipe,
        glass_pipe,
        ocean_pipe,
        actor_pipe,
        phone_pipe,
        ink_pipe,
        plush_core_pipe,
        plush_fur_pipe,
        fx_pipe,
        fx_add_pipe,
    }
}

pub struct IslandWorld {
    island: Option<ParsedIsland>,
    cabin: Option<ParsedIsland>,
    characters: Option<CharacterLibrary>,
    player_avatars: Option<PlayerAvatarLibrary>,
    gpu: Option<GpuResources>,
    scene_space: SceneSpace,
    camera: CameraRig,
    player: PlayerSim,
    bifang: BifangSim,
    props: WorldProps,
    preset: ScenePreset,
    theme: IslandTheme,
    time_of_day: TimeOfDay,
    active_room: RoomZone,
    mood_cur: MoodState,
    mood_target: MoodState,
    paused: bool,
    emitted_ready: bool,
    last_time: Option<Duration>,
    last_pet_seq: i64,
    last_pet_action_seq: i64,
    last_intro_seq: i64,
    last_orbit_seq: i64,
    last_zoom_seq: i64,
    last_tap_seq: i64,
    last_focus_seq: u64,
    speaking_peers: Vec<String>,
    had_agent_markers: bool,
    show_markers: bool,
    show_speech: bool,
    pending_tap: Option<(f32, f32)>,
    last_anchor_emit: f32,
    last_screen_draw: f32,
    last_day_drawn: u32,
    last_cart_drawn: String,
    doorplate_number: String,
    last_doorplate_drawn: String,
    screen_atlas: ScreenAtlas,
    pacer: pacing::FramePacer,
    mb: MeshBuilder,
    screen_verts: Vec<FxVertex>,
    screen_idxs: Vec<u32>,
    fx_verts: Vec<FxVertex>,
    fx_idxs: Vec<u32>,
    fx_add_verts: Vec<FxVertex>,
    fx_add_idxs: Vec<u32>,
}

impl Default for IslandWorld {
    fn default() -> Self {
        let m = MoodState::for_setting(ScenePreset::WarmCove, TimeOfDay::Afternoon);
        Self {
            island: parse_world_island().ok(),
            cabin: parse_world_cabin().ok(),
            characters: parse_character_library().ok(),
            player_avatars: parse_player_avatars().ok(),
            gpu: None,
            scene_space: SceneSpace::Cabin,
            camera: CameraRig::default(),
            player: PlayerSim::default(),
            bifang: BifangSim::default(),
            props: WorldProps::default(),
            preset: ScenePreset::WarmCove,
            theme: IslandTheme::WarmWood,
            time_of_day: TimeOfDay::Afternoon,
            active_room: RoomZone::Cabin,
            mood_cur: m,
            mood_target: m,
            paused: false,
            emitted_ready: false,
            last_time: None,
            last_pet_seq: 0,
            last_pet_action_seq: 0,
            last_intro_seq: 0,
            last_orbit_seq: 0,
            last_zoom_seq: 0,
            last_tap_seq: 0,
            last_focus_seq: 0,
            speaking_peers: Vec::new(),
            had_agent_markers: false,
            show_markers: true,
            show_speech: false,
            pending_tap: None,
            last_anchor_emit: -1.0,
            last_screen_draw: -1.0,
            last_day_drawn: 0,
            last_cart_drawn: String::new(),
            doorplate_number: "NO.001".to_string(),
            last_doorplate_drawn: String::new(),
            screen_atlas: ScreenAtlas::default(),
            pacer: pacing::FramePacer::default(),
            mb: MeshBuilder::default(),
            screen_verts: Vec::with_capacity(32),
            screen_idxs: Vec::with_capacity(48),
            fx_verts: Vec::with_capacity(1024),
            fx_idxs: Vec::with_capacity(1536),
            fx_add_verts: Vec::with_capacity(1024),
            fx_add_idxs: Vec::with_capacity(1536),
        }
    }
}

impl GpuRenderer for IslandWorld {
    fn prepare(&mut self, cx: &GpuContext<'_>) {
        self.gpu = None;
        self.last_time = None;
        self.emitted_ready = false;
        self.pending_tap = None;
        self.last_anchor_emit = -1.0;
        self.last_screen_draw = -1.0;
        self.last_day_drawn = 0;
        self.last_cart_drawn.clear();
        self.last_doorplate_drawn.clear();
        self.pacer.prepare(cx.waker());
    }

    fn animating(&self) -> bool {
        !self.paused && self.pacer.continuous()
    }

    fn set_prop(&mut self, name: &str, value: Option<&JsonValue>) {
        match name {
            "paused" => {
                let next = value.and_then(JsonValue::as_bool).unwrap_or(false);
                if next != self.paused {
                    self.paused = next;
                    self.last_time = None;
                    self.pending_tap = None;
                    self.pacer.cancel();
                    self.last_anchor_emit = -1.0;
                }
            }
            "overlays" => {
                let mode = value.and_then(JsonValue::as_str);
                self.show_markers = mode != Some("hidden");
                self.show_speech = mode == Some("speech");
                self.last_anchor_emit = -1.0;
            }
            "ratio" => {
                if let Some(r) = value.and_then(JsonValue::as_f64) {
                    self.camera.set_visible_ratio(r as f32);
                }
            }
            "sceneSpace" => {
                if let Some(s) = value.and_then(JsonValue::as_str) {
                    let next = SceneSpace::from_str(s);
                    if next != self.scene_space {
                        self.scene_space = next;
                        self.last_screen_draw = -1.0;
                        self.camera.set_scene_space(next);
                        self.player.reset_for_space(next);
                        self.bifang.reset_for_space(next);
                        self.props.ripples.clear();
                        self.pending_tap = None;
                        self.last_anchor_emit = -1.0;
                    }
                }
            }
            "doorplate" => {
                if let Some(v) = value {
                    let num = v.get("number").and_then(JsonValue::as_str).unwrap_or("NO.001");
                    if !num.is_empty() && num != self.doorplate_number {
                        self.doorplate_number = num.to_string();
                        self.last_doorplate_drawn.clear();
                    }
                }
            }
            "mailboxAlert" => {
                self.props.mailbox_alert = value.and_then(JsonValue::as_bool).unwrap_or(false);
            }
            "guestbookAlert" => {
                self.props.guestbook_alert = value.and_then(JsonValue::as_bool).unwrap_or(false);
            }
            "petAction" => {
                if let Some(v) = value {
                    let seq = v.get("seq").and_then(JsonValue::as_i64).unwrap_or(0);
                    if seq != self.last_pet_action_seq {
                        self.last_pet_action_seq = seq;
                        let kind = PetActionKind::from_str(
                            v.get("kind").and_then(JsonValue::as_str).unwrap_or("pet"),
                        );
                        self.bifang.trigger_action(kind, self.time_of_day);
                        if kind == PetActionKind::Wave {
                            self.player.trigger_wave();
                        }
                        let bp = self.bifang.pos;
                        let col = match kind {
                            PetActionKind::Pet => hex_to_linear(0xFB7185),
                            PetActionKind::Feed => hex_to_linear(0xFBBF24),
                            PetActionKind::Play => hex_to_linear(0x38BDF8),
                            PetActionKind::Wave => hex_to_linear(0xFDE047),
                        };
                        if self.scene_space == SceneSpace::Cabin {
                            self.props.spawn_ripple_at(bp.x, 0.0, bp.z, col);
                        } else {
                            self.props.spawn_ripple(bp.x, bp.z, col);
                        }
                    }
                }
            }
            "creatorWalk" => {
                self.player.preview_walk = value.and_then(JsonValue::as_bool).unwrap_or(false);
            }
            "speakingPeers" => {
                self.speaking_peers = value
                    .and_then(JsonValue::as_array)
                    .into_iter()
                    .flatten()
                    .filter_map(JsonValue::as_str)
                    .map(str::to_owned)
                    .collect();
            }
            "phoneRaised" => {
                let raised = value.and_then(JsonValue::as_bool).unwrap_or(false);
                if raised != self.player.phone_raised {
                    self.player.phone_raised = raised;
                    self.pending_tap = None;
                }
            }
            "playerStyle" => {
                if let Some(v) = value {
                    let prev = self.player.appearance;
                    let mut next = prev;
                    if let Some(s) = v.get("skinColor").and_then(JsonValue::as_str) {
                        next.skin_hex = parse_hex_color(Some(s), next.skin_hex);
                    }
                    if let Some(s) = v.get("hairStyle").and_then(JsonValue::as_str) {
                        next.hair_style = HairStyle::from_str(s);
                    }
                    if let Some(s) = v.get("hairColor").and_then(JsonValue::as_str) {
                        next.hair_hex = parse_hex_color(Some(s), next.hair_hex);
                    }
                    if let Some(s) = v.get("faceStyle").and_then(JsonValue::as_str) {
                        next.face_style = FaceStyle::from_str(s);
                    }
                    if let Some(s) = v.get("eyeColor").and_then(JsonValue::as_str) {
                        next.eye_hex = parse_hex_color(Some(s), next.eye_hex);
                    }
                    if let Some(s) = v.get("outfitStyle").and_then(JsonValue::as_str) {
                        next.outfit_style = OutfitStyle::from_str(s);
                    }
                    if let Some(s) = v.get("topColor").and_then(JsonValue::as_str) {
                        next.top_hex = parse_hex_color(Some(s), next.top_hex);
                    }
                    if let Some(s) = v.get("bottomColor").and_then(JsonValue::as_str) {
                        next.bottom_hex = parse_hex_color(Some(s), next.bottom_hex);
                    }
                    if let Some(s) = v.get("accentColor").and_then(JsonValue::as_str) {
                        next.accent_hex = parse_hex_color(Some(s), next.accent_hex);
                    }
                    if let Some(s) = v.get("shoeColor").and_then(JsonValue::as_str) {
                        next.shoe_hex = parse_hex_color(Some(s), next.shoe_hex);
                    }
                    if let Some(s) = v.get("accessory").and_then(JsonValue::as_str) {
                        next.accessory = AccessoryStyle::from_str(s);
                    }
                    self.player.appearance = next;
                    if next != prev && self.player.creator_mode {
                        self.player.trigger_creator_react();
                        let pp = self.player.pos;
                        if self.scene_space == SceneSpace::Cabin {
                            self.props.spawn_ripple_at(pp.x, 0.0, pp.z, hex_to_linear(0xFBBF24));
                        } else {
                            self.props.spawn_ripple(pp.x, pp.z, hex_to_linear(0xFBBF24));
                        }
                    }
                }
            }
            "cameraMode" => {
                if let Some(m) = value.and_then(JsonValue::as_str) {
                    let prev_in_creator = matches!(self.camera.mode, CameraMode::Creator | CameraMode::CreatorFace);
                    let next = CameraMode::from_str(m);
                    let next_in_creator = matches!(next, CameraMode::Creator | CameraMode::CreatorFace);
                    self.player.creator_mode = next_in_creator;
                    if next_in_creator && !prev_in_creator {
                        self.player.creator_yaw = 0.26;
                    }
                    self.camera.set_mode(next);
                }
            }
            "pet" => {
                if let Some(v) = value {
                    let seq = v.get("seq").and_then(JsonValue::as_i64).unwrap_or(0);
                    if seq != self.last_pet_seq {
                        self.last_pet_seq = seq;
                        if v.get("celebrate").and_then(JsonValue::as_bool).unwrap_or(false) {
                            self.bifang.trigger_celebrate();
                        } else {
                            self.bifang.trigger_action(PetActionKind::Pet, self.time_of_day);
                        }
                    }
                }
            }
            "intro" => {
                if let Some(v) = value {
                    let seq = v.get("seq").and_then(JsonValue::as_i64).unwrap_or(0);
                    if seq != self.last_intro_seq {
                        self.last_intro_seq = seq;
                        if v.get("immediate").and_then(JsonValue::as_bool).unwrap_or(false) {
                            self.camera.set_immediate_follow();
                        } else {
                            self.camera.play_intro();
                        }
                    }
                }
            }
            "orbit" => {
                if let Some(v) = value {
                    let seq = v.get("seq").and_then(JsonValue::as_i64).unwrap_or(0);
                    if seq != self.last_orbit_seq {
                        self.last_orbit_seq = seq;
                        let dx = v.get("dx").and_then(JsonValue::as_f64).unwrap_or(0.0) as f32;
                        let dy = v.get("dy").and_then(JsonValue::as_f64).unwrap_or(0.0) as f32;
                        if matches!(self.camera.mode, CameraMode::Creator | CameraMode::CreatorFace) {
                            self.player.creator_yaw += dx * 1.65;
                        } else {
                            self.camera.orbit(dx, dy);
                        }
                    }
                }
            }
            "zoom" => {
                if let Some(v) = value {
                    let seq = v.get("seq").and_then(JsonValue::as_i64).unwrap_or(0);
                    if seq != self.last_zoom_seq {
                        self.last_zoom_seq = seq;
                        let f = v.get("factor").and_then(JsonValue::as_f64).unwrap_or(1.0) as f32;
                        self.camera.zoom(f);
                    }
                }
            }
            "tap" => {
                if let Some(v) = value {
                    let seq = v.get("seq").and_then(JsonValue::as_i64).unwrap_or(0);
                    if seq != self.last_tap_seq {
                        self.last_tap_seq = seq;
                        let x = v.get("x").and_then(JsonValue::as_f64).unwrap_or(0.5) as f32;
                        let y = v.get("y").and_then(JsonValue::as_f64).unwrap_or(0.5) as f32;
                        self.pending_tap = Some((x, y));
                    }
                }
            }
            "focusAgent" => {
                if let Some(v) = value {
                    let seq = v.get("seq").and_then(JsonValue::as_u64).unwrap_or(0);
                    let id = v.get("id").and_then(JsonValue::as_str).unwrap_or("");
                    if seq > self.last_focus_seq && !id.is_empty() {
                        self.last_focus_seq = seq;
                        if let Some(a) = self.bifang.agents.iter_mut().find(|x| x.id == id) {
                            a.hop_timer = plush::PET_DURATION;
                            let ap = a.pos;
                            self.props.spawn_ripple(ap.x, ap.z, hex_to_linear(0xFBBF24));
                            let to_center = Vec3::new(-ap.x, 0.0, -ap.z);
                            let dir = if to_center.length_squared() > 0.01 {
                                to_center.normalize()
                            } else {
                                Vec3::Z
                            };
                            let gx = (ap.x + dir.x * 1.15).clamp(-9.5, 9.5);
                            let gz = (ap.z + dir.z * 1.15).clamp(-9.5, 9.5);
                            self.player.walk_to(gx, gz);
                        }
                    }
                }
            }
            "snapshot" => {
                if let Some(s) = value {
                    if let Some(b) = s.get("bifang") {
                        if let Some(c) = b.get("color").and_then(JsonValue::as_str) {
                            self.bifang.color = bifang_color_hex(c);
                        }
                        if let Some(f) = b.get("finish").and_then(JsonValue::as_str) {
                            self.bifang.smooth = f == "smooth";
                        }
                        if let Some(m) = b.get("mood").and_then(JsonValue::as_str) {
                            self.bifang.set_mood(BifangMood::from_str(m));
                        }
                        if let Some(av) = b.get("avatar").and_then(JsonValue::as_str) {
                            self.bifang.avatar = CharacterSkin::from_avatar_str(av);
                        }
                        if let Some(ser) = b.get("series").and_then(JsonValue::as_str) {
                            self.bifang.series = CompanionSeries::from_str(ser);
                        }
                    }
                    if let Some(comm) = s.get("community") {
                        self.props.pending_proposals = comm
                            .get("pendingProposalsCount")
                            .and_then(JsonValue::as_u64)
                            .unwrap_or(0) as u32;
                        self.props.unread_lobby = comm
                            .get("unreadLobbyCount")
                            .and_then(JsonValue::as_u64)
                            .unwrap_or(0) as u32;
                        self.props.unread_dm = comm
                            .get("unreadDmCount")
                            .and_then(JsonValue::as_u64)
                            .unwrap_or(0) as u32;
                    }
                    if let Some(w) = s.get("workstation") {
                        if let Some(r) = w.get("radio").and_then(JsonValue::as_str) {
                            self.props.radio_state = r.to_string();
                        }
                        if let Some(c) = w.get("cartridge").and_then(JsonValue::as_str) {
                            self.props.cartridge = c.to_string();
                        }
                    }
                    if let Some(env) = s.get("environment") {
                        if let Some(p) = env.get("scenePreset").and_then(JsonValue::as_str) {
                            self.preset = ScenePreset::from_str(p);
                        }
                        if let Some(t) = env.get("roomTheme").and_then(JsonValue::as_str) {
                            self.theme = IslandTheme::from_str(t);
                        }
                        if let Some(tod) = env.get("timeOfDay").and_then(JsonValue::as_str) {
                            self.time_of_day = TimeOfDay::from_str(tod);
                        }
                        if let Some(st) = env.get("plantStage").and_then(JsonValue::as_u64) {
                            self.props.plant_stage = st.min(3) as u8;
                        }
                        if let Some(dom) = env.get("dayOfMonth").and_then(JsonValue::as_u64) {
                            self.props.day_of_month = dom.clamp(1, 31) as u32;
                        }
                        if let Some(notes) = env.get("notes").and_then(JsonValue::as_array) {
                            self.props.notes = notes
                                .iter()
                                .map(|n| {
                                    (
                                        n.get("color")
                                            .and_then(JsonValue::as_str)
                                            .unwrap_or("amber")
                                            .to_string(),
                                        n.get("done").and_then(JsonValue::as_bool).unwrap_or(false),
                                    )
                                })
                                .collect();
                        }
                        if let Some(room) = env.get("activeRoom").and_then(JsonValue::as_str) {
                            let next_room = RoomZone::from_str(room);
                            if next_room != self.active_room {
                                self.active_room = next_room;
                                if self.scene_space == SceneSpace::Island {
                                    let (rx, rz) = next_room.center();
                                    self.bifang.walk_to(rx, rz);
                                    self.props.spawn_ripple(rx, rz, hex_to_linear(0x38BDF8));
                                }
                            }
                        }
                        self.mood_target = MoodState::for_setting(self.preset, self.time_of_day);
                        if !self.emitted_ready {
                            self.mood_cur = self.mood_target;
                        }
                    }
                    if let Some(agents) = s.get("agents").and_then(JsonValue::as_array) {
                        self.bifang.sync_agents(agents);
                        let mut desks = [true, true, false, false];
                        let working = self.bifang.agents.iter().filter(|a| a.activity == "working").count();
                        for i in 0..working.min(4) {
                            desks[i] = true;
                        }
                        self.props.occupied_desks = desks;
                    }
                }
            }
            _ => {}
        }
    }

    fn render(&mut self, frame: &mut GpuFrame<'_>) {
        let frame_start = std::time::Instant::now();
        let Some(island) = self.island.as_ref() else {
            return;
        };
        let (w, h) = (frame.width().max(1), frame.height().max(1));
        let format = frame.format();
        let needs_rebuild = match &self.gpu {
            None => true,
            Some(g) => g.format != format || g.size != (w, h),
        };
        if needs_rebuild {
            self.gpu = Some(build_resources(
                frame.device(),
                frame.queue(),
                format,
                (w, h),
                island,
                self.cabin.as_ref(),
                &self.screen_atlas,
            ));
            self.last_screen_draw = -1.0;
            self.last_day_drawn = 0;
            self.last_cart_drawn.clear();
            self.last_doorplate_drawn.clear();
            self.last_anchor_emit = -1.0;
        }

        let now = frame.time();
        let dt = if self.paused {
            0.0
        } else {
            let step = self
                .last_time
                .map(|prev| now.saturating_sub(prev).as_secs_f32().clamp(0.001, 0.05))
                .unwrap_or(0.016);
            self.last_time = Some(now);
            step
        };
        let now_sec = now.as_secs_f32();

        // Advance mood, props, character sim & camera
        self.mood_cur
            .lerp_toward(&self.mood_target, (dt * 3.8).min(1.0));
        self.props.update(dt);
        let previous_phone = self.player.phone_anim;
        self.player.update(dt, now_sec, self.camera.cam_pos());
        let phone_progress = self.player.phone_anim;
        let close = self.camera.mode == CameraMode::Closeup;
        let view_right = self.camera.right();
        self.bifang.update_sidekick(
            dt, now_sec, close, view_right, self.player.pos, self.player.yaw,
            self.player.move_target.is_some() || self.player.vel_x.hypot(self.player.vel_z) > 0.32,
        );
        self.player.respond(dt, view_right, close, self.bifang.pos, self.bifang.exchange);
        let mut buddy = self.bifang.pos;
        buddy.y = nav::sample_walk_y_in(self.scene_space, buddy.x, buddy.z);
        let mid_intro = self.camera.update(dt, w as f32, h as f32, self.player.pos, buddy);
        self.camera.phone_view(self.player.pos, phone_progress);
        if mid_intro {
            self.bifang.trigger_action(PetActionKind::Pet, self.time_of_day);
            let bp = self.bifang.pos;
            if self.scene_space == SceneSpace::Cabin {
                self.props.spawn_ripple_at(bp.x, 0.0, bp.z, hex_to_linear(0x38BDF8));
            } else {
                self.props.spawn_ripple(bp.x, bp.z, hex_to_linear(0x38BDF8));
            }
        }

        let in_cabin = self.scene_space == SceneSpace::Cabin;

        // Process any queued tap via analytical + sphere raycaster
        if let Some((tx, ty)) = self.pending_tap.take() {
            if matches!(self.camera.mode, CameraMode::Creator | CameraMode::CreatorFace) {
                self.player.trigger_wave();
                let pp = self.player.pos;
                if in_cabin {
                    self.props.spawn_ripple_at(pp.x, 0.0, pp.z, hex_to_linear(0x38BDF8));
                } else {
                    self.props.spawn_ripple(pp.x, pp.z, hex_to_linear(0x38BDF8));
                }
            } else {
            let agent_pts: Vec<(String, Vec3)> = if in_cabin {
                Vec::new()
            } else {
                let mut points = Vec::new();
                for a in self.bifang.agents.iter().filter(|a| !a.is_subagent) {
                    points.push((a.id.clone(), a.pos));
                    if self.player_avatars.is_some()
                        && let Some(pos) = resident_position(&a.id, a.pos)
                    {
                        // The picker centers every plush sphere 0.15 above its origin.
                        points.push((a.id.clone(), pos + Vec3::Y * 0.35));
                    }
                }
                points
            };
            match pick_world_with_player(
                self.scene_space,
                tx,
                ty,
                self.camera.inv_view_proj(),
                self.camera.cam_pos(),
                Some(self.player.pos),
                self.bifang.pos,
                &agent_pts,
            ) {
                PickHit::Player => {
                    self.player.trigger_wave();
                    let pp = self.player.pos;
                    if in_cabin {
                        self.props.spawn_ripple_at(pp.x, 0.0, pp.z, hex_to_linear(0x38BDF8));
                    } else {
                        self.props.spawn_ripple(pp.x, pp.z, hex_to_linear(0x38BDF8));
                    }
                    frame.emit("interact", json!({ "target": "player" }));
                }
                PickHit::Bifang => {
                    // WorldScreen chooses pet or a visitor greeting. Its
                    // petAction event owns the one gesture and ripple.
                    frame.emit("interact", json!({ "target": "bifang" }));
                }
                PickHit::Agent(agent_id) => {
                    if let Some(a) = self.bifang.agents.iter_mut().find(|x| x.id == agent_id) {
                        a.hop_timer = plush::PET_DURATION;
                        self.props.spawn_ripple(a.pos.x, a.pos.z, hex_to_linear(0xFBBF24));
                    }
                    frame.emit("interact", json!({ "target": "agent", "agentId": agent_id }));
                }
                PickHit::Landmark(target) => {
                    frame.emit("interact", json!({ "target": target }));
                }
                PickHit::Ground(gx, gz) => {
                    self.camera.cancel_intro();
                    if self.camera.mode == CameraMode::Focus {
                        self.camera.set_mode(CameraMode::Follow);
                    }
                    self.player.walk_to(gx, gz);
                    if in_cabin {
                        self.props.spawn_ripple_at(gx, 0.0, gz, hex_to_linear(0x38BDF8));
                    } else {
                        self.props.spawn_ripple(gx, gz, hex_to_linear(0x38BDF8));
                    }
                }
                PickHit::Background => {
                    frame.emit("interact", json!({ "target": "background" }));
                }
            }
            }
        }

        // Build dynamic scene geometry (rowboat, screens, props, actor details, particles)
        let cam_right = self.camera.right();
        let cam_up = self.camera.up();
        self.mb.clear();
        self.screen_verts.clear();
        self.screen_idxs.clear();
        self.fx_verts.clear();
        self.fx_idxs.clear();
        self.fx_add_verts.clear();
        self.fx_add_idxs.clear();

        let g = self.gpu.as_mut().unwrap();
        let palette_key = (self.preset, self.theme, self.time_of_day);
        if g.palette_key != Some(palette_key) {
            g.materials = build_material_palette(self.preset, self.theme, self.time_of_day);
            frame.queue().write_buffer(&g.mats_buf, 0, bytemuck::cast_slice(&g.materials));
            g.palette_key = Some(palette_key);
        }
        let mat_palette = &g.materials;

        let visibility = if !in_cabin && matches!(self.camera.mode, CameraMode::Follow | CameraMode::Closeup) {
            // A jump should not inflate the canopy or flicker the lamp.
            occlusion::visibility(self.camera.cam_pos(), self.player.pos, buddy + Vec3::Y * 0.35)
        } else {
            occlusion::ALL_VISIBLE
        };
        let in_creator = matches!(self.camera.mode, CameraMode::Creator | CameraMode::CreatorFace);
        if !in_creator && in_cabin {
            self.props.build_cabin_screen_quads(
                &mut self.screen_verts,
                &mut self.screen_idxs,
                self.time_of_day.is_dark(),
            );
            self.props.build_cabin_dynamic_geometry(
                now_sec,
                &self.mood_cur,
                cam_right,
                cam_up,
                &mut self.mb,
                &mut self.fx_verts,
                &mut self.fx_idxs,
                &mut self.fx_add_verts,
                &mut self.fx_add_idxs,
            );
        } else if !in_creator {
            // Append bobbing rowboat into dynamic actor buffer
            if !island.rowboat_indices.is_empty() {
                let boat_pos = island.rowboat_origin
                    + Vec3::new(0.0, (now_sec * 1.45).sin() * 0.045, 0.0);
                let boat_xf = Mat4::from_translation(boat_pos)
                    * Mat4::from_rotation_x((now_sec * 1.15 + 0.6).sin() * 0.036)
                    * Mat4::from_rotation_z((now_sec * 1.32).cos() * 0.042);
                let nm = Mat3::from_mat4(boat_xf).inverse().transpose();
                let base = self.mb.verts.len() as u32;
                for v in &island.rowboat_vertices {
                    let m = mat_palette[(v.mat_id as usize).min(MATERIAL_COUNT - 1)];
                    let wp = boat_xf.transform_point3(Vec3::from_array(v.pos));
                    let wn = (nm * Vec3::from_array(v.normal)).normalize_or(Vec3::Y);
                    self.mb.verts.push(ActorVertex {
                        pos: wp.to_array(),
                        normal: wn.to_array(),
                        color: [
                            m.color_emissive[0] * v.ao[0],
                            m.color_emissive[1] * v.ao[1],
                            m.color_emissive[2] * v.ao[2],
                            m.color_emissive[3],
                        ],
                        mat: [m.params[0], m.params[1], 0.0, 0.0],
                    });
                }
                for i in &island.rowboat_indices {
                    self.mb.indices.push(base + *i);
                }
            }

            let grass_col = grass_tuft_color(self.preset, self.theme);
            self.props.build_screen_quads(
                &mut self.screen_verts,
                &mut self.screen_idxs,
                self.time_of_day.is_dark(),
            );
            self.props.build_dynamic_geometry(
                now_sec,
                &self.mood_cur,
                grass_col,
                &visibility,
                cam_right,
                cam_up,
                &mut self.mb,
                &mut self.fx_verts,
                &mut self.fx_idxs,
                &mut self.fx_add_verts,
                &mut self.fx_add_idxs,
            );
        }

        let player_start = self.mb.indices.len() as u32;
        let hand = if phone_progress < 0.31 {
            self.player.build_mesh(
                now_sec,
                cam_right,
                cam_up,
                self.player_avatars.as_ref(),
                &mut self.mb,
                &mut self.fx_verts,
                &mut self.fx_idxs,
                &mut self.fx_add_verts,
                &mut self.fx_add_idxs,
            )
        } else {
            None
        };

        let player_indices = player_start..self.mb.indices.len() as u32;
        let actors: Vec<ActorDrawItem> = if in_creator {
            Vec::new()
        } else {
            self.bifang.build_frame_actors(
                now_sec,
                hand,
                self.camera.mode == CameraMode::Closeup,
                cam_right,
                cam_up,
                self.characters.as_ref(),
                &mut self.mb,
                &mut self.fx_verts,
                &mut self.fx_idxs,
                &mut self.fx_add_verts,
                &mut self.fx_add_idxs,
            )
        };

        // Keep the plush details between the two avatar ranges out of the ink pass.
        let peers_start = self.mb.indices.len() as u32;
        if !in_creator && !in_cabin {
            for a in self.bifang.agents.iter().filter(|a| !a.is_subagent) {
                let Some(peer_pos) = resident_position(&a.id, a.pos) else { continue };
                let phone_raised = a.activity == "working" || a.activity == "delegating"
                    || self.speaking_peers.contains(&a.id);
                let facing = (self.camera.cam_pos().x - peer_pos.x).atan2(self.camera.cam_pos().z - peer_pos.z);
                player::build_peer_chibi(
                    peer_pos,
                    if phone_raised { facing } else { a.yaw },
                    &a.id,
                    now_sec,
                    a.motion,
                    phone_raised,
                    cam_right,
                    cam_up,
                    self.player_avatars.as_ref(),
                    &mut self.mb,
                    &mut self.fx_verts,
                    &mut self.fx_idxs,
                    &mut self.fx_add_verts,
                    &mut self.fx_add_idxs,
                );
            }
        }

        let peer_indices = peers_start..self.mb.indices.len() as u32;

        // Reuse the dynamic buffers, excluding the first-person mesh from
        // world lighting, shadows and the third-person outline pass.
        let actor_i_count = self.mb.indices.len();
        phone::build(
            &mut self.mb,
            phone_progress,
            self.player.phone_raised,
            w as f32 / h.max(1) as f32,
            self.player.appearance,
        );
        let phone_indices = actor_i_count as u32..self.mb.indices.len() as u32;

        // Compute directional shadow matrix centered on active space
        let sun_dir = self.mood_cur.sun_dir.normalize_or(Vec3::Y);
        let light_target = if in_cabin {
            Vec3::new(0.25, 0.6, -0.2)
        } else {
            Vec3::new(self.bifang.pos.x * 0.35, 0.0, self.bifang.pos.z * 0.35)
        };
        let shadow_half = if in_cabin { 6.8 } else { 15.0 };
        let light_pos = light_target + sun_dir * 26.0;
        let light_view = Mat4::look_at_rh(light_pos, light_target, Vec3::Y);
        let light_proj = Mat4::orthographic_rh(-shadow_half, shadow_half, -shadow_half, shadow_half, 2.0, 56.0);
        let light_vp = light_proj * light_view;

        let flicker = 0.88 + (now_sec * 9.5).sin() * 0.08 + (now_sec * 14.2).cos() * 0.06;
        let frame_ubo = FrameUniforms {
            vp: self.camera.view_proj().to_cols_array_2d(),
            inv_vp: self.camera.inv_view_proj().to_cols_array_2d(),
            light_vp: light_vp.to_cols_array_2d(),
            cam_pos: [self.camera.cam_pos().x, self.camera.cam_pos().y, self.camera.cam_pos().z, now_sec],
            sun_dir: [sun_dir.x, sun_dir.y, sun_dir.z, self.mood_cur.exposure],
            sun_color: [
                self.mood_cur.sun_color.x * self.mood_cur.sun_intensity,
                self.mood_cur.sun_color.y * self.mood_cur.sun_intensity,
                self.mood_cur.sun_color.z * self.mood_cur.sun_intensity,
                self.mood_cur.fog_density,
            ],
            hemi_sky: [
                self.mood_cur.hemi_sky.x * self.mood_cur.hemi_intensity,
                self.mood_cur.hemi_sky.y * self.mood_cur.hemi_intensity,
                self.mood_cur.hemi_sky.z * self.mood_cur.hemi_intensity,
                self.mood_cur.star_opacity,
            ],
            hemi_ground: [
                self.mood_cur.hemi_ground.x * self.mood_cur.hemi_intensity,
                self.mood_cur.hemi_ground.y * self.mood_cur.hemi_intensity,
                self.mood_cur.hemi_ground.z * self.mood_cur.hemi_intensity,
                self.mood_cur.sun_disc_opacity,
            ],
            fog_color: [
                self.mood_cur.fog_color.x,
                self.mood_cur.fog_color.y,
                self.mood_cur.fog_color.z,
                self.mood_cur.moon_disc_opacity,
            ],
            sky_top: [self.mood_cur.sky_top.x, self.mood_cur.sky_top.y, self.mood_cur.sky_top.z, 1.0],
            sky_mid: [self.mood_cur.sky_mid.x, self.mood_cur.sky_mid.y, self.mood_cur.sky_mid.z, 1.0],
            sky_bot: [self.mood_cur.sky_bot.x, self.mood_cur.sky_bot.y, self.mood_cur.sky_bot.z, 1.0],
            water_color: [self.mood_cur.water_color.x, self.mood_cur.water_color.y, self.mood_cur.water_color.z, 1.0],
            water_foam: [self.mood_cur.water_foam.x, self.mood_cur.water_foam.y, self.mood_cur.water_foam.z, 1.0],
            lamp_pos: if in_cabin {
                [-1.75, 1.56, -2.05, self.mood_cur.lamp_intensity]
            } else {
                [1.6, 1.8, -1.6, self.mood_cur.lamp_intensity]
            },
            lamp_color: [self.mood_cur.lamp_color.x, self.mood_cur.lamp_color.y, self.mood_cur.lamp_color.z, 1.0],
            rim_color: [self.mood_cur.rim_color.x, self.mood_cur.rim_color.y, self.mood_cur.rim_color.z, 1.0],
            local_lights: [
                self.mood_cur.campfire_light * flicker,
                self.mood_cur.holo_light * (0.9 + (now_sec * 2.2).sin() * 0.1),
                self.mood_cur.cabin_light,
                self.mood_cur.env_intensity,
            ],
            cam_right: [cam_right.x, cam_right.y, cam_right.z, 0.0],
            cam_up: [cam_up.x, cam_up.y, cam_up.z, 0.0],
            scene: [in_cabin as u8 as f32, in_creator as u8 as f32, w as f32, h as f32],
            visibility,
            subject: match (self.scene_space, self.camera.mode) {
                (SceneSpace::Island, CameraMode::Follow) => (self.player.pos + Vec3::Y * 0.65).extend(0.70).to_array(),
                (_, CameraMode::Closeup) => (self.player.pos.lerp(buddy, 0.5) + Vec3::Y * 0.55).extend(1.16).to_array(),
                _ => [0.0; 4],
            },
            // In a wide shot the two silhouettes can separate. Protect
            // the little face from overhead wires without erasing the gap.
            companion: if self.scene_space == SceneSpace::Island && self.camera.mode == CameraMode::Follow {
                (self.bifang.pos + Vec3::Y * 0.16).extend(0.57 * self.bifang.scale).to_array()
            } else {
                [0.0; 4]
            },
        };

        // Refresh dynamic screen atlas at ~4 Hz or when calendar/cartridge changes
        let mut atlas_dirty = false;
        if self.props.day_of_month != self.last_day_drawn {
            self.last_day_drawn = self.props.day_of_month;
            self.screen_atlas.draw_calendar(self.props.day_of_month);
            atlas_dirty = true;
        }
        if self.props.cartridge != self.last_cart_drawn {
            self.last_cart_drawn = self.props.cartridge.clone();
            self.screen_atlas.draw_cartridge(&self.props.cartridge);
            atlas_dirty = true;
        }
        if self.doorplate_number != self.last_doorplate_drawn {
            self.last_doorplate_drawn = self.doorplate_number.clone();
            self.screen_atlas.draw_doorplate(&self.doorplate_number);
            atlas_dirty = true;
        }
        let monitors_due = !in_creator && !self.paused
            && (now_sec < self.last_screen_draw || now_sec - self.last_screen_draw >= 0.24);
        if monitors_due {
            self.last_screen_draw = now_sec;
            let monitors = if in_cabin { 1 } else { 4 };
            for i in 0..monitors {
                self.screen_atlas.draw_monitor(i, self.props.occupied_desks[i], now_sec);
            }
        }

        let vertices = bytemuck::cast_slice(&self.mb.verts);
        let indices = bytemuck::cast_slice(&self.mb.indices);
        fit_actor_buffer(frame.device(), &mut g.dyn_actor_vbuf, vertices.len(), "dyn-actor-vbuf");
        fit_actor_buffer(frame.device(), &mut g.dyn_actor_ibuf, indices.len(), "dyn-actor-ibuf");
        let queue = frame.queue();
        if atlas_dirty {
            self.screen_atlas.upload(queue, &g.screen_tex);
        } else if monitors_due {
            self.screen_atlas.upload_monitors(queue, &g.screen_tex, in_cabin);
        }
        queue.write_buffer(&g.frame_buf, 0, bytemuck::bytes_of(&frame_ubo));

        if !self.mb.indices.is_empty() {
            queue.write_buffer(&g.dyn_actor_vbuf, 0, vertices);
            // Posing usually changes only the vertices. Compare the actual
            // topology: outfits and FX can change it without a size change.
            if self.mb.indices != g.uploaded_indices {
                queue.write_buffer(&g.dyn_actor_ibuf, 0, indices);
                std::mem::swap(&mut self.mb.indices, &mut g.uploaded_indices);
            }
        }

        let screen_v_count = self.screen_verts.len().min(g.screen_vcap);
        let screen_i_count = self.screen_idxs.len().min(g.screen_icap);
        if screen_v_count > 0 && screen_i_count > 0 {
            queue.write_buffer(
                &g.screen_vbuf,
                0,
                bytemuck::cast_slice(&self.screen_verts[..screen_v_count]),
            );
            queue.write_buffer(
                &g.screen_ibuf,
                0,
                bytemuck::cast_slice(&self.screen_idxs[..screen_i_count]),
            );
        }

        let fx_v_count = self.fx_verts.len().min(g.fx_vcap);
        let fx_i_count = self.fx_idxs.len().min(g.fx_icap);
        if fx_v_count > 0 && fx_i_count > 0 {
            queue.write_buffer(&g.fx_vbuf, 0, bytemuck::cast_slice(&self.fx_verts[..fx_v_count]));
            queue.write_buffer(&g.fx_ibuf, 0, bytemuck::cast_slice(&self.fx_idxs[..fx_i_count]));
        }

        let fx_add_v_count = self.fx_add_verts.len().min(g.fx_add_vcap);
        let fx_add_i_count = self.fx_add_idxs.len().min(g.fx_add_icap);
        if fx_add_v_count > 0 && fx_add_i_count > 0 {
            queue.write_buffer(
                &g.fx_add_vbuf,
                0,
                bytemuck::cast_slice(&self.fx_add_verts[..fx_add_v_count]),
            );
            queue.write_buffer(
                &g.fx_add_ibuf,
                0,
                bytemuck::cast_slice(&self.fx_add_idxs[..fx_add_i_count]),
            );
        }

        let draw_actors = actors.len().min(MAX_ACTOR_SLOTS);
        for (i, a) in actors.iter().take(draw_actors).enumerate() {
            let u = ActorUniforms {
                body: a.body_xf.to_cols_array_2d(),
                tint_top: [a.tint_top.x, a.tint_top.y, a.tint_top.z, 1.0],
                tint_bottom: [a.tint_bottom.x, a.tint_bottom.y, a.tint_bottom.z, 1.0],
                sway: [a.sway.x, a.sway.y, a.sway.z, a.fur_width],
                scale: [a.body_xf.x_axis.length(), 0.0, 0.0, 0.0],
            };
            queue.write_buffer(&g.actor_bufs[i], 0, bytemuck::bytes_of(&u));
        }

        // 1. Directional Shadow Map Pass (2048x2048, excludes terrain/emissives/glass)
        {
            let mut sp = frame.encoder().begin_render_pass(&gpu::RenderPassDescriptor {
                label: Some("island-shadow-pass"),
                color_attachments: &[],
                depth_stencil_attachment: Some(gpu::RenderPassDepthStencilAttachment {
                    view: &g.shadow_view,
                    depth_ops: Some(gpu::Operations {
                        load: gpu::LoadOp::Clear(1.0),
                        store: gpu::StoreOp::Store,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            sp.set_bind_group(0, &g.shadow_bg, &[]);
            sp.set_pipeline(&g.shadow_island_pipe);
            if !in_creator && in_cabin {
                if let (Some(cv), Some(cs)) = (&g.cabin_vbuf, &g.cabin_shadow_ibuf) {
                    sp.set_vertex_buffer(0, cv.slice(..));
                    sp.set_index_buffer(cs.slice(..), gpu::IndexFormat::Uint32);
                    sp.draw_indexed(0..g.cabin_shadow_idx_count, 0, 0..1);
                }
            } else if !in_creator {
                sp.set_vertex_buffer(0, g.island_vbuf.slice(..));
                sp.set_index_buffer(g.island_shadow_ibuf.slice(..), gpu::IndexFormat::Uint32);
                sp.draw_indexed(0..g.island_shadow_idx_count, 0, 0..1);
            }

            if actor_i_count > 0 {
                sp.set_pipeline(&g.shadow_actor_pipe);
                sp.set_vertex_buffer(0, g.dyn_actor_vbuf.slice(..));
                sp.set_index_buffer(g.dyn_actor_ibuf.slice(..), gpu::IndexFormat::Uint32);
                sp.draw_indexed(0..actor_i_count as u32, 0, 0..1);
            }

            if draw_actors > 0 {
                sp.set_pipeline(&g.shadow_plush_pipe);
                sp.set_vertex_buffer(0, g.core_vbuf.slice(..));
                sp.set_index_buffer(g.core_ibuf.slice(..), gpu::IndexFormat::Uint32);
                for i in 0..draw_actors {
                    sp.set_bind_group(1, &g.actor_bgs[i], &[]);
                    sp.draw_indexed(0..g.core_idx_count, 0, 0..1);
                }
            }
        }

        // 2. Main 4x MSAA Color + Depth Pass -> Resolve to surface target
        {
            let target = frame.target().clone();
            let mut rp = frame.encoder().begin_render_pass(&gpu::RenderPassDescriptor {
                label: Some("island-main-pass"),
                color_attachments: &[Some(gpu::RenderPassColorAttachment {
                    view: &g.msaa_view,
                    depth_slice: None,
                    resolve_target: Some(&target),
                    ops: gpu::Operations {
                        load: gpu::LoadOp::Clear(gpu::Color { r: 0.45, g: 0.68, b: 0.88, a: 1.0 }),
                        store: gpu::StoreOp::Discard,
                    },
                })],
                depth_stencil_attachment: Some(gpu::RenderPassDepthStencilAttachment {
                    view: &g.depth_view,
                    depth_ops: Some(gpu::Operations {
                        load: gpu::LoadOp::Clear(1.0),
                        // Only the separate shadow map is sampled by another pass.
                        store: gpu::StoreOp::Discard,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });

            rp.set_bind_group(0, &g.frame_bg, &[]);

            // Opaque island / cabin PBR geometry (256x256 mipmapped arrays + bump + Studio IBL)
            rp.set_pipeline(&g.island_pipe);
            if !in_creator && in_cabin {
                if let (Some(cv), Some(ci)) = (&g.cabin_vbuf, &g.cabin_ibuf) {
                    rp.set_vertex_buffer(0, cv.slice(..));
                    rp.set_index_buffer(ci.slice(..), gpu::IndexFormat::Uint32);
                    rp.draw_indexed(0..g.cabin_idx_count, 0, 0..1);
                }
            } else if !in_creator {
                rp.set_vertex_buffer(0, g.island_vbuf.slice(..));
                rp.set_index_buffer(g.island_ibuf.slice(..), gpu::IndexFormat::Uint32);
                rp.draw_indexed(0..g.island_idx_count, 0, 0..1);
            }

            // Dynamic screen atlas quads (4 Studio code monitors, Calendar, Arcade)
            if screen_i_count > 0 {
                rp.set_pipeline(&g.screen_pipe);
                rp.set_vertex_buffer(0, g.screen_vbuf.slice(..));
                rp.set_index_buffer(g.screen_ibuf.slice(..), gpu::IndexFormat::Uint32);
                rp.draw_indexed(0..screen_i_count as u32, 0, 0..1);
            }

            // Dynamic solid actors, rowboat & props
            if actor_i_count > 0 {
                rp.set_pipeline(&g.actor_pipe);
                rp.set_vertex_buffer(0, g.dyn_actor_vbuf.slice(..));
                rp.set_index_buffer(g.dyn_actor_ibuf.slice(..), gpu::IndexFormat::Uint32);
                rp.draw_indexed(0..actor_i_count as u32, 0, 0..1);
            }

            // Shade the sky only in samples left uncovered by solid meshes.
            rp.set_pipeline(&g.sky_pipe);
            rp.draw(0..3, 0..1);

            // The ink is translucent and needs the sky behind it.
            if actor_i_count > 0 {
                rp.set_pipeline(&g.ink_pipe);
                for range in [player_indices, peer_indices] {
                    if !range.is_empty() {
                        rp.draw_indexed(range, 0, 0..1);
                    }
                }
            }

            // Ombre plush puffball core + instanced fur ribbons
            for (i, a) in actors.iter().take(draw_actors).enumerate() {
                rp.set_bind_group(1, &g.actor_bgs[i], &[]);
                rp.set_pipeline(&g.plush_core_pipe);
                rp.set_vertex_buffer(0, g.core_vbuf.slice(..));
                rp.set_index_buffer(g.core_ibuf.slice(..), gpu::IndexFormat::Uint32);
                rp.draw_indexed(0..g.core_idx_count, 0, 0..1);

                if !a.smooth {
                    rp.set_pipeline(&g.plush_fur_pipe);
                    rp.set_vertex_buffer(0, g.fur_ribbon_vbuf.slice(..));
                    rp.set_vertex_buffer(1, g.fur_inst_buf.slice(..));
                    rp.set_index_buffer(g.fur_ribbon_ibuf.slice(..), gpu::IndexFormat::Uint16);
                    rp.draw_indexed(0..g.fur_ribbon_idx_count, 0, 0..a.strands);
                }
            }

            if !in_creator {
                // Translucent coastal ocean
                rp.set_pipeline(&g.ocean_pipe);
                rp.set_vertex_buffer(0, g.ocean_vbuf.slice(..));
                rp.set_index_buffer(g.ocean_ibuf.slice(..), gpu::IndexFormat::Uint32);
                rp.draw_indexed(0..g.ocean_idx_count, 0, 0..1);

                // Translucent Fresnel glass panels / mirror / panoramic cabin window
                let glass_pair = if in_cabin {
                    (&g.cabin_glass_vbuf, &g.cabin_glass_ibuf, g.cabin_glass_idx_count)
                } else {
                    (&g.glass_vbuf, &g.glass_ibuf, g.glass_idx_count)
                };
                if let (Some(gv), Some(gi)) = (glass_pair.0, glass_pair.1) {
                    rp.set_pipeline(&g.glass_pipe);
                    rp.set_vertex_buffer(0, gv.slice(..));
                    rp.set_index_buffer(gi.slice(..), gpu::IndexFormat::Uint32);
                    rp.draw_indexed(0..glass_pair.2, 0, 0..1);
                }
            }

            // Alpha FX (blush, smoke, ripples, contact shadows, petals, sunlit motes)
            if fx_i_count > 0 {
                rp.set_pipeline(&g.fx_pipe);
                rp.set_vertex_buffer(0, g.fx_vbuf.slice(..));
                rp.set_index_buffer(g.fx_ibuf.slice(..), gpu::IndexFormat::Uint32);
                rp.draw_indexed(0..fx_i_count as u32, 0, 0..1);
            }

            // Additive FX (10 lantern halos, orb glow, wish-lanterns, fireflies, embers)
            if fx_add_i_count > 0 {
                rp.set_pipeline(&g.fx_add_pipe);
                rp.set_vertex_buffer(0, g.fx_add_vbuf.slice(..));
                rp.set_index_buffer(g.fx_add_ibuf.slice(..), gpu::IndexFormat::Uint32);
                rp.draw_indexed(0..fx_add_i_count as u32, 0, 0..1);
            }

            if !phone_indices.is_empty() {
                rp.set_pipeline(&g.phone_pipe);
                rp.set_vertex_buffer(0, g.dyn_actor_vbuf.slice(..));
                rp.set_index_buffer(g.dyn_actor_ibuf.slice(..), gpu::IndexFormat::Uint32);
                rp.draw_indexed(phone_indices, 0, 0..1);
            }
        }

        // NSH renders prop changes immediately, even on a sleeping view.
        // Only request follow-up frames when the scene is visible.
        if !self.paused {
            let player = &self.player;
            let interacting = self.camera.is_moving()
                || (phone_progress > 0.0 && phone_progress < 1.0)
                || player.move_target.is_some()
                || player.vel_x.hypot(player.vel_z) > 0.08
                || player.wave_timer > 0.0
                || player.creator_react_timer > 0.0
                || (player.creator_mode
                    && (player.preview_walk || (player.creator_yaw - player.yaw).sin().abs() > 0.01))
                || self.bifang.reacting();
            self.pacer.schedule(frame_start, interacting);
        }
        if previous_phone < 1.0 && phone_progress >= 1.0 {
            frame.emit("phoneReady", json!({}));
        } else if previous_phone > 0.0 && phone_progress <= 0.0 {
            frame.emit("phoneClosed", json!({}));
        }
        if !self.emitted_ready {
            self.emitted_ready = true;
            frame.emit("ready", json!({ "width": w, "height": h }));
        }

        // Do not wake JS for a moving speech anchor when there is no bubble.
        if !self.paused && self.show_markers
            && (self.show_speech || !in_cabin || self.had_agent_markers)
            && (now_sec < self.last_anchor_emit || now_sec - self.last_anchor_emit >= 0.06)
        {
            self.last_anchor_emit = now_sec;
            if self.show_speech
                && let Some((bx, by)) = self.camera.project_screen(self.bifang.pos + Vec3::new(0.0, 0.96, 0.0))
            {
                frame.emit("bubbleAnchor", json!({ "x": bx, "y": by }));
            }
            if in_cabin {
                if self.had_agent_markers {
                    self.had_agent_markers = false;
                    frame.emit("agentMarkers", json!({ "agents": [] }));
                }
            } else {
                let markers: Vec<serde_json::Value> = self
                    .bifang
                    .agents
                    .iter()
                    .filter(|a| !a.is_subagent)
                    .filter_map(|a| {
                        let anchor = self.player_avatars.as_ref()
                            .and_then(|_| resident_position(&a.id, a.pos))
                            .map_or(a.pos + Vec3::Y * 0.78, |pos| pos + Vec3::Y * 1.05);
                        let (ax, ay) = self.camera.project_screen(anchor)?;
                        if !(0.03..=0.97).contains(&ax) || !(0.06..=0.96).contains(&ay) {
                            return None;
                        }
                        Some(json!({
                            "id": a.id,
                            "name": a.name,
                            "status": a.status_label,
                            "activity": a.activity,
                            "x": ax,
                            "y": ay,
                        }))
                    })
                    .collect();
                if !markers.is_empty() || self.had_agent_markers {
                    self.had_agent_markers = !markers.is_empty();
                    frame.emit("agentMarkers", json!({ "agents": markers }));
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_community_members_have_a_second_touch_target() {
        let plush = Vec3::new(0.0, 0.0, 0.0);
        for id in ["bifang", "community:staff", "community:job:1"] {
            assert!(resident_position(id, plush).is_none());
        }
        let pos = resident_position("community:alice", plush).unwrap();
        assert_eq!(pos, Vec3::new(0.56, nav::sample_walk_y(0.56, 0.22), 0.22));
    }

    #[test]
    fn wgsl_shader_parses_cleanly() {
        let _ = nsh_gpu::wgpu::naga::front::wgsl::parse_str(SHADER_SRC)
            .expect("shader.wgsl should parse cleanly with naga");
    }
}
