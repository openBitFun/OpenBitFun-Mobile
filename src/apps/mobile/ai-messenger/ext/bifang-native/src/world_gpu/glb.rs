//! Zero-dependency GLB 2.0 loader embedding `world_island.glb`.

use bytemuck::{Pod, Zeroable};
use glam::{Mat3, Mat4, Quat, Vec3};
use serde_json::Value;

use super::plush::{ActorVertex, MeshBuilder};

pub const WORLD_ISLAND_GLB: &[u8] = include_bytes!("../../../../world-scene/assets/world_island.glb");
pub const WORLD_CHARACTERS_GLB: &[u8] = include_bytes!("../../../../world-scene/assets/world_characters.glb");

pub struct CharacterMesh {
    pub verts: Vec<ActorVertex>,
    pub indices: Vec<u32>,
}

impl CharacterMesh {
    pub fn append_transformed(&self, xf: Mat4, mb: &mut MeshBuilder) {
        if self.verts.is_empty() || self.indices.is_empty() {
            return;
        }
        let nm = Mat3::from_mat4(xf).inverse().transpose();
        let base = mb.verts.len() as u32;
        mb.verts.reserve(self.verts.len());
        mb.indices.reserve(self.indices.len());
        for v in &self.verts {
            let wp = xf.transform_point3(Vec3::from_array(v.pos));
            let wn = (nm * Vec3::from_array(v.normal)).normalize_or(Vec3::Y);
            mb.verts.push(ActorVertex {
                pos: wp.to_array(),
                normal: wn.to_array(),
                color: v.color,
                mat: v.mat,
            });
        }
        for &idx in &self.indices {
            mb.indices.push(base + idx);
        }
    }
}

pub struct CharacterLibrary {
    pub plush_whale: CharacterMesh,
    pub plush_dragon: CharacterMesh,
    pub plush_scholar: CharacterMesh,
    pub plush_starcat: CharacterMesh,
}

impl CharacterMesh {
    fn empty() -> Self {
        Self { verts: Vec::new(), indices: Vec::new() }
    }
}

fn split_glb_chunks(bytes: &[u8]) -> Result<(Value, &'_[u8]), String> {
    if bytes.len() < 20 {
        return Err("GLB too short".into());
    }
    if read_u32_le(bytes, 0) != Some(0x4654_6C67) {
        return Err("invalid GLB magic".into());
    }
    let version = read_u32_le(bytes, 4).unwrap_or(0);
    if version != 2 {
        return Err(format!("unsupported GLB version {version}"));
    }
    let total_len = read_u32_le(bytes, 8).unwrap_or(0) as usize;
    let mut off = 12usize;
    let mut json_slice: Option<&[u8]> = None;
    let mut bin_slice: Option<&[u8]> = None;
    while off + 8 <= total_len.min(bytes.len()) {
        let chunk_len = read_u32_le(bytes, off).unwrap_or(0) as usize;
        let chunk_type = read_u32_le(bytes, off + 4).unwrap_or(0);
        let start = off + 8;
        let end = start + chunk_len;
        if end > bytes.len() {
            return Err("truncated GLB chunk".into());
        }
        match chunk_type {
            0x4E4F_534A => json_slice = Some(&bytes[start..end]),
            0x004E_4942 => bin_slice = Some(&bytes[start..end]),
            _ => {}
        }
        off = end;
    }
    let json_bytes = json_slice.ok_or_else(|| "missing GLB JSON chunk".to_string())?;
    let bin = bin_slice.ok_or_else(|| "missing GLB BIN chunk".to_string())?;
    let gltf: Value = serde_json::from_slice(json_bytes).map_err(|e| format!("GLB JSON parse: {e}"))?;
    Ok((gltf, bin))
}

