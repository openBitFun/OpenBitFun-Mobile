#!/usr/bin/env python3
"""
Build and Cycles-bake the C2 Double-Height Modern Tech-Chic Mezzanine Loft ("BitFun Cyber-Loft HQ")
using cached CC0 Kenney Furniture + Space Station GLB models.

Outputs:
  src/apps/mobile/ai-messenger/world-scene/assets/cyber_loft.glb
  src/apps/mobile/ai-messenger/world-scene/assets/cyber_loft_day.webp
  src/apps/mobile/ai-messenger/world-scene/assets/cyber_loft_night.webp
  (plus beauty renders in the caller's scratch directory if CYBER_LOFT_PREVIEW_DIR is set)
"""

import math
import os
import subprocess
import sys
from pathlib import Path

import bpy
from mathutils import Vector, Euler

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent
CC0_DIR = SCRIPT_DIR / ".cc0-cache"
OUT_DIR = REPO_ROOT / "src/apps/mobile/ai-messenger/world-scene/assets"
PREVIEW_DIR = Path(
    os.environ.get(
        "CYBER_LOFT_PREVIEW_DIR",
        "/Users/user/.gemini/antigravity/brain/52af4082-c863-499b-9012-0709941aa2b7/scratch",
    )
)

BAKE_RES = int(os.environ.get("CYBER_LOFT_BAKE_RES", "2048"))
SAMPLES = int(os.environ.get("CYBER_LOFT_SAMPLES", "48"))

OUT_DIR.mkdir(parents=True, exist_ok=True)
PREVIEW_DIR.mkdir(parents=True, exist_ok=True)


# Coordinate mapping: Three.js Y-up (tx, ty, tz) -> Blender Z-up (bx, by, bz)
# glTF export with export_yup=True maps Blender (X, Y, Z) -> Three.js (X, Z, -Y)
def to_bl(tx: float, ty: float, tz: float) -> Vector:
    return Vector((tx, -tz, ty))


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def setup_cycles(use_gpu: bool = True):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = SAMPLES
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.03
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 2
    scene.cycles.transmission_bounces = 2
    scene.cycles.transparent_max_bounces = 4
    scene.cycles.sample_clamp_direct = 10.0
    scene.cycles.sample_clamp_indirect = 5.0
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.bake_type = "COMBINED"

    scene.view_settings.view_transform = "AgX" if "AgX" in bpy.types.ColorManagedViewSettings.bl_rna.properties["view_transform"].enum_items.keys() else "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0

    scene.cycles.device = "CPU"
    if use_gpu:
        try:
            prefs = bpy.context.preferences.addons["cycles"].preferences
            prefs.compute_device_type = "METAL"
            prefs.refresh_devices()
            metal_found = False
            for dev in prefs.devices:
                if dev.type == "METAL":
                    dev.use = True
                    metal_found = True
                else:
                    dev.use = False
            if metal_found:
                scene.cycles.device = "GPU"
                print("[cycles] Using Apple METAL GPU")
        except Exception as exc:
            print(f"[cycles] GPU setup failed, falling back to CPU: {exc}")


