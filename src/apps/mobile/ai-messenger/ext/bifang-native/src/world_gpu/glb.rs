//! Zero-dependency GLB 2.0 loader embedding `world_island.glb`.

use bytemuck::{Pod, Zeroable};
use glam::{Mat3, Mat4, Quat, Vec2, Vec3};
use serde_json::Value;

use super::motion::Pose;
use super::plush::{ActorVertex, MeshBuilder};

pub const WORLD_ISLAND_GLB: &[u8] = include_bytes!("../../../../world-scene/assets/world_island.glb");
pub const WORLD_CABIN_GLB: &[u8] = include_bytes!("../../../../world-scene/assets/world_cabin.glb");
pub const WORLD_CHARACTERS_GLB: &[u8] = include_bytes!("../../../../world-scene/assets/world_characters.glb");
pub const WORLD_PLAYER_AVATARS_GLB: &[u8] = include_bytes!("../../../../world-scene/assets/world_player_avatars.glb");

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ColorSlot {
    Skin,
    SkinWarm,
    Hair,
    HairTie,
    Top,
    Linen,
    Bottom,
    Accent,
    White,
    Shoe,
    Boot,
    Leather,
    Brass,
    EyeOpen,
    EyeStar,
    EyeSclera,
    EyeDark,
    EyeIris,
    IrisLight,
    EyeWhite,
    Mouth,
    Freckle,
    AccPrimary,
    AccTrim,
}

impl ColorSlot {
    pub fn from_material_name(name: &str) -> Self {
        match name {
            "Mat_Skin" => Self::Skin,
            "Mat_SkinWarm" => Self::SkinWarm,
            "Mat_Hair" => Self::Hair,
            "Mat_HairTie" => Self::HairTie,
            "Mat_Top" => Self::Top,
            "Mat_Linen" => Self::Linen,
            "Mat_Bottom" => Self::Bottom,
            "Mat_Accent" => Self::Accent,
            "Mat_White" => Self::White,
            "Mat_Shoe" => Self::Shoe,
            "Mat_Boot" => Self::Boot,
            "Mat_Leather" => Self::Leather,
            "Mat_Brass" => Self::Brass,
            "Mat_EyeOpen" => Self::EyeOpen,
            "Mat_EyeStar" => Self::EyeStar,
            "Mat_EyeSclera" => Self::EyeSclera,
            "Mat_EyeDark" => Self::EyeDark,
            "Mat_EyeIris" => Self::EyeIris,
            "Mat_IrisLight" => Self::IrisLight,
            "Mat_EyeWhite" => Self::EyeWhite,
            "Mat_Mouth" => Self::Mouth,
            "Mat_Freckle" => Self::Freckle,
            "Mat_AccPrimary" => Self::AccPrimary,
            "Mat_AccTrim" => Self::AccTrim,
            _ => Self::White,
        }
    }
}

/// Resolved linear RGB + PBR material tuple per semantic slot:
/// `(linear_rgb, emissive, roughness, metallic, clearcoat)`.
#[derive(Clone, Copy, Debug)]
pub struct AvatarPalette {
    pub skin: Vec3,
    pub skin_warm: Vec3,
    pub hair: Vec3,
    pub hair_tie: Vec3,
    pub top: Vec3,
    pub bottom: Vec3,
    pub accent: Vec3,
    pub white: Vec3,
    pub shoe: Vec3,
    pub brass: Vec3,
    pub eye_sclera: Vec3,
    pub eye_dark: Vec3,
    pub eye_iris: Vec3,
    pub iris_light: Vec3,
    pub eye_white: Vec3,
    pub mouth: Vec3,
    pub acc_primary: Vec3,
    pub acc_trim: Vec3,
}