pub fn parse_character_library() -> Result<CharacterLibrary, String> {
    let (gltf, bin) = split_glb_chunks(WORLD_CHARACTERS_GLB)?;
    let nodes = gltf["nodes"].as_array().ok_or_else(|| "characters missing nodes".to_string())?;
    let meshes = gltf["meshes"].as_array().ok_or_else(|| "characters missing meshes".to_string())?;
    let materials = gltf.get("materials").and_then(Value::as_array);

    let mut lib = CharacterLibrary {
        plush_whale: CharacterMesh::empty(),
        plush_dragon: CharacterMesh::empty(),
        plush_scholar: CharacterMesh::empty(),
        plush_starcat: CharacterMesh::empty(),
    };

    for node in nodes {
        let name = node.get("name").and_then(Value::as_str).unwrap_or("");
        let Some(mesh_idx) = node.get("mesh").and_then(Value::as_u64).map(|i| i as usize) else {
            continue;
        };
        let Some(prims) = meshes.get(mesh_idx).and_then(|m| m.get("primitives")).and_then(Value::as_array) else {
            continue;
        };
        let world = node_local_matrix(node);
        let nm = Mat3::from_mat4(world).inverse().transpose();

        let target = if name.starts_with("PlushAcc_Whale") {
            &mut lib.plush_whale
        } else if name.starts_with("PlushAcc_Dragon") {
            &mut lib.plush_dragon
        } else if name.starts_with("PlushAcc_Scholar") {
            &mut lib.plush_scholar
        } else if name.starts_with("PlushAcc_Starcat") {
            &mut lib.plush_starcat
        } else {
            continue;
        };

        for prim in prims {
            let attrs = &prim["attributes"];
            let Some(pos_idx) = attrs.get("POSITION").and_then(Value::as_u64) else {
                continue;
            };
            let pos_view = AccessorView::from_index(&gltf, bin, pos_idx as usize)?;
            let norm_view = attrs
                .get("NORMAL")
                .and_then(Value::as_u64)
                .and_then(|i| AccessorView::from_index(&gltf, bin, i as usize).ok());
            let mut base_color = [0.85f32, 0.85, 0.85];
            let mut rough = 0.55f32;
            let mut metal = 0.0f32;
            let mut emissive = 0.0f32;
            if let (Some(mats), Some(mi)) = (materials, prim.get("material").and_then(Value::as_u64)) {
                if let Some(mat) = mats.get(mi as usize) {
                    if let Some(pbr) = mat.get("pbrMetallicRoughness") {
                        if let Some(bc) = pbr.get("baseColorFactor").and_then(Value::as_array) {
                            if bc.len() >= 3 {
                                base_color = [
                                    bc[0].as_f64().unwrap_or(0.85) as f32,
                                    bc[1].as_f64().unwrap_or(0.85) as f32,
                                    bc[2].as_f64().unwrap_or(0.85) as f32,
                                ];
                            }
                        }
                        if let Some(r) = pbr.get("roughnessFactor").and_then(Value::as_f64) {
                            rough = r as f32;
                        }
                        if let Some(mt) = pbr.get("metallicFactor").and_then(Value::as_f64) {
                            metal = mt as f32;
                        }
                    }
                    if let Some(em) = mat.get("emissiveFactor").and_then(Value::as_array) {
                        if em.len() >= 3 {
                            let peak = (em[0].as_f64().unwrap_or(0.0) as f32)
                                .max(em[1].as_f64().unwrap_or(0.0) as f32)
                                .max(em[2].as_f64().unwrap_or(0.0) as f32);
                            if peak > 0.01 {
                                emissive = peak.min(1.0);
                            }
                        }
                    }
                }
            }
            let base = target.verts.len() as u32;
            for i in 0..pos_view.count {
                let p = world.transform_point3(pos_view.vec3(i));
                let n = norm_view
                    .as_ref()
                    .map(|nv| (nm * nv.vec3(i)).normalize_or(Vec3::Y))
                    .unwrap_or(Vec3::Y);
                target.verts.push(ActorVertex {
                    pos: p.to_array(),
                    normal: n.to_array(),
                    color: [base_color[0], base_color[1], base_color[2], emissive],
                    mat: [rough, metal, 0.16, 0.0],
                });
            }
            if let Some(idx_acc) = prim.get("indices").and_then(Value::as_u64) {
                let iv = AccessorView::from_index(&gltf, bin, idx_acc as usize)?;
                for i in 0..iv.count {
                    target.indices.push(base + iv.index(i));
                }
            } else {
                for i in 0..pos_view.count as u32 {
                    target.indices.push(base + i);
                }
            }
        }
    }
    Ok(lib)
}

pub const MATERIAL_COUNT: usize = 20;

pub const MATERIAL_NAMES: [&str; MATERIAL_COUNT] = [
    "M_FoliageA",
    "M_Trunk",
    "M_FoliageB",
    "M_PathStone",
    "M_WoodDark",
    "M_MetalTrim",
    "M_RoofTile",
    "M_FabricAccent",
    "M_WoodWarm",
    "M_PlasterWall",
    "M_Cliff",
    "M_LanternGlow",
    "M_Grass",
    "M_Sand",
    "M_PlazaStone",
    "M_MonitorFrame",
    "M_WindowGlow",
    "M_GlassTint",
    "M_HoloAccent",
    "M_DeskSurface",
];

