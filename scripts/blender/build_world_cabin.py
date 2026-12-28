#!/usr/bin/env python3
"""
Build the Animal-Crossing cutaway seaside Personal Cabin ("Bifang Cabin")
with:
  - Stilt seaside plinth + right-side wooden porch + stone entry step
  - Genuine open panoramic seaside window on the back wall (live sky + ocean visible through!)
  - Two warm cutaway walls (back + left) with non-coplanar wainscot, baseboard, crown beams
  - Cozy interior furniture (CC0 sofa, bookcase, floor lamp + custom coffee table, open guestbook,
    standing mirror, personal workbench with monitor & charging phone dock, terracotta goal plant pot)
  - Right-side front entrance archway door, brass houseplate plaque, and porch mailbox
  - World-space box-projected UVs (TEXCOORD_0)
  - BVHTree hemisphere raycast Vertex-Color Ambient Occlusion (COLOR_0)

Output:
  src/apps/mobile/ai-messenger/world-scene/assets/world_cabin.glb
"""

import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent
CC0_DIR = SCRIPT_DIR / ".cc0-cache"
OUT_DIR = REPO_ROOT / "src/apps/mobile/ai-messenger/world-scene/assets"
OUT_DIR.mkdir(parents=True, exist_ok=True)
OUT_GLB = OUT_DIR / "world_cabin.glb"

EMISSIVE_OR_GLASS = {"M_GlassTint", "M_LanternGlow", "M_HoloAccent", "M_WindowGlow"}


def to_bl(tx: float, ty: float, tz: float) -> Vector:
    return Vector((tx, -tz, ty))


def hex_lin(h: str):
    h = h.lstrip("#")

    def s2l(c: float) -> float:
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    return tuple(s2l(int(h[i : i + 2], 16) / 255.0) for i in (0, 2, 4))


MATS = {}


def make_mat(name: str, hex_color: str, roughness=0.72, metallic=0.0, alpha=1.0, emission_hex=None, emission_strength=0.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*hex_lin(hex_color), alpha)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if alpha < 0.99:
        bsdf.inputs["Alpha"].default_value = alpha
    if emission_hex and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*hex_lin(emission_hex), 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    MATS[name] = mat
    return mat


def init_materials():
    make_mat("M_Grass", "#7ec46e", roughness=0.88)
    make_mat("M_Sand", "#ebd6aa", roughness=0.92)
    make_mat("M_Cliff", "#b09679", roughness=0.88)
    make_mat("M_PlazaStone", "#dfd7c8", roughness=0.80)
    make_mat("M_PathStone", "#cbbda6", roughness=0.84)
    make_mat("M_WoodWarm", "#c48e58", roughness=0.68)
    make_mat("M_WoodDark", "#6e4930", roughness=0.74)
    make_mat("M_PlasterWall", "#f5ede0", roughness=0.86)
    make_mat("M_RoofTile", "#d66e4f", roughness=0.68)
    make_mat("M_MetalTrim", "#d4a85d", roughness=0.30, metallic=0.76)
    make_mat("M_GlassTint", "#b4e3f2", roughness=0.14, metallic=0.08, alpha=0.30)
    make_mat("M_DeskSurface", "#e6d4ba", roughness=0.58)
    make_mat("M_MonitorFrame", "#333f52", roughness=0.38, metallic=0.45)
    make_mat("M_FabricAccent", "#46948c", roughness=0.88)
    make_mat("M_FoliageA", "#56a868", roughness=0.82)
    make_mat("M_FoliageB", "#7ec472", roughness=0.80)
    make_mat("M_Trunk", "#855d3f", roughness=0.88)
    make_mat("M_LanternGlow", "#ffe4a8", roughness=0.25, emission_hex="#ffd27d", emission_strength=2.2)
    make_mat("M_HoloAccent", "#38bdf8", roughness=0.20, emission_hex="#38bdf8", emission_strength=1.8)
    make_mat("M_WindowGlow", "#ffe9bd", roughness=0.22, emission_hex="#ffcf78", emission_strength=1.2)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def set_smooth(obj, smooth=True):
    if obj.type != "MESH" or not obj.data.polygons:
        return
    obj.data.polygons.foreach_set("use_smooth", [smooth] * len(obj.data.polygons))
    obj.data.update()