impl AvatarPalette {
    pub fn resolve(&self, slot: ColorSlot) -> (Vec3, f32, f32, f32, f32) {
        match slot {
            ColorSlot::Skin => (self.skin, 0.055, 0.68, 0.0, 0.06),
            ColorSlot::SkinWarm => (self.skin_warm, 0.040, 0.72, 0.0, 0.05),
            ColorSlot::Hair => (self.hair, 0.0, 0.44, 0.0, 0.22),
            ColorSlot::HairTie => (self.hair_tie, 0.0, 0.52, 0.0, 0.14),
            ColorSlot::Top | ColorSlot::Linen => (self.top, 0.0, 0.78, 0.0, 0.03),
            ColorSlot::Bottom => (self.bottom, 0.0, 0.80, 0.0, 0.02),
            ColorSlot::Accent => (self.accent, 0.0, 0.62, 0.0, 0.08),
            ColorSlot::White => (self.white, 0.0, 0.74, 0.0, 0.04),
            ColorSlot::Boot => (self.top, 0.0, 0.52, 0.0, 0.18),
            ColorSlot::Shoe => (self.shoe, 0.0, 0.52, 0.0, 0.18),
            ColorSlot::Leather => (self.shoe * 1.55 + Vec3::new(0.07, 0.03, 0.012), 0.0, 0.57, 0.0, 0.08),
            ColorSlot::Brass => (self.brass, 0.0, 0.28, 0.80, 0.28),
            ColorSlot::EyeOpen | ColorSlot::EyeStar => (self.eye_iris, 0.0, 0.2, 0.0, 0.0),
            ColorSlot::EyeSclera => (self.eye_sclera, 0.12, 0.20, 0.0, 0.35),
            ColorSlot::EyeDark => (self.eye_dark, 0.0, 0.14, 0.0, 0.64),
            ColorSlot::EyeIris => (self.eye_iris, 0.10, 0.14, 0.0, 0.62),
            ColorSlot::IrisLight => (self.iris_light, 0.22, 0.14, 0.0, 0.65),
            ColorSlot::EyeWhite => (self.eye_white, 0.34, 0.10, 0.0, 0.42),
            ColorSlot::Mouth => (self.mouth, 0.0, 0.56, 0.0, 0.10),
            ColorSlot::Freckle => (self.skin_warm * 0.56, 0.0, 0.8, 0.0, 0.0),
            ColorSlot::AccPrimary => (self.acc_primary, 0.0, 0.74, 0.0, 0.04),
            ColorSlot::AccTrim => (self.acc_trim, 0.0, 0.60, 0.0, 0.10),
        }
    }
}

pub struct ModularVertex {
    pub pos: [f32; 3],
    pub normal: [f32; 3],
    pub ao: f32,
    // Signed cloth relief or the comb coordinate across a hair lock.
    pub flow: f32,
    pub slot: ColorSlot,
}

pub struct ModularPart {
    pub pivot: Vec3,
    pub verts: Vec<ModularVertex>,
    pub indices: Vec<u32>,
    // Face meshes only. Depth offsets from the open eye to a blink or squint.
    lid_depths: Vec<Vec2>,
}

impl ModularPart {
    pub fn empty() -> Self {
        Self { pivot: Vec3::ZERO, verts: Vec::new(), indices: Vec::new(), lid_depths: Vec::new() }
    }

    pub fn append_tinted(&self, xf: Mat4, palette: &AvatarPalette, mb: &mut MeshBuilder) {
        self.append_posed(xf, palette, mb, Pose::Rest);
    }