# Unified Modern Tech-Chic Material Library
def make_mat(name, rgba, roughness=0.65, metallic=0.0, emission=None, emission_strength=0.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgba[:3], 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*emission[:3], 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def hex_rgb(h: str):
    h = h.lstrip("#")
    return tuple(((int(h[i : i + 2], 16) / 255.0) ** 2.2) for i in (0, 2, 4))


MATS = {}


def init_materials():
    MATS["plinth"] = make_mat("M_Plinth", hex_rgb("#1c212c"), roughness=0.72, metallic=0.18)
    MATS["graphite"] = make_mat("M_Graphite", hex_rgb("#262d3b"), roughness=0.62, metallic=0.12)
    MATS["slate_floor"] = make_mat("M_SlateFloor", hex_rgb("#424d60"), roughness=0.68, metallic=0.06)
    MATS["slate_seam"] = make_mat("M_SlateSeam", hex_rgb("#65748c"), roughness=0.52, metallic=0.25)
    MATS["titanium"] = make_mat("M_Titanium", hex_rgb("#4f5b73"), roughness=0.38, metallic=0.68)
    MATS["titanium_light"] = make_mat("M_TitaniumLight", hex_rgb("#9aa6ba"), roughness=0.32, metallic=0.62)
    MATS["concrete"] = make_mat("M_Concrete", hex_rgb("#d6dde8"), roughness=0.84, metallic=0.0)
    MATS["concrete_mid"] = make_mat("M_ConcreteMid", hex_rgb("#adb8c9"), roughness=0.82, metallic=0.02)
    MATS["walnut"] = make_mat("M_Walnut", hex_rgb("#6e4d37"), roughness=0.66, metallic=0.02)
    MATS["walnut_warm"] = make_mat("M_WalnutWarm", hex_rgb("#8c6244"), roughness=0.62, metallic=0.02)
    MATS["ceramic"] = make_mat("M_Ceramic", hex_rgb("#e9eef5"), roughness=0.58, metallic=0.0)
    MATS["rug_teal"] = make_mat("M_RugTeal", hex_rgb("#2e5861"), roughness=0.95, metallic=0.0)
    MATS["rug_border"] = make_mat("M_RugBorder", hex_rgb("#b8ccd1"), roughness=0.94, metallic=0.0)
    MATS["sofa_teal"] = make_mat("M_SofaTeal", hex_rgb("#356a75"), roughness=0.82, metallic=0.0)
    MATS["chair_coral"] = make_mat("M_ChairCoral", hex_rgb("#d9785f"), roughness=0.78, metallic=0.0)
    MATS["cushion_cream"] = make_mat("M_CushionCream", hex_rgb("#ede7dc"), roughness=0.88, metallic=0.0)
    MATS["plant_leaf"] = make_mat("M_PlantLeaf", hex_rgb("#4b8f6a"), roughness=0.68, metallic=0.0)
    MATS["plant_leaf_lt"] = make_mat("M_PlantLeafLt", hex_rgb("#68ad80"), roughness=0.66, metallic=0.0)
    MATS["soil"] = make_mat("M_Soil", hex_rgb("#3b2d22"), roughness=0.96, metallic=0.0)
    MATS["book_coral"] = make_mat("M_BookCoral", hex_rgb("#d1715a"), roughness=0.80, metallic=0.0)
    MATS["book_cyan"] = make_mat("M_BookCyan", hex_rgb("#3b8a99"), roughness=0.80, metallic=0.0)
    MATS["book_amber"] = make_mat("M_BookAmber", hex_rgb("#dfb161"), roughness=0.80, metallic=0.0)
    MATS["book_violet"] = make_mat("M_BookViolet", hex_rgb("#7a68b8"), roughness=0.80, metallic=0.0)
    MATS["brass"] = make_mat("M_Brass", hex_rgb("#c9a56d"), roughness=0.28, metallic=0.80)

    # Emissive accent strips & screens (boosted dynamically for Night bake!)
    MATS["em_cyan"] = make_mat("M_EmCyan", hex_rgb("#22d3ee"), roughness=0.2, emission=hex_rgb("#22d3ee"), emission_strength=2.6)
    MATS["em_violet"] = make_mat("M_EmViolet", hex_rgb("#8b5cf6"), roughness=0.2, emission=hex_rgb("#a78bfa"), emission_strength=2.2)
    MATS["em_amber"] = make_mat("M_EmAmber", hex_rgb("#fbbf24"), roughness=0.25, emission=hex_rgb("#ffd17a"), emission_strength=2.4)
    MATS["em_screen_cyan"] = make_mat("M_EmScreenCyan", hex_rgb("#0f2b3a"), roughness=0.18, emission=hex_rgb("#38bdf8"), emission_strength=1.4)
    MATS["em_screen_violet"] = make_mat("M_EmScreenViolet", hex_rgb("#1f1a38"), roughness=0.18, emission=hex_rgb("#8b5cf6"), emission_strength=1.2)
    MATS["em_mint"] = make_mat("M_EmMint", hex_rgb("#34d399"), roughness=0.2, emission=hex_rgb("#34d399"), emission_strength=2.0)


def set_emission(mat_key: str, strength: float, color_hex: str = None):
    mat = MATS[mat_key]
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Emission Strength"].default_value = strength
    if color_hex:
        c = hex_rgb(color_hex)
        bsdf.inputs["Emission Color"].default_value = (*c, 1.0)


def apply_bevel(obj, width=0.012, segments=2):
    mod = obj.modifiers.new("Bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def add_box(name, tx, ty, tz, sx, sy, sz, mat_key, bevel=0.01, rot_y_deg=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=to_bl(tx, ty, tz))
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (sx, sz, sy)
    if rot_y_deg:
        obj.rotation_euler = Euler((0.0, 0.0, math.radians(rot_y_deg)), "XYZ")
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel > 0.0:
        apply_bevel(obj, width=bevel, segments=2)
    obj.data.materials.clear()
    obj.data.materials.append(MATS[mat_key])
    return obj


def add_cyl(name, tx, ty, tz, radius, height, mat_key, segs=20, bevel=0.005):
    bpy.ops.mesh.primitive_cylinder_add(vertices=segs, radius=radius, depth=height, location=to_bl(tx, ty, tz))
    obj = bpy.context.active_object
    obj.name = name
    if bevel > 0.0:
        apply_bevel(obj, width=bevel, segments=1)
    obj.data.materials.clear()
    obj.data.materials.append(MATS[mat_key])
    return obj


def add_botanical_plant(name_prefix, tx, ty, tz, scale=1.0):
    pot_h = 0.30 * scale
    add_cyl(f"{name_prefix}_pot", tx, ty + pot_h / 2, tz, 0.17 * scale, pot_h, "graphite", segs=16, bevel=0.01)
    add_cyl(f"{name_prefix}_rim", tx, ty + pot_h, tz, 0.185 * scale, 0.025 * scale, "titanium", segs=16, bevel=0.004)
    add_cyl(f"{name_prefix}_soil", tx, ty + pot_h - 0.015 * scale, tz, 0.16 * scale, 0.02 * scale, "soil", segs=12, bevel=0.0)
    for i in range(9):
        ang = (i / 9.0) * math.tau + (i % 2) * 0.25
        tier = 0.72 if i < 3 else 0.50 if i < 6 else 0.34
        reach = (0.08 if i < 3 else 0.15 if i < 6 else 0.20) * scale
        bpy.ops.mesh.primitive_ico_sphere_add(
            subdivisions=2,
            radius=0.11 * scale,
            location=to_bl(
                tx + math.cos(ang) * reach,
                ty + pot_h + tier * 0.42 * scale,
                tz + math.sin(ang) * reach,
            ),
        )
        leaf = bpy.context.active_object
        leaf.name = f"{name_prefix}_leaf_{i}"
        leaf.scale = (0.55, 1.35, 0.22)
        leaf.rotation_euler = Euler((0.42 + (i % 3) * 0.18, 0.0, -ang + math.pi / 2), "XYZ")
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        leaf.data.materials.clear()
        leaf.data.materials.append(MATS["plant_leaf" if i % 2 == 0 else "plant_leaf_lt"])


def remap_imported_material(mat, role_hint=""):
    """Map imported Kenney CC0 material into unified Modern Tech-Chic PBR palette."""
    if role_hint == "server":
        return MATS["graphite"]
    if role_hint == "chair":
        return MATS["sofa_teal"] if (mat and "blue" in (mat.name or "").lower()) else MATS["graphite"]
    if role_hint == "screen":
        return MATS["graphite"]
    if role_hint == "planet":
        return MATS["em_cyan"]
    if mat is None:
        return MATS["titanium"]
    low = (mat.name or "").lower()
    if low == "colormap":
        if role_hint == "desk":
            return MATS["walnut_warm"]
        if role_hint == "table":
            return MATS["graphite"]
        if role_hint == "door":
            return MATS["titanium"]
        if role_hint == "display":
            return MATS["graphite"]
        if role_hint == "rail":
            return MATS["titanium_light"]
        return MATS["titanium"]
    if any(k in low for k in ["glow", "light", "lamp", "emiss", "screen", "display", "hologram"]):
        if "orange" in low or "yellow" in low or "warm" in low or "lamp" in role_hint:
            return MATS["em_amber"]
        if "purple" in low or "pink" in low:
            return MATS["em_violet"]
        return MATS["em_cyan"] if "screen" not in low else MATS["em_screen_cyan"]
    if any(k in low for k in ["wood", "brown", "oak", "bark", "tan"]):
        return MATS["walnut_warm" if "light" in low else "walnut"]
    if any(k in low for k in ["green", "leaf", "plant", "foliage"]):
        return MATS["plant_leaf"]
    if any(k in low for k in ["carpet", "fabric", "cloth", "cushion", "red", "orange"]):
        if role_hint == "sofa":
            return MATS["sofa_teal"]
        if role_hint == "chair":
            return MATS["chair_coral"]
        return MATS["cushion_cream"]
    if any(k in low for k in ["white", "cream", "light"]):
        return MATS["ceramic"]
    if any(k in low for k in ["dark", "black", "screen", "rubber"]):
        return MATS["graphite"]
    if any(k in low for k in ["metal", "grey", "gray", "silver", "steel", "blue"]):
        return MATS["titanium" if "dark" not in low else "graphite"]
    # Fallback by base color luminance
    if mat.use_nodes:
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            c = bsdf.inputs["Base Color"].default_value
            lum = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
            if lum > 0.65:
                return MATS["ceramic"]
            if lum < 0.16:
                return MATS["graphite"]
    return MATS["titanium_light"] if role_hint in ("desk", "table") else MATS["titanium"]


def place_glb(
    rel_path: str,
    name: str,
    tx: float,
    ty: float,
    tz: float,
    target_h: float = None,
    target_w: float = None,
    target_max: float = None,
    rot_y_deg: float = 0.0,
    role_hint: str = "",
):
    """Import a CC0 GLB, auto-scale to target dimensions, seat bottom exactly at ty, and rematerialize."""
    glb_path = CC0_DIR / rel_path
    if not glb_path.exists():
        print(f"[warn] Missing CC0 asset: {rel_path}")
        return None
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(glb_path))
    imported = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in imported if o.type == "MESH"]
    if not meshes:
        for o in imported:
            bpy.data.objects.remove(o, do_unlink=True)
        return None

    # Bake hierarchy into mesh objects, delete empties
    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    for o in imported:
        if o.type != "MESH" and o.name in bpy.data.objects:
            bpy.data.objects.remove(o, do_unlink=True)
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.active_object
    obj.name = name

    # Apply rotation around vertical Z axis first so bounding box matches world orientation
    obj.rotation_euler = Euler((0.0, 0.0, math.radians(rot_y_deg)), "XYZ")
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    # Compute world-space bbox
    pts = [obj.matrix_world @ Vector(corner) for corner in obj.bound_box]
    min_v = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    max_v = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    size = max_v - min_v
    if size.z < 1e-4:
        bpy.data.objects.remove(obj, do_unlink=True)
        return None

    scale = 1.0
    if target_h is not None:
        scale = target_h / size.z
    elif target_w is not None:
        horiz = max(size.x, size.y, 1e-4)
        scale = target_w / horiz
    elif target_max is not None:
        scale = target_max / max(size.x, size.y, size.z, 1e-4)

    obj.scale = (scale, scale, scale)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    # Recompute bbox and seat bottom cleanly at ty, centered at (tx, tz)
    pts = [obj.matrix_world @ Vector(corner) for corner in obj.bound_box]
    min_v = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    max_v = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    center_x = 0.5 * (min_v.x + max_v.x)
    center_y = 0.5 * (min_v.y + max_v.y)
    dest = to_bl(tx, ty, tz)
    obj.location = Vector((dest.x - center_x, dest.y - center_y, dest.z - min_v.z))
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)

    # Remap materials to unified Modern Tech-Chic PBR palette
    if len(obj.data.materials) == 0:
        obj.data.materials.append(MATS["titanium"])
    else:
        for idx, m in enumerate(obj.data.materials):
            obj.data.materials[idx] = remap_imported_material(m, role_hint=role_hint)

    return obj