def apply_bevel(obj, width=0.02, segments=1):
    mod = obj.modifiers.new("Bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(32)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def add_box(name, tx, ty, tz, sx, sy, sz, mat_name, bevel=0.018, rot_y_deg=0.0, rot_x_deg=0.0, rot_z_deg=0.0, smooth=False):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=to_bl(tx, ty, tz))
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (sx, sz, sy)
    obj.rotation_euler = Euler((math.radians(rot_x_deg), math.radians(rot_z_deg), math.radians(rot_y_deg)), "XYZ")
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel > 0.0:
        apply_bevel(obj, width=min(bevel, min(sx, sy, sz) * 0.28), segments=1)
    obj.data.materials.clear()
    obj.data.materials.append(MATS[mat_name])
    set_smooth(obj, smooth)
    return obj


def add_cyl(name, tx, ty, tz, r_bot, r_top, height, mat_name, segs=16, rot_x_deg=0.0, rot_y_deg=0.0, rot_z_deg=0.0, smooth=True):
    bpy.ops.mesh.primitive_cone_add(
        vertices=segs,
        radius1=r_bot,
        radius2=r_top,
        depth=height,
        location=to_bl(tx, ty, tz),
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.rotation_euler = Euler((math.radians(rot_x_deg), math.radians(rot_z_deg), math.radians(rot_y_deg)), "XYZ")
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    obj.data.materials.clear()
    obj.data.materials.append(MATS[mat_name])
    set_smooth(obj, smooth)
    return obj


def add_puff(name, tx, ty, tz, rx, ry, rz, mat_name, segs=10, rings=6, smooth=True):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=1.0, location=to_bl(tx, ty, tz))
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (rx, rz, ry)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    obj.data.materials.clear()
    obj.data.materials.append(MATS[mat_name])
    set_smooth(obj, smooth)
    return obj


def remap_cc0_material(mat, role_hint=""):
    if role_hint == "sofa":
        return MATS["M_FabricAccent"]
    if role_hint == "desk":
        return MATS["M_DeskSurface"]
    if role_hint == "bookcase":
        return MATS["M_WoodWarm"]
    if role_hint == "books":
        low = (mat.name if mat else "").lower()
        if any(k in low for k in ["red", "orange", "yellow"]):
            return MATS["M_RoofTile"]
        if any(k in low for k in ["blue", "green", "teal"]):
            return MATS["M_FabricAccent"]
        return MATS["M_PlasterWall"]
    if role_hint == "lamp":
        low = (mat.name if mat else "").lower()
        if any(k in low for k in ["light", "shade", "white", "cream", "yellow"]):
            return MATS["M_LanternGlow"]
        return MATS["M_WoodDark"]
    if mat is None:
        return MATS["M_WoodWarm"]
    low = mat.name.lower()
    if any(k in low for k in ["wood", "brown", "oak"]):
        return MATS["M_WoodWarm"]
    if any(k in low for k in ["carpet", "fabric", "cloth"]):
        return MATS["M_FabricAccent"]
    if any(k in low for k in ["metal", "silver", "steel"]):
        return MATS["M_MetalTrim"]
    if any(k in low for k in ["white", "cream"]):
        return MATS["M_PlasterWall"]
    if any(k in low for k in ["dark", "black"]):
        return MATS["M_MonitorFrame"]
    return MATS["M_WoodWarm"]


def place_cc0_glb(rel_path: str, tx: float, ty: float, tz: float, target_h=None, target_max=None, rot_y_deg=0.0, role_hint=""):
    glb_path = CC0_DIR / rel_path
    if not glb_path.exists():
        print(f"[warn] Missing CC0: {rel_path}")
        return None
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(glb_path))
    imported = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in imported if o.type == "MESH"]
    if not meshes:
        return None

    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        world_m = m.matrix_world.copy()
        m.parent = None
        m.matrix_world = world_m
        m.select_set(True)
    for o in imported:
        if o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)

    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    obj = bpy.context.active_object

    new_mats = [remap_cc0_material(slot.material, role_hint) for slot in obj.material_slots]
    if not new_mats:
        new_mats = [remap_cc0_material(None, role_hint)]
    for i, nm in enumerate(new_mats):
        if i < len(obj.material_slots):
            obj.material_slots[i].material = nm
        else:
            obj.data.materials.append(nm)

    obj.rotation_euler = Euler((0.0, 0.0, math.radians(rot_y_deg)), "XYZ")
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    corners = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    xs = [c.x for c in corners]
    ys = [c.y for c in corners]
    zs = [c.z for c in corners]
    sx, sy, sz = max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs)
    scale = 1.0
    if target_h and sz > 1e-4:
        scale = target_h / sz
    elif target_max and max(sx, sy, sz) > 1e-4:
        scale = target_max / max(sx, sy, sz)
    obj.scale = (scale, scale, scale)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    corners = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    cx = (min(c.x for c in corners) + max(c.x for c in corners)) * 0.5
    cy = (min(c.y for c in corners) + max(c.y for c in corners)) * 0.5
    min_z = min(c.z for c in corners)
    target_bl = to_bl(tx, ty, tz)
    obj.location = (target_bl.x - cx, target_bl.y - cy, target_bl.z - min_z)
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
    set_smooth(obj, False)
    return obj


