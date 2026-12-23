#!/usr/bin/env python3
"""
Build 5 cohesive non-humanoid designer-toy companion critters ("圆润小灵宠/潮玩生物")
matching Bifang's warm tactile aesthetic:
  - critter_deepseek.glb : DeepSeek 小胖鲸精灵 (hovering chubby baby whale)
  - critter_gpt.glb      : GPT 银白小云龙 (hovering pearl-white cloud dragonling)
  - critter_claude.glb   : Claude 暖橘小狐狸 (grounded terracotta scholar fox)
  - critter_gemini.glb   : Gemini 紫粉双子星猫团子 (hovering lavender-rose star cat)
  - critter_generic.glb  : Generic 薄荷小团子 (grounded mint sprout dumpling)

Each GLB includes:
  - Dedicated vertical EyePivot bone at exact eye center for drift-free blinking
  - Linear-space vertex color gradients + gentle crevice AO (COLOR_0)
  - Soft matte vinyl/plush PBR bodies + glossy inlaid eyes + emissive accents
  - 7 smooth looping NLA animations (Idle, Walk, Work, Wave, Celebrate, Sleep, Fail)

Output:
  src/apps/mobile/ai-messenger/world-scene/assets/critter_*.glb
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


def to_bl(tx: float, ty: float, tz: float) -> Vector:
    """Three.js Y-up (tx, ty, tz) -> Blender Z-up (tx, -tz, ty)."""
    return Vector((tx, -tz, ty))


def s2l(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_lin(h: str):
    h = h.lstrip("#")
    return tuple(s2l(int(h[i : i + 2], 16) / 255.0) for i in (0, 2, 4))


def lerp_rgb(a, b, t: float):
    t = max(0.0, min(1.0, t))
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)


def catmull_rom_pts(pts, samples_per_seg=2):
    if len(pts) < 3 or samples_per_seg <= 1:
        return [Vector(p) for p in pts]
    vpts = [Vector(p) for p in pts]
    out = []
    n = len(vpts)
    for i in range(n - 1):
        p0 = vpts[max(0, i - 1)]
        p1 = vpts[i]
        p2 = vpts[i + 1]
        p3 = vpts[min(n - 1, i + 2)]
        for s in range(samples_per_seg):
            t = s / samples_per_seg
            t2 = t * t
            t3 = t2 * t
            pt = 0.5 * (
                (2.0 * p1)
                + (-p0 + p2) * t
                + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
                + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
            )
            out.append(pt)
    out.append(vpts[-1])
    return out


def resample_scalar(vals, target_len):
    if len(vals) == target_len:
        return list(vals)
    out = []
    n = len(vals) - 1
    for i in range(target_len):
        u = (i / max(1, target_len - 1)) * n
        lo = int(math.floor(u))
        hi = min(n, lo + 1)
        f = u - lo
        out.append(vals[lo] + (vals[hi] - vals[lo]) * f)
    return out


MATS = {}


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear()


def make_mat(name: str, hex_color: str, roughness=0.74, metallic=0.0, emission_hex=None, emission_strength=0.0):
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


def init_common_mats(iris_hex="#38bdf8", glow_hex="#5eead4"):
    make_mat("M_EyeDark", "#16192c", roughness=0.08, metallic=0.08)
    make_mat("M_EyeIris", iris_hex, roughness=0.14, emission_hex=iris_hex, emission_strength=0.28)
    make_mat("M_EyeShine", "#ffffff", roughness=0.06, emission_hex="#ffffff", emission_strength=0.85)
    make_mat("M_Blush", "#ff99ab", roughness=0.78)
    make_mat("M_Mouth", "#593b44", roughness=0.68)
    make_mat("M_Glow", glow_hex, roughness=0.20, emission_hex=glow_hex, emission_strength=1.25)
    make_mat("M_CreamWhite", "#faf6ee", roughness=0.76)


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
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    obj.data.materials.clear()
    obj.data.materials.append(MATS[mat_name])
    set_smooth(obj)
    return obj


def make_cyl(name, tx, ty, tz, r_top, r_bot, h, mat_name, segs=14, rot_x=0.0, rot_y=0.0, rot_z=0.0):
    bpy.ops.mesh.primitive_cone_add(vertices=segs, radius1=r_bot, radius2=r_top, depth=h, location=to_bl(tx, ty, tz))
    obj = bpy.context.active_object
    obj.name = name
    obj.rotation_euler = Euler((math.radians(rot_x), math.radians(rot_z), math.radians(rot_y)), "XYZ")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    obj.data.materials.clear()
    obj.data.materials.append(MATS[mat_name])
    set_smooth(obj)
    return obj


def make_torus(name, tx, ty, tz, major_r, minor_r, mat_name, rot_x=0.0, rot_y=0.0, rot_z=0.0, segs=22, minor_segs=8):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major_r,
        minor_radius=minor_r,
        major_segments=segs,
        minor_segments=minor_segs,
        location=to_bl(tx, ty, tz),
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.rotation_euler = Euler((math.radians(rot_x), math.radians(rot_z), math.radians(rot_y)), "XYZ")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    obj.data.materials.clear()
    obj.data.materials.append(MATS[mat_name])
    set_smooth(obj)
    return obj


def make_loft(name, sections, mat_top, mat_bot=None, segs=12, z_split=-0.04, smooth_sub=2):
    """Smooth Catmull-Rom lofted tube/fin/tail with optional dorsal/ventral material split."""
    raw_pts = [(s[0], s[1], s[2]) for s in sections]
    pts_smooth = catmull_rom_pts(raw_pts, samples_per_seg=smooth_sub)
    n = len(pts_smooth)
    rxs = resample_scalar([s[3] for s in sections], n)
    rys = resample_scalar([s[4] for s in sections], n)
    pts_bl = [to_bl(p.x, p.y, p.z) for p in pts_smooth]

    bm = bmesh.new()
    rings = []
    for i, (p, rx, ry) in enumerate(zip(pts_bl, rxs, rys)):
        if i == 0:
            t = (pts_bl[1] - p).normalized()
        elif i == n - 1:
            t = (p - pts_bl[-2]).normalized()
        else:
            t = (pts_bl[i + 1] - pts_bl[i - 1]).normalized()
        world_up = Vector((0, 0, 1))
        if abs(t.dot(world_up)) > 0.92:
            world_up = Vector((0, 1, 0))
        side = t.cross(world_up).normalized()
        up = side.cross(t).normalized()
        ring = []
        for s in range(segs):
            a = (s / segs) * math.tau
            ring.append(bm.verts.new(p + side * math.cos(a) * rx + up * math.sin(a) * ry))
        rings.append(ring)

    for i in range(n - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            f.material_index = 0
    bm.faces.new(rings[0][::-1]).material_index = 0
    bm.faces.new(rings[-1]).material_index = 0
    bm.normal_update()

    if mat_bot is not None:
        for f in bm.faces:
            f.material_index = 0 if f.normal.z > z_split else 1

    mesh = bpy.data.meshes.new(name + "_mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(MATS[mat_top])
    if mat_bot is not None:
        obj.data.materials.append(MATS[mat_bot])
    set_smooth(obj)
    return obj


def make_star_4pt(name, tx, ty, tz, outer_r, inner_r, depth, mat_name):
    """Crisp faceted 3D 4-point Gemini star charm."""
    bm = bmesh.new()
    front = bm.verts.new(to_bl(tx, ty, tz + depth))
    back = bm.verts.new(to_bl(tx, ty, tz - depth))
    ring = []
    for i in range(8):
        a = (i / 8) * math.tau + math.pi / 2
        r = outer_r if i % 2 == 0 else inner_r
        ring.append(bm.verts.new(to_bl(tx + math.cos(a) * r, ty + math.sin(a) * r, tz)))
    for i in range(8):
        inext = (i + 1) % 8
        bm.faces.new((front, ring[i], ring[inext]))
        bm.faces.new((back, ring[inext], ring[i]))
    bm.normal_update()
    mesh = bpy.data.meshes.new(name + "_mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(MATS[mat_name])
    return obj


def make_glossy_eyes(eye_y, eye_z, spacing, rx=0.044, ry=0.052, tilt_z=0.0, iris_mat_l="M_EyeIris", iris_mat_r="M_EyeIris"):
    """Build glossy designer-toy inlaid eyes (dark oval + glowing iris crescent + twin catchlights)."""
    parts = []
    for side, imat in ((-1.0, iris_mat_l), (1.0, iris_mat_r)):
        ex = side * spacing
        ang_y = side * tilt_z
        # Main glossy dark oval seated slightly into surface
        parts.append(make_sphere(f"Eye_{side}_Dark", ex, eye_y, eye_z, rx, ry, rx * 0.44, "M_EyeDark", segs=16, rings=10, rot_y=ang_y))
        # Colored iris lower glow disc
        parts.append(make_sphere(f"Eye_{side}_Iris", ex, eye_y - ry * 0.22, eye_z + rx * 0.26, rx * 0.72, ry * 0.48, rx * 0.24, imat, segs=12, rings=8, rot_y=ang_y))
        # Big upper-left catchlight + tiny lower-right sparkle dot
        parts.append(make_sphere(f"Eye_{side}_ShineA", ex - rx * 0.30, eye_y + ry * 0.34, eye_z + rx * 0.42, rx * 0.30, ry * 0.28, rx * 0.16, "M_EyeShine", segs=8, rings=6))
        parts.append(make_sphere(f"Eye_{side}_ShineB", ex + rx * 0.32, eye_y - ry * 0.36, eye_z + rx * 0.40, rx * 0.13, ry * 0.13, rx * 0.10, "M_EyeShine", segs=6, rings=5))
    return parts


def make_smile_curve(name, pts_three, radius=0.0065, mat_name="M_Mouth"):
    return make_loft(name, [(p[0], p[1], p[2], radius, radius) for p in pts_three], mat_name, segs=8, smooth_sub=2)


def build_armature(bones_spec):
    arm_data = bpy.data.armatures.new("CritterArmature")
    arm_obj = bpy.data.objects.new("CritterRig", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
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


def bind_rigid(parts, name: str, arm_obj, bone_name: str):
    if not isinstance(parts, list):
        parts = [parts]
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1:
        bpy.ops.object.join()
    obj = bpy.context.active_object
    obj.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    obj.parent = arm_obj
    vg = obj.vertex_groups.get(bone_name) or obj.vertex_groups.new(name=bone_name)
    vg.add([v.index for v in obj.data.vertices], 1.0, "REPLACE")
    mod = obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj
    return obj


def bake_vertex_colors(color_fn):
    """Apply per-loop linear-space vertex color & soft AO callback(mesh, mat_name, wp, wn) -> (r,g,b)."""
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        mesh = obj.data
        while len(mesh.color_attributes) > 0:
            mesh.color_attributes.remove(mesh.color_attributes[0])
        col_attr = mesh.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")
        mesh.color_attributes.active_color = col_attr
        mats = list(mesh.materials)
        mw = obj.matrix_world
        rot_m = mw.to_3x3().normalized()
        for poly in mesh.polygons:
            mat = mats[poly.material_index] if poly.material_index < len(mats) else None
            mname = mat.name if mat else ""
            for li in poly.loop_indices:
                v = mesh.vertices[mesh.loops[li].vertex_index]
                wp = mw @ v.co
                wn = (rot_m @ v.normal).normalized()
                rgb = color_fn(mname, wp, wn)
                col_attr.data[li].color = (rgb[0], rgb[1], rgb[2], 1.0)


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


def export_glb(filename: str):
    out_path = OUT_DIR / filename
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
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
    print(f"[build_companion_critters] Exported {filename} ({out_path.stat().st_size / 1024.0:.1f} KB)")


# ===========================================================================
# 1. DeepSeek 小胖鲸精灵 (hovering chubby baby whale)
# ===========================================================================
def build_deepseek_whale():
    reset_scene()
    init_common_mats(iris_hex="#38bdf8", glow_hex="#7ae8ff")
    make_mat("M_WhaleBack", "#ffffff", roughness=0.68)

    arm = build_armature([
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.10, 0.0), None),
        ("Body", (0.0, 0.40, 0.0), (0.0, 0.56, 0.0), "Root"),
        ("EyePivot", (0.0, 0.415, 0.275), (0.0, 0.475, 0.275), "Body"),
        ("Fin_L", (-0.24, 0.34, 0.04), (-0.42, 0.28, -0.04), "Body"),
        ("Fin_R", (0.24, 0.34, 0.04), (0.42, 0.28, -0.04), "Body"),
        ("Tail", (0.0, 0.36, -0.26), (0.0, 0.42, -0.52), "Body"),
        ("Spout", (0.0, 0.62, 0.04), (0.0, 0.78, 0.04), "Body"),
    ])

    # Sculpted plump teardrop whale body split cobalt upper / snowy cream lower belly
    body = make_sphere("WhaleBody", 0.0, 0.40, 0.02, 0.285, 0.242, 0.325, "M_WhaleBack", segs=32, rings=22)
    for v in body.data.vertices:
        tz = -v.co.y  # Three Z
        ty = v.co.z   # Three Y
        if tz < -0.02:
            taper = max(0.34, 1.0 - ((-0.02 - tz) / 0.36) * 0.72)
            v.co.x *= taper
            v.co.z = 0.40 + (ty - 0.40) * (0.42 + 0.58 * taper)
        elif tz > 0.10:
            # Cute plump round whale brow
            v.co.z = 0.40 + (ty - 0.40) * 1.04
    body.data.update()
    body.data.materials.append(MATS["M_CreamWhite"])
    for f in body.data.polygons:
        cy = sum(body.data.vertices[vi].co.z for vi in f.vertices) / len(f.vertices)
        # Clean silky horizontal latitude seam flowing smoothly beneath the eyes
        f.material_index = 0 if cy > 0.335 else 1

    # 5 rounded belly-pleat ridges underneath
    body_parts = [body]
    for i in range(-2, 3):
        bx = i * 0.056
        body_parts.append(make_loft(f"BellyPleat_{i}", [
            (bx * 0.85, 0.235, 0.22, 0.014, 0.010),
            (bx, 0.168, 0.04, 0.017, 0.012),
            (bx * 0.72, 0.215, -0.14, 0.012, 0.008),
        ], "M_CreamWhite", segs=6, smooth_sub=1))
    # Blush & tiny cute whale smile
    for side in (-1.0, 1.0):
        body_parts.append(make_sphere(f"Blush_{side}", side * 0.186, 0.366, 0.246, 0.046, 0.022, 0.018, "M_Blush", segs=10, rings=7, rot_y=side * 26))
    body_parts.append(make_smile_curve("Smile", [(-0.044, 0.345, 0.312), (0.0, 0.326, 0.320), (0.044, 0.345, 0.312)], 0.008))
    bind_rigid(body_parts, "Critter_Body", arm, "Body")

    # Eyes bound cleanly to EyePivot (set slightly forward so both sparkle in 3/4 view)
    eyes = make_glossy_eyes(0.422, 0.285, 0.132, rx=0.046, ry=0.052, tilt_z=18)
    bind_rigid(eyes, "Critter_Eyes", arm, "EyePivot")

    # Pectoral whale flippers (two-tone cobalt top / white underside)
    for side, pfx, bone in ((-1.0, "L", "Fin_L"), (1.0, "R", "Fin_R")):
        fin = make_loft(f"Fin_{pfx}", [
            (side * 0.225, 0.338, 0.055, 0.056, 0.028),
            (side * 0.318, 0.305, 0.022, 0.072, 0.024),
            (side * 0.402, 0.274, -0.022, 0.056, 0.016),
            (side * 0.456, 0.256, -0.055, 0.018, 0.008),
        ], "M_WhaleBack", "M_CreamWhite", segs=10, z_split=-0.05)
        bind_rigid(fin, f"Critter_Fin{pfx}", arm, bone)

    # Plump curved tail + broad heart-shaped twin-fluke crescent fin
    tail_parts = [
        make_loft("TailStem", [
            (0.0, 0.382, -0.22, 0.105, 0.092),
            (0.0, 0.365, -0.34, 0.076, 0.068),
            (0.0, 0.388, -0.46, 0.050, 0.044),
            (0.0, 0.425, -0.54, 0.034, 0.026),
        ], "M_WhaleBack", "M_CreamWhite", segs=12, z_split=-0.08),
        make_loft("Fluke_L", [
            (0.0, 0.425, -0.535, 0.048, 0.020),
            (-0.085, 0.440, -0.575, 0.078, 0.018),
            (-0.168, 0.462, -0.598, 0.062, 0.013),
            (-0.215, 0.482, -0.592, 0.018, 0.006),
        ], "M_WhaleBack", "M_CreamWhite", segs=10, z_split=-0.06),
        make_loft("Fluke_R", [
            (0.0, 0.425, -0.535, 0.048, 0.020),
            (0.085, 0.440, -0.575, 0.078, 0.018),
            (0.168, 0.462, -0.598, 0.062, 0.013),
            (0.215, 0.482, -0.592, 0.018, 0.006),
        ], "M_WhaleBack", "M_CreamWhite", segs=10, z_split=-0.06),
    ]
    bind_rigid(tail_parts, "Critter_Tail", arm, "Tail")

    # Cute crown water-spout fountain + floating aqua droplets
    spout_parts = [
        make_loft("Spout_L", [
            (-0.005, 0.625, 0.035, 0.014, 0.014),
            (-0.042, 0.725, 0.030, 0.020, 0.020),
            (-0.098, 0.768, 0.020, 0.016, 0.016),
            (-0.132, 0.735, 0.014, 0.006, 0.006),
        ], "M_Glow", segs=8),
        make_loft("Spout_R", [
            (0.005, 0.625, 0.035, 0.014, 0.014),
            (0.042, 0.725, 0.030, 0.020, 0.020),
            (0.098, 0.768, 0.020, 0.016, 0.016),
            (0.132, 0.735, 0.014, 0.006, 0.006),
        ], "M_Glow", segs=8),
        make_sphere("Drop_L", -0.145, 0.695, 0.010, 0.022, 0.028, 0.022, "M_Glow", segs=10, rings=7),
        make_sphere("Drop_R", 0.145, 0.695, 0.010, 0.022, 0.028, 0.022, "M_Glow", segs=10, rings=7),
    ]
    bind_rigid(spout_parts, "Critter_Spout", arm, "Spout")

    c_top = hex_lin("#2052cc")
    c_mid = hex_lin("#3896fa")
    c_tip = hex_lin("#72e6ff")

    def color_fn(mname, wp, wn):
        if mname in ("M_EyeShine", "M_Glow", "M_EyeIris"):
            return (1.0, 1.0, 1.0)
        if mname == "M_WhaleBack":
            t = max(0.0, min(1.0, (-wp.y - 0.16) / 0.44))  # richer cyan toward tail/flukes
            top_t = max(0.0, min(1.0, (wp.z - 0.30) / 0.30))
            rgb = lerp_rgb(c_mid, c_top, top_t * 0.75)
            rgb = lerp_rgb(rgb, c_tip, t * 0.85)
            return rgb
        ao = 0.90 + 0.10 * max(0.0, min(1.0, (wp.z - 0.14) / 0.25))
        return (ao, ao, ao)

    bake_vertex_colors(color_fn)

    bpy.context.scene.render.fps = 30
    def idle(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, math.sin(t) * 0.055), rot_deg=(math.sin(t) * 3.5, math.sin(t * 0.5) * 4, math.cos(t * 0.5) * 3))
        key_bone(p["Fin_L"], f, rot_deg=(0, math.sin(t) * 10, math.sin(t) * 12))
        key_bone(p["Fin_R"], f, rot_deg=(0, -math.sin(t) * 10, -math.sin(t) * 12))
        key_bone(p["Tail"], f, rot_deg=(math.sin(t - 0.5) * 12, math.sin(t * 0.5) * 8, 0))
        key_bone(p["Spout"], f, loc=(0, 0, math.sin(t * 2) * 0.025))

    def walk(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, abs(math.sin(t)) * 0.075), rot_deg=(8 + math.sin(t * 2) * 4, math.sin(t) * 8, math.sin(t) * 5))
        key_bone(p["Fin_L"], f, rot_deg=(math.sin(t) * 18, 0, 14 + math.cos(t) * 14))
        key_bone(p["Fin_R"], f, rot_deg=(math.sin(t) * 18, 0, -14 - math.cos(t) * 14))
        key_bone(p["Tail"], f, rot_deg=(math.sin(t * 2) * 18, math.sin(t) * 16, 0))
        key_bone(p["Spout"], f, loc=(0, 0, abs(math.sin(t * 2)) * 0.04))

    def work(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, math.sin(t) * 0.025), rot_deg=(8, math.sin(t * 2) * 3, 0))
        key_bone(p["Fin_L"], f, rot_deg=(-22, 0, math.sin(t * 3) * 14))
        key_bone(p["Fin_R"], f, rot_deg=(-22, 0, -math.sin(t * 3) * 14))
        key_bone(p["Tail"], f, rot_deg=(math.sin(t) * 10, 0, 0))
        key_bone(p["Spout"], f, loc=(0, 0, math.sin(t * 3) * 0.03))

    def wave(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, 0.04 + abs(math.sin(t)) * 0.04), rot_deg=(-6, 0, math.sin(t) * 8))
        key_bone(p["Fin_L"], f, rot_deg=(0, 0, 10))
        key_bone(p["Fin_R"], f, rot_deg=(0, 0, -34 + math.sin(t * 2) * 24))
        key_bone(p["Tail"], f, rot_deg=(math.sin(t * 2) * 18, 0, 0))
        key_bone(p["Spout"], f, loc=(0, 0, abs(math.sin(t * 2)) * 0.055))

    def celebrate(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, abs(math.sin(t)) * 0.14), rot_deg=(-8, math.sin(t) * 10, math.sin(t) * 10))
        key_bone(p["Fin_L"], f, rot_deg=(0, 0, 32 + math.sin(t * 2) * 22))
        key_bone(p["Fin_R"], f, rot_deg=(0, 0, -32 - math.sin(t * 2) * 22))
        key_bone(p["Tail"], f, rot_deg=(math.sin(t * 2) * 24, 0, 0))
        key_bone(p["Spout"], f, loc=(0, 0, 0.03 + abs(math.sin(t * 2)) * 0.07))

    def sleep(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, -0.06 + math.sin(t) * 0.02), rot_deg=(10, 0, 6))
        key_bone(p["Tail"], f, rot_deg=(-12 + math.sin(t) * 4, 0, 0))

    def fail(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, -0.05), rot_deg=(14, math.sin(t * 2) * 14, 0))
        key_bone(p["Fin_L"], f, rot_deg=(0, 0, -18))
        key_bone(p["Fin_R"], f, rot_deg=(0, 0, 18))
        key_bone(p["Tail"], f, rot_deg=(-18, 0, 0))

    for nm, fr, fn in [("Idle", 60, idle), ("Walk", 30, walk), ("Work", 40, work), ("Wave", 40, wave), ("Celebrate", 36, celebrate), ("Sleep", 60, sleep), ("Fail", 48, fail)]:
        build_action(arm, nm, fr, fn)
    export_glb("critter_deepseek.glb")


# ===========================================================================
# 2. GPT 银白小云龙 (hovering pearl-white cloud dragonling)
# ===========================================================================
def build_gpt_dragon():
    reset_scene()
    init_common_mats(iris_hex="#10b981", glow_hex="#34d399")
    make_mat("M_PearlBody", "#ffffff", roughness=0.72)
    make_mat("M_MintBelly", "#d8fce8", roughness=0.76)
    make_mat("M_HornTip", "#ffffff", roughness=0.45)

    arm = build_armature([
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.10, 0.0), None),
        ("Body", (0.0, 0.30, 0.0), (0.0, 0.44, 0.0), "Root"),
        ("Head", (0.0, 0.46, 0.02), (0.0, 0.68, 0.02), "Body"),
        ("EyePivot", (0.0, 0.56, 0.215), (0.0, 0.62, 0.215), "Head"),
        ("Wing_L", (-0.15, 0.36, -0.06), (-0.36, 0.46, -0.14), "Body"),
        ("Wing_R", (0.15, 0.36, -0.06), (0.36, 0.46, -0.14), "Body"),
        ("Tail", (0.0, 0.24, -0.14), (0.0, 0.32, -0.44), "Body"),
        ("Halo", (0.0, 0.80, 0.0), (0.0, 0.90, 0.0), "Head"),
    ])

    body_parts = [
        make_sphere("Dr_Torso", 0.0, 0.30, 0.0, 0.185, 0.165, 0.168, "M_PearlBody", segs=22, rings=14),
        make_sphere("Dr_Belly", 0.0, 0.28, 0.118, 0.115, 0.110, 0.070, "M_MintBelly", segs=16, rings=10),
        make_sphere("Dr_PawL", -0.135, 0.29, 0.108, 0.052, 0.044, 0.056, "M_PearlBody", segs=12, rings=8),
        make_sphere("Dr_PawR", 0.135, 0.29, 0.108, 0.052, 0.044, 0.056, "M_PearlBody", segs=12, rings=8),
        make_sphere("Dr_FootL", -0.095, 0.155, 0.055, 0.058, 0.042, 0.072, "M_PearlBody", segs=12, rings=8),
        make_sphere("Dr_FootR", 0.095, 0.155, 0.055, 0.058, 0.042, 0.072, "M_PearlBody", segs=12, rings=8),
    ]
    bind_rigid(body_parts, "Critter_Body", arm, "Body")

    head_parts = [
        make_sphere("Dr_Head", 0.0, 0.56, 0.02, 0.225, 0.192, 0.205, "M_PearlBody", segs=24, rings=16),
        make_sphere("Dr_Snout", 0.0, 0.515, 0.175, 0.112, 0.072, 0.078, "M_PearlBody", segs=14, rings=10),
        # Cute cheek tufts & dragon ears
        make_sphere("Dr_EarL", -0.205, 0.585, -0.01, 0.068, 0.036, 0.036, "M_PearlBody", segs=10, rings=7, rot_z=24, rot_y=-18),
        make_sphere("Dr_EarR", 0.205, 0.585, -0.01, 0.068, 0.036, 0.036, "M_PearlBody", segs=10, rings=7, rot_z=-24, rot_y=18),
        # Curved twin baby dragon horns
        make_loft("Dr_HornL", [
            (-0.105, 0.70, 0.01, 0.044, 0.044),
            (-0.152, 0.785, -0.015, 0.032, 0.032),
            (-0.168, 0.865, -0.058, 0.016, 0.016),
            (-0.156, 0.905, -0.088, 0.006, 0.006),
        ], "M_HornTip", segs=10),
        make_loft("Dr_HornR", [
            (0.105, 0.70, 0.01, 0.044, 0.044),
            (0.152, 0.785, -0.015, 0.032, 0.032),
            (0.168, 0.865, -0.058, 0.016, 0.016),
            (0.156, 0.905, -0.088, 0.006, 0.006),
        ], "M_HornTip", segs=10),
        # Blush & cute smile
        make_sphere("Dr_BlushL", -0.145, 0.515, 0.165, 0.040, 0.020, 0.016, "M_Blush", segs=10, rings=7, rot_y=-24),
        make_sphere("Dr_BlushR", 0.145, 0.515, 0.165, 0.040, 0.020, 0.016, "M_Blush", segs=10, rings=7, rot_y=24),
        make_smile_curve("Dr_Smile", [(-0.038, 0.498, 0.242), (0.0, 0.482, 0.248), (0.038, 0.498, 0.242)], 0.0065),
    ]
    bind_rigid(head_parts, "Critter_Head", arm, "Head")

    eyes = make_glossy_eyes(0.568, 0.205, 0.095, rx=0.040, ry=0.048, tilt_z=12)
    bind_rigid(eyes, "Critter_Eyes", arm, "EyePivot")

    # Cute scalloped baby dragon wings
    for side, pfx, bone in ((-1.0, "L", "Wing_L"), (1.0, "R", "Wing_R")):
        w_parts = [
            make_loft(f"WingArm_{pfx}", [
                (side * 0.145, 0.365, -0.075, 0.024, 0.024),
                (side * 0.265, 0.445, -0.115, 0.022, 0.018),
                (side * 0.365, 0.475, -0.165, 0.014, 0.012),
            ], "M_PearlBody", segs=8),
            make_sphere(f"WingMemA_{pfx}", side * 0.265, 0.382, -0.125, 0.112, 0.068, 0.018, "M_MintBelly", segs=12, rings=8, rot_z=side * 22, rot_y=side * 16),
            make_sphere(f"WingMemB_{pfx}", side * 0.325, 0.335, -0.145, 0.072, 0.050, 0.016, "M_MintBelly", segs=10, rings=7, rot_z=side * 34, rot_y=side * 16),
        ]
        bind_rigid(w_parts, f"Critter_Wing{pfx}", arm, bone)

    # Plump curved tail + 3 mint dorsal ridges + cute mint flame tip
    tail_parts = [
        make_loft("Dr_Tail", [
            (0.0, 0.245, -0.11, 0.095, 0.088),
            (0.0, 0.215, -0.24, 0.072, 0.068),
            (0.04, 0.228, -0.35, 0.050, 0.048),
            (0.11, 0.285, -0.41, 0.032, 0.030),
            (0.15, 0.345, -0.42, 0.016, 0.016),
        ], "M_PearlBody", segs=10),
        make_sphere("Dr_Spine0", 0.0, 0.295, -0.21, 0.022, 0.038, 0.028, "M_Glow", segs=8, rings=6),
        make_sphere("Dr_Spine1", 0.025, 0.280, -0.31, 0.018, 0.032, 0.024, "M_Glow", segs=8, rings=6),
        make_sphere("Dr_TailTuft", 0.165, 0.375, -0.42, 0.042, 0.056, 0.034, "M_Glow", segs=10, rings=7, rot_z=-18),
    ]
    bind_rigid(tail_parts, "Critter_Tail", arm, "Tail")

    # Hovering emerald halo ring
    halo = make_torus("Dr_Halo", 0.0, 0.855, 0.0, 0.138, 0.014, "M_Glow", segs=24, minor_segs=7)
    bind_rigid(halo, "Critter_Halo", arm, "Halo")

    c_pearl = hex_lin("#f4f7fc")
    c_shade = hex_lin("#cfe2f2")
    c_mint = hex_lin("#5eead4")

    def color_fn(mname, wp, wn):
        if mname in ("M_EyeShine", "M_Glow", "M_EyeIris"):
            return (1.0, 1.0, 1.0)
        if mname == "M_HornTip":
            t = max(0.0, min(1.0, (wp.z - 0.70) / 0.19))
            return lerp_rgb(c_shade, c_mint, t)
        if mname == "M_PearlBody":
            t = max(0.0, min(1.0, (wp.z - 0.14) / 0.56))
            return lerp_rgb(c_shade, c_pearl, t)
        ao = 0.90 + 0.10 * max(0.0, min(1.0, (wp.z - 0.14) / 0.30))
        return (ao, ao, ao)

    bake_vertex_colors(color_fn)

    bpy.context.scene.render.fps = 30
    def idle(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, 0.04 + math.sin(t) * 0.05), rot_deg=(math.sin(t) * 3, 0, math.cos(t * 0.5) * 3))
        key_bone(p["Head"], f, rot_deg=(math.sin(t - 0.4) * 3, math.sin(t * 0.5) * 5, 0))
        key_bone(p["Wing_L"], f, rot_deg=(0, math.sin(t * 2) * 18, math.sin(t * 2) * 12))
        key_bone(p["Wing_R"], f, rot_deg=(0, -math.sin(t * 2) * 18, -math.sin(t * 2) * 12))
        key_bone(p["Tail"], f, rot_deg=(0, math.sin(t) * 14, 0))
        key_bone(p["Halo"], f, loc=(0, 0, math.sin(t * 2) * 0.02), rot_deg=(0, 0, t * 18))

    def walk(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, 0.05 + abs(math.sin(t)) * 0.07), rot_deg=(10, math.sin(t) * 6, math.sin(t) * 4))
        key_bone(p["Wing_L"], f, rot_deg=(0, math.sin(t * 2) * 28, math.sin(t * 2) * 18))
        key_bone(p["Wing_R"], f, rot_deg=(0, -math.sin(t * 2) * 28, -math.sin(t * 2) * 18))
        key_bone(p["Tail"], f, rot_deg=(0, math.sin(t) * 22, 0))

    def work(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, 0.02), rot_deg=(8, 0, 0))
        key_bone(p["Head"], f, rot_deg=(10 + math.sin(t * 2) * 4, math.sin(t) * 4, 0))
        key_bone(p["Wing_L"], f, rot_deg=(0, math.sin(t * 3) * 12, 0))
        key_bone(p["Wing_R"], f, rot_deg=(0, -math.sin(t * 3) * 12, 0))
        key_bone(p["Tail"], f, rot_deg=(0, math.sin(t * 2) * 10, 0))

    def wave(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, 0.05 + abs(math.sin(t)) * 0.05), rot_deg=(-5, 0, math.sin(t) * 6))
        key_bone(p["Wing_L"], f, rot_deg=(0, math.sin(t * 2) * 32, 0))
        key_bone(p["Wing_R"], f, rot_deg=(0, -math.sin(t * 2) * 32, 0))
        key_bone(p["Tail"], f, rot_deg=(0, math.sin(t * 2) * 20, 0))

    def celebrate(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, 0.06 + abs(math.sin(t)) * 0.14), rot_deg=(-8, 0, math.sin(t) * 8))
        key_bone(p["Wing_L"], f, rot_deg=(0, math.sin(t * 3) * 36, 16))
        key_bone(p["Wing_R"], f, rot_deg=(0, -math.sin(t * 3) * 36, -16))
        key_bone(p["Tail"], f, rot_deg=(0, math.sin(t * 2) * 26, 0))

    def sleep(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, -0.08 + math.sin(t) * 0.015), rot_deg=(10, 0, 5))
        key_bone(p["Head"], f, rot_deg=(18, 0, 8))

    def fail(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, -0.05), rot_deg=(14, math.sin(t * 2) * 12, 0))
        key_bone(p["Wing_L"], f, rot_deg=(0, 0, -24))
        key_bone(p["Wing_R"], f, rot_deg=(0, 0, 24))

    for nm, fr, fn in [("Idle", 60, idle), ("Walk", 30, walk), ("Work", 40, work), ("Wave", 40, wave), ("Celebrate", 36, celebrate), ("Sleep", 60, sleep), ("Fail", 48, fail)]:
        build_action(arm, nm, fr, fn)
    export_glb("critter_gpt.glb")


# ===========================================================================
# 3. Claude 暖橘小狐狸 (grounded terracotta scholar fox)
# ===========================================================================
def build_claude_fox():
    reset_scene()
    init_common_mats(iris_hex="#f59e0b", glow_hex="#fbbf24")
    make_mat("M_FoxOrange", "#ffffff", roughness=0.78)
    make_mat("M_FoxDark", "#4a3228", roughness=0.74)
    make_mat("M_GoldBow", "#e6b450", roughness=0.42, metallic=0.25)

    arm = build_armature([
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.10, 0.0), None),
        ("Body", (0.0, 0.22, 0.0), (0.0, 0.42, 0.0), "Root"),
        ("Head", (0.0, 0.46, 0.02), (0.0, 0.68, 0.02), "Body"),
        ("EyePivot", (0.0, 0.56, 0.215), (0.0, 0.62, 0.215), "Head"),
        ("Ear_L", (-0.115, 0.68, 0.0), (-0.165, 0.88, -0.02), "Head"),
        ("Ear_R", (0.115, 0.68, 0.0), (0.165, 0.88, -0.02), "Head"),
        ("Paw_L", (-0.10, 0.26, 0.10), (-0.11, 0.14, 0.16), "Body"),
        ("Paw_R", (0.10, 0.26, 0.10), (0.11, 0.14, 0.16), "Body"),
        ("Tail", (0.0, 0.18, -0.14), (0.12, 0.34, -0.44), "Body"),
    ])

    body_parts = [
        # Chubby pear-shaped seated fox torso (feet sit cleanly at y=0)
        make_sphere("Fx_Torso", 0.0, 0.23, 0.0, 0.205, 0.205, 0.190, "M_FoxOrange", segs=22, rings=14),
        make_sphere("Fx_Belly", 0.0, 0.21, 0.132, 0.132, 0.142, 0.082, "M_CreamWhite", segs=16, rings=10),
        # Fluffy scalloped cream chest ruff
        make_sphere("Fx_RuffC", 0.0, 0.38, 0.125, 0.118, 0.068, 0.068, "M_CreamWhite", segs=14, rings=9),
        make_sphere("Fx_RuffL", -0.085, 0.39, 0.095, 0.072, 0.056, 0.056, "M_CreamWhite", segs=10, rings=7),
        make_sphere("Fx_RuffR", 0.085, 0.39, 0.095, 0.072, 0.056, 0.056, "M_CreamWhite", segs=10, rings=7),
        # Cozy warm-gold scholar bow-tie collar
        make_sphere("Fx_BowL", -0.044, 0.385, 0.185, 0.038, 0.024, 0.018, "M_GoldBow", segs=10, rings=7, rot_z=14),
        make_sphere("Fx_BowR", 0.044, 0.385, 0.185, 0.038, 0.024, 0.018, "M_GoldBow", segs=10, rings=7, rot_z=-14),
        make_sphere("Fx_BowK", 0.0, 0.385, 0.196, 0.016, 0.016, 0.016, "M_GoldBow", segs=8, rings=6),
        # Dainty dark-espresso seated feet (bottom at y=0)
        make_sphere("Fx_FootL", -0.095, 0.052, 0.085, 0.056, 0.052, 0.078, "M_FoxDark", segs=12, rings=8),
        make_sphere("Fx_FootR", 0.095, 0.052, 0.085, 0.056, 0.052, 0.078, "M_FoxDark", segs=12, rings=8),
    ]
    bind_rigid(body_parts, "Critter_Body", arm, "Body")

    for side, pfx, bone in ((-1.0, "L", "Paw_L"), (1.0, "R", "Paw_R")):
        paw = [
            make_sphere(f"Fx_Arm_{pfx}", side * 0.145, 0.255, 0.112, 0.052, 0.068, 0.050, "M_FoxOrange", segs=10, rings=7, rot_z=-side * 18),
            make_sphere(f"Fx_Hand_{pfx}", side * 0.155, 0.195, 0.142, 0.044, 0.036, 0.046, "M_FoxDark", segs=10, rings=7),
        ]
        bind_rigid(paw, f"Critter_Paw{pfx}", arm, bone)

    head_parts = [
        make_sphere("Fx_Head", 0.0, 0.56, 0.02, 0.232, 0.192, 0.205, "M_FoxOrange", segs=24, rings=16),
        # Fluffy cream cheek-tufts
        make_sphere("Fx_CheekL", -0.175, 0.495, 0.065, 0.095, 0.072, 0.082, "M_CreamWhite", segs=12, rings=8, rot_z=18),
        make_sphere("Fx_CheekR", 0.175, 0.495, 0.065, 0.095, 0.072, 0.082, "M_CreamWhite", segs=12, rings=8, rot_z=-18),
        make_sphere("Fx_Muzzle", 0.0, 0.495, 0.172, 0.105, 0.068, 0.072, "M_CreamWhite", segs=14, rings=9),
        # Cute dark-espresso button nose & ω smile
        make_sphere("Fx_Nose", 0.0, 0.515, 0.236, 0.024, 0.018, 0.016, "M_FoxDark", segs=10, rings=7),
        make_smile_curve("Fx_SmileL", [(-0.042, 0.490, 0.228), (-0.018, 0.478, 0.236), (0.0, 0.492, 0.236)], 0.0055),
        make_smile_curve("Fx_SmileR", [(0.0, 0.492, 0.236), (0.018, 0.478, 0.236), (0.042, 0.490, 0.228)], 0.0055),
        make_sphere("Fx_BlushL", -0.145, 0.512, 0.165, 0.042, 0.020, 0.016, "M_Blush", segs=10, rings=7, rot_y=-26),
        make_sphere("Fx_BlushR", 0.145, 0.512, 0.165, 0.042, 0.020, 0.016, "M_Blush", segs=10, rings=7, rot_y=26),
        # Tiny golden scholar quill tucked behind right ear
        make_loft("Fx_Quill", [
            (0.145, 0.69, 0.03, 0.010, 0.010),
            (0.215, 0.77, 0.00, 0.024, 0.012),
            (0.258, 0.84, -0.04, 0.016, 0.008),
            (0.275, 0.88, -0.06, 0.005, 0.004),
        ], "M_GoldBow", segs=8),
    ]
    bind_rigid(head_parts, "Critter_Head", arm, "Head")

    eyes = make_glossy_eyes(0.568, 0.205, 0.095, rx=0.042, ry=0.048, tilt_z=12)
    bind_rigid(eyes, "Critter_Eyes", arm, "EyePivot")

    # Tall expressive rounded-triangle fox ears with dark-espresso tips & cream inner hollows
    for side, pfx, bone in ((-1.0, "L", "Ear_L"), (1.0, "R", "Ear_R")):
        ear = [
            make_cyl(f"Fx_Ear_{pfx}", side * 0.135, 0.775, 0.0, 0.018, 0.088, 0.23, "M_FoxOrange", segs=12, rot_z=-side * 16),
            make_cyl(f"Fx_EarTip_{pfx}", side * 0.164, 0.868, 0.0, 0.010, 0.038, 0.078, "M_FoxDark", segs=10, rot_z=-side * 16),
            make_sphere(f"Fx_EarIn_{pfx}", side * 0.132, 0.768, 0.036, 0.046, 0.082, 0.018, "M_CreamWhite", segs=10, rings=7, rot_z=-side * 16),
        ]
        bind_rigid(ear, f"Critter_Ear{pfx}", arm, bone)

    # Extra-plump curled fox tail with big fluffy cream-white tip
    tail_parts = [
        make_loft("Fx_Tail", [
            (0.0, 0.165, -0.11, 0.088, 0.082),
            (0.04, 0.175, -0.25, 0.128, 0.116),
            (0.11, 0.245, -0.35, 0.136, 0.122),
            (0.16, 0.345, -0.39, 0.118, 0.106),
            (0.15, 0.435, -0.37, 0.074, 0.068),
            (0.12, 0.488, -0.33, 0.022, 0.022),
        ], "M_FoxOrange", segs=12),
        make_sphere("Fx_TailTip", 0.152, 0.415, -0.375, 0.106, 0.118, 0.100, "M_CreamWhite", segs=14, rings=10, rot_x=-24),
    ]
    bind_rigid(tail_parts, "Critter_Tail", arm, "Tail")

    c_deep = hex_lin("#cf5a28")
    c_warm = hex_lin("#f49256")

    def color_fn(mname, wp, wn):
        if mname in ("M_EyeShine", "M_Glow", "M_EyeIris"):
            return (1.0, 1.0, 1.0)
        if mname == "M_FoxOrange":
            t = max(0.0, min(1.0, (wp.z - 0.14) / 0.54))
            return lerp_rgb(c_deep, c_warm, t)
        ao = 0.88 + 0.12 * max(0.0, min(1.0, wp.z / 0.28))
        return (ao, ao, ao)

    bake_vertex_colors(color_fn)

    bpy.context.scene.render.fps = 30
    def idle(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, math.sin(t) * 0.015), rot_deg=(math.sin(t) * 2.5, 0, 0))
        key_bone(p["Head"], f, rot_deg=(math.sin(t - 0.5) * 3, math.sin(t * 0.5) * 6, math.cos(t * 0.5) * 3))
        key_bone(p["Ear_L"], f, rot_deg=(math.sin(t * 2) * 5, 0, math.cos(t * 2) * 4))
        key_bone(p["Ear_R"], f, rot_deg=(math.cos(t * 2) * 5, 0, -math.sin(t * 2) * 4))
        key_bone(p["Tail"], f, rot_deg=(math.sin(t) * 5, math.sin(t) * 16, 0))

    def walk(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, abs(math.sin(t)) * 0.055), rot_deg=(8, math.sin(t) * 6, math.sin(t) * 4))
        key_bone(p["Paw_L"], f, rot_deg=(math.sin(t) * 26, 0, 0))
        key_bone(p["Paw_R"], f, rot_deg=(-math.sin(t) * 26, 0, 0))
        key_bone(p["Tail"], f, rot_deg=(6, math.sin(t) * 24, 0))

    def work(p, f, t):
        key_bone(p["Body"], f, rot_deg=(10, 0, 0))
        key_bone(p["Head"], f, rot_deg=(12 + math.sin(t * 2) * 4, math.sin(t) * 4, 0))
        key_bone(p["Paw_L"], f, rot_deg=(-36 + math.sin(t * 3) * 14, 0, 0))
        key_bone(p["Paw_R"], f, rot_deg=(-36 + math.cos(t * 3) * 14, 0, 0))
        key_bone(p["Tail"], f, rot_deg=(0, math.sin(t * 2) * 10, 0))

    def wave(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, abs(math.sin(t)) * 0.025), rot_deg=(0, 0, math.sin(t) * 5))
        key_bone(p["Paw_R"], f, rot_deg=(-65, 0, -28 + math.sin(t * 2) * 24))
        key_bone(p["Tail"], f, rot_deg=(4, math.sin(t * 2) * 26, 0))

    def celebrate(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, abs(math.sin(t)) * 0.14), rot_deg=(-6, 0, math.sin(t) * 8))
        key_bone(p["Paw_L"], f, rot_deg=(-70, 0, 26))
        key_bone(p["Paw_R"], f, rot_deg=(-70, 0, -26))
        key_bone(p["Tail"], f, rot_deg=(10, math.sin(t * 2) * 32, 0))

    def sleep(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, -0.02 + math.sin(t) * 0.01), rot_deg=(10, 0, 4))
        key_bone(p["Head"], f, rot_deg=(18, 0, 10))
        key_bone(p["Tail"], f, rot_deg=(-8, math.sin(t) * 6, 0))

    def fail(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, -0.02), rot_deg=(12, 0, 0))
        key_bone(p["Head"], f, rot_deg=(14, math.sin(t * 2) * 16, 0))
        key_bone(p["Ear_L"], f, rot_deg=(0, 0, 24))
        key_bone(p["Ear_R"], f, rot_deg=(0, 0, -24))

    for nm, fr, fn in [("Idle", 60, idle), ("Walk", 30, walk), ("Work", 40, work), ("Wave", 40, wave), ("Celebrate", 36, celebrate), ("Sleep", 60, sleep), ("Fail", 48, fail)]:
        build_action(arm, nm, fr, fn)
    export_glb("critter_claude.glb")


# ===========================================================================
# 4. Gemini 紫粉双子星猫团子 (hovering lavender-rose twin-star cat spirit)
# ===========================================================================
def build_gemini_starcat():
    reset_scene()
    init_common_mats(iris_hex="#fbbf24", glow_hex="#fde047")
    make_mat("M_CatBody", "#ffffff", roughness=0.74)
    make_mat("M_EyeIrisR", "#f472b6", roughness=0.14, emission_hex="#f472b6", emission_strength=0.28)
    make_mat("M_EarInner", "#ffb8d2", roughness=0.78)
    make_mat("M_StarViolet", "#a78bfa", roughness=0.20, emission_hex="#a78bfa", emission_strength=1.25)

    arm = build_armature([
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.10, 0.0), None),
        ("Body", (0.0, 0.28, 0.0), (0.0, 0.44, 0.0), "Root"),
        ("Head", (0.0, 0.46, 0.0), (0.0, 0.68, 0.0), "Body"),
        ("EyePivot", (0.0, 0.54, 0.215), (0.0, 0.60, 0.215), "Head"),
        ("Ear_L", (-0.125, 0.66, 0.0), (-0.175, 0.80, 0.0), "Head"),
        ("Ear_R", (0.125, 0.66, 0.0), (0.175, 0.80, 0.0), "Head"),
        ("Tail", (0.0, 0.24, -0.14), (0.08, 0.44, -0.34), "Body"),
        ("StarOrbit", (0.0, 0.64, 0.0), (0.0, 0.78, 0.0), "Head"),
    ])

    body_parts = [
        make_sphere("Gc_Torso", 0.0, 0.28, 0.0, 0.195, 0.175, 0.175, "M_CatBody", segs=22, rings=14),
        make_sphere("Gc_PawL", -0.10, 0.165, 0.112, 0.052, 0.042, 0.058, "M_CreamWhite", segs=12, rings=8),
        make_sphere("Gc_PawR", 0.10, 0.165, 0.112, 0.052, 0.042, 0.058, "M_CreamWhite", segs=12, rings=8),
    ]
    bind_rigid(body_parts, "Critter_Body", arm, "Body")

    head_parts = [
        make_sphere("Gc_Head", 0.0, 0.54, 0.0, 0.245, 0.205, 0.215, "M_CatBody", segs=24, rings=16),
        # Golden crescent moon emblem on forehead
        make_torus("Gc_Moon", 0.0, 0.665, 0.188, 0.036, 0.011, "M_Glow", rot_x=78, segs=16, minor_segs=6),
        # Cute :3 cat mouth & soft blush
        make_smile_curve("Gc_MouthL", [(-0.038, 0.476, 0.210), (-0.018, 0.462, 0.216), (0.0, 0.476, 0.218)], 0.0055),
        make_smile_curve("Gc_MouthR", [(0.0, 0.476, 0.218), (0.018, 0.462, 0.216), (0.038, 0.476, 0.210)], 0.0055),
        make_sphere("Gc_BlushL", -0.150, 0.492, 0.172, 0.044, 0.021, 0.016, "M_Blush", segs=10, rings=7, rot_y=-24),
        make_sphere("Gc_BlushR", 0.150, 0.492, 0.172, 0.044, 0.021, 0.016, "M_Blush", segs=10, rings=7, rot_y=24),
    ]
    bind_rigid(head_parts, "Critter_Head", arm, "Head")

    # Iconic heterochromia eyes (gold left / rose-magenta right)
    eyes = make_glossy_eyes(0.542, 0.208, 0.098, rx=0.044, ry=0.052, tilt_z=12, iris_mat_l="M_EyeIris", iris_mat_r="M_EyeIrisR")
    bind_rigid(eyes, "Critter_Eyes", arm, "EyePivot")

    for side, pfx, bone in ((-1.0, "L", "Ear_L"), (1.0, "R", "Ear_R")):
        ear = [
            make_cyl(f"Gc_Ear_{pfx}", side * 0.148, 0.725, 0.0, 0.024, 0.088, 0.165, "M_CatBody", segs=12, rot_z=-side * 24),
            make_sphere(f"Gc_EarIn_{pfx}", side * 0.145, 0.715, 0.034, 0.048, 0.058, 0.018, "M_EarInner", segs=10, rings=7, rot_z=-side * 24),
        ]
        bind_rigid(ear, f"Critter_Ear{pfx}", arm, bone)

    # S-curved violet->rose tail tipped w/ tiny glowing golden star charm
    tail_parts = [
        make_loft("Gc_Tail", [
            (0.0, 0.24, -0.14, 0.048, 0.048),
            (0.04, 0.28, -0.26, 0.042, 0.042),
            (0.11, 0.37, -0.32, 0.036, 0.036),
            (0.16, 0.48, -0.30, 0.028, 0.028),
            (0.14, 0.56, -0.26, 0.020, 0.020),
        ], "M_CatBody", segs=10),
        make_star_4pt("Gc_TailStar", 0.14, 0.585, -0.255, 0.062, 0.022, 0.018, "M_Glow"),
    ]
    bind_rigid(tail_parts, "Critter_Tail", arm, "Tail")

    # Twin orbiting 4-point Gemini stars (gold + violet) on delicate tilted ring
    orbit_parts = [
        make_torus("Gc_OrbitRing", 0.0, 0.66, 0.0, 0.36, 0.008, "M_StarViolet", rot_x=18, rot_z=-12, segs=28, minor_segs=5),
        make_star_4pt("Gc_StarGold", -0.34, 0.73, 0.11, 0.082, 0.028, 0.026, "M_Glow"),
        make_star_4pt("Gc_StarViolet", 0.34, 0.59, -0.11, 0.072, 0.024, 0.024, "M_StarViolet"),
    ]
    bind_rigid(orbit_parts, "Critter_Orbit", arm, "StarOrbit")

    c_bot = hex_lin("#f9a8d4")
    c_mid = hex_lin("#bc82fa")
    c_top = hex_lin("#6c5ce7")

    def color_fn(mname, wp, wn):
        if mname in ("M_EyeShine", "M_Glow", "M_EyeIris", "M_EyeIrisR", "M_StarViolet"):
            return (1.0, 1.0, 1.0)
        if mname == "M_CatBody":
            t = max(0.0, min(1.0, (wp.z - 0.14) / 0.62))
            if t < 0.5:
                return lerp_rgb(c_bot, c_mid, t / 0.5)
            return lerp_rgb(c_mid, c_top, (t - 0.5) / 0.5)
        ao = 0.90 + 0.10 * max(0.0, min(1.0, wp.z / 0.30))
        return (ao, ao, ao)

    bake_vertex_colors(color_fn)

    bpy.context.scene.render.fps = 30
    def idle(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, 0.06 + math.sin(t) * 0.055), rot_deg=(math.sin(t) * 3, 0, math.cos(t * 0.5) * 3))
        key_bone(p["Head"], f, rot_deg=(math.sin(t - 0.4) * 3, math.sin(t * 0.5) * 5, 0))
        key_bone(p["Tail"], f, rot_deg=(0, math.sin(t) * 18, 0))
        key_bone(p["StarOrbit"], f, rot_deg=(0, 0, (f / 60) * 360))

    def walk(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, 0.06 + abs(math.sin(t)) * 0.08), rot_deg=(8, math.sin(t) * 8, math.sin(t) * 5))
        key_bone(p["Tail"], f, rot_deg=(0, math.sin(t * 2) * 24, 0))
        key_bone(p["StarOrbit"], f, rot_deg=(0, 0, (f / 30) * 360))

    def work(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, 0.03 + math.sin(t) * 0.02), rot_deg=(8, 0, 0))
        key_bone(p["StarOrbit"], f, rot_deg=(0, 0, (f / 40) * 360))

    def wave(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, 0.07 + abs(math.sin(t)) * 0.05), rot_deg=(-5, 0, math.sin(t) * 8))
        key_bone(p["Ear_L"], f, rot_deg=(0, 0, math.sin(t * 2) * 12))
        key_bone(p["Ear_R"], f, rot_deg=(0, 0, -math.sin(t * 2) * 12))
        key_bone(p["StarOrbit"], f, rot_deg=(0, 0, (f / 40) * 360))

    def celebrate(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, 0.08 + abs(math.sin(t)) * 0.14), rot_deg=(-8, 0, math.sin(t) * 10))
        key_bone(p["Tail"], f, rot_deg=(8, math.sin(t * 2) * 30, 0))
        key_bone(p["StarOrbit"], f, rot_deg=(0, 0, (f / 36) * 360))

    def sleep(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, -0.04 + math.sin(t) * 0.015), rot_deg=(8, 0, 6))
        key_bone(p["StarOrbit"], f, rot_deg=(0, 0, (f / 60) * 180))

    def fail(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, -0.04), rot_deg=(12, math.sin(t * 2) * 12, 0))
        key_bone(p["Ear_L"], f, rot_deg=(0, 0, 22))
        key_bone(p["Ear_R"], f, rot_deg=(0, 0, -22))

    for nm, fr, fn in [("Idle", 60, idle), ("Walk", 30, walk), ("Work", 40, work), ("Wave", 40, wave), ("Celebrate", 36, celebrate), ("Sleep", 60, sleep), ("Fail", 48, fail)]:
        build_action(arm, nm, fr, fn)
    export_glb("critter_gemini.glb")


# ===========================================================================
# 5. Generic 薄荷小团子 (grounded mint sprout dumpling)
# ===========================================================================
def build_generic_dumpling():
    reset_scene()
    init_common_mats(iris_hex="#2dd4bf", glow_hex="#5eead4")
    make_mat("M_MintBody", "#ffffff", roughness=0.78)
    make_mat("M_Scarf", "#e6a855", roughness=0.80)
    make_mat("M_Leaf", "#5cc26f", roughness=0.68)

    arm = build_armature([
        ("Root", (0.0, 0.0, 0.0), (0.0, 0.10, 0.0), None),
        ("Body", (0.0, 0.26, 0.0), (0.0, 0.48, 0.0), "Root"),
        ("EyePivot", (0.0, 0.34, 0.235), (0.0, 0.40, 0.235), "Body"),
        ("Arm_L", (-0.21, 0.25, 0.02), (-0.30, 0.22, 0.02), "Body"),
        ("Arm_R", (0.21, 0.25, 0.02), (0.30, 0.22, 0.02), "Body"),
        ("Leaf", (0.0, 0.50, 0.0), (0.0, 0.68, 0.0), "Body"),
    ])

    body_parts = [
        make_sphere("Gn_Body", 0.0, 0.27, 0.0, 0.245, 0.235, 0.235, "M_MintBody", segs=24, rings=16),
        make_sphere("Gn_Belly", 0.0, 0.205, 0.155, 0.145, 0.118, 0.095, "M_CreamWhite", segs=16, rings=10),
        make_sphere("Gn_FootL", -0.105, 0.048, 0.055, 0.062, 0.048, 0.074, "M_CreamWhite", segs=12, rings=8),
        make_sphere("Gn_FootR", 0.105, 0.048, 0.055, 0.062, 0.048, 0.074, "M_CreamWhite", segs=12, rings=8),
        # Cozy knitted amber scarf w/ trailing end
        make_torus("Gn_Scarf", 0.0, 0.195, 0.0, 0.225, 0.036, "M_Scarf", segs=24, minor_segs=8),
        make_loft("Gn_ScarfTail", [
            (0.115, 0.19, 0.19, 0.036, 0.020),
            (0.155, 0.12, 0.235, 0.038, 0.018),
            (0.175, 0.06, 0.255, 0.028, 0.014),
        ], "M_Scarf", segs=8),
        make_sphere("Gn_BlushL", -0.155, 0.285, 0.185, 0.044, 0.020, 0.016, "M_Blush", segs=10, rings=7, rot_y=-28),
        make_sphere("Gn_BlushR", 0.155, 0.285, 0.185, 0.044, 0.020, 0.016, "M_Blush", segs=10, rings=7, rot_y=28),
        make_smile_curve("Gn_Smile", [(-0.040, 0.280, 0.238), (0.0, 0.264, 0.244), (0.040, 0.280, 0.238)], 0.006),
    ]
    bind_rigid(body_parts, "Critter_Body", arm, "Body")

    eyes = make_glossy_eyes(0.345, 0.222, 0.098, rx=0.042, ry=0.050, tilt_z=12)
    bind_rigid(eyes, "Critter_Eyes", arm, "EyePivot")

    bind_rigid(make_sphere("Gn_ArmL", -0.245, 0.245, 0.02, 0.062, 0.048, 0.052, "M_MintBody", segs=10, rings=7, rot_z=20), "Critter_ArmL", arm, "Arm_L")
    bind_rigid(make_sphere("Gn_ArmR", 0.245, 0.245, 0.02, 0.062, 0.048, 0.052, "M_MintBody", segs=10, rings=7, rot_z=-20), "Critter_ArmR", arm, "Arm_R")

    leaf_parts = [
        make_cyl("Gn_Stem", 0.0, 0.545, 0.0, 0.014, 0.018, 0.11, "M_Leaf", segs=8),
        make_sphere("Gn_LeafL", -0.068, 0.605, 0.0, 0.072, 0.026, 0.040, "M_Leaf", segs=10, rings=7, rot_z=24),
        make_sphere("Gn_LeafR", 0.068, 0.605, 0.0, 0.072, 0.026, 0.040, "M_Leaf", segs=10, rings=7, rot_z=-24),
    ]
    bind_rigid(leaf_parts, "Critter_Leaf", arm, "Leaf")

    c_bot = hex_lin("#48b2a2")
    c_top = hex_lin("#90e6d4")

    def color_fn(mname, wp, wn):
        if mname in ("M_EyeShine", "M_Glow", "M_EyeIris"):
            return (1.0, 1.0, 1.0)
        if mname == "M_MintBody":
            t = max(0.0, min(1.0, (wp.z - 0.08) / 0.44))
            return lerp_rgb(c_bot, c_top, t)
        ao = 0.88 + 0.12 * max(0.0, min(1.0, wp.z / 0.24))
        return (ao, ao, ao)

    bake_vertex_colors(color_fn)

    bpy.context.scene.render.fps = 30
    def idle(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, math.sin(t) * 0.022), rot_deg=(0, 0, math.sin(t * 0.5) * 4))
        key_bone(p["Leaf"], f, rot_deg=(math.sin(t) * 8, 0, math.cos(t) * 10))
        key_bone(p["Arm_L"], f, rot_deg=(0, 0, math.sin(t) * 10))
        key_bone(p["Arm_R"], f, rot_deg=(0, 0, -math.sin(t) * 10))

    def walk(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, abs(math.sin(t)) * 0.075), rot_deg=(8, 0, math.sin(t) * 7))
        key_bone(p["Leaf"], f, rot_deg=(12 + math.sin(t * 2) * 14, 0, 0))

    def work(p, f, t):
        key_bone(p["Body"], f, rot_deg=(8, math.sin(t * 2) * 4, 0))
        key_bone(p["Arm_L"], f, rot_deg=(-20, 0, math.sin(t * 3) * 16))
        key_bone(p["Arm_R"], f, rot_deg=(-20, 0, -math.sin(t * 3) * 16))

    def wave(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, abs(math.sin(t)) * 0.04))
        key_bone(p["Arm_R"], f, rot_deg=(0, 0, -34 + math.sin(t * 2) * 26))
        key_bone(p["Leaf"], f, rot_deg=(0, 0, math.sin(t * 2) * 14))

    def celebrate(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, abs(math.sin(t)) * 0.14), rot_deg=(0, 0, math.sin(t) * 8))
        key_bone(p["Arm_L"], f, rot_deg=(0, 0, 32))
        key_bone(p["Arm_R"], f, rot_deg=(0, 0, -32))
        key_bone(p["Leaf"], f, rot_deg=(0, 0, math.sin(t * 2) * 18))

    def sleep(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, -0.02 + math.sin(t) * 0.015), rot_deg=(8, 0, 6))

    def fail(p, f, t):
        key_bone(p["Body"], f, loc=(0, 0, -0.02), rot_deg=(12, math.sin(t * 2) * 14, 0))
        key_bone(p["Leaf"], f, rot_deg=(-20, 0, 0))

    for nm, fr, fn in [("Idle", 60, idle), ("Walk", 30, walk), ("Work", 40, work), ("Wave", 40, wave), ("Celebrate", 36, celebrate), ("Sleep", 60, sleep), ("Fail", 48, fail)]:
        build_action(arm, nm, fr, fn)
    export_glb("critter_generic.glb")


def main():
    build_deepseek_whale()
    build_gpt_dragon()
    build_claude_fox()
    build_gemini_starcat()
    build_generic_dumpling()


if __name__ == "__main__":
    main()