def build_architecture():
    # Stepped Obsidian/Titanium Base Plinth (6.6 x 6.6 footprint)
    add_box("BasePlinth", 0.0, -0.18, 0.0, 6.64, 0.36, 6.64, "plinth", bevel=0.04)
    add_box("BaseReveal", 0.0, 0.005, 0.0, 6.70, 0.025, 6.70, "titanium", bevel=0.008)
    # Recessed electric-cyan LED perimeter reveal strip around plinth base
    add_box("PlinthLedF", 0.0, -0.02, 3.33, 6.50, 0.022, 0.022, "em_cyan", bevel=0.0)
    add_box("PlinthLedR", 3.33, -0.02, 0.0, 0.022, 0.022, 6.50, "em_cyan", bevel=0.0)

    # Ground Floor (ty = 0.03):
    # Right/Center Tech Sprint Bay — clean matte architectural slate concrete
    add_box("FloorSprint", 1.15, 0.015, 0.0, 4.10, 0.03, 6.40, "slate_floor", bevel=0.005)
    # Subtle architectural seam inlays on Sprint floor
    for gx in [0.0, 1.1, 2.2]:
        add_box(f"FloorSeamX_{gx}", gx, 0.031, 0.0, 0.018, 0.004, 6.32, "slate_seam", bevel=0.0)
    for gz in [-1.6, 0.0, 1.6]:
        add_box(f"FloorSeamZ_{gz}", 1.15, 0.031, gz, 4.02, 0.004, 0.018, "slate_seam", bevel=0.0)

    # Left Cyber Lounge & Espresso Zone — warm smoked walnut parquet inset
    add_box("FloorLounge", -2.05, 0.015, 0.0, 2.30, 0.03, 6.40, "walnut", bevel=0.005)
    # Flush glowing cyan zoning strip between lounge & tech bay
    add_box("ZoneStripCyan", -0.90, 0.031, 0.3, 0.032, 0.005, 5.6, "em_cyan", bevel=0.0)

    # Designer geometric rug under front-left lounge (high contrast under white/pastel chibis!)
    add_box("LoungeRugBorder", -1.85, 0.034, 1.48, 2.15, 0.010, 1.85, "rug_border", bevel=0.004)
    add_box("LoungeRugCore", -1.85, 0.038, 1.48, 1.98, 0.010, 1.68, "rug_teal", bevel=0.004)

    # Double-Height Cutaway Walls (height 3.45m)
    wall_h = 3.45
    wall_t = 0.22
    # -X back-left wall
    add_box("WallX", -3.22, wall_h / 2, 0.0, wall_t, wall_h, 6.66, "concrete", bevel=0.015)
    add_box("WallXBase", -3.10, 0.09, 0.0, 0.04, 0.14, 6.42, "graphite", bevel=0.005)
    add_box("WallXCap", -3.22, wall_h + 0.04, 0.0, 0.28, 0.09, 6.72, "graphite", bevel=0.012)
    # Architectural horizontal titanium reveal seams on -X wall
    for wy in [1.15, 2.32]:
        add_box(f"WallXSeam_{wy}", -3.105, wy, 0.0, 0.016, 0.02, 6.40, "titanium", bevel=0.0)

    # -Z back-right wall with towering double-height panoramic window cutout (tx in [0.68, 2.94], ty in [0.28, 3.16])
    add_box("WallZLeft", -1.26, wall_h / 2, -3.22, 3.92, wall_h, wall_t, "concrete", bevel=0.015)
    add_box("WallZRight", 3.12, wall_h / 2, -3.22, 0.42, wall_h, wall_t, "concrete", bevel=0.015)
    add_box("WallZBot", 1.81, 0.14, -3.22, 2.30, 0.28, wall_t, "concrete", bevel=0.012)
    add_box("WallZTop", 1.81, 3.31, -3.22, 2.30, 0.30, wall_t, "concrete", bevel=0.012)
    add_box("WallZCap", 0.0, wall_h + 0.04, -3.22, 6.72, 0.09, 0.28, "graphite", bevel=0.012)
    # Sleek titanium curtain-wall window frame & mullions
    add_box("WinSill", 1.81, 0.29, -3.14, 2.28, 0.045, 0.28, "graphite", bevel=0.008)
    for mx in [0.70, 1.44, 2.18, 2.92]:
        add_box(f"WinMullion_{mx}", mx, 1.72, -3.18, 0.048, 2.86, 0.08, "titanium", bevel=0.006)
    add_box("WinTransom", 1.81, 1.72, -3.18, 2.26, 0.048, 0.08, "titanium", bevel=0.006)
    # Subtle warm/cyan architectural wall header bar on -X upper wall
    add_box("HeaderFrame", -3.09, 2.94, 0.45, 0.05, 0.42, 2.35, "graphite", bevel=0.01)
    add_box("HeaderLed", -3.065, 2.75, 0.45, 0.02, 0.024, 2.22, "em_cyan", bevel=0.0)
    # Vertical architectural slat accent panel behind coffee bar
    for i in range(8):
        add_box(f"WoodSlat_{i}", -3.08 + 0.01, 0.85, -2.85 + i * 0.14, 0.035, 1.54, 0.06, "walnut", bevel=0.004)
    # Ceiling structural beams across top perimeter
    for bx in [-2.2, -0.8, 0.6, 2.0]:
        add_box(f"BeamZ_{bx}", bx, 3.36, -2.95, 0.10, 0.11, 0.46, "graphite", bevel=0.008)
    for bz in [-2.0, -0.5, 1.0, 2.2]:
        add_box(f"BeamX_{bz}", -2.95, 3.36, bz, 0.46, 0.11, 0.10, "graphite", bevel=0.008)

    # C2 Hero Cantilevered Mezzanine Deck (ty = 1.62, tx in [-3.10, 0.45], tz in [-3.10, -0.38])
    mz_w = 3.55
    mz_d = 2.72
    mz_cx = -1.325
    mz_cz = -1.74
    add_box("MezzSlab", mz_cx, 1.55, mz_cz, mz_w, 0.14, mz_d, "slate_floor", bevel=0.018)
    add_box("MezzFasciaF", mz_cx, 1.55, -0.38, mz_w + 0.02, 0.15, 0.04, "titanium", bevel=0.008)
    add_box("MezzFasciaR", 0.45, 1.55, mz_cz, 0.04, 0.15, mz_d + 0.02, "titanium", bevel=0.008)
    # Recessed glowing electric-cyan cove LED strip around mezzanine underside!
    add_box("MezzLedF", mz_cx, 1.485, -0.44, mz_w - 0.16, 0.024, 0.028, "em_cyan", bevel=0.0)
    add_box("MezzLedR", 0.39, 1.485, mz_cz, 0.028, 0.024, mz_d - 0.16, "em_cyan", bevel=0.0)
    # 2 sleek cylindrical titanium structural columns
    add_cyl("MezzCol1", 0.28, 0.78, -0.55, 0.068, 1.50, "titanium", segs=18, bevel=0.008)
    add_cyl("MezzCol2", 0.28, 0.78, -2.75, 0.068, 1.50, "titanium", segs=18, bevel=0.008)
    add_cyl("MezzColRing1", 0.28, 0.06, -0.55, 0.095, 0.045, "graphite", segs=18, bevel=0.006)
    add_cyl("MezzColRing2", 0.28, 0.06, -2.75, 0.095, 0.045, "graphite", segs=18, bevel=0.006)
    # Glowing circular command deck inlay on mezzanine floor around holographic table
    add_cyl("CmdRingGlow", -1.35, 1.622, -1.78, 0.86, 0.008, "em_cyan", segs=32, bevel=0.0)
    add_cyl("CmdRingInner", -1.35, 1.625, -1.78, 0.80, 0.008, "slate_floor", segs=32, bevel=0.0)

    # Sculptural Floating Cantilevered Staircase (9 beveled walnut treads rising 0.03 -> 1.62)
    add_box("StairStringer", 0.96, 0.80, -1.42, 1.38, 0.10, 0.06, "graphite", bevel=0.008)
    steps = 9
    for i in range(steps):
        t = (i + 1) / steps
        st_x = 1.44 - t * 0.96
        st_y = 0.03 + t * 1.56
        add_box(f"StairTread_{i}", st_x, st_y, -0.96, 0.26, 0.052, 0.86, "walnut_warm", bevel=0.008)
        add_box(f"StairLed_{i}", st_x + 0.10, st_y - 0.022, -0.96, 0.024, 0.014, 0.72, "em_amber", bevel=0.0)
        add_box(f"StairSupport_{i}", st_x, st_y - 0.04, -1.32, 0.08, 0.06, 0.24, "titanium", bevel=0.004)
    # Razor-sharp parallel titanium staircase handrail running along +Z open edge
    for rz in [-0.55]:
        p0 = to_bl(1.42, 0.62, rz)
        p1 = to_bl(0.48, 2.18, rz)
        mid = (p0 + p1) * 0.5
        vec = p1 - p0
        bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.020, depth=vec.length, location=mid)
        rail = bpy.context.active_object
        rail.name = "StairHandrailTop"
        rail.rotation_euler = vec.to_track_quat("Z", "Y").to_euler()
        rail.data.materials.clear()
        rail.data.materials.append(MATS["titanium_light"])
        for i in (0, 4, 8):
            t = (i + 1) / steps
            sx = 1.44 - t * 0.96
            sy = 0.03 + t * 1.56
            add_cyl(f"StairPost_{i}", sx, sy + 0.30, rz, 0.014, 0.58, "titanium", segs=10, bevel=0.0)