def build_floor_and_porch():
    # Main warm wood slab: top sits exactly at y = 0.0
    add_box("Cab_FloorSlab", 0.0, -0.11, 0.0, 6.4, 0.22, 5.8, "M_WoodWarm", bevel=0.025)
    # Dark outer skirting strips (offset outward >= 0.03m so zero coplanar faces)
    add_box("Cab_SkirtFront", 0.0, -0.16, 2.93, 6.48, 0.14, 0.06, "M_WoodDark", bevel=0.012)
    add_box("Cab_SkirtBack", 0.0, -0.16, -2.93, 6.48, 0.14, 0.06, "M_WoodDark", bevel=0.012)
    add_box("Cab_SkirtLeft", -3.23, -0.16, 0.0, 0.06, 0.14, 5.92, "M_WoodDark", bevel=0.012)
    add_box("Cab_SkirtRight", 3.23, -0.16, -1.62, 0.06, 0.14, 2.66, "M_WoodDark", bevel=0.012)

    # Front porch deck extending right side (x in [3.15, 4.18], z in [-0.35, 2.35], top y = -0.04)
    add_box("Cab_PorchDeck", 3.68, -0.13, 1.00, 1.06, 0.18, 2.74, "M_WoodWarm", bevel=0.020)
    add_box("Cab_PorchSkirt", 4.23, -0.18, 1.00, 0.05, 0.12, 2.78, "M_WoodDark", bevel=0.010)
    add_box("Cab_PorchFrontTrim", 3.68, -0.18, 2.39, 1.08, 0.12, 0.05, "M_WoodDark", bevel=0.010)
    # Subtle stone entry step in front of the porch
    add_box("Cab_PorchStep", 3.68, -0.22, 2.62, 0.92, 0.16, 0.42, "M_PlazaStone", bevel=0.022)

    # 8 wooden stilt pilings descending to y = -0.82 (ocean surface is y = -0.34)
    pilings = [
        (-2.85, -2.55), (0.0, -2.55), (2.85, -2.55),
        (-2.85, 2.55), (0.0, 2.55), (2.85, 2.55),
        (3.98, -0.15), (3.98, 2.15),
    ]
    for i, (px, pz) in enumerate(pilings):
        add_cyl(f"Cab_Stilt_{i}", px, -0.52, pz, 0.13, 0.15, 0.64, "M_WoodDark", segs=12)

    # Subtle decorative floor plank seams (raised 0.004m? no, skip flat planes — keep clean plank box UV!)
    # Cozy layered circular rug centered at (0.05, 0.0, 0.35), vertically separated to prevent Z-fighting
    add_cyl("Cab_RugOuter", 0.05, 0.009, 0.35, 1.54, 1.52, 0.018, "M_PlasterWall", segs=36)
    add_cyl("Cab_RugInner", 0.05, 0.022, 0.35, 1.32, 1.30, 0.016, "M_FabricAccent", segs=36)
    add_cyl("Cab_RugDot", 0.05, 0.032, 0.35, 0.62, 0.60, 0.008, "M_DeskSurface", segs=32)