    pub fn append_posed(
        &self, xf: Mat4, palette: &AvatarPalette, mb: &mut MeshBuilder, pose: Pose<'_>,
    ) {
        if self.verts.is_empty() || self.indices.is_empty() {
            return;
        }
        let (closure, smile, gaze) = match pose {
            Pose::Face { blink, smile, gaze } => (blink, smile, gaze),
            _ => (0.0, 0.0, Vec2::ZERO),
        };
        let nm = Mat3::from_mat4(xf).inverse().transpose();
        let base = mb.verts.len() as u32;
        mb.verts.reserve(self.verts.len());
        mb.indices.reserve(self.indices.len());
        for (i, v) in self.verts.iter().enumerate() {
            let mut local = Vec3::from_array(v.pos);
            let (mut col, mut em, rough, metal, coat) = palette.resolve(v.slot);
            // Negative flags select avatar shaders. Their spare PBR fields carry part-local coordinates.
            // They stay fixed to the head through breathing, turns and peer scaling.
            let mat = match v.slot {
                ColorSlot::EyeOpen | ColorSlot::EyeStar
                | ColorSlot::EyeSclera | ColorSlot::EyeDark | ColorSlot::EyeIris
                | ColorSlot::IrisLight | ColorSlot::EyeWhite => {
                    if closure > 0.0 {
                        let dx = (local.x.abs() - 0.084) / 0.044;
                        // Ordinary blinks dip at the centre. A smile arches the lid upwards.
                        let lid = 0.147 + 0.012 * dx * dx + smile * (0.030 - 0.034 * dx * dx);
                        let depth = self.lid_depths[i];
                        let weight = closure * 0.90;
                        local.y += (lid - local.y) * weight;
                        local.z += (depth.x + (depth.y - depth.x) * smile) * weight;
                        let fade = (closure * 2.0 - 1.0).max(0.0);
                        col = col.lerp(palette.eye_dark, fade);
                        em *= 1.0 - fade;
                    }
                    if matches!(v.slot, ColorSlot::EyeOpen | ColorSlot::EyeStar) {
                        // Use the SAME lateral offset in both eyes. The corneal
                        // patch stays anchored while its iris moves under the lid.
                        let star = v.slot == ColorSlot::EyeStar;
                        let center = Vec2::new(local.x.signum() * 0.081, 0.160) + gaze;
                        let uv = local.truncate() - center;
                        [closure, uv.x, uv.y, if star { -11.0 } else { -10.0 }]
                    } else if matches!(v.slot, ColorSlot::EyeIris | ColorSlot::IrisLight) {
                        col = palette.eye_iris.lerp(palette.eye_dark, closure * closure);
                        em = 0.0;
                        [1.0 - closure, local.x, v.pos[1], -4.0]
                    } else {
                        [rough, metal, coat, -5.0]
                    }
                }
                ColorSlot::Shoe | ColorSlot::Boot | ColorSlot::Leather => [local.z, local.x, local.y, -7.0],
                ColorSlot::Freckle => [rough, metal, coat, -5.0],
                ColorSlot::Mouth => {
                    // Widen the smile and lift the corners along the curved cheeks.
                    let lift = smile * (0.010 * (local.x / 0.025).powi(2) - 0.002);
                    local.x *= 1.0 + 0.35 * smile;
                    local.y += lift;
                    local.z += 0.60 * lift - smile * local.x * local.x;
                    [rough, v.pos[0], v.pos[1], -6.0]
                }
                ColorSlot::Hair => {
                    // On a face mesh this slot is the eyebrow. Raise the
                    // outer end a little during a greeting or sideways glance.
                    if matches!(pose, Pose::Face { .. }) {
                        let lift = 0.007 * smile + 0.54 * gaze.x * local.x.signum() + 0.25 * gaze.y;
                        local.y += lift;
                        local.z -= 0.10 * lift;
                    }
                    [v.flow, local.x, local.y, -2.0]
                }
                ColorSlot::Skin | ColorSlot::SkinWarm => {
                    if let Pose::Head(shadow) = &pose {
                        // Soft occlusion from the selected fringe. Transmitted
                        // red light keeps the hairline warm on all skin tones.
                        col *= Vec3::ONE - Vec3::new(0.34, 0.49, 0.46) * shadow[i];
                        if v.slot == ColorSlot::SkinWarm && local.x.abs() < 0.02 {
                            // Give the nose a warm underside without tinting the ears.
                            let underside = (0.5 - v.normal[1]).clamp(0.0, 1.0);
                            col *= Vec3::ONE - Vec3::new(0.46, 0.55, 0.54) * underside;
                        }
                    }
                    [local.z, local.x, local.y, -3.0]
                }
                // Knit and linen use the non-emissive alpha channel for a
                // continuous paint mask. The values move with the vertices.
                ColorSlot::Linen | ColorSlot::Top | ColorSlot::Bottom
                | ColorSlot::White | ColorSlot::AccPrimary => {
                    em = v.flow;
                    let flag = if v.slot == ColorSlot::Linen { -8.0 } else { -1.0 };
                    [local.z, local.x, local.y + self.pivot.y, flag]
                }
                ColorSlot::Accent | ColorSlot::AccTrim | ColorSlot::HairTie => {
                    [local.z, local.x, local.y + self.pivot.y, -9.0]
                }
                _ => [rough, metal, coat, 0.0],
            };
            let (posed, normal) = pose.deform(local, Vec3::from_array(v.normal));
            let wp = xf.transform_point3(posed);
            let wn = (nm * normal).normalize_or(Vec3::Y);
            let c = col * v.ao;
            mb.verts.push(ActorVertex {
                pos: wp.to_array(),
                normal: wn.to_array(),
                color: [c.x, c.y, c.z, em],
                mat,
            });
        }
        for &idx in &self.indices {
            mb.indices.push(base + idx);
        }
    }
}