def populate_furniture():
    # ----- Upstairs Mezzanine Command Deck (ty = 1.62) -----
    # Sleek sculpted octagonal-feeling graphite & cyan holographic command console + Kenney planet accent
    add_cyl("CmdPedBase", -1.35, 1.65, -1.78, 0.56, 0.06, "graphite", segs=16, bevel=0.01)
    add_cyl("CmdPedBody", -1.35, 1.94, -1.78, 0.42, 0.52, "graphite", segs=16, bevel=0.015)
    add_cyl("CmdPedRing", -1.35, 2.16, -1.78, 0.46, 0.035, "em_cyan", segs=24, bevel=0.0)
    add_cyl("CmdPedTop", -1.35, 2.22, -1.78, 0.58, 0.055, "titanium", segs=24, bevel=0.01)
    add_cyl("CmdPedGlow", -1.35, 2.25, -1.78, 0.48, 0.014, "em_cyan", segs=24, bevel=0.0)
    # Minimal console podiums flanking command table
    for px in [-2.18, -0.52]:
        add_box(f"CmdPod_{px}", px, 1.96, -1.82, 0.28, 0.68, 0.24, "graphite", bevel=0.012)
        add_box(f"CmdPodScr_{px}", px, 2.28, -1.76, 0.24, 0.16, 0.02, "em_screen_cyan", bevel=0.0)

    # Sleek architectural curved/beveled telemetry screens mounted cleanly on mezzanine walls
    add_box("CmdWallFrameL", -3.05, 2.48, -1.78, 0.07, 0.94, 1.78, "graphite", bevel=0.018)
    add_box("CmdWallScrL", -3.005, 2.48, -1.78, 0.02, 0.78, 1.62, "em_screen_cyan", bevel=0.0)
    add_box("CmdWallFrameR", -1.35, 2.52, -3.05, 1.56, 0.86, 0.07, "graphite", bevel=0.018)
    add_box("CmdWallScrR", -1.35, 2.52, -3.005, 1.40, 0.70, 0.02, "em_screen_violet", bevel=0.0)

    # Sleek slim architectural sliding studio portal flush on -X front-left wall (clear of lounge!)
    add_box("PortalFrame", -3.08, 1.06, 2.38, 0.09, 2.06, 1.16, "graphite", bevel=0.016)
    add_box("PortalLeafL", -3.035, 1.02, 2.12, 0.036, 1.94, 0.50, "titanium", bevel=0.008)
    add_box("PortalLeafR", -3.035, 1.02, 2.64, 0.036, 1.94, 0.50, "titanium", bevel=0.008)
    add_box("PortalSeam", -3.015, 1.02, 2.38, 0.02, 1.94, 0.02, "graphite", bevel=0.0)
    add_box("PortalLed", -3.025, 2.06, 2.38, 0.02, 0.026, 1.04, "em_cyan", bevel=0.0)

    # ----- Ground Floor: Espresso & Energy Bar (under mezzanine overhang!) -----
    if not place_glb("furniture/kitchenBar.glb", "EspressoBar", -2.28, 0.03, -2.18, target_w=1.68, rot_y_deg=0.0, role_hint="bar"):
        add_box("BarBody", -2.28, 0.44, -2.18, 1.58, 0.82, 0.62, "walnut", bevel=0.02)
        add_box("BarTop", -2.28, 0.87, -2.18, 1.66, 0.06, 0.70, "graphite", bevel=0.012)
    add_box("BarWarmLed", -2.28, 0.80, -1.80, 1.52, 0.024, 0.028, "em_amber", bevel=0.0)
    place_glb("furniture/kitchenCoffeeMachine.glb", "CoffeeMachine", -2.58, 0.90, -2.18, target_h=0.40, rot_y_deg=0.0, role_hint="machine")
    place_glb("furniture/books.glb", "BarBooks", -1.78, 0.90, -2.18, target_h=0.14, rot_y_deg=18.0)

    # ----- Ground Floor: Cyber Lounge (Front-Left) -----
    if not place_glb("furniture/loungeDesignSofa.glb", "LoungeSofa", -2.54, 0.03, 1.04, target_w=1.42, rot_y_deg=90.0, role_hint="sofa"):
        add_box("SofaBase", -2.54, 0.24, 1.04, 0.70, 0.36, 1.38, "sofa_teal", bevel=0.05)
        add_box("SofaBack", -2.78, 0.50, 1.04, 0.20, 0.44, 1.38, "sofa_teal", bevel=0.05)
    place_glb("furniture/loungeDesignChair.glb", "LoungeChair", -1.52, 0.03, 2.08, target_w=0.66, rot_y_deg=155.0, role_hint="chair")
    # Sleek round ceramic-and-graphite coffee table cleanly clear of sofa + dressed with cups, tablet & diffuser
    add_cyl("CoffeeTop", -1.62, 0.34, 1.12, 0.34, 0.036, "ceramic", segs=22, bevel=0.008)
    add_cyl("CoffeeBase", -1.62, 0.17, 1.12, 0.14, 0.32, "graphite", segs=16, bevel=0.01)
    # 2 ceramic espresso cups + tiny tablet/art book + amber tabletop diffuser
    add_cyl("CoffeeCupA", -1.72, 0.39, 1.04, 0.036, 0.068, "ceramic", segs=12, bevel=0.004)
    add_cyl("CoffeeCupB", -1.52, 0.39, 1.22, 0.034, 0.064, "sofa_teal", segs=12, bevel=0.004)
    add_box("CoffeeBook", -1.66, 0.368, 1.20, 0.18, 0.020, 0.14, "graphite", bevel=0.004, rot_y_deg=24.0)
    add_box("CoffeeBookGlow", -1.66, 0.379, 1.20, 0.14, 0.006, 0.10, "em_screen_cyan", bevel=0.0, rot_y_deg=24.0)
    add_cyl("CoffeeDiffuser", -1.49, 0.405, 1.03, 0.038, 0.095, "em_amber", segs=12, bevel=0.006)
    add_cyl("CoffeeDiffCap", -1.49, 0.455, 1.03, 0.042, 0.016, "graphite", segs=12, bevel=0.003)
    # Sculpted ambient floor lamp
    if not place_glb("furniture/lampRoundFloor.glb", "FloorLamp", -2.74, 0.03, -0.02, target_h=1.48, role_hint="lamp"):
        add_cyl("LampStem", -2.74, 0.72, -0.02, 0.022, 1.38, "titanium", segs=10)
        add_cyl("LampShade", -2.74, 1.38, -0.02, 0.16, 0.26, "em_amber", segs=16)

    # ----- Ground Floor: Tech Sprint Workstations (Right & Center-Right) -----
    def build_workstation(tag, wx, wz, rot_deg=0.0, use_wide=True):
        # Anti-static dark-slate tech desk mat anchoring the workstation on the floor
        add_box(f"DeskMat_{tag}", wx, 0.034, wz + 0.14, 1.46, 0.008, 1.12, "plinth", bevel=0.003, rot_y_deg=rot_deg)
        if not place_glb("furniture/desk.glb", f"Desk_{tag}", wx, 0.03, wz, target_w=1.22, rot_y_deg=rot_deg, role_hint="desk"):
            add_box(f"DeskTop_{tag}", wx, 0.56, wz, 1.20, 0.05, 0.62, "walnut_warm", bevel=0.01, rot_y_deg=rot_deg)
            add_box(f"DeskLegL_{tag}", wx - 0.50, 0.28, wz, 0.05, 0.52, 0.54, "graphite", bevel=0.005)
            add_box(f"DeskLegR_{tag}", wx + 0.50, 0.28, wz, 0.05, 0.52, 0.54, "graphite", bevel=0.005)
        rad = math.radians(rot_deg)
        fwd_x, fwd_z = math.sin(rad), math.cos(rad)
        # Subtle glowing edge accent LED strip along front lip of desk
        add_box(
            f"DeskEdgeLed_{tag}",
            wx + fwd_x * 0.31,
            0.555,
            wz + fwd_z * 0.31,
            0.96,
            0.012,
            0.014,
            "em_cyan" if tag in ("A", "C") else "em_violet",
            bevel=0.0,
            rot_y_deg=rot_deg,
        )
        # Dual / wide monitor facing seat with sleek glowing display insert
        mon_file = "space-station/computer-wide.glb" if use_wide else "space-station/computer-screen.glb"
        if not place_glb(mon_file, f"Mon_{tag}", wx - fwd_x * 0.12, 0.58, wz - fwd_z * 0.12, target_h=0.38, rot_y_deg=rot_deg, role_hint="screen"):
            add_box(f"MonFallback_{tag}", wx - fwd_x * 0.14, 0.78, wz - fwd_z * 0.14, 0.52, 0.28, 0.03, "graphite", bevel=0.005, rot_y_deg=rot_deg)
        add_box(
            f"MonGlow_{tag}",
            wx - fwd_x * 0.08,
            0.79,
            wz - fwd_z * 0.08,
            0.34 if use_wide else 0.24,
            0.14,
            0.014,
            "em_screen_cyan" if tag in ("A", "C") else "em_screen_violet",
            bevel=0.0,
            rot_y_deg=rot_deg,
        )
        place_glb("furniture/computerKeyboard.glb", f"Kb_{tag}", wx + fwd_x * 0.12, 0.58, wz + fwd_z * 0.12, target_w=0.30, rot_y_deg=rot_deg)
        # Sleek graphite high-back ergonomic chair
        if not place_glb("space-station/chair-armrest-headrest.glb", f"Chair_{tag}", wx + fwd_x * 0.56, 0.03, wz + fwd_z * 0.56, target_h=0.88, rot_y_deg=rot_deg + 180.0, role_hint="chair"):
            place_glb("furniture/chairDesk.glb", f"ChairAlt_{tag}", wx + fwd_x * 0.56, 0.03, wz + fwd_z * 0.56, target_h=0.82, rot_y_deg=rot_deg + 180.0, role_hint="chair")

    build_workstation("A", 1.54, 0.16, rot_deg=0.0, use_wide=True)
    build_workstation("B", 0.28, 0.16, rot_deg=0.0, use_wide=False)
    build_workstation("C", 1.62, 1.58, rot_deg=0.0, use_wide=True)
    # Add laptop + glowing desk lamp on Workstation C
    place_glb("furniture/laptop.glb", "Laptop_C", 1.14, 0.58, 1.62, target_w=0.28, rot_y_deg=18.0, role_hint="screen")
    place_glb("furniture/lampSquareTable.glb", "DeskLamp_C", 2.08, 0.58, 1.48, target_h=0.26, role_hint="lamp")
    # Back window workstation D
    build_workstation("D", 2.08, -1.78, rot_deg=180.0, use_wide=True)

    # ----- Ground Floor: Sleek Matte-Graphite Compute / Server Rack Bay (Right Edge) -----
    for idx, rz in enumerate([-0.38, 0.36]):
        add_box(f"SrvBody_{idx}", 2.96, 0.62, rz, 0.38, 1.18, 0.54, "graphite", bevel=0.02)
        add_box(f"SrvCap_{idx}", 2.96, 1.22, rz, 0.40, 0.03, 0.56, "titanium", bevel=0.008)
        for bi in range(4):
            by = 0.36 + bi * 0.20
            col = "em_cyan" if (bi + idx) % 3 == 0 else "em_violet" if (bi + idx) % 3 == 1 else "em_mint"
            # Camera-facing +Z side LED status strips + inner-room -X blades
            add_box(f"SrvLedZ_{idx}_{bi}", 2.96, by, rz + 0.275, 0.26, 0.022, 0.016, col, bevel=0.0)
            add_box(f"SrvLedX_{idx}_{bi}", 3.155, by, rz, 0.016, 0.022, 0.34, col, bevel=0.0)

    # Stocked stylized bookcase near right-front wall (colorful books + glowing cyan trophy + top succulent)
    place_glb("furniture/bookcaseOpen.glb", "TechLibrary", 2.86, 0.03, 1.38, target_h=1.52, rot_y_deg=-90.0, role_hint="desk")
    place_glb("furniture/books.glb", "LibBooks", 2.82, 0.82, 1.38, target_h=0.18, rot_y_deg=-90.0)
    shelf_cols = ["book_coral", "book_cyan", "book_amber", "book_violet", "ceramic"]
    # Lower shelf vertical books
    for bi in range(6):
        bh = 0.20 + (bi % 3) * 0.035
        add_box(
            f"LibBookL_{bi}",
            2.84,
            0.44 + bh / 2,
            1.08 + bi * 0.088,
            0.18,
            bh,
            0.068,
            shelf_cols[bi % len(shelf_cols)],
            bevel=0.004,
        )
    # Middle shelf horizontal art stack + glowing cyan trophy orb
    for hi in range(3):
        add_box(
            f"LibStack_{hi}",
            2.84,
            0.85 + hi * 0.042,
            1.60,
            0.20,
            0.036,
            0.22 - hi * 0.02,
            shelf_cols[(hi + 1) % len(shelf_cols)],
            bevel=0.004,
            rot_y_deg=(hi - 1) * 8.0,
        )
    add_cyl("LibTrophyBase", 2.84, 1.24, 1.18, 0.045, 0.06, "brass", segs=12, bevel=0.004)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.062, location=to_bl(2.84, 1.33, 1.18))
    trophy = bpy.context.active_object
    trophy.name = "LibTrophyOrb"
    trophy.data.materials.clear()
    trophy.data.materials.append(MATS["em_cyan"])
    # Upper shelf miniature potted succulent
    add_botanical_plant("LibSucculent", 2.84, 1.54, 1.58, scale=0.44)

    # Lush matte-black potted plants framing corners
    add_botanical_plant("PlantWin", 2.74, 0.03, -2.55, scale=1.08)
    add_botanical_plant("PlantFront", 2.72, 0.03, 2.38, scale=0.92)
    add_botanical_plant("PlantMezz", -2.72, 1.62, -2.62, scale=0.82)
    add_botanical_plant("PlantLounge", -0.68, 0.03, 2.48, scale=0.85)