def build_walls_and_window():
    # Wall height 3.15m; thick 0.22m diorama cutaway shells.
    # Back wall centered at z = -2.75 (inner face z = -2.64, outer face z = -2.86).
    # Open panoramic seaside window: x in [-1.65, 1.65], y in [0.44, 2.62]
    add_box("Cab_BackLeft", -2.40, 1.575, -2.75, 1.50, 3.15, 0.22, "M_PlasterWall", bevel=0.015)
    add_box("Cab_BackRight", 2.40, 1.575, -2.75, 1.50, 3.15, 0.22, "M_PlasterWall", bevel=0.015)
    add_box("Cab_BackSillWall", 0.0, 0.22, -2.75, 3.34, 0.44, 0.22, "M_PlasterWall", bevel=0.012)
    add_box("Cab_BackLintel", 0.0, 2.885, -2.75, 3.34, 0.53, 0.22, "M_PlasterWall", bevel=0.012)

    # Interior wood wainscot on back solid walls (separated forward to inner face z = -2.59)
    add_box("Cab_WainBackL", -2.38, 0.46, -2.595, 1.44, 0.92, 0.055, "M_WoodWarm", bevel=0.010)
    add_box("Cab_WainBackC", 0.0, 0.21, -2.595, 3.32, 0.42, 0.055, "M_WoodWarm", bevel=0.010)
    add_box("Cab_WainBackR", 2.38, 0.46, -2.595, 1.44, 0.92, 0.055, "M_WoodWarm", bevel=0.010)

    # Baseboards on back wall (separated forward to z = -2.555)
    add_box("Cab_BaseBack", 0.0, 0.075, -2.555, 6.22, 0.15, 0.04, "M_WoodDark", bevel=0.008)

    # Panoramic seaside window frame & mullions (clear open glass revealing real sky & ocean)
    add_box("Cab_WinSill", 0.0, 0.45, -2.69, 3.46, 0.08, 0.36, "M_WoodDark", bevel=0.014)
    add_box("Cab_WinTop", 0.0, 2.61, -2.75, 3.46, 0.09, 0.30, "M_WoodDark", bevel=0.014)
    add_box("Cab_WinSideL", -1.66, 1.53, -2.75, 0.10, 2.18, 0.28, "M_WoodDark", bevel=0.012)
    add_box("Cab_WinSideR", 1.66, 1.53, -2.75, 0.10, 2.18, 0.28, "M_WoodDark", bevel=0.012)
    # Slender vertical & horizontal mullions (separated slightly in Z so zero Z-fighting)
    add_box("Cab_WinMullV1", -0.55, 1.53, -2.725, 0.055, 2.10, 0.055, "M_WoodDark", bevel=0.008)
    add_box("Cab_WinMullV2", 0.55, 1.53, -2.725, 0.055, 2.10, 0.055, "M_WoodDark", bevel=0.008)
    add_box("Cab_WinMullH", 0.0, 1.98, -2.700, 3.24, 0.050, 0.050, "M_WoodDark", bevel=0.008)
    # Single clean translucent glass sheet inside the opening
    add_box("Cab_WinGlass", 0.0, 1.53, -2.785, 3.22, 2.08, 0.025, "M_GlassTint", bevel=0.0)

    # Exterior coastal balcony ledge & railing outside the panoramic window
    add_box("Cab_BalconyDeck", 0.0, -0.06, -3.16, 4.10, 0.14, 0.68, "M_WoodWarm", bevel=0.016)
    add_box("Cab_BalconyRailTop", 0.0, 0.72, -3.44, 4.06, 0.07, 0.09, "M_WoodDark", bevel=0.012)
    for px in (-1.92, -0.96, 0.0, 0.96, 1.92):
        add_box(f"Cab_BalconyPost_{px:.1f}", px, 0.34, -3.44, 0.08, 0.72, 0.08, "M_WoodDark", bevel=0.010)

    # Two small coastal potted greenery planters sitting outside the window sill
    for idx, px in enumerate((-1.32, 1.32)):
        add_cyl(f"Cab_ExtPot_{idx}", px, 0.14, -3.14, 0.15, 0.19, 0.28, "M_RoofTile", segs=12)
        add_puff(f"Cab_ExtBushA_{idx}", px, 0.38, -3.14, 0.21, 0.18, 0.19, "M_FoliageA")
        add_puff(f"Cab_ExtBushB_{idx}", px + 0.09, 0.45, -3.10, 0.13, 0.12, 0.12, "M_FoliageB")

    # Left wall centered at x = -3.05 (inner face x = -2.94, outer face x = -3.16)
    add_box("Cab_LeftWall", -3.05, 1.575, 0.0, 0.22, 3.15, 5.72, "M_PlasterWall", bevel=0.015)
    # Wainscot offset inward to inner face x = -2.89
    add_box("Cab_WainLeft", -2.905, 0.46, 0.0, 0.055, 0.92, 5.44, "M_WoodWarm", bevel=0.010)
    add_box("Cab_BaseLeft", -2.865, 0.075, 0.0, 0.04, 0.15, 5.48, "M_WoodDark", bevel=0.008)

    # Cutaway crown beam trim along top of both walls (diorama box feel)
    add_box("Cab_CrownBack", 0.0, 3.20, -2.75, 6.46, 0.12, 0.32, "M_WoodDark", bevel=0.018)
    add_box("Cab_CrownLeft", -3.05, 3.20, 0.0, 0.32, 0.12, 5.88, "M_WoodDark", bevel=0.018)
    # Corner timber pillar where walls meet
    add_box("Cab_CornerPost", -2.96, 1.58, -2.66, 0.24, 3.18, 0.24, "M_WoodDark", bevel=0.015)

    # Framed coastal painting on left wall (x around -2.88, z = -0.15, well clear of bookshelf/mirror)
    add_box("Cab_ArtFrame", -2.90, 1.82, -0.18, 0.06, 0.96, 1.24, "M_WoodDark", bevel=0.014)
    add_box("Cab_ArtCanvas", -2.86, 1.82, -0.18, 0.02, 0.80, 1.08, "M_PlasterWall", bevel=0.005)
    add_box("Cab_ArtSea", -2.845, 1.63, -0.18, 0.014, 0.34, 1.04, "M_FabricAccent", bevel=0.003)
    add_puff("Cab_ArtSun", -2.84, 1.98, 0.02, 0.015, 0.12, 0.12, "M_RoofTile", segs=12, rings=8)

    # Warm wall sconce lamp on left wall between painting and front edge
    add_box("Cab_SconceBase", -2.91, 1.92, 1.88, 0.06, 0.24, 0.14, "M_WoodDark", bevel=0.010)
    add_cyl("Cab_SconceShade", -2.75, 1.98, 1.88, 0.11, 0.08, 0.19, "M_LanternGlow", segs=14)
    add_box("Cab_SconceArm", -2.83, 1.89, 1.88, 0.16, 0.035, 0.035, "M_MetalTrim", bevel=0.006)


