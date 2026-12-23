#!/usr/bin/env python3
"""
Build upgraded Nendoroid-grade stylized Q-version 3D rigged chibi Agent GLB:
  - Sculpted tapered bezier-like hair locks, layered bangs & ahoge
  - Expressive multi-layer eyes (eyelash arch, colored retintable M_Iris, glossy pupil,
    twin catchlights, cute smile, curved brows, rosy blush)
  - Pleated flared tunic dress, layered collar shawl, ribbon waist bow, cuffed sleeves & boots
  - Refined provider accessories (Acc_Claude, Acc_Gpt, Acc_Deepseek, Acc_Gemini, Acc_Generic)
  - Soft height/crevice Vertex AO (COLOR_0)
  - Exact 11-bone ChibiRig & 7 smooth looping NLA animations

Output:
  src/apps/mobile/ai-messenger/world-scene/assets/agent_chibi.glb
"""

import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Vector

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent
OUT_DIR = REPO_ROOT / "src/apps/mobile/ai-messenger/world-scene/assets"
OUT_DIR.mkdir(parents=True, exist_ok=True)
OUT_GLB = OUT_DIR / "agent_chibi.glb"


def to_bl(tx: float, ty: float, tz: float) -> Vector:
    return Vector((tx, -tz, ty))


def hex_lin(h: str):
    h = h.lstrip("#")
    def s2l(c: float) -> float:
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return tuple(s2l(int(h[i : i + 2], 16) / 255.0) for i in (0, 2, 4))


MATS = {}


def make_mat(name: str, hex_color: str, roughness=0.58, metallic=0.0, emission_hex=None, emission_strength=0.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*hex_lin(hex_color), 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission_hex and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*hex_lin(emission_hex), 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    MATS[name] = mat
    return mat


def init_materials():
    make_mat("M_Skin", "#ffefe3", roughness=0.66)
    make_mat("M_Eyes", "#171426", roughness=0.10, metallic=0.06)
    make_mat("M_Iris", "#38bdf8", roughness=0.16, metallic=0.04, emission_hex="#38bdf8", emission_strength=0.18)
    make_mat("M_EyeLash", "#21192b", roughness=0.45)
    make_mat("M_EyeShine", "#ffffff", roughness=0.08, emission_hex="#ffffff", emission_strength=0.75)
    make_mat("M_Blush", "#ff99a8", roughness=0.72)
    make_mat("M_Hair", "#4f6d9a", roughness=0.52)
    make_mat("M_OutfitPrimary", "#3b82c4", roughness=0.70)
    make_mat("M_OutfitTrim", "#faf6ee", roughness=0.62)
    make_mat("M_Boots", "#2b3248", roughness=0.48)
    make_mat("M_Accent", "#f5be58", roughness=0.30, metallic=0.48)
    make_mat("M_Halo", "#5eead4", roughness=0.22, emission_hex="#5eead4", emission_strength=1.45)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def set_smooth(obj):
    if obj.type == "MESH" and obj.data.polygons:
        obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))
        obj.data.update()


def make_sphere(name, tx, ty, tz, rx, ry, rz, mat_name, segs=18, rings=12, rot_x=0.0, rot_y=0.0, rot_z=0.0):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=1.0, location=to_bl(tx, ty, tz))
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (rx, rz, ry)
    obj.rotation_euler = Euler((math.radians(rot_x), math.radians(rot_z), math.radians(rot_y)), "XYZ")
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    obj.data.materials.clear()
    obj.data.materials.append(MATS[mat_name])
    set_smooth(obj)
    return obj


def make_cyl(name, tx, ty, tz, r_top, r_bot, h, mat_name, segs=16, rot_x=0.0, rot_y=0.0, rot_z=0.0):
    bpy.ops.mesh.primitive_cone_add(vertices=segs, radius1=r_bot, radius2=r_top, depth=h, location=to_bl(tx, ty, tz))
    obj = bpy.context.active_object
    obj.name = name
    obj.rotation_euler = Euler((math.radians(rot_x), math.radians(rot_z), math.radians(rot_y)), "XYZ")
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    obj.data.materials.clear()
    obj.data.materials.append(MATS[mat_name])
    set_smooth(obj)
    return obj