def clear_lights():
    for o in list(bpy.data.objects):
        if o.type == "LIGHT":
            bpy.data.objects.remove(o, do_unlink=True)


def add_area_light(name, tx, ty, tz, aim_tx, aim_ty, aim_tz, energy, color_hex, size=1.4):
    ldata = bpy.data.lights.new(name=name, type="AREA")
    ldata.energy = energy
    ldata.color = hex_rgb(color_hex)
    ldata.size = size
    lobj = bpy.data.objects.new(name, ldata)
    bpy.context.collection.objects.link(lobj)
    loc = to_bl(tx, ty, tz)
    aim = to_bl(aim_tx, aim_ty, aim_tz)
    lobj.location = loc
    direction = aim - loc
    lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    return lobj


def configure_lighting(mode: str):
    clear_lights()
    world = bpy.context.scene.world
    if world is None:
        world = bpy.data.worlds.new("World")
        bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")

    if mode == "day":
        bg.inputs["Color"].default_value = (*hex_rgb("#d6e4f2"), 1.0)
        bg.inputs["Strength"].default_value = 0.92
        # Soft bright daylight Sun pouring through the double-height -Z panoramic curtain wall
        sdata = bpy.data.lights.new("SunDay", type="SUN")
        sdata.energy = 2.6
        sdata.angle = math.radians(8.0)
        sdata.color = hex_rgb("#fff6e8")
        sobj = bpy.data.objects.new("SunDay", sdata)
        bpy.context.collection.objects.link(sobj)
        direction = to_bl(-0.4, 0.0, 0.8) - to_bl(2.4, 4.2, -3.6)
        sobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

        # Window cool sky portal bounce
        add_area_light("SkyPortal", 1.80, 1.80, -3.05, 0.4, 0.8, 0.6, energy=95.0, color_hex="#cce4ff", size=2.2)
        # Overhead architectural soft key lights
        add_area_light("CeilingKeyR", 1.35, 3.35, 0.65, 1.15, 0.2, 0.4, energy=85.0, color_hex="#f7faff", size=2.6)
        add_area_light("CeilingKeyL", -1.35, 3.35, -1.25, -1.35, 1.62, -1.78, energy=72.0, color_hex="#eef6ff", size=2.2)
        add_area_light("UnderMezzWarm", -1.95, 1.40, -1.35, -2.05, 0.2, -1.35, energy=36.0, color_hex="#ffe8c8", size=1.4)
        # Soft daytime emissive levels
        set_emission("em_cyan", 2.4)
        set_emission("em_violet", 2.0)
        set_emission("em_amber", 2.2)
        set_emission("em_mint", 2.0)
        set_emission("em_screen_cyan", 1.8)
        set_emission("em_screen_violet", 1.6)
    else:
        # Night: moody cool indigo moonlight + glowing electric cyan/violet/amber neon studio!
        bg.inputs["Color"].default_value = (*hex_rgb("#0d152a"), 1.0)
        bg.inputs["Strength"].default_value = 0.28
        add_area_light("MoonPortal", 1.80, 2.00, -3.05, 0.3, 0.6, 0.8, energy=48.0, color_hex="#5d84d9", size=2.4)
        # Strong cyan neon command deck glow upstairs
        add_area_light("MezzCyanGlow", -1.35, 2.42, -1.78, -1.35, 1.62, -1.78, energy=52.0, color_hex="#22d3ee", size=1.3)
        # Soft cyan edge bounce beneath cantilevered mezzanine
        add_area_light("UnderMezzCyan", -0.85, 1.38, -0.78, -0.85, 0.05, -0.60, energy=40.0, color_hex="#22d3ee", size=1.8)
        # Warm inviting espresso bar & lounge amber pool
        add_area_light("BarWarmPool", -2.25, 1.36, -1.32, -2.25, 0.2, -1.45, energy=58.0, color_hex="#ffb966", size=1.1)
        add_area_light("LoungeLampPool", -2.28, 1.42, 0.55, -1.85, 0.15, 1.25, energy=44.0, color_hex="#ffc67d", size=1.2)
        # Soft violet/cyan fill over sprint desks & right-side library so everything reads crisply
        add_area_light("SprintCoolFill", 1.85, 2.85, 1.45, 1.55, 0.4, 0.65, energy=62.0, color_hex="#a5b4fc", size=2.4)
        add_area_light("RightEdgeRim", 3.45, 1.95, 2.45, 2.45, 0.75, 0.45, energy=34.0, color_hex="#93c5fd", size=1.8)
        # Boost emissives for vivid neon night bake
        set_emission("em_cyan", 6.5)
        set_emission("em_violet", 5.5)
        set_emission("em_amber", 6.2)
        set_emission("em_mint", 4.8)
        set_emission("em_screen_cyan", 3.8)
        set_emission("em_screen_violet", 3.4)