pub const MAT_GLASS_TINT: u32 = 17;

pub fn material_id_by_name(name: &str) -> u32 {
    MATERIAL_NAMES
        .iter()
        .position(|n| *n == name)
        .unwrap_or(0) as u32
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct IslandVertex {
    pub pos: [f32; 3],
    pub normal: [f32; 3],
    pub uv: [f32; 2],
    pub ao: [f32; 3],
    pub mat_id: u32,
}

pub struct ParsedIsland {
    pub opaque_vertices: Vec<IslandVertex>,
    pub opaque_indices: Vec<u32>,
    pub shadow_indices: Vec<u32>,
    pub glass_vertices: Vec<IslandVertex>,
    pub glass_indices: Vec<u32>,
    pub rowboat_vertices: Vec<IslandVertex>,
    pub rowboat_indices: Vec<u32>,
    pub rowboat_origin: Vec3,
    pub materials_seen: [bool; MATERIAL_COUNT],
}

fn read_u32_le(bytes: &[u8], offset: usize) -> Option<u32> {
    let slice = bytes.get(offset..offset + 4)?;
    Some(u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn node_local_matrix(node: &Value) -> Mat4 {
    if let Some(m) = node.get("matrix").and_then(Value::as_array) {
        if m.len() == 16 {
            let mut cols = [0.0f32; 16];
            for (i, v) in m.iter().enumerate() {
                cols[i] = v.as_f64().unwrap_or(0.0) as f32;
            }
            return Mat4::from_cols_array(&cols);
        }
    }
    let t = node
        .get("translation")
        .and_then(Value::as_array)
        .filter(|a| a.len() == 3)
        .map(|a| {
            Vec3::new(
                a[0].as_f64().unwrap_or(0.0) as f32,
                a[1].as_f64().unwrap_or(0.0) as f32,
                a[2].as_f64().unwrap_or(0.0) as f32,
            )
        })
        .unwrap_or(Vec3::ZERO);
    let r = node
        .get("rotation")
        .and_then(Value::as_array)
        .filter(|a| a.len() == 4)
        .map(|a| {
            Quat::from_xyzw(
                a[0].as_f64().unwrap_or(0.0) as f32,
                a[1].as_f64().unwrap_or(0.0) as f32,
                a[2].as_f64().unwrap_or(0.0) as f32,
                a[3].as_f64().unwrap_or(1.0) as f32,
            )
            .normalize()
        })
        .unwrap_or(Quat::IDENTITY);
    let s = node
        .get("scale")
        .and_then(Value::as_array)
        .filter(|a| a.len() == 3)
        .map(|a| {
            Vec3::new(
                a[0].as_f64().unwrap_or(1.0) as f32,
                a[1].as_f64().unwrap_or(1.0) as f32,
                a[2].as_f64().unwrap_or(1.0) as f32,
            )
        })
        .unwrap_or(Vec3::ONE);
    Mat4::from_scale_rotation_translation(s, r, t)
}

struct AccessorView<'a> {
    bin: &'a [u8],
    offset: usize,
    stride: usize,
    count: usize,
    component_type: u32,
}

impl<'a> AccessorView<'a> {
    fn from_index(gltf: &Value, bin: &'a [u8], accessor_idx: usize) -> Result<Self, String> {
        let acc = gltf["accessors"]
            .get(accessor_idx)
            .ok_or_else(|| format!("missing accessor {accessor_idx}"))?;
        let bv_idx = acc["bufferView"]
            .as_u64()
            .ok_or_else(|| format!("accessor {accessor_idx} missing bufferView"))?
            as usize;
        let bv = gltf["bufferViews"]
            .get(bv_idx)
            .ok_or_else(|| format!("missing bufferView {bv_idx}"))?;
        let bv_offset = bv.get("byteOffset").and_then(Value::as_u64).unwrap_or(0) as usize;
        let acc_offset = acc.get("byteOffset").and_then(Value::as_u64).unwrap_or(0) as usize;
        let count = acc["count"]
            .as_u64()
            .ok_or_else(|| format!("accessor {accessor_idx} missing count"))? as usize;
        let component_type = acc["componentType"].as_u64().unwrap_or(0) as u32;
        let default_stride = match (acc["type"].as_str().unwrap_or(""), component_type) {
            ("SCALAR", 5123) => 2,
            ("SCALAR", 5125) => 4,
            ("VEC2", 5126) => 8,
            ("VEC3", 5126) => 12,
            ("VEC4", 5126) => 16,
            ("VEC4", 5123) => 8,
            ("VEC4", 5121) => 4,
            _ => return Err(format!("unsupported accessor type/comp for {accessor_idx}")),
        };
        let stride = bv
            .get("byteStride")
            .and_then(Value::as_u64)
            .map(|s| s as usize)
            .unwrap_or(default_stride);
        Ok(Self {
            bin,
            offset: bv_offset + acc_offset,
            stride,
            count,
            component_type,
        })
    }

    fn f32_at(&self, byte_off: usize) -> f32 {
        let s = &self.bin[byte_off..byte_off + 4];
        f32::from_le_bytes([s[0], s[1], s[2], s[3]])
    }

    fn u16_at(&self, byte_off: usize) -> u16 {
        let s = &self.bin[byte_off..byte_off + 2];
        u16::from_le_bytes([s[0], s[1]])
    }

    fn vec2(&self, i: usize) -> [f32; 2] {
        let o = self.offset + i * self.stride;
        [self.f32_at(o), self.f32_at(o + 4)]
    }

    fn vec3(&self, i: usize) -> Vec3 {
        let o = self.offset + i * self.stride;
        Vec3::new(self.f32_at(o), self.f32_at(o + 4), self.f32_at(o + 8))
    }

    fn color3(&self, i: usize) -> [f32; 3] {
        let o = self.offset + i * self.stride;
        match self.component_type {
            5123 => [
                self.u16_at(o) as f32 / 65535.0,
                self.u16_at(o + 2) as f32 / 65535.0,
                self.u16_at(o + 4) as f32 / 65535.0,
            ],
            5121 => [
                self.bin[o] as f32 / 255.0,
                self.bin[o + 1] as f32 / 255.0,
                self.bin[o + 2] as f32 / 255.0,
            ],
            5126 => [self.f32_at(o), self.f32_at(o + 4), self.f32_at(o + 8)],
            _ => [1.0, 1.0, 1.0],
        }
    }

    fn index(&self, i: usize) -> u32 {
        let o = self.offset + i * self.stride;
        match self.component_type {
            5123 => self.u16_at(o) as u32,
            5125 => read_u32_le(self.bin, o).unwrap_or(0),
            5121 => self.bin[o] as u32,
            _ => 0,
        }
    }
}

pub fn parse_world_island() -> Result<ParsedIsland, String> {
    parse_glb(WORLD_ISLAND_GLB)
}

pub fn parse_glb(bytes: &[u8]) -> Result<ParsedIsland, String> {
    if bytes.len() < 20 {
        return Err("GLB too short".into());
    }
    if read_u32_le(bytes, 0) != Some(0x4654_6C67) {
        return Err("invalid GLB magic".into());
    }
    let version = read_u32_le(bytes, 4).unwrap_or(0);
    if version != 2 {
        return Err(format!("unsupported GLB version {version}"));
    }
    let total_len = read_u32_le(bytes, 8).unwrap_or(0) as usize;
    let mut cursor = 12usize;
    let mut json_slice: Option<&[u8]> = None;
    let mut bin_slice: Option<&[u8]> = None;
    while cursor + 8 <= bytes.len().min(total_len) {
        let chunk_len = read_u32_le(bytes, cursor).unwrap_or(0) as usize;
        let chunk_type = read_u32_le(bytes, cursor + 4).unwrap_or(0);
        let data_start = cursor + 8;
        let data_end = data_start + chunk_len;
        if data_end > bytes.len() {
            return Err("truncated GLB chunk".into());
        }
        match chunk_type {
            0x4E4F_534A => json_slice = Some(&bytes[data_start..data_end]),
            0x004E_4942 => bin_slice = Some(&bytes[data_start..data_end]),
            _ => {}
        }
        cursor = data_end;
    }

    let json_bytes = json_slice.ok_or("GLB missing JSON chunk")?;
    let bin = bin_slice.ok_or("GLB missing BIN chunk")?;
    let gltf: Value =
        serde_json::from_slice(json_bytes).map_err(|e| format!("GLB JSON parse error: {e}"))?;

    let mut mat_map = Vec::new();
    if let Some(mats) = gltf.get("materials").and_then(Value::as_array) {
        for m in mats {
            let name = m.get("name").and_then(Value::as_str).unwrap_or("");
            mat_map.push(material_id_by_name(name));
        }
    }

    let nodes = gltf["nodes"]
        .as_array()
        .ok_or("GLB missing nodes array")?;
    let meshes = gltf["meshes"]
        .as_array()
        .ok_or("GLB missing meshes array")?;

    let mut out = ParsedIsland {
        opaque_vertices: Vec::with_capacity(48_000),
        opaque_indices: Vec::with_capacity(96_000),
        shadow_indices: Vec::with_capacity(64_000),
        glass_vertices: Vec::with_capacity(512),
        glass_indices: Vec::with_capacity(1024),
        rowboat_vertices: Vec::with_capacity(1024),
        rowboat_indices: Vec::with_capacity(2048),
        rowboat_origin: Vec3::new(0.0, -0.26, 0.0),
        materials_seen: [false; MATERIAL_COUNT],
    };

    fn visit_node(
        node_idx: usize,
        parent: Mat4,
        parent_is_boat: bool,
        parent_is_terrain: bool,
        gltf: &Value,
        bin: &[u8],
        nodes: &[Value],
        meshes: &[Value],
        mat_map: &[u32],
        out: &mut ParsedIsland,
    ) -> Result<(), String> {
        let node = nodes
            .get(node_idx)
            .ok_or_else(|| format!("missing node {node_idx}"))?;
        let name = node.get("name").and_then(Value::as_str).unwrap_or("");
        let is_boat = parent_is_boat || name == "Prop_Rowboat";
        let is_terrain = parent_is_terrain || name == "Terrain_Island";
        let local = node_local_matrix(node);
        let world = parent * local;

        if name == "Prop_Rowboat" {
            out.rowboat_origin = world.transform_point3(Vec3::ZERO);
        }

        if let Some(mesh_idx) = node.get("mesh").and_then(Value::as_u64) {
            let mesh = meshes
                .get(mesh_idx as usize)
                .ok_or_else(|| format!("missing mesh {mesh_idx}"))?;
            let target_mat = if is_boat {
                // Keep rowboat vertices centered around its local origin (with rotation/scale applied).
                let mut m = world;
                m.w_axis = glam::Vec4::new(
                    m.w_axis.x - out.rowboat_origin.x,
                    m.w_axis.y - out.rowboat_origin.y,
                    m.w_axis.z - out.rowboat_origin.z,
                    1.0,
                );
                m
            } else {
                world
            };
            let normal_mat = Mat3::from_mat4(target_mat).inverse().transpose();

            if let Some(prims) = mesh.get("primitives").and_then(Value::as_array) {
                for prim in prims {
                    let attrs = &prim["attributes"];
                    let pos_idx = attrs["POSITION"]
                        .as_u64()
                        .ok_or("primitive missing POSITION")?
                        as usize;
                    let pos_acc = AccessorView::from_index(gltf, bin, pos_idx)?;
                    let norm_acc = match attrs.get("NORMAL").and_then(Value::as_u64) {
                        Some(i) => Some(AccessorView::from_index(gltf, bin, i as usize)?),
                        None => None,
                    };
                    let uv_acc = match attrs.get("TEXCOORD_0").and_then(Value::as_u64) {
                        Some(i) => Some(AccessorView::from_index(gltf, bin, i as usize)?),
                        None => None,
                    };
                    let col_acc = match attrs.get("COLOR_0").and_then(Value::as_u64) {
                        Some(i) => Some(AccessorView::from_index(gltf, bin, i as usize)?),
                        None => None,
                    };
                    let mat_id = prim
                        .get("material")
                        .and_then(Value::as_u64)
                        .and_then(|i| mat_map.get(i as usize).copied())
                        .unwrap_or(0);
                    if (mat_id as usize) < MATERIAL_COUNT {
                        out.materials_seen[mat_id as usize] = true;
                    }

                    let is_opaque_target = !is_boat && mat_id != MAT_GLASS_TINT;
                    let cast_shadow = is_opaque_target
                        && !is_terrain
                        && !matches!(mat_id, 11 | 16 | 17 | 18);
                    let (verts, idxs) = if is_boat {
                        (&mut out.rowboat_vertices, &mut out.rowboat_indices)
                    } else if mat_id == MAT_GLASS_TINT {
                        (&mut out.glass_vertices, &mut out.glass_indices)
                    } else {
                        (&mut out.opaque_vertices, &mut out.opaque_indices)
                    };

                    let base = verts.len() as u32;
                    for i in 0..pos_acc.count {
                        let p = target_mat.transform_point3(pos_acc.vec3(i));
                        let n = norm_acc
                            .as_ref()
                            .map(|a| (normal_mat * a.vec3(i)).normalize_or(Vec3::Y))
                            .unwrap_or(Vec3::Y);
                        let uv = uv_acc.as_ref().map(|a| a.vec2(i)).unwrap_or([0.0, 0.0]);
                        let ao = col_acc
                            .as_ref()
                            .map(|a| a.color3(i))
                            .unwrap_or([1.0, 1.0, 1.0]);
                        verts.push(IslandVertex {
                            pos: p.to_array(),
                            normal: n.to_array(),
                            uv,
                            ao,
                            mat_id,
                        });
                    }
                    if let Some(indices_idx) = prim.get("indices").and_then(Value::as_u64) {
                        let idx_acc = AccessorView::from_index(gltf, bin, indices_idx as usize)?;
                        for i in 0..idx_acc.count {
                            let idx = base + idx_acc.index(i);
                            idxs.push(idx);
                            if cast_shadow {
                                out.shadow_indices.push(idx);
                            }
                        }
                    } else {
                        for i in 0..pos_acc.count as u32 {
                            let idx = base + i;
                            idxs.push(idx);
                            if cast_shadow {
                                out.shadow_indices.push(idx);
                            }
                        }
                    }
                }
            }
        }

        if let Some(children) = node.get("children").and_then(Value::as_array) {
            for c in children {
                if let Some(ci) = c.as_u64() {
                    visit_node(
                        ci as usize,
                        world,
                        is_boat,
                        is_terrain,
                        gltf,
                        bin,
                        nodes,
                        meshes,
                        mat_map,
                        out,
                    )?;
                }
            }
        }
        Ok(())
    }

    let scene_idx = gltf.get("scene").and_then(Value::as_u64).unwrap_or(0) as usize;
    if let Some(roots) = gltf["scenes"]
        .get(scene_idx)
        .and_then(|s| s.get("nodes"))
        .and_then(Value::as_array)
    {
        for r in roots {
            if let Some(ri) = r.as_u64() {
                visit_node(
                    ri as usize,
                    Mat4::IDENTITY,
                    false,
                    false,
                    &gltf,
                    bin,
                    nodes,
                    meshes,
                    &mat_map,
                    &mut out,
                )?;
            }
        }
    }

    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_embedded_world_island_glb() {
        let island = parse_world_island().expect("world_island.glb should parse");
        assert!(
            island.opaque_vertices.len() > 10_000,
            "expected >10k opaque verts, got {}",
            island.opaque_vertices.len()
        );
        assert!(!island.opaque_indices.is_empty());
        assert!(
            !island.shadow_indices.is_empty() && island.shadow_indices.len() < island.opaque_indices.len(),
            "shadow_indices should exclude terrain/emissive meshes"
        );
        assert!(!island.rowboat_vertices.is_empty(), "Prop_Rowboat missing");
        assert!(
            island.materials_seen.iter().filter(|s| **s).count() >= 18,
            "expected nearly all 20 materials"
        );
        assert!(island
            .opaque_vertices
            .iter()
            .all(|v| v.pos.iter().all(|c| c.is_finite()) && v.normal.iter().all(|c| c.is_finite())));
    }

    #[test]
    fn parses_embedded_world_characters_glb() {
        let lib = parse_character_library().expect("world_characters.glb should parse");
        for (name, mesh) in [
            ("plush_whale", &lib.plush_whale),
            ("plush_dragon", &lib.plush_dragon),
            ("plush_scholar", &lib.plush_scholar),
            ("plush_starcat", &lib.plush_starcat),
        ] {
            assert!(mesh.verts.len() > 100, "{name} too few verts: {}", mesh.verts.len());
            assert!(!mesh.indices.is_empty() && mesh.indices.len() % 3 == 0, "{name} bad indices");
            assert!(mesh.verts.iter().all(|v| v.pos.iter().all(|c| c.is_finite())));
        }
    }
}