def build_furniture():
    # 1. Sofa at (-0.35, 0.0, -1.78) facing +Z
    sofa = place_cc0_glb("furniture/loungeDesignSofa.glb", -0.35, 0.0, -1.78, target_max=1.78, rot_y_deg=0.0, role_hint="sofa")
    if sofa is None:
        add_box("Cab_SofaBase", -0.35, 0.22, -1.78, 1.72, 0.36, 0.78, "M_FabricAccent", bevel=0.05)
        add_box("Cab_SofaBack", -0.35, 0.56, -2.06, 1.72, 0.44, 0.20, "M_FabricAccent", bevel=0.05)
    # Throw pillow accents on sofa
    add_box("Cab_PillowL", -0.90, 0.48, -1.86, 0.34, 0.26, 0.16, "M_RoofTile", bevel=0.045, rot_y_deg=18.0, rot_x_deg=-14.0)
    add_box("Cab_PillowR", 0.22, 0.48, -1.86, 0.32, 0.24, 0.15, "M_DeskSurface", bevel=0.045, rot_y_deg=-16.0, rot_x_deg=-12.0)

    # 2. Floor lamp beside sofa at (-1.75, 0.0, -2.05)
    add_cyl("Cab_LampBase", -1.75, 0.03, -2.05, 0.22, 0.19, 0.06, "M_WoodDark", segs=18)
    add_cyl("Cab_LampPole", -1.75, 0.80, -2.05, 0.03, 0.025, 1.50, "M_MetalTrim", segs=12)
    add_cyl("Cab_LampShade", -1.75, 1.58, -2.05, 0.25, 0.16, 0.32, "M_LanternGlow", segs=20)

    # 3. Low coffee table + open guestbook (`target: "guestbook"`) at (0.05, 0.0, -0.45)
    add_box("Cab_TableTop", 0.05, 0.34, -0.45, 1.12, 0.07, 0.64, "M_WoodWarm", bevel=0.020)
    for lx, lz in ((-0.42, -0.68), (0.52, -0.68), (-0.42, -0.22), (0.52, -0.22)):
        add_cyl(f"Cab_TableLeg_{lx:.2f}_{lz:.2f}", lx, 0.16, lz, 0.038, 0.048, 0.32, "M_WoodDark", segs=10)
    # Open leather-bound guestbook
    add_box("Cab_GuestCover", -0.05, 0.388, -0.45, 0.44, 0.024, 0.30, "M_RoofTile", bevel=0.006, rot_y_deg=10.0)
    add_box("Cab_GuestPageL", -0.15, 0.408, -0.43, 0.18, 0.016, 0.25, "M_PlasterWall", bevel=0.004, rot_y_deg=10.0)
    add_box("Cab_GuestPageR", 0.04, 0.408, -0.465, 0.18, 0.016, 0.25, "M_PlasterWall", bevel=0.004, rot_y_deg=10.0)
    add_box("Cab_GuestRibbon", -0.055, 0.419, -0.448, 0.028, 0.008, 0.32, "M_MetalTrim", bevel=0.002, rot_y_deg=10.0)
    # Ceramic tea mug next to the guestbook
    add_cyl("Cab_Mug", 0.38, 0.435, -0.36, 0.056, 0.062, 0.12, "M_PlasterWall", segs=14)
    add_cyl("Cab_MugTea", 0.38, 0.488, -0.36, 0.048, 0.048, 0.015, "M_WoodWarm", segs=14)

    # 4. Bookshelf (`target: "bookshelf"`) against left wall at (-2.55, 0.0, -1.65)
    shelf = place_cc0_glb("furniture/bookcaseOpen.glb", -2.55, 0.0, -1.65, target_h=1.78, rot_y_deg=90.0, role_hint="bookcase")
    if shelf is None:
        add_box("Cab_ShelfBody", -2.55, 0.88, -1.65, 0.46, 1.76, 1.12, "M_WoodWarm", bevel=0.018)
    # Crisp colorful designer-toy book clusters resting cleanly on shelf tiers
    for bz, bh, mat in [(-1.82, 0.24, "M_RoofTile"), (-1.73, 0.28, "M_FabricAccent"), (-1.65, 0.21, "M_MetalTrim")]:
        add_box(f"Cab_BookA_{bz:.2f}", -2.53, 1.15 + bh * 0.5, bz, 0.18, bh, 0.07, mat, bevel=0.006)
    for bz, bh, mat in [(-1.52, 0.22, "M_PlasterWall"), (-1.44, 0.26, "M_RoofTile"), (-1.35, 0.20, "M_FabricAccent")]:
        add_box(f"Cab_BookB_{bz:.2f}", -2.53, 0.62 + bh * 0.5, bz, 0.18, bh, 0.07, mat, bevel=0.006)
    add_puff("Cab_ShelfPlantPot", -2.52, 1.56, -1.45, 0.09, 0.08, 0.09, "M_RoofTile", segs=10, rings=6)
    add_puff("Cab_ShelfPlantLeaf", -2.52, 1.66, -1.45, 0.12, 0.09, 0.12, "M_FoliageA", segs=10, rings=6)

    # 5. Standing Mirror (`target: "mirror"`) at (-2.45, 0.0, 1.15) angled 22 deg inward
    ang = 22.0
    rad = math.radians(ang)
    add_box("Cab_MirFrame", -2.45, 0.86, 1.15, 0.09, 1.62, 0.80, "M_WoodWarm", bevel=0.018, rot_y_deg=ang)
    add_box("Cab_MirTrim", -2.42, 0.86, 1.15, 0.05, 1.48, 0.68, "M_MetalTrim", bevel=0.010, rot_y_deg=ang)
    # Reflective glass offset inward (+X) by 0.04m so zero Z-fighting
    gx = -2.45 + math.cos(rad) * 0.052
    gz = 1.15 - math.sin(rad) * 0.052
    add_box("Cab_MirGlass", gx, 0.86, gz, 0.018, 1.40, 0.60, "M_GlassTint", bevel=0.0, rot_y_deg=ang)
    add_box("Cab_MirBase", -2.45, 0.045, 1.15, 0.34, 0.09, 0.86, "M_WoodDark", bevel=0.014, rot_y_deg=ang)

    # 6. Personal Workbench (`target: "workbench"`) at (2.18, 0.0, -1.72) rotated -26 deg
    wb_x, wb_z, wb_rot = 2.18, -1.72, -26.0
    wb_rad = math.radians(wb_rot)
    add_box("Cab_DeskTop", wb_x, 0.72, wb_z, 1.42, 0.075, 0.78, "M_DeskSurface", bevel=0.018, rot_y_deg=wb_rot)
    for lx, lz in ((-0.60, -0.30), (0.60, -0.30), (-0.60, 0.30), (0.60, 0.30)):
        wx = wb_x + lx * math.cos(wb_rad) + lz * math.sin(wb_rad)
        wz = wb_z - lx * math.sin(wb_rad) + lz * math.cos(wb_rad)
        add_box(f"Cab_DeskLeg_{lx:.2f}_{lz:.2f}", wx, 0.35, wz, 0.075, 0.70, 0.075, "M_WoodWarm", bevel=0.010, rot_y_deg=wb_rot)
    # Monitor centered on desk (screen quad drawn dynamically in props.rs!)
    mx = wb_x - 0.14 * math.sin(wb_rad)
    mz = wb_z - 0.14 * math.cos(wb_rad)
    add_box("Cab_MonStand", mx, 0.84, mz, 0.16, 0.18, 0.08, "M_MonitorFrame", bevel=0.010, rot_y_deg=wb_rot)
    add_box("Cab_MonBase", mx, 0.768, mz, 0.28, 0.024, 0.20, "M_MonitorFrame", bevel=0.008, rot_y_deg=wb_rot)
    add_box("Cab_MonFrame", mx, 1.09, mz, 0.86, 0.48, 0.055, "M_MonitorFrame", bevel=0.012, rot_y_deg=wb_rot)
    # Cute miniature charging phone dock on the desk
    dx = wb_x + 0.46 * math.cos(wb_rad) + 0.08 * math.sin(wb_rad)
    dz = wb_z - 0.46 * math.sin(wb_rad) + 0.08 * math.cos(wb_rad)
    add_box("Cab_PhoneDock", dx, 0.785, dz, 0.14, 0.045, 0.12, "M_WoodDark", bevel=0.008, rot_y_deg=wb_rot)
    add_box("Cab_PhoneProp", dx, 0.865, dz, 0.09, 0.15, 0.020, "M_MonitorFrame", bevel=0.006, rot_y_deg=wb_rot, rot_x_deg=-16.0)
    # Small warm desk lamp
    lx = wb_x - 0.48 * math.cos(wb_rad) - 0.12 * math.sin(wb_rad)
    lz = wb_z + 0.48 * math.sin(wb_rad) - 0.12 * math.cos(wb_rad)
    add_cyl("Cab_DeskLampBase", lx, 0.78, lz, 0.095, 0.085, 0.045, "M_MetalTrim", segs=12)
    add_cyl("Cab_DeskLampPost", lx, 0.96, lz, 0.02, 0.018, 0.34, "M_MetalTrim", segs=10)
    add_cyl("Cab_DeskLampShade", lx + 0.04, 1.13, lz + 0.03, 0.12, 0.075, 0.15, "M_LanternGlow", segs=14)

    # 7. Indoor Goal Plant Pot (`target: "plant"`) sunlit between sofa & workbench at (0.98, 0.0, -2.26)
    add_cyl("Cab_GoalPot", 0.98, 0.21, -2.26, 0.19, 0.25, 0.42, "M_RoofTile", segs=18)
    add_cyl("Cab_GoalPotRim", 0.98, 0.40, -2.26, 0.275, 0.275, 0.065, "M_RoofTile", segs=18)
    add_cyl("Cab_GoalSoil", 0.98, 0.415, -2.26, 0.225, 0.225, 0.022, "M_WoodDark", segs=16)

    # 8. Front Entrance Archway & Door (`target: "door"`) at (2.98, 0.0, 0.95)
    add_box("Cab_DoorJambL", 2.98, 1.16, 0.38, 0.18, 2.32, 0.14, "M_WoodDark", bevel=0.014)
    add_box("Cab_DoorJambR", 2.98, 1.16, 1.52, 0.18, 2.32, 0.14, "M_WoodDark", bevel=0.014)
    add_box("Cab_DoorLintel", 2.98, 2.36, 0.95, 0.22, 0.18, 1.38, "M_WoodDark", bevel=0.016)
    # Warm-wood door leaf with small glass window & brass knob
    add_box("Cab_DoorLeaf", 3.00, 1.12, 0.95, 0.08, 2.22, 1.02, "M_WoodWarm", bevel=0.016)
    add_box("Cab_DoorWinFrame", 2.95, 1.58, 0.95, 0.035, 0.56, 0.46, "M_WoodDark", bevel=0.008)
    add_box("Cab_DoorWinGlass", 2.935, 1.58, 0.95, 0.015, 0.46, 0.36, "M_GlassTint", bevel=0.0)
    add_puff("Cab_DoorKnobIn", 2.91, 1.04, 1.30, 0.048, 0.048, 0.048, "M_MetalTrim", segs=12, rings=8)
    add_puff("Cab_DoorKnobOut", 3.09, 1.04, 1.30, 0.048, 0.048, 0.048, "M_MetalTrim", segs=12, rings=8)
    # Welcome doormat inside the door
    add_box("Cab_Doormat", 2.42, 0.014, 0.95, 0.62, 0.028, 0.96, "M_FabricAccent", bevel=0.010)
    add_box("Cab_DoormatTrim", 2.42, 0.010, 0.95, 0.70, 0.018, 1.04, "M_WoodDark", bevel=0.008)

    # 9. Houseplate Plaque (`target: "doorplate"`) mounted on the upper back-right warm wall
    # facing straight +Z so NO.XXX is crisp & unobstructed from every cutaway angle
    add_box("Cab_PlateBack", 2.36, 2.02, -2.60, 0.74, 0.36, 0.05, "M_WoodDark", bevel=0.012)
    add_box("Cab_PlateBrass", 2.36, 2.02, -2.565, 0.66, 0.29, 0.024, "M_MetalTrim", bevel=0.008)

    # 10. Porch Mailbox (`target: "mailbox"`) at (3.55, -0.04, 1.85)
    add_box("Cab_MailPost", 3.55, 0.44, 1.85, 0.10, 0.96, 0.10, "M_WoodDark", bevel=0.012)
    add_box("Cab_MailBase", 3.55, 0.94, 1.85, 0.28, 0.05, 0.46, "M_WoodDark", bevel=0.008)
    add_box("Cab_MailBody", 3.55, 1.09, 1.85, 0.26, 0.26, 0.44, "M_RoofTile", bevel=0.045)
    add_box("Cab_MailRoof", 3.55, 1.24, 1.85, 0.28, 0.08, 0.48, "M_WoodDark", bevel=0.020)
    add_box("Cab_MailSlot", 3.55, 1.13, 2.078, 0.18, 0.05, 0.020, "M_MetalTrim", bevel=0.004)