def make_torus(name, tx, ty, tz, major_r, minor_r, mat_name, rot_x=0.0, rot_y=0.0, rot_z=0.0, segs=22):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major_r,
        minor_radius=minor_r,
        major_segments=segs,
        minor_segments=8,
        location=to_bl(tx, ty, tz),
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.rotation_euler = Euler((math.radians(rot_x), math.radians(rot_z), math.radians(rot_y)), "XYZ")
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    obj.data.materials.clear()
    obj.data.materials.append(MATS[mat_name])
    set_smooth(obj)
    return obj


def make_hair_strand(name, pts_three, radii, mat_name, sides=8, flatten=0.68):
    """Sculpted tapered anime-chibi hair lock following 3D control points."""
    bm = bmesh.new()
    rings = []
    n = len(pts_three)
    for i, (pt, rad) in enumerate(zip(pts_three, radii)):
        p = to_bl(*pt)
        if i == 0:
            t = (to_bl(*pts_three[1]) - p).normalized()
        elif i == n - 1:
            t = (p - to_bl(*pts_three[-2])).normalized()
        else:
            t = (to_bl(*pts_three[i + 1]) - to_bl(*pts_three[i - 1])).normalized()
        ref = Vector((0, 1, 0)) if abs(t.y) < 0.92 else Vector((1, 0, 0))
        b1 = t.cross(ref).normalized()
        b2 = b1.cross(t).normalized()
        ring = []
        for s in range(sides):
            a = (s / sides) * math.tau
            offset = b1 * math.cos(a) * rad + b2 * math.sin(a) * rad * flatten
            ring.append(bm.verts.new(p + offset))
        rings.append(ring)
    for i in range(n - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(sides):
            sn = (s + 1) % sides
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    bm.normal_update()
    mesh = bpy.data.meshes.new(name + "_mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(MATS[mat_name])
    set_smooth(obj)
    return obj


def make_pleated_skirt(name, ty_bot, ty_top, r_bot, r_top, pleats=10, depth=0.018, mat_name="M_OutfitPrimary"):
    bm = bmesh.new()
    segs = pleats * 4
    rows = 4
    rings = []
    for ri in range(rows + 1):
        t = ri / rows
        y = ty_bot + (ty_top - ty_bot) * t
        r_base = r_bot + (r_top - r_bot) * t
        amp = depth * (1.0 - t * 0.65)
        ring = []
        for s in range(segs):
            a = (s / segs) * math.tau
            r = r_base + math.sin(a * pleats) * amp
            ring.append(bm.verts.new(to_bl(math.cos(a) * r, y, math.sin(a) * r)))
        rings.append(ring)
    for ri in range(rows):
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((rings[ri][s], rings[ri][sn], rings[ri + 1][sn], rings[ri + 1][s]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    bm.normal_update()
    mesh = bpy.data.meshes.new(name + "_mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(MATS[mat_name])
    set_smooth(obj)
    return obj


def bind_rigid_to_bone(mesh_obj, arm_obj, bone_name: str):
    mesh_obj.parent = arm_obj
    vg = mesh_obj.vertex_groups.get(bone_name) or mesh_obj.vertex_groups.new(name=bone_name)
    all_idx = [v.index for v in mesh_obj.data.vertices]
    vg.add(all_idx, 1.0, "REPLACE")
    mod = mesh_obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj


def join_and_bind(parts, name: str, arm_obj, bone_name: str):
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1:
        bpy.ops.object.join()
    obj = bpy.context.active_object
    obj.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    bind_rigid_to_bone(obj, arm_obj, bone_name)
    return obj


def build_armature():
    arm_data = bpy.data.armatures.new("ChibiArmature")
    arm_obj = bpy.data.objects.new("ChibiRig", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    bones_spec = [
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.14, 0.0), None),
        ("Pelvis", (0.0, 0.24, 0.0), (0.0, 0.36, 0.0), "Root"),
        ("Spine", (0.0, 0.36, 0.0), (0.0, 0.56, 0.0), "Pelvis"),
        ("Head", (0.0, 0.56, 0.0), (0.0, 0.88, 0.0), "Spine"),
        ("HairTail", (0.0, 0.68, -0.17), (0.0, 0.50, -0.24), "Head"),
        ("Arm_L", (-0.135, 0.50, 0.0), (-0.21, 0.40, 0.0), "Spine"),
        ("Forearm_L", (-0.21, 0.40, 0.0), (-0.26, 0.30, 0.04), "Arm_L"),
        ("Arm_R", (0.135, 0.50, 0.0), (0.21, 0.40, 0.0), "Spine"),
        ("Forearm_R", (0.21, 0.40, 0.0), (0.26, 0.30, 0.04), "Arm_R"),
        ("Leg_L", (-0.068, 0.24, 0.0), (-0.068, 0.04, 0.0), "Pelvis"),
        ("Leg_R", (0.068, 0.24, 0.0), (0.068, 0.04, 0.0), "Pelvis"),
    ]
    eb = arm_data.edit_bones
    for name, head, tail, parent_name in bones_spec:
        b = eb.new(name)
        b.head = to_bl(*head)
        b.tail = to_bl(*tail)
        if parent_name:
            b.parent = eb[parent_name]
            b.use_connect = False

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def build_character_meshes(arm_obj):
    # --- Sculpted Head & Ears ---
    head = make_sphere("HeadBall", 0.0, 0.72, 0.0, 0.220, 0.194, 0.205, "M_Skin", segs=24, rings=16)
    ear_l = make_sphere("EarL", -0.210, 0.70, -0.01, 0.040, 0.050, 0.034, "M_Skin", segs=10, rings=8)
    ear_r = make_sphere("EarR", 0.210, 0.70, -0.01, 0.040, 0.050, 0.034, "M_Skin", segs=10, rings=8)
    join_and_bind([head, ear_l, ear_r], "Body_SkinHead", arm_obj, "Head")

    # --- Multi-layer Nendoroid Eyes, Lashes, Colored Iris, Brows, Smile & Blush ---
    eye_parts = []
    for side in (-1.0, 1.0):
        ex = side * 0.084
        # Upper lash arch
        eye_parts.append(make_hair_strand(f"Lash_{side}", [
            (ex - 0.044, 0.736, 0.174),
            (ex, 0.752, 0.190),
            (ex + 0.044, 0.734, 0.174),
        ], [0.008, 0.013, 0.008], "M_EyeLash", sides=6, flatten=0.55))
        # Subtle delicate brow
        eye_parts.append(make_hair_strand(f"Brow_{side}", [
            (ex - 0.030, 0.778, 0.168),
            (ex, 0.786, 0.174),
            (ex + 0.030, 0.776, 0.168),
        ], [0.005, 0.007, 0.005], "M_Hair", sides=5, flatten=0.6))
        # Deep base eye oval
        eye_parts.append(make_sphere(f"EyeBase_{side}", ex, 0.702, 0.180, 0.041, 0.050, 0.018, "M_Eyes", segs=14, rings=10))
        # Colored iris lower glow disc
        eye_parts.append(make_sphere(f"Iris_{side}", ex, 0.691, 0.192, 0.032, 0.032, 0.012, "M_Iris", segs=12, rings=8))
        # Inner dark pupil
        eye_parts.append(make_sphere(f"Pupil_{side}", ex, 0.708, 0.196, 0.018, 0.024, 0.008, "M_Eyes", segs=10, rings=8))
        # Big upper + tiny lower catchlights
        eye_parts.append(make_sphere(f"ShineA_{side}", ex - 0.013, 0.728, 0.204, 0.013, 0.015, 0.008, "M_EyeShine", segs=8, rings=6))
        eye_parts.append(make_sphere(f"ShineB_{side}", ex + 0.014, 0.684, 0.202, 0.006, 0.007, 0.005, "M_EyeShine", segs=6, rings=5))
        # Soft rosy blush
        eye_parts.append(make_sphere(f"Blush_{side}", side * 0.132, 0.656, 0.156, 0.036, 0.016, 0.012, "M_Blush", segs=10, rings=8))

    # Cute tiny smiling mouth
    eye_parts.append(make_hair_strand("Smile", [
        (-0.024, 0.650, 0.186),
        (0.0, 0.640, 0.192),
        (0.024, 0.650, 0.186),
    ], [0.004, 0.006, 0.004], "M_EyeLash", sides=5, flatten=0.6))
    join_and_bind(eye_parts, "Body_Eyes", arm_obj, "Head")

    # --- Sculpted Helmet Hair + Tapered Curved Bangs + Side Locks + Ahoge ---
    hair_parts = [
        make_sphere("HairCap", 0.0, 0.758, -0.024, 0.238, 0.206, 0.232, "M_Hair", segs=22, rings=14),
        # Center sweeping bang
        make_hair_strand("Bang_C", [(0.0, 0.90, 0.11), (-0.01, 0.82, 0.215), (0.01, 0.735, 0.215)], [0.056, 0.044, 0.014], "M_Hair"),
        # Inner left & right bangs
        make_hair_strand("Bang_L1", [(-0.07, 0.90, 0.10), (-0.095, 0.82, 0.205), (-0.078, 0.73, 0.205)], [0.052, 0.040, 0.014], "M_Hair"),
        make_hair_strand("Bang_R1", [(0.07, 0.90, 0.10), (0.095, 0.82, 0.205), (0.078, 0.73, 0.205)], [0.052, 0.040, 0.014], "M_Hair"),
        # Cheek-framing side locks
        make_hair_strand("Side_L", [(-0.145, 0.87, 0.06), (-0.195, 0.75, 0.125), (-0.180, 0.615, 0.110), (-0.150, 0.56, 0.085)], [0.052, 0.044, 0.028, 0.010], "M_Hair"),
        make_hair_strand("Side_R", [(0.145, 0.87, 0.06), (0.195, 0.75, 0.125), (0.180, 0.615, 0.110), (0.150, 0.56, 0.085)], [0.052, 0.044, 0.028, 0.010], "M_Hair"),
        # Cute bouncing ahoge strand on top
        make_hair_strand("Ahoge", [(0.0, 0.955, 0.01), (0.035, 1.035, 0.02), (0.085, 1.025, 0.03), (0.095, 0.985, 0.03)], [0.022, 0.016, 0.010, 0.004], "M_Hair"),
    ]
    join_and_bind(hair_parts, "Body_HairBase", arm_obj, "Head")

    # --- Pleated Flared Tunic / Dress + Layered Collar & Bow ---
    skirt = make_pleated_skirt("CoatPleats", 0.225, 0.44, 0.198, 0.112, pleats=10, depth=0.016, mat_name="M_OutfitPrimary")
    bodice = make_cyl("CoatBodice", 0.0, 0.47, 0.0, 0.112, 0.118, 0.13, "M_OutfitPrimary", segs=18)
    chest = make_sphere("CoatUpper", 0.0, 0.51, 0.0, 0.126, 0.072, 0.106, "M_OutfitPrimary", segs=16, rings=10)
    join_and_bind([skirt, bodice, chest], "Body_OutfitPrimary", arm_obj, "Spine")

    collar = make_torus("Collar", 0.0, 0.548, 0.0, 0.112, 0.025, "M_OutfitTrim")
    hem = make_torus("HemTrim", 0.0, 0.232, 0.0, 0.192, 0.017, "M_OutfitTrim")
    belt = make_torus("Belt", 0.0, 0.415, 0.0, 0.122, 0.017, "M_Accent")
    bow_l = make_sphere("BowL", -0.034, 0.51, 0.118, 0.030, 0.020, 0.014, "M_Accent", segs=10, rings=8)
    bow_r = make_sphere("BowR", 0.034, 0.51, 0.118, 0.030, 0.020, 0.014, "M_Accent", segs=10, rings=8)
    bow_c = make_sphere("BowC", 0.0, 0.51, 0.126, 0.014, 0.014, 0.014, "M_OutfitTrim", segs=8, rings=6)
    join_and_bind([collar, hem, belt, bow_l, bow_r, bow_c], "Body_OutfitTrim", arm_obj, "Spine")

    # --- Puffy Cuffed Arms & Hands ---
    arm_l = make_sphere("ArmL_Puff", -0.168, 0.465, 0.0, 0.056, 0.068, 0.054, "M_OutfitPrimary", segs=12, rings=8, rot_z=34)
    join_and_bind([arm_l], "Body_ArmL", arm_obj, "Arm_L")
    fore_l = make_cyl("ForeL_Mesh", -0.228, 0.372, 0.018, 0.036, 0.044, 0.10, "M_OutfitTrim", segs=12, rot_z=24)
    hand_l = make_sphere("HandL", -0.258, 0.305, 0.036, 0.040, 0.038, 0.038, "M_Skin", segs=10, rings=8)
    join_and_bind([fore_l, hand_l], "Body_HandL", arm_obj, "Forearm_L")

    arm_r = make_sphere("ArmR_Puff", 0.168, 0.465, 0.0, 0.056, 0.068, 0.054, "M_OutfitPrimary", segs=12, rings=8, rot_z=-34)
    join_and_bind([arm_r], "Body_ArmR", arm_obj, "Arm_R")
    fore_r = make_cyl("ForeR_Mesh", 0.228, 0.372, 0.018, 0.036, 0.044, 0.10, "M_OutfitTrim", segs=12, rot_z=-24)
    hand_r = make_sphere("HandR", 0.258, 0.305, 0.036, 0.040, 0.038, 0.038, "M_Skin", segs=10, rings=8)
    join_and_bind([fore_r, hand_r], "Body_HandR", arm_obj, "Forearm_R")

    # --- Legs, Sock Cuffs & Chunky Boots (feet bottom at y = 0) ---
    leg_l = make_cyl("LegL_Mesh", -0.068, 0.165, 0.0, 0.042, 0.038, 0.15, "M_Skin", segs=12)
    sock_l = make_torus("SockL", -0.068, 0.102, 0.0, 0.042, 0.013, "M_OutfitTrim", segs=14)
    boot_l = make_sphere("BootL", -0.068, 0.050, 0.026, 0.056, 0.050, 0.082, "M_Boots", segs=14, rings=8)
    join_and_bind([leg_l, sock_l, boot_l], "Body_LegL", arm_obj, "Leg_L")

    leg_r = make_cyl("LegR_Mesh", 0.068, 0.165, 0.0, 0.042, 0.038, 0.15, "M_Skin", segs=12)
    sock_r = make_torus("SockR", 0.068, 0.102, 0.0, 0.042, 0.013, "M_OutfitTrim", segs=14)
    boot_r = make_sphere("BootR", 0.068, 0.050, 0.026, 0.056, 0.050, 0.082, "M_Boots", segs=14, rings=8)
    join_and_bind([leg_r, sock_r, boot_r], "Body_LegR", arm_obj, "Leg_R")

    # --- Upgraded Provider Accessories ---
    # Claude: tilted pleated beret + gold feather quill + long sculpted side curls
    claude_parts = [
        make_sphere("Cl_Beret", -0.04, 0.945, -0.02, 0.215, 0.072, 0.195, "M_OutfitPrimary", segs=20, rings=10, rot_z=12),
        make_torus("Cl_Rim", -0.04, 0.895, -0.02, 0.18, 0.016, "M_OutfitTrim", rot_z=12),
        make_hair_strand("Cl_Quill", [(0.08, 0.95, 0.05), (0.17, 1.05, 0.02), (0.24, 1.11, -0.03)], [0.016, 0.022, 0.005], "M_Accent"),
        make_hair_strand("Cl_CurlL", [(-0.19, 0.78, -0.02), (-0.23, 0.64, 0.0), (-0.20, 0.48, 0.02)], [0.048, 0.054, 0.020], "M_Hair"),
        make_hair_strand("Cl_CurlR", [(0.19, 0.78, -0.02), (0.23, 0.64, 0.0), (0.20, 0.48, 0.02)], [0.048, 0.054, 0.020], "M_Hair"),
    ]
    join_and_bind(claude_parts, "Acc_Claude", arm_obj, "Head")

    # GPT: sleek curved dragon horns + emerald halo ring
    gpt_parts = [
        make_hair_strand("Gp_HornL", [(-0.11, 0.91, 0.02), (-0.17, 1.00, 0.0), (-0.19, 1.09, -0.05)], [0.042, 0.028, 0.008], "M_Accent", sides=8, flatten=0.9),
        make_hair_strand("Gp_HornR", [(0.11, 0.91, 0.02), (0.17, 1.00, 0.0), (0.19, 1.09, -0.05)], [0.042, 0.028, 0.008], "M_Accent", sides=8, flatten=0.9),
        make_torus("Gp_Halo", 0.0, 1.12, -0.01, 0.165, 0.016, "M_Halo"),
    ]
    join_and_bind(gpt_parts, "Acc_Gpt", arm_obj, "Head")

    # DeepSeek: dynamic curved sculpted twin-tails + pearl hair ties
    ds_parts = [
        make_hair_strand("Ds_TailL", [(-0.18, 0.80, -0.08), (-0.28, 0.74, -0.14), (-0.31, 0.56, -0.16), (-0.26, 0.40, -0.14)], [0.055, 0.072, 0.058, 0.016], "M_Hair"),
        make_hair_strand("Ds_TailR", [(0.18, 0.80, -0.08), (0.28, 0.74, -0.14), (0.31, 0.56, -0.16), (0.26, 0.40, -0.14)], [0.055, 0.072, 0.058, 0.016], "M_Hair"),
        make_torus("Ds_TieL", -0.195, 0.80, -0.08, 0.044, 0.015, "M_Accent", rot_y=60),
        make_torus("Ds_TieR", 0.195, 0.80, -0.08, 0.044, 0.015, "M_Accent", rot_y=-60),
    ]
    join_and_bind(ds_parts, "Acc_Deepseek", arm_obj, "HairTail")

    # Gemini: starlight hairband + twin hovering faceted star crystals
    gem_parts = [
        make_torus("Gm_Band", 0.0, 0.875, -0.01, 0.212, 0.020, "M_Accent", rot_x=18),
        make_sphere("Gm_GemL", -0.25, 0.96, 0.04, 0.046, 0.068, 0.046, "M_Halo", segs=6, rings=4),
        make_sphere("Gm_GemR", 0.25, 0.96, 0.04, 0.046, 0.068, 0.046, "M_Accent", segs=6, rings=4),
        make_hair_strand("Gm_BackTail", [(0.0, 0.78, -0.18), (0.0, 0.62, -0.24), (0.0, 0.44, -0.22)], [0.095, 0.115, 0.030], "M_Hair", sides=8, flatten=0.52),
    ]
    join_and_bind(gem_parts, "Acc_Gemini", arm_obj, "Head")

    # Generic: cozy explorer cap & scarf tail
    gen_parts = [
        make_sphere("Gn_Cap", 0.0, 0.905, -0.01, 0.228, 0.115, 0.224, "M_OutfitPrimary", segs=18, rings=10),
        make_cyl("Gn_Brim", 0.0, 0.858, 0.148, 0.165, 0.188, 0.026, "M_Accent", segs=16, rot_x=12),
    ]
    join_and_bind(gen_parts, "Acc_Generic", arm_obj, "Head")


def bake_chibi_ao():
    """Soft height + overhang Vertex AO for collectible Nendoroid shading."""
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        mesh = obj.data
        while len(mesh.color_attributes) > 0:
            mesh.color_attributes.remove(mesh.color_attributes[0])
        col_attr = mesh.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")
        mesh.color_attributes.active_color = col_attr
        mats = list(mesh.materials)
        for poly in mesh.polygons:
            mat = mats[poly.material_index] if poly.material_index < len(mats) else None
            mname = mat.name if mat else ""
            emissive = mname in ("M_EyeShine", "M_Iris", "M_Halo")
            for li in poly.loop_indices:
                if emissive:
                    col_attr.data[li].color = (1.0, 1.0, 1.0, 1.0)
                    continue
                v = mesh.vertices[mesh.loops[li].vertex_index]
                # Gentle ambient darkening near neck/chin/under-hem creases
                ao = 1.0
                if v.co.z < 0.10:  # Blender Z = Three Y (feet near ground)
                    ao *= 0.84 + 0.16 * max(0.0, v.co.z / 0.10)
                elif 0.50 < v.co.z < 0.62:  # under chin / collar shadow
                    ao *= 0.88
                elif 0.20 < v.co.z < 0.27:  # under skirt hem
                    ao *= 0.90
                col_attr.data[li].color = (ao, ao, ao, 1.0)


# ---------------------------------------------------------------------------
# Skeletal Animation Clips (7 looping NLA tracks)
# ---------------------------------------------------------------------------
def key_bone(pb, frame: int, loc=None, rot_deg=None):
    if loc is not None:
        pb.location = Vector(loc)
        pb.keyframe_insert(data_path="location", frame=frame)
    if rot_deg is not None:
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = Euler(tuple(math.radians(a) for a in rot_deg), "XYZ")
        pb.keyframe_insert(data_path="rotation_euler", frame=frame)


def build_action(arm_obj, name: str, frames: int, sample_fn):
    action = bpy.data.actions.new(name=name)
    arm_obj.animation_data_create()
    arm_obj.animation_data.action = action
    pose = arm_obj.pose.bones
    for pb in pose:
        pb.location = (0.0, 0.0, 0.0)
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = (0.0, 0.0, 0.0)
    key_frames = sorted(set(list(range(0, frames + 1, 3)) + [frames]))
    for f in key_frames:
        t = (f / frames) * math.tau
        sample_fn(pose, f, t)
    track = arm_obj.animation_data.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name, 0, action)
    strip.name = name
    strip.action_frame_start = 0
    strip.action_frame_end = frames
    track.mute = False
    arm_obj.animation_data.action = None


def build_animations(arm_obj):
    def anim_idle(p, f, t):
        bob = math.sin(t) * 0.018
        key_bone(p["Pelvis"], f, loc=(0, 0, bob))
        key_bone(p["Spine"], f, rot_deg=(math.sin(t) * 2.5, 0, 0))
        key_bone(p["Head"], f, rot_deg=(math.sin(t - 0.5) * 3.5, math.sin(t * 0.5) * 5.0, math.cos(t * 0.5) * 2.5))
        key_bone(p["HairTail"], f, rot_deg=(math.sin(t - 0.8) * 7.0, 0, 0))
        key_bone(p["Arm_L"], f, rot_deg=(math.sin(t) * 5.0, 0, 8 + math.cos(t) * 3.0))
        key_bone(p["Arm_R"], f, rot_deg=(-math.sin(t) * 5.0, 0, -8 - math.cos(t) * 3.0))

    def anim_walk(p, f, t):
        swing = math.sin(t)
        bounce = abs(math.sin(t)) * 0.048
        key_bone(p["Pelvis"], f, loc=(0, 0, bounce), rot_deg=(0, math.sin(t) * 6, math.sin(t) * 4))
        key_bone(p["Spine"], f, rot_deg=(6, -math.sin(t) * 5, 0))
        key_bone(p["Head"], f, rot_deg=(-4 + math.cos(t * 2) * 3, 0, -math.sin(t) * 3))
        key_bone(p["HairTail"], f, rot_deg=(12 + math.sin(t * 2) * 10, 0, -math.sin(t) * 8))
        key_bone(p["Leg_L"], f, rot_deg=(swing * 34, 0, 0))
        key_bone(p["Leg_R"], f, rot_deg=(-swing * 34, 0, 0))
        key_bone(p["Arm_L"], f, rot_deg=(-swing * 28, 0, 8))
        key_bone(p["Arm_R"], f, rot_deg=(swing * 28, 0, -8))

    def anim_work(p, f, t):
        type_l = math.sin(t * 3.0) * 12
        type_r = math.cos(t * 3.0) * 12
        key_bone(p["Pelvis"], f, loc=(0, 0, -0.02))
        key_bone(p["Spine"], f, rot_deg=(14 + math.sin(t) * 2, 0, 0))
        key_bone(p["Head"], f, rot_deg=(10 + math.sin(t * 2) * 4, math.sin(t) * 4, 0))
        key_bone(p["HairTail"], f, rot_deg=(-6 + math.sin(t) * 4, 0, 0))
        key_bone(p["Arm_L"], f, rot_deg=(-52 + type_l * 0.4, -14, 14))
        key_bone(p["Forearm_L"], f, rot_deg=(-26 + type_l, 0, 0))
        key_bone(p["Arm_R"], f, rot_deg=(-52 + type_r * 0.4, 14, -14))
        key_bone(p["Forearm_R"], f, rot_deg=(-26 + type_r, 0, 0))

    def anim_wave(p, f, t):
        bob = abs(math.sin(t)) * 0.022
        key_bone(p["Pelvis"], f, loc=(0, 0, bob))
        key_bone(p["Spine"], f, rot_deg=(0, 0, math.sin(t) * 5))
        key_bone(p["Head"], f, rot_deg=(-4, math.sin(t) * 6, -math.sin(t) * 6))
        key_bone(p["Arm_L"], f, rot_deg=(4, 0, 12))
        key_bone(p["Arm_R"], f, rot_deg=(-15, 0, -128 + math.sin(t * 2) * 18))
        key_bone(p["Forearm_R"], f, rot_deg=(0, 0, math.sin(t * 2) * 22))
        key_bone(p["HairTail"], f, rot_deg=(math.sin(t) * 8, 0, 0))

    def anim_celebrate(p, f, t):
        jump = abs(math.sin(t)) * 0.14
        key_bone(p["Pelvis"], f, loc=(0, 0, jump), rot_deg=(0, 0, math.sin(t) * 7))
        key_bone(p["Spine"], f, rot_deg=(-6 + math.sin(t * 2) * 4, 0, math.sin(t) * 5))
        key_bone(p["Head"], f, rot_deg=(-8, 0, -math.sin(t) * 6))
        key_bone(p["Arm_L"], f, rot_deg=(-12, 0, 134 + math.sin(t * 2) * 14))
        key_bone(p["Arm_R"], f, rot_deg=(-12, 0, -134 - math.sin(t * 2) * 14))
        key_bone(p["Leg_L"], f, rot_deg=(math.sin(t) * 18, 0, 0))
        key_bone(p["Leg_R"], f, rot_deg=(-math.sin(t) * 18, 0, 0))
        key_bone(p["HairTail"], f, rot_deg=(18 + abs(math.sin(t)) * 12, 0, 0))

    def anim_sleep(p, f, t):
        breath = math.sin(t) * 0.015
        key_bone(p["Pelvis"], f, loc=(0, 0, -0.045 + breath))
        key_bone(p["Spine"], f, rot_deg=(14 + math.sin(t) * 3, 0, 4))
        key_bone(p["Head"], f, rot_deg=(24 + math.sin(t - 0.6) * 6, 0, 10))
        key_bone(p["Arm_L"], f, rot_deg=(10, 0, 12))
        key_bone(p["Arm_R"], f, rot_deg=(10, 0, -12))

    def anim_fail(p, f, t):
        key_bone(p["Pelvis"], f, loc=(0, 0, -0.035))
        key_bone(p["Spine"], f, rot_deg=(12, 0, 0))
        key_bone(p["Head"], f, rot_deg=(14, math.sin(t * 2) * 18, 0))
        key_bone(p["Arm_L"], f, rot_deg=(14, 0, 6))
        key_bone(p["Arm_R"], f, rot_deg=(14, 0, -6))
        key_bone(p["HairTail"], f, rot_deg=(-8, 0, math.sin(t * 2) * 10))

    bpy.context.scene.render.fps = 30
    build_action(arm_obj, "Idle", 60, anim_idle)
    build_action(arm_obj, "Walk", 30, anim_walk)
    build_action(arm_obj, "Work", 40, anim_work)
    build_action(arm_obj, "Wave", 40, anim_wave)
    build_action(arm_obj, "Celebrate", 36, anim_celebrate)
    build_action(arm_obj, "Sleep", 60, anim_sleep)
    build_action(arm_obj, "Fail", 48, anim_fail)


def main():
    clear_scene()
    init_materials()
    arm_obj = build_armature()
    build_character_meshes(arm_obj)
    bake_chibi_ao()
    build_animations(arm_obj)

    bpy.ops.export_scene.gltf(
        filepath=str(OUT_GLB),
        export_format="GLB",
        export_yup=True,
        export_skins=True,
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=True,
        export_force_sampling=True,
        export_materials="EXPORT",
        export_normals=True,
        export_texcoords=False,
        export_vertex_color="ACTIVE",
    )
    size_kb = OUT_GLB.stat().st_size / 1024.0
    print(f"[build_chibi_agents] Exported {OUT_GLB} ({size_kb:.1f} KB)")


if __name__ == "__main__":
    main()