def setup_camera():
    cdata = bpy.data.cameras.new("IsoCam")
    cdata.lens = 50.0
    cobj = bpy.data.objects.new("IsoCam", cdata)
    bpy.context.collection.objects.link(cobj)
    loc = to_bl(8.2, 6.9, 8.2)
    aim = to_bl(-0.15, 1.15, -0.15)
    cobj.location = loc
    direction = aim - loc
    cobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cobj
    return cobj


def join_and_pack_uvs():
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.join()
    baked = bpy.context.active_object
    baked.name = "CyberLoftBaked"
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    # Clear legacy overlapping UV layers and create ONE clean non-overlapping packed BakeUV atlas
    while len(baked.data.uv_layers) > 0:
        baked.data.uv_layers.remove(baked.data.uv_layers[0])
    uv = baked.data.uv_layers.new(name="BakeUV")
    baked.data.uv_layers.active = uv
    uv.active_render = True

    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66.0), island_margin=0.004, scale_to_bounds=True)
    bpy.ops.uv.pack_islands(margin=0.004, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")
    print(f"[uv] CyberLoftBaked: {len(baked.data.polygons)} polys, {len(baked.data.vertices)} verts")
    return baked


def bake_pass(baked_obj, mode: str, png_path: Path):
    configure_lighting(mode)
    scene = bpy.context.scene
    img_name = f"Bake_{mode}"
    if img_name in bpy.data.images:
        bpy.data.images.remove(bpy.data.images[img_name])
    img = bpy.data.images.new(img_name, width=BAKE_RES, height=BAKE_RES, alpha=False, float_buffer=True)
    try:
        img.colorspace_settings.name = "Linear Rec.709"
    except Exception:
        img.colorspace_settings.name = "Non-Color"

    # Insert an unconnected active Image Texture node referencing `img` into every material on baked_obj
    temp_nodes = []
    seen_mats = set()
    for slot in baked_obj.material_slots:
        mat = slot.material
        if not mat or mat in seen_mats:
            continue
        seen_mats.add(mat)
        nt = mat.node_tree
        tnode = nt.nodes.new("ShaderNodeTexImage")
        tnode.image = img
        for n in nt.nodes:
            n.select = False
        tnode.select = True
        nt.nodes.active = tnode
        temp_nodes.append((nt, tnode))

    bpy.ops.object.select_all(action="DESELECT")
    baked_obj.select_set(True)
    bpy.context.view_layer.objects.active = baked_obj

    scene.render.bake.margin = 10
    scene.render.bake.margin_type = "EXTEND"
    scene.render.bake.use_clear = True
    scene.render.bake.use_selected_to_active = False

    print(f"[bake] Baking {mode} ({BAKE_RES}x{BAKE_RES}, {SAMPLES} spp)...")
    bpy.ops.object.bake(
        type="COMBINED",
        pass_filter={"DIRECT", "INDIRECT", "DIFFUSE", "GLOSSY", "TRANSMISSION", "EMIT"},
    )
    img.save_render(str(png_path), scene=scene)
    print(f"[bake] Saved {png_path}")

    # Clean up temporary bake nodes
    for nt, tnode in temp_nodes:
        nt.nodes.remove(tnode)


def render_preview(mode: str, out_path: Path):
    configure_lighting(mode)
    scene = bpy.context.scene
    scene.render.resolution_x = 960
    scene.render.resolution_y = 640
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = str(out_path)
    scene.cycles.samples = 40
    bpy.ops.render.render(write_still=True)
    scene.cycles.samples = SAMPLES
    print(f"[preview] Rendered {out_path}")


def convert_png_to_webp(png_path: Path, webp_path: Path, quality: int = 86):
    code = (
        "from PIL import Image; "
        f"im = Image.open({str(png_path)!r}).convert('RGB'); "
        f"im.save({str(webp_path)!r}, 'WEBP', quality={quality}, method=6); "
        "import os; print(f'{os.path.getsize(" + repr(str(webp_path)) + ")/1024:.1f} KB')"
    )
    res = subprocess.run(["python3", "-c", code], capture_output=True, text=True, check=True)
    print(f"[webp] {webp_path.name}: {res.stdout.strip()}")


def export_clean_glb(baked_obj, glb_path: Path):
    # Replace multi-slot PBR materials with ONE clean neutral placeholder material so GLB has
    # zero duplicate textures and binds cyber_loft_day.webp / cyber_loft_night.webp cleanly in WebGL/wgpu.
    mat = make_mat("CyberLoftMat", (1.0, 1.0, 1.0), roughness=1.0, metallic=0.0)
    baked_obj.data.materials.clear()
    baked_obj.data.materials.append(mat)

    bpy.ops.object.select_all(action="DESELECT")
    baked_obj.select_set(True)
    bpy.context.view_layer.objects.active = baked_obj

    bpy.ops.export_scene.gltf(
        filepath=str(glb_path),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
    )
    print(f"[glb] Exported {glb_path.name}: {glb_path.stat().st_size / 1024:.1f} KB")


def main():
    clear_scene()
    setup_cycles(use_gpu=False)
    init_materials()
    build_architecture()
    populate_furniture()
    setup_camera()

    # Render Cycles beauty previews BEFORE joining/replacing materials
    if os.environ.get("CYBER_LOFT_SKIP_PREVIEW", "0") != "1":
        render_preview("day", PREVIEW_DIR / "blender_cyber_loft_day.png")
        render_preview("night", PREVIEW_DIR / "blender_cyber_loft_night.png")

    baked_obj = join_and_pack_uvs()

    day_png = PREVIEW_DIR / "cyber_loft_day_bake.png"
    night_png = PREVIEW_DIR / "cyber_loft_night_bake.png"
    bake_pass(baked_obj, "day", day_png)
    bake_pass(baked_obj, "night", night_png)

    convert_png_to_webp(day_png, OUT_DIR / "cyber_loft_day.webp", quality=86)
    convert_png_to_webp(night_png, OUT_DIR / "cyber_loft_night.webp", quality=86)
    export_clean_glb(baked_obj, OUT_DIR / "cyber_loft.glb")


if __name__ == "__main__":
    main()