def generate_world_box_uvs():
    scale = 0.45
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        mesh = obj.data
        uv_layer = mesh.uv_layers.active or mesh.uv_layers.new(name="UVMap")
        mw = obj.matrix_world
        rot_m = mw.to_3x3().normalized()
        for poly in mesh.polygons:
            n = (rot_m @ poly.normal).normalized()
            ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
            for li in poly.loop_indices:
                v = mesh.vertices[mesh.loops[li].vertex_index]
                wp = mw @ v.co
                if ay >= ax and ay >= az:
                    u, v_uv = wp.x * scale, wp.z * scale
                elif ax >= az:
                    u, v_uv = wp.y * scale, wp.z * scale
                else:
                    u, v_uv = wp.x * scale, wp.y * scale
                uv_layer.data[li].uv = (u, v_uv)


def build_scene_bvh():
    verts = []
    polys = []
    offset = 0
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        mesh = obj.data
        mesh.calc_loop_triangles()
        mw = obj.matrix_world
        mats = list(mesh.materials)
        local_verts = [mw @ v.co for v in mesh.vertices]
        verts.extend(local_verts)
        for tri in mesh.loop_triangles:
            mat = mats[tri.material_index] if tri.material_index < len(mats) else None
            if mat and mat.name in EMISSIVE_OR_GLASS:
                continue
            polys.append((offset + tri.vertices[0], offset + tri.vertices[1], offset + tri.vertices[2]))
        offset += len(local_verts)
    return BVHTree.FromPolygons(verts, polys)


