use crate::room::{Room, Scene};
use crate::{groom, motion::Motion};
use nsh_gpu::{
    GpuFrame,
    wgpu::{self as gpu, util::DeviceExt},
};

const DEPTH: gpu::TextureFormat = gpu::TextureFormat::Depth32Float;
const POINT: u64 = 48;
pub(super) const GEOMETRY: &[u8] = include_bytes!("baked/scene.bin");
const TEXTURES: &[&[u8]] = include!("baked/textures.rs");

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
        let materials = std::iter::once(None)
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
            if motion.travel.from.is_none()
                && item.zone != "water"
                && zone != motion.travel.place
            {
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

    pub fn draw(
        &mut self,
        frame: &mut GpuFrame<'_>,
        motion: &Motion,
        room: &Room,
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
            let target = crate::hit::pick(
                &self.scene.pins,
                camera,
                glam::Vec3::from_slice(&data[11]),
                pt,
                motion.travel.place,
            );
            frame.emit("interact", serde_json::json!({"target":target}));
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