pub struct OutfitParts {
    pub torso: ModularPart,
    pub arm_l: ModularPart,
    pub arm_r: ModularPart,
    pub leg_l: ModularPart,
    pub leg_r: ModularPart,
}

impl OutfitParts {
    fn empty() -> Self {
        Self {
            torso: ModularPart::empty(),
            arm_l: ModularPart::empty(),
            arm_r: ModularPart::empty(),
            leg_l: ModularPart::empty(),
            leg_r: ModularPart::empty(),
        }
    }
}

/// Modular avatar meshes. Their order corresponds to the style indices in player.rs.
pub struct PlayerAvatarLibrary {
    pub head_base: ModularPart,
    pub fringe_shadows: [Vec<f32>; 8],
    pub faces: [ModularPart; 6],
    pub hairs: [ModularPart; 8],
    pub outfits: [OutfitParts; 8],
    pub accessories: [ModularPart; 7],
}

pub fn parse_player_avatars() -> Result<PlayerAvatarLibrary, String> {
    let (gltf, bin) = split_glb_chunks(WORLD_PLAYER_AVATARS_GLB)?;
    let nodes = gltf["nodes"].as_array().ok_or_else(|| "avatars missing nodes".to_string())?;
    let meshes = gltf["meshes"].as_array().ok_or_else(|| "avatars missing meshes".to_string())?;

    let mut mat_slots: Vec<ColorSlot> = Vec::new();
    if let Some(mats) = gltf.get("materials").and_then(Value::as_array) {
        for m in mats {
            let name = m.get("name").and_then(Value::as_str).unwrap_or("");
            mat_slots.push(ColorSlot::from_material_name(name));
        }
    }

    let mut lib = PlayerAvatarLibrary {
        head_base: ModularPart::empty(),
        fringe_shadows: std::array::from_fn(|_| Vec::new()),
        faces: std::array::from_fn(|_| ModularPart::empty()),
        hairs: std::array::from_fn(|_| ModularPart::empty()),
        outfits: std::array::from_fn(|_| OutfitParts::empty()),
        accessories: std::array::from_fn(|_| ModularPart::empty()),
    };

    for node in nodes {
        let name = node.get("name").and_then(Value::as_str).unwrap_or("");
        let part: &mut ModularPart = match name {
            "Part_Head_Base" => &mut lib.head_base,
            "Part_Face_Classic" => &mut lib.faces[0],
            "Part_Face_Sparkle" => &mut lib.faces[1],
            "Part_Face_Gentle" => &mut lib.faces[2],
            "Part_Face_Sleepy" => &mut lib.faces[3],
            "Part_Face_Button" => &mut lib.faces[4],
            "Part_Face_Freckles" => &mut lib.faces[5],
            "Part_Hair_Bob" => &mut lib.hairs[0],
            "Part_Hair_Fluffy" => &mut lib.hairs[1],
            "Part_Hair_Buns" => &mut lib.hairs[2],
            "Part_Hair_Ponytail" => &mut lib.hairs[3],
            "Part_Hair_Parted" => &mut lib.hairs[4],
            "Part_Hair_Long" => &mut lib.hairs[5],
            "Part_Hair_Twintails" => &mut lib.hairs[6],
            "Part_Hair_Wolf" => &mut lib.hairs[7],
            "Part_Acc_Glasses" => &mut lib.accessories[0],
            "Part_Acc_Beret" => &mut lib.accessories[1],
            "Part_Acc_Sunhat" => &mut lib.accessories[2],
            "Part_Acc_Hairpin" => &mut lib.accessories[3],
            "Part_Acc_Catears" => &mut lib.accessories[4],
            "Part_Acc_Headphones" => &mut lib.accessories[5],
            "Part_Acc_Postcap" => &mut lib.accessories[6],
            other => {
                let Some(rest) = other.strip_prefix("Outfit_") else {
                    continue;
                };
                let Some((outfit_name, limb)) = rest.split_once('_') else {
                    continue;
                };
                let oi = match outfit_name {
                    "Cardigan" => 0,
                    "Hoodie" => 1,
                    "Overalls" => 2,
                    "Sailor" => 3,
                    "Vest" => 4,
                    "Dress" => 5,
                    "Jacket" => 6,
                    "Postman" => 7,
                    _ => continue,
                };
                match limb {
                    "Torso" => &mut lib.outfits[oi].torso,
                    "ArmL" => &mut lib.outfits[oi].arm_l,
                    "ArmR" => &mut lib.outfits[oi].arm_r,
                    "LegL" => &mut lib.outfits[oi].leg_l,
                    "LegR" => &mut lib.outfits[oi].leg_r,
                    _ => continue,
                }
            }
        };

        let Some(mesh_idx) = node.get("mesh").and_then(Value::as_u64).map(|i| i as usize) else {
            continue;
        };
        let Some(prims) = meshes.get(mesh_idx).and_then(|m| m.get("primitives")).and_then(Value::as_array) else {
            continue;
        };

        if let Some(tr) = node.get("translation").and_then(Value::as_array) {
            if tr.len() == 3 {
                part.pivot = Vec3::new(
                    tr[0].as_f64().unwrap_or(0.0) as f32,
                    tr[1].as_f64().unwrap_or(0.0) as f32,
                    tr[2].as_f64().unwrap_or(0.0) as f32,
                );
            }
        }
        for prim in prims {
            let slot = prim
                .get("material")
                .and_then(Value::as_u64)
                .and_then(|i| mat_slots.get(i as usize).copied())
                .unwrap_or(ColorSlot::White);
            let attrs = &prim["attributes"];
            let Some(pos_idx) = attrs.get("POSITION").and_then(Value::as_u64) else {
                continue;
            };
            let pos_view = AccessorView::from_index(&gltf, bin, pos_idx as usize)?;
            let norm_view = attrs
                .get("NORMAL")
                .and_then(Value::as_u64)
                .and_then(|i| AccessorView::from_index(&gltf, bin, i as usize).ok());
            let col_view = attrs
                .get("COLOR_0")
                .and_then(Value::as_u64)
                .and_then(|i| AccessorView::from_index(&gltf, bin, i as usize).ok());
            // These are point attributes. Read in primitive order, including
            // duplicated vertices at material boundaries in the exported GLB.
            let scalar_field = |key: &str| -> Result<AccessorView<'_>, String> {
                let idx = attrs[key].as_u64().ok_or_else(|| format!("{name} missing {key}"))? as usize;
                let field = AccessorView::from_index(&gltf, bin, idx)?;
                if gltf["accessors"][idx]["type"] != "SCALAR"
                    || field.component_type != 5126 || field.count != pos_view.count
                {
                    return Err(format!("{name} malformed {key}"));
                }
                Ok(field)
            };
            if name == "Part_Head_Base" {
                for (id, values) in lib.fringe_shadows.iter_mut().enumerate() {
                    let field = scalar_field(&format!("_FRINGE_{id}"))?;
                    values.extend((0..field.count).map(|i| field.scalar(i)));
                }
            }
            if name.starts_with("Part_Face_") {
                let blink = scalar_field("_BLINK")?;
                let squint = scalar_field("_SQUINT")?;
                part.lid_depths.extend((0..pos_view.count).map(|i| {
                    Vec2::new(blink.scalar(i), squint.scalar(i))
                }));
            }
            let flow = if slot == ColorSlot::Hair && name.starts_with("Part_Hair_") {
                Some(scalar_field("_COMB")?)
            } else if attrs.get("_FOLD").is_some() {
                Some(scalar_field("_FOLD")?)
            } else {
                None
            };
            let base = part.verts.len() as u32;
            for i in 0..pos_view.count {
                let p = pos_view.vec3(i);
                let n = norm_view
                    .as_ref()
                    .map(|nv| nv.vec3(i).normalize_or(Vec3::Y))
                    .unwrap_or(Vec3::Y);
                let ao = col_view
                    .as_ref()
                    .map(|cv| {
                        let c = cv.color3(i);
                        (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]).clamp(0.46, 1.0)
                    })
                    .unwrap_or(1.0);
                part.verts.push(ModularVertex {
                    pos: p.to_array(),
                    normal: n.to_array(),
                    ao,
                    flow: flow.as_ref().map_or(0.0, |field| field.scalar(i)),
                    slot,
                });
            }
            if let Some(idx_acc) = prim.get("indices").and_then(Value::as_u64) {
                let iv = AccessorView::from_index(&gltf, bin, idx_acc as usize)?;
                for i in 0..iv.count {
                    part.indices.push(base + iv.index(i));
                }
            } else {
                for i in 0..pos_view.count as u32 {
                    part.indices.push(base + i);
                }
            }
        }
    }

    Ok(lib)
}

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