def bake_vertex_ao():
    bvh = build_scene_bvh()
    samples = []
    count = 16
    golden = math.pi * (3.0 - math.sqrt(5.0))
    for i in range(count):
        z = (i + 0.5) / count
        r = math.sqrt(max(0.0, 1.0 - z * z))
        theta = golden * i
        samples.append(Vector((math.cos(theta) * r, math.sin(theta) * r, z)))

    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        mesh = obj.data
        while len(mesh.color_attributes) > 0:
            mesh.color_attributes.remove(mesh.color_attributes[0])
        col_attr = mesh.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")
        mesh.color_attributes.active_color = col_attr
        mesh.color_attributes.render_color_index = 0

        mw = obj.matrix_world
        rot_m = mw.to_3x3().normalized()
        mats = list(mesh.materials)

        vert_ao = [1.0] * len(mesh.vertices)
        for v_i, v in enumerate(mesh.vertices):
            wp = mw @ v.co
            wn = (rot_m @ v.normal).normalized()
            up_ref = Vector((0, 0, 1)) if abs(wn.z) < 0.92 else Vector((1, 0, 0))
            t1 = wn.cross(up_ref).normalized()
            t2 = wn.cross(t1).normalized()
            origin = wp + wn * 0.035
            hits = 0.0
            for s in samples:
                d = t1 * s.x + t2 * s.y + wn * s.z
                hit = bvh.ray_cast(origin, d, 1.9)
                if hit[0] is not None:
                    hits += 1.0 - min(1.0, hit[3] / 1.9) * 0.55
            occ = hits / count
            ground_lift = 1.0
            if wp.z < 0.18 and wp.z >= -0.05:
                ground_lift = 0.88 + 0.12 * max(0.0, wp.z / 0.18)
            vert_ao[v_i] = max(0.56, min(1.0, (1.0 - occ * 0.50) * ground_lift))

        for poly in mesh.polygons:
            mat = mats[poly.material_index] if poly.material_index < len(mats) else None
            mname = mat.name if mat else ""
            skip = mat is not None and mname in EMISSIVE_OR_GLASS
            for li in poly.loop_indices:
                v_idx = mesh.loops[li].vertex_index
                ao = 1.0 if skip else vert_ao[v_idx]
                col_attr.data[li].color = (ao, ao, ao, 1.0)


def main():
    clear_scene()
    init_materials()
    build_floor_and_porch()
    build_walls_and_window()
    build_furniture()

    print("[build_world_cabin] Generating world-space box UVs...")
    generate_world_box_uvs()
    print("[build_world_cabin] Baking BVHTree vertex ambient occlusion...")
    bake_vertex_ao()

    bpy.ops.export_scene.gltf(
        filepath=str(OUT_GLB),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
        export_normals=True,
        export_texcoords=True,
        export_vertex_color="ACTIVE",
        export_draco_mesh_compression_enable=False,
    )
    size_kb = OUT_GLB.stat().st_size / 1024.0
    print(f"[build_world_cabin] Exported {OUT_GLB} ({size_kb:.1f} KB)")


if __name__ == "__main__":
    main()