pub const MATERIAL_COUNT: usize = 26;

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
    "M_CoralCanvas",
    "M_IvoryCanvas",
    "M_GlazedTeal",
    "M_HoneyOak",
    "M_Clay",
    "M_Marigold",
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
    pub occluder: u32,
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
            ("SCALAR", 5125 | 5126) => 4,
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

    fn scalar(&self, i: usize) -> f32 {
        self.f32_at(self.offset + i * self.stride)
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
    parse_scene_glb(WORLD_ISLAND_GLB)
}

pub fn parse_world_cabin() -> Result<ParsedIsland, String> {
    parse_scene_glb(WORLD_CABIN_GLB)
}

pub fn parse_scene_glb(bytes: &[u8]) -> Result<ParsedIsland, String> {
    parse_glb(bytes)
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
                    let first_index = idxs.len();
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
                            occluder: 0,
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
                    if matches!(name, "Env_StringLights" | "Env_NatureAndIslets") {
                        // Two cable ends meet at a post. Classify from inside
                        // each triangle, not from the ambiguous end vertices.
                        for tri in idxs[first_index..].chunks_exact(3) {
                            let mut center = Vec3::ZERO;
                            for &index in tri {
                                let v = verts.get(index as usize).ok_or("bad scenery index")?;
                                center += Vec3::from_array(v.pos);
                            }
                            let id = super::occlusion::group(name, mat_id, center / 3.0);
                            for &index in tri {
                                verts[index as usize].occluder = id;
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
            island.materials_seen[20..].iter().all(|s| *s) && island.materials_seen.iter().filter(|s| **s).count() >= 24,
            "expected the new furniture finishes and at least 24 materials"
        );
        assert!(island
            .opaque_vertices
            .iter()
            .all(|v| v.pos.iter().all(|c| c.is_finite()) && v.normal.iter().all(|c| c.is_finite())));
    }

    #[test]
    fn parses_embedded_world_cabin_glb() {
        let cabin = parse_world_cabin().expect("world_cabin.glb should parse");
        assert!(
            cabin.opaque_vertices.len() > 1_500,
            "expected >1500 opaque verts, got {}",
            cabin.opaque_vertices.len()
        );
        assert!(!cabin.opaque_indices.is_empty());
        assert!(!cabin.shadow_indices.is_empty());
        assert!(cabin
            .opaque_vertices
            .iter()
            .all(|v| v.pos.iter().all(|c| c.is_finite()) && v.normal.iter().all(|c| c.is_finite())));
    }

    #[test]
    fn parses_embedded_player_avatars_glb() {
        let lib = parse_player_avatars().expect("world_player_avatars.glb should parse");
        assert!(!lib.head_base.verts.is_empty() && !lib.head_base.indices.is_empty());
        for (i, face) in lib.faces.iter().enumerate() {
            assert!(!face.verts.is_empty() && !face.indices.is_empty(), "face[{i}] empty");
            assert!(face.verts.iter().all(|v| v.pos.iter().all(|c| c.is_finite())));
            assert_eq!(face.lid_depths.len(), face.verts.len());
            assert!(face.lid_depths.iter().all(|d| d.is_finite() && d.abs().max_element() < 0.05));
        }
        let avg_face_z: f32 =
            lib.faces[0].verts.iter().map(|v| v.pos[2]).sum::<f32>() / lib.faces[0].verts.len() as f32;
        assert!(avg_face_z > 0.1, "Part_Face_Classic must face +Z forward, got {avg_face_z}");
        assert_ne!(lib.fringe_shadows[0], lib.fringe_shadows[1]);
        for (i, hair) in lib.hairs.iter().enumerate() {
            let mask = &lib.fringe_shadows[i];
            assert_eq!(mask.len(), lib.head_base.verts.len());
            assert!(mask.iter().all(|v| (0.0..=1.0).contains(v)));
            assert!(mask.iter().any(|&v| v > 0.18), "missing fringe shadow for hair[{i}]");
            assert!(hair.verts.iter().any(|v| v.flow > 1.0), "missing hair flow for hair[{i}]");
            assert!(!hair.verts.is_empty() && !hair.indices.is_empty(), "hair[{i}] empty");
            assert!(hair.verts.iter().all(|v| v.pos.iter().all(|c| c.is_finite())));
        }
        assert!(lib.outfits.iter().any(|o| o.torso.verts.iter().any(|v| v.slot == ColorSlot::Linen)));
        assert!(lib.outfits.iter().any(|o| o.leg_l.verts.iter().any(|v| v.slot == ColorSlot::Boot)));
        for (oi, outfit) in lib.outfits.iter().enumerate() {
            for (pname, part) in [
                ("torso", &outfit.torso),
                ("arm_l", &outfit.arm_l),
                ("arm_r", &outfit.arm_r),
                ("leg_l", &outfit.leg_l),
                ("leg_r", &outfit.leg_r),
            ] {
                assert!(!part.verts.is_empty() && !part.indices.is_empty(), "outfit[{oi}].{pname} empty");
                assert!(part.verts.iter().all(|v| v.pos.iter().all(|c| c.is_finite())));
            }
        }
        for (i, acc) in lib.accessories.iter().enumerate() {
            assert!(!acc.verts.is_empty() && !acc.indices.is_empty(), "acc[{i}] empty");
            assert!(acc.verts.iter().all(|v| v.pos.iter().all(|c| c.is_finite())));
        }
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
