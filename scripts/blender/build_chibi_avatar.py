#!/usr/bin/env python3
"""
Sculpt a luminous, refined Petit Planet (星布谷地) / miHoYo-style ~2.95-head
modular anime-chibi avatar library and export `world_player_avatars.glb`.

Key upgrades over v1:
  - Graceful ~2.95-head proportions (height ~1.18m) with slimmer neck, tapered legs,
    and slender rounded-shoulder arms resting naturally at ~18°.
  - Delicate soft-tapered anime jawline, gentle chin, tucked ears, dainty nose.
  - Multi-layered luminous crystal anime eyes: crisp white sclera (`Mat_EyeSclera`),
    dark upper iris, vibrant mid iris (`Mat_EyeIris`), glowing lower iris crescent
    (`Mat_IrisLight`), glossy pupil, soft arched eyelash, twin/star catchlights,
    and delicate curved eyebrows (`Mat_Hair`).
  - Feathered varied-width silky bangs (7 strands with airy peek-through gaps),
    cheek-framing wisps, playful ahoge tufts, and flowing hair-tie ribbons.
  - Tailored layered outfits (flat recessed V-neck cardigan, layered hoodie hem,
    slim denim overalls, crisp square-trim sailor collar, preppy sweater vest).
  - Bright porcelain-warm vertex AO floor (0.86..1.0, head 0.90..1.0).

Exported coordinate convention:
  Blender (+Z up, -Y forward, +X left) -> glTF export_yup=True (+Y up, +Z forward, +X left)
"""

import json
import math
import struct
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent
OUT_GLB = REPO_ROOT / "src/apps/mobile/ai-messenger/world-scene/assets/world_player_avatars.glb"
OUT_GLB.parent.mkdir(parents=True, exist_ok=True)

# Graceful ~2.95-head Petit Planet proportions (total height ~1.18m)
PIVOT_TORSO = Vector((0.0, 0.0, 0.34))
PIVOT_HEAD = Vector((0.0, 0.0, 0.655))
PIVOT_ARM_L = Vector((0.124, 0.0, 0.592))
PIVOT_ARM_R = Vector((-0.124, 0.0, 0.592))
PIVOT_LEG_L = Vector((0.062, 0.0, 0.35))
PIVOT_LEG_R = Vector((-0.062, 0.0, 0.35))

HEAD_CENTER_LOCAL = Vector((0.0, 0.0, 0.222))
HEAD_RX = 0.226
HEAD_RY = 0.210
HEAD_RZ = 0.214

# Preview palette colors (sRGB) for Blender Workbench contact sheet
PREVIEW_COLORS = {
    "Mat_Skin": (0.99, 0.87, 0.80),
    "Mat_SkinWarm": (0.96, 0.74, 0.68),
    "Mat_Hair": (0.44, 0.28, 0.20),
    "Mat_HairTie": (0.95, 0.60, 0.68),
    "Mat_Top": (0.26, 0.64, 0.60),
    "Mat_Bottom": (0.26, 0.36, 0.50),
    "Mat_Accent": (0.96, 0.78, 0.38),
    "Mat_White": (0.98, 0.97, 0.96),
    "Mat_Shoe": (0.38, 0.24, 0.17),
    "Mat_Brass": (0.94, 0.78, 0.34),
    "Mat_EyeSclera": (0.98, 0.98, 1.00),
    "Mat_EyeDark": (0.10, 0.09, 0.14),
    "Mat_EyeIris": (0.28, 0.52, 0.80),
    "Mat_IrisLight": (0.58, 0.82, 0.99),
    "Mat_EyeWhite": (1.00, 1.00, 1.00),
    "Mat_Mouth": (0.76, 0.36, 0.38),
    "Mat_AccPrimary": (0.92, 0.80, 0.58),
    "Mat_AccTrim": (0.86, 0.40, 0.40),
}

MATS = {}


def srgb_to_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear()
    for name, (r, g, b) in PREVIEW_COLORS.items():
        mat = bpy.data.materials.new(name=name)
        mat.diffuse_color = (srgb_to_lin(r), srgb_to_lin(g), srgb_to_lin(b), 1.0)
        mat.roughness = 0.14 if name in ("Mat_EyeDark", "Mat_EyeWhite", "Mat_IrisLight", "Mat_EyeSclera") else 0.68
        MATS[name] = mat


def assign_mat(obj, mat_name):
    mat = MATS[mat_name]
    obj.data.materials.clear()
    obj.data.materials.append(mat)


def make_obj(name, bm, mat_name=None, smooth=True, subsurf=0):
    mesh = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if smooth:
        for p in mesh.polygons:
            p.use_smooth = True
    if mat_name:
        assign_mat(obj, mat_name)
    if subsurf > 0:
        mod = obj.modifiers.new("Subsurf", "SUBSURF")
        mod.levels = subsurf
        mod.render_levels = subsurf
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return obj


def join_objects(name, objs, pivot=Vector((0, 0, 0))):
    objs = [o for o in objs if o is not None and len(o.data.vertices) > 0]
    if not objs:
        raise ValueError(f"join_objects({name}): no non-empty objects")
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    active = objs[0]
    bpy.context.view_layer.objects.active = active
    if len(objs) > 1:
        bpy.ops.object.join()
    active.name = name
    active.data.name = name
    active.data.transform(Matrix.Translation(-pivot))
    active.location = pivot
    active.data.update()
    for p in active.data.polygons:
        p.use_smooth = True
    return active


def head_surface_point(nx, ny, nz, scale=1.0):
    """Graceful Petit Planet anime-chibi head with soft cheeks and gently tapered chin."""
    cheek_x = 0.0
    chin_y = 0.0
    if nz < 0.0:
        t = abs(nz)
        # Soft youthful cheeks around nz = -0.18
        cheek_x = math.exp(-((t - 0.18) / 0.28) ** 2) * 0.055
        # Delicate soft-tapered anime jawline below nz = -0.45
        if t > 0.44:
            jt = (t - 0.44) / 0.56
            cheek_x -= (jt ** 1.65) * 0.21
            if ny < 0.0:
                chin_y = (jt ** 1.4) * (-ny) * 0.016
    else:
        cheek_x = -nz * 0.028
    # Slightly smoother front eye plane so layered anime eyes sit elegantly
    front_soft = 1.0 - (0.048 if ny < -0.15 else 0.0) * (1.0 - nz * nz)
    x = nx * HEAD_RX * (1.0 + cheek_x) * scale
    y = (ny * HEAD_RY * (1.0 + max(0.0, cheek_x) * 0.35) * front_soft - chin_y) * scale
    z = nz * HEAD_RZ * scale
    return HEAD_CENTER_LOCAL + Vector((x, y, z))


def project_to_head(ref_head, pt_local, offset=0.005):
    origin = Vector((pt_local.x, -0.45, pt_local.z))
    direction = Vector((0.0, 1.0, 0.0))
    hit, loc, norm, _ = ref_head.ray_cast(origin, direction)
    if hit:
        return loc + norm * offset, norm
    hit2, loc2, norm2, _ = ref_head.closest_point_on_mesh(pt_local)
    if hit2:
        return loc2 + norm2 * offset, norm2
    return pt_local, Vector((0.0, -1.0, 0.0))


def create_ellipsoid_bm(rx, ry, rz, segs=14, rings=9, center=Vector((0, 0, 0))):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * rx, v.co.y * ry, v.co.z * rz)) + center
    return bm


def create_lathe_obj(name, profile_rz, segs, mat_name, scale_xy=(1.0, 1.0), center=Vector((0, 0, 0)), close_bottom=True, close_top=True, subsurf=0):
    bm = bmesh.new()
    rings = []
    for r, z in profile_rz:
        ring = []
        rr = max(0.0005, r)
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            x = math.cos(a) * rr * scale_xy[0] + center.x
            y = math.sin(a) * rr * scale_xy[1] + center.y
            ring.append(bm.verts.new((x, y, z + center.z)))
        rings.append(ring)
    for j in range(len(rings) - 1):
        r0, r1 = rings[j], rings[j + 1]
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
    if close_bottom and profile_rz[0][0] > 0.0008:
        c = bm.verts.new((center.x, center.y, profile_rz[0][1] + center.z))
        r0 = rings[0]
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((r0[ni], r0[i], c))
    if close_top and profile_rz[-1][0] > 0.0008:
        c = bm.verts.new((center.x, center.y, profile_rz[-1][1] + center.z))
        rt = rings[-1]
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((rt[i], rt[ni], c))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return make_obj(name, bm, mat_name, smooth=True, subsurf=subsurf)


def catmull_rom(pts, samples_per_seg=3):
    if len(pts) < 2:
        return list(pts)
    ext = [pts[0]] + list(pts) + [pts[-1]]
    out = []
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        steps = samples_per_seg if i < len(ext) - 3 else samples_per_seg + 1
        for s in range(steps):
            t = s / samples_per_seg
            t2 = t * t
            t3 = t2 * t
            pos = 0.5 * (
                (2.0 * p1)
                + (-p0 + p2) * t
                + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
                + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
            )
            out.append(pos)
    return out


def interp_radii(radii, total):
    n = len(radii)
    if n == 1:
        return [radii[0]] * total
    out = []
    for i in range(total):
        u = i / max(1, total - 1) * (n - 1)
        idx = min(n - 2, int(u))
        frac = u - idx
        r0, r1 = radii[idx], radii[idx + 1]
        out.append((r0[0] + (r1[0] - r0[0]) * frac, r0[1] + (r1[1] - r0[1]) * frac))
    return out


def create_tapered_lock(name, mat_name, ctrl_pts, radii_xy, samples_per_seg=3, sides=8, ref_head=None, min_clear=0.008, close_tips=True, flat_axis_hint=None):
    pts = [Vector(p) for p in ctrl_pts]
    curve = catmull_rom(pts, samples_per_seg=samples_per_seg)
    rads = interp_radii(radii_xy, len(curve))
    if ref_head is not None:
        pushed = []
        for p in curve:
            hit, loc, norm, _ = ref_head.closest_point_on_mesh(p)
            if hit:
                signed = (p - loc).dot(norm)
                if signed < min_clear:
                    p = loc + norm * min_clear
            pushed.append(p)
        curve = pushed

    bm = bmesh.new()
    rings = []
    prev_up = None
    for i, p in enumerate(curve):
        if i == 0:
            tang = (curve[1] - curve[0]).normalized()
        elif i == len(curve) - 1:
            tang = (curve[-1] - curve[-2]).normalized()
        else:
            tang = (curve[i + 1] - curve[i - 1]).normalized()
        if tang.length < 1e-5:
            tang = Vector((0, 0, -1))
        if flat_axis_hint is not None:
            out_dir = Vector(flat_axis_hint).normalized()
        else:
            out_dir = p - HEAD_CENTER_LOCAL
            if out_dir.length < 1e-4:
                out_dir = Vector((0, -1, 0))
            out_dir.normalize()
        side = tang.cross(out_dir)
        if side.length < 1e-4:
            fallback = prev_up if prev_up is not None else Vector((1, 0, 0))
            side = tang.cross(fallback)
        side.normalize()
        out_dir = side.cross(tang).normalized()
        prev_up = out_dir

        rx, ry = rads[i]
        ring = []
        for s in range(sides):
            a = 2.0 * math.pi * s / sides
            # Slightly sharper crisp front ridge on hair ribbons feels silky & sculpted
            rib_y = math.sin(a) * ry * (1.0 + 0.14 * max(0.0, math.sin(a)))
            vpos = p + side * (math.cos(a) * rx) + out_dir * rib_y
            ring.append(bm.verts.new(vpos))
        rings.append(ring)

    for j in range(len(rings) - 1):
        r0, r1 = rings[j], rings[j + 1]
        for s in range(sides):
            ns = (s + 1) % sides
            bm.faces.new((r0[s], r0[ns], r1[ns], r1[s]))
    if close_tips:
        c0 = bm.verts.new(curve[0])
        for s in range(sides):
            ns = (s + 1) % sides
            bm.faces.new((rings[0][ns], rings[0][s], c0))
        ct = bm.verts.new(curve[-1])
        for s in range(sides):
            ns = (s + 1) % sides
            bm.faces.new((rings[-1][s], rings[-1][ns], ct))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return make_obj(name, bm, mat_name, smooth=True, subsurf=0)


def create_torus_obj(name, mat_name, major_r, minor_r, segs=16, sides=8, matrix=Matrix.Identity(4)):
    bm = bmesh.new()
    rings = []
    for i in range(segs):
        a = 2.0 * math.pi * i / segs
        ca, sa = math.cos(a), math.sin(a)
        ring = []
        for j in range(sides):
            b = 2.0 * math.pi * j / sides
            cb, sb = math.cos(b), math.sin(b)
            r = major_r + minor_r * cb
            ring.append(bm.verts.new(matrix @ Vector((r * ca, r * sa, minor_r * sb))))
        rings.append(ring)
    for i in range(segs):
        ni = (i + 1) % segs
        for j in range(sides):
            nj = (j + 1) % sides
            bm.faces.new((rings[i][j], rings[ni][j], rings[ni][nj], rings[i][nj]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return make_obj(name, bm, mat_name, smooth=True, subsurf=0)


# ─────────────────────────────────────────────────────────────────────────────
# 1. Head Base + Reference Surface (Graceful anime jawline!)
# ─────────────────────────────────────────────────────────────────────────────

def build_head_and_ref():
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=14, radius=1.0)
    for v in bm.verts:
        d = v.co.normalized()
        v.co = head_surface_point(d.x, d.y, d.z, 1.0)
    head = make_obj("Part_Head_Main", bm, "Mat_Skin", smooth=True, subsurf=1)

    bm_ref = bmesh.new()
    bmesh.ops.create_uvsphere(bm_ref, u_segments=32, v_segments=24, radius=1.0)
    for v in bm_ref.verts:
        d = v.co.normalized()
        v.co = head_surface_point(d.x, d.y, d.z, 1.0)
    ref_head = make_obj("_ref_head", bm_ref, "Mat_Skin", smooth=True, subsurf=0)

    ears = []
    for side in (1.0, -1.0):
        ebm = create_ellipsoid_bm(0.036, 0.025, 0.045, segs=10, rings=7)
        eobj = make_obj(f"_ear_{side}", ebm, "Mat_Skin", smooth=True, subsurf=0)
        eobj.rotation_euler = Euler((0.0, side * -0.14, side * 0.28))
        eobj.location = Vector((side * 0.218, 0.018, 0.198))
        ears.append(eobj)
        ibm = create_ellipsoid_bm(0.018, 0.012, 0.024, segs=8, rings=5)
        iobj = make_obj(f"_ear_in_{side}", ibm, "Mat_SkinWarm", smooth=True, subsurf=0)
        iobj.rotation_euler = Euler((0.0, side * -0.14, side * 0.28))
        iobj.location = Vector((side * 0.222, 0.006, 0.197))
        ears.append(iobj)

    n_pos, _ = project_to_head(ref_head, Vector((0.0, -0.24, 0.150)), offset=0.003)
    nose = make_obj("_nose", create_ellipsoid_bm(0.012, 0.011, 0.010, segs=8, rings=5), "Mat_SkinWarm")
    nose.location = n_pos

    head_joined = join_objects("Part_Head_Base", [head, nose] + ears, pivot=Vector((0, 0, 0)))
    head_joined.location = PIVOT_HEAD
    return head_joined, ref_head


# ─────────────────────────────────────────────────────────────────────────────
# 2. Luminous Multi-Layered Petit Planet Crystal Eyes + Delicate Eyebrows
# ─────────────────────────────────────────────────────────────────────────────

def create_projected_oval(name, ref_head, mat_name, cx, cz, rx, rz, offset=0.005, segs=14, depth=0.0035, y_bot_clip=None, y_top_clip=None):
    bm = bmesh.new()
    front_ring = []
    back_ring = []
    p_center, n_center = project_to_head(ref_head, Vector((cx, -0.25, cz)), offset=offset)
    vf_c = bm.verts.new(p_center)
    vb_c = bm.verts.new(p_center - n_center * depth)
    for i in range(segs):
        a = 2.0 * math.pi * i / segs
        dx = math.cos(a) * rx
        dz = math.sin(a) * rz
        if y_bot_clip is not None and dz < y_bot_clip:
            dz = y_bot_clip
        if y_top_clip is not None and dz > y_top_clip:
            dz = y_top_clip
        p, n = project_to_head(ref_head, Vector((cx + dx, -0.25, cz + dz)), offset=offset)
        front_ring.append(bm.verts.new(p))
        back_ring.append(bm.verts.new(p - n * depth))
    for i in range(segs):
        ni = (i + 1) % segs
        bm.faces.new((vf_c, front_ring[i], front_ring[ni]))
        bm.faces.new((vb_c, back_ring[ni], back_ring[i]))
        bm.faces.new((front_ring[i], back_ring[i], back_ring[ni], front_ring[ni]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return make_obj(name, bm, mat_name, smooth=True, subsurf=0)


def create_projected_arc(name, ref_head, mat_name, pts_xz, radii, offset=0.007, sides=6):
    ctrl = [project_to_head(ref_head, Vector((x, -0.25, z)), offset=offset)[0] for x, z in pts_xz]
    return create_tapered_lock(
        name, mat_name, ctrl, [(r, r * 0.66) for r in radii],
        samples_per_seg=3, sides=sides, ref_head=None, close_tips=True,
        flat_axis_hint=(0.0, -1.0, 0.0),
    )


def create_star_glint(name, ref_head, mat_name, cx, cz, r_outer, offset=0.012):
    bm = bmesh.new()
    pc, _ = project_to_head(ref_head, Vector((cx, -0.25, cz)), offset=offset)
    vc = bm.verts.new(pc)
    ring = []
    for i in range(8):
        a = 2.0 * math.pi * i / 8
        r = r_outer if i % 2 == 0 else r_outer * 0.38
        p, _ = project_to_head(ref_head, Vector((cx + math.cos(a) * r, -0.25, cz + math.sin(a) * r)), offset=offset)
        ring.append(bm.verts.new(p))
    for i in range(8):
        ni = (i + 1) % 8
        bm.faces.new((vc, ring[i], ring[ni]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return make_obj(name, bm, mat_name, smooth=False, subsurf=0)


def add_eyebrows(parts, prefix, ref_head, eye_x, eye_z, lift=0.068, tilt=0.0):
    for s in (1.0, -1.0):
        ex = s * eye_x
        parts.append(create_projected_arc(
            f"{prefix}_brow_{s}", ref_head, "Mat_Hair",
            [
                (ex - s * 0.032, eye_z + lift - tilt),
                (ex, eye_z + lift + 0.008),
                (ex + s * 0.034, eye_z + lift - 0.004 + tilt),
            ],
            [0.0028, 0.0042, 0.0026], offset=0.0072,
        ))


def build_faces(ref_head):
    faces = []
    eye_x = 0.084
    eye_z = 0.188
    mouth_z = 0.106

    # 1. Classic — Crisp white sclera + multi-layered luminous anime iris + brows
    parts = []
    add_eyebrows(parts, "_fc", ref_head, eye_x, eye_z, lift=0.066)
    for s in (1.0, -1.0):
        ex = s * eye_x
        parts.append(create_projected_oval(f"_fc_scl_{s}", ref_head, "Mat_EyeSclera", ex, eye_z, 0.048, 0.047, offset=0.0046, depth=0.003))
        parts.append(create_projected_oval(f"_fc_dark_{s}", ref_head, "Mat_EyeDark", ex - s * 0.002, eye_z + 0.001, 0.037, 0.045, offset=0.0062, depth=0.003))
        parts.append(create_projected_oval(f"_fc_iris_{s}", ref_head, "Mat_EyeIris", ex - s * 0.002, eye_z - 0.006, 0.032, 0.036, offset=0.0078, depth=0.0028, y_top_clip=0.022))
        parts.append(create_projected_oval(f"_fc_il_{s}", ref_head, "Mat_IrisLight", ex - s * 0.002, eye_z - 0.020, 0.025, 0.017, offset=0.0092, depth=0.0024, y_top_clip=0.006))
        parts.append(create_projected_oval(f"_fc_pup_{s}", ref_head, "Mat_EyeDark", ex - s * 0.002, eye_z - 0.001, 0.016, 0.020, offset=0.0102, segs=10, depth=0.002))
        # Sweet clean arched upper lash with tiny outer wing
        parts.append(create_projected_arc(
            f"_fc_lash_{s}", ref_head, "Mat_EyeDark",
            [(ex - s * 0.046, eye_z + 0.020), (ex - s * 0.014, eye_z + 0.046), (ex + s * 0.024, eye_z + 0.042), (ex + s * 0.052, eye_z + 0.022)],
            [0.0040, 0.0072, 0.0068, 0.0034], offset=0.0109,
        ))
        parts.append(create_projected_oval(f"_fc_hi1_{s}", ref_head, "Mat_EyeWhite", ex - 0.013, eye_z + 0.018, 0.0125, 0.0135, offset=0.0119, segs=10, depth=0.002))
        parts.append(create_projected_oval(f"_fc_hi2_{s}", ref_head, "Mat_EyeWhite", ex + 0.014, eye_z - 0.018, 0.0060, 0.0065, offset=0.0119, segs=8, depth=0.002))
    parts.append(create_projected_arc(
        "_fc_mouth", ref_head, "Mat_Mouth",
        [(-0.022, mouth_z + 0.006), (0.0, mouth_z - 0.005), (0.022, mouth_z + 0.006)],
        [0.0032, 0.0048, 0.0032], offset=0.0062,
    ))
    obj = join_objects("Part_Face_Classic", parts, Vector((0, 0, 0)))
    obj.location = PIVOT_HEAD
    faces.append(obj)

    # 2. Sparkle — Signature miHoYo / Petit Planet luminous starry crystal eyes
    parts = []
    add_eyebrows(parts, "_fs", ref_head, eye_x, eye_z, lift=0.070, tilt=-0.002)
    for s in (1.0, -1.0):
        ex = s * eye_x
        parts.append(create_projected_oval(f"_fs_scl_{s}", ref_head, "Mat_EyeSclera", ex, eye_z, 0.052, 0.051, offset=0.0046, depth=0.003))
        parts.append(create_projected_oval(f"_fs_dark_{s}", ref_head, "Mat_EyeDark", ex - s * 0.002, eye_z + 0.001, 0.041, 0.049, offset=0.0062, depth=0.003))
        parts.append(create_projected_oval(f"_fs_iris_{s}", ref_head, "Mat_EyeIris", ex - s * 0.002, eye_z - 0.006, 0.036, 0.040, offset=0.0078, depth=0.0028, y_top_clip=0.025))
        parts.append(create_projected_oval(f"_fs_il_{s}", ref_head, "Mat_IrisLight", ex - s * 0.002, eye_z - 0.022, 0.029, 0.019, offset=0.0092, depth=0.0024, y_top_clip=0.008))
        parts.append(create_projected_oval(f"_fs_pup_{s}", ref_head, "Mat_EyeDark", ex - s * 0.002, eye_z - 0.002, 0.017, 0.021, offset=0.0102, segs=10, depth=0.002))
        parts.append(create_projected_arc(
            f"_fs_lash_{s}", ref_head, "Mat_EyeDark",
            [(ex - s * 0.049, eye_z + 0.022), (ex - s * 0.014, eye_z + 0.050), (ex + s * 0.026, eye_z + 0.046), (ex + s * 0.056, eye_z + 0.026)],
            [0.0044, 0.0078, 0.0074, 0.0036], offset=0.0109,
        ))
        parts.append(create_star_glint(f"_fs_star_{s}", ref_head, "Mat_EyeWhite", ex - 0.014, eye_z + 0.019, 0.0155, offset=0.0121))
        parts.append(create_projected_oval(f"_fs_hi2_{s}", ref_head, "Mat_EyeWhite", ex + 0.015, eye_z - 0.020, 0.0075, 0.008, offset=0.0121, segs=8, depth=0.002))
    parts.append(create_projected_arc(
        "_fs_mouth", ref_head, "Mat_Mouth",
        [(-0.020, mouth_z + 0.006), (-0.009, mouth_z - 0.003), (0.0, mouth_z + 0.003), (0.009, mouth_z - 0.003), (0.020, mouth_z + 0.006)],
        [0.0032, 0.0045, 0.0038, 0.0045, 0.0032], offset=0.0064,
    ))
    obj = join_objects("Part_Face_Sparkle", parts, Vector((0, 0, 0)))
    obj.location = PIVOT_HEAD
    faces.append(obj)

    # 3. Gentle — Warm smiling crescent eyes + delicate eyebrows
    parts = []
    add_eyebrows(parts, "_fg", ref_head, eye_x, eye_z, lift=0.062)
    for s in (1.0, -1.0):
        ex = s * eye_x
        parts.append(create_projected_arc(
            f"_fg_eye_{s}", ref_head, "Mat_EyeDark",
            [(ex - 0.042, eye_z - 0.005), (ex - 0.018, eye_z + 0.022), (ex, eye_z + 0.028), (ex + 0.018, eye_z + 0.022), (ex + 0.042, eye_z - 0.005)],
            [0.0045, 0.0086, 0.0098, 0.0086, 0.0045], offset=0.0072,
        ))
    parts.append(create_projected_arc(
        "_fg_mouth", ref_head, "Mat_Mouth",
        [(-0.026, mouth_z + 0.008), (0.0, mouth_z - 0.007), (0.026, mouth_z + 0.008)],
        [0.0036, 0.0054, 0.0036], offset=0.0064,
    ))
    obj = join_objects("Part_Face_Gentle", parts, Vector((0, 0, 0)))
    obj.location = PIVOT_HEAD
    faces.append(obj)

    # 4. Sleepy — Relaxed half-lidded crystal eyes + gentle eyebrows
    parts = []
    add_eyebrows(parts, "_fl", ref_head, eye_x, eye_z, lift=0.056, tilt=0.005)
    for s in (1.0, -1.0):
        ex = s * eye_x
        parts.append(create_projected_oval(f"_fl_scl_{s}", ref_head, "Mat_EyeSclera", ex, eye_z - 0.010, 0.046, 0.032, offset=0.0046, depth=0.003, y_top_clip=0.014))
        parts.append(create_projected_oval(f"_fl_dark_{s}", ref_head, "Mat_EyeDark", ex, eye_z - 0.012, 0.035, 0.030, offset=0.0062, depth=0.0028, y_top_clip=0.014))
        parts.append(create_projected_oval(f"_fl_iris_{s}", ref_head, "Mat_EyeIris", ex, eye_z - 0.016, 0.030, 0.023, offset=0.0078, depth=0.0024, y_top_clip=0.010))
        parts.append(create_projected_oval(f"_fl_il_{s}", ref_head, "Mat_IrisLight", ex, eye_z - 0.025, 0.022, 0.012, offset=0.0092, depth=0.002, y_top_clip=0.005))
        parts.append(create_projected_arc(
            f"_fl_lid_{s}", ref_head, "Mat_EyeDark",
            [(ex - 0.048, eye_z + 0.006), (ex, eye_z + 0.010), (ex + 0.048, eye_z + 0.004)],
            [0.0055, 0.0092, 0.0055], offset=0.0106,
        ))
        parts.append(create_projected_oval(f"_fl_hi_{s}", ref_head, "Mat_EyeWhite", ex - 0.010, eye_z - 0.008, 0.009, 0.009, offset=0.0116, segs=8, depth=0.002))
    parts.append(create_projected_arc(
        "_fl_mouth", ref_head, "Mat_Mouth",
        [(-0.018, mouth_z + 0.003), (0.0, mouth_z - 0.004), (0.018, mouth_z + 0.003)],
        [0.0032, 0.0046, 0.0032], offset=0.0064,
    ))
    obj = join_objects("Part_Face_Sleepy", parts, Vector((0, 0, 0)))
    obj.location = PIVOT_HEAD
    faces.append(obj)

    # 5. Button — Polished minimalist glossy button eyes + delicate brows
    parts = []
    add_eyebrows(parts, "_fb", ref_head, eye_x, eye_z, lift=0.058)
    for s in (1.0, -1.0):
        ex = s * eye_x
        parts.append(create_projected_oval(f"_fb_eye_{s}", ref_head, "Mat_EyeDark", ex, eye_z - 0.002, 0.028, 0.032, offset=0.0055, depth=0.004))
        parts.append(create_projected_oval(f"_fb_hi_{s}", ref_head, "Mat_EyeWhite", ex - 0.009, eye_z + 0.011, 0.010, 0.011, offset=0.0082, segs=10, depth=0.002))
    parts.append(create_projected_arc(
        "_fb_mouth", ref_head, "Mat_Mouth",
        [(-0.018, mouth_z + 0.005), (0.0, mouth_z - 0.004), (0.018, mouth_z + 0.005)],
        [0.0034, 0.0048, 0.0034], offset=0.0064,
    ))
    obj = join_objects("Part_Face_Button", parts, Vector((0, 0, 0)))
    obj.location = PIVOT_HEAD
    faces.append(obj)

    return faces


# ─────────────────────────────────────────────────────────────────────────────
# 3. Silky Feathered Anime Hairstyles (7 varied-width strands + wisps + ribbons!)
# ─────────────────────────────────────────────────────────────────────────────

def create_hair_cap(name, scale_xyz=(1.06, 1.07, 1.08), crown_lift=0.014, back_drop=0.04, front_cut_z=0.315, side_cut_x=0.185, bottom_z=0.02, subsurf=1):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=22, v_segments=14, radius=1.0)
    to_del = []
    for v in bm.verts:
        d = v.co.normalized()
        p = head_surface_point(d.x, d.y, d.z, 1.0)
        rel = p - HEAD_CENTER_LOCAL
        p = HEAD_CENTER_LOCAL + Vector((
            rel.x * scale_xyz[0],
            rel.y * scale_xyz[1],
            rel.z * scale_xyz[2] + max(0.0, d.z) * crown_lift,
        ))
        if d.y > 0.1 and d.z < 0.0:
            p.z -= abs(d.z) * d.y * back_drop
            p.y += (1.0 - abs(d.z)) * d.y * 0.018
        v.co = p
        if p.y < -0.02 and p.z < front_cut_z and abs(p.x) < side_cut_x:
            to_del.append(v)
        elif p.z < bottom_z:
            to_del.append(v)
    if to_del:
        bmesh.ops.delete(bm, geom=to_del, context="VERTS")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = make_obj(name, bm, "Mat_Hair", smooth=True, subsurf=0)
    sol = obj.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.020
    sol.offset = 0.35
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=sol.name)
    if subsurf > 0:
        mod = obj.modifiers.new("Subsurf", "SUBSURF")
        mod.levels = subsurf
        mod.render_levels = subsurf
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return obj


def build_feathered_bangs(prefix, style="full"):
    """7 silky feathered varied-width anime bangs strands arching naturally over forehead."""
    locks = []
    if style == "full":
        specs = [
            (0.000, -0.004, -0.010, 0.256, 0.036, 0.017),
            (0.016, 0.044, 0.056, 0.262, 0.040, 0.018),
            (-0.016, -0.046, -0.060, 0.262, 0.040, 0.018),
            (0.032, 0.088, 0.114, 0.252, 0.042, 0.019),
            (-0.032, -0.090, -0.116, 0.252, 0.042, 0.019),
            (0.056, 0.132, 0.158, 0.228, 0.038, 0.018),
            (-0.056, -0.132, -0.158, 0.228, 0.038, 0.018),
        ]
    elif style == "swept":
        specs = [
            (-0.085, -0.016, 0.038, 0.266, 0.040, 0.019),
            (-0.062, 0.024, 0.086, 0.258, 0.042, 0.019),
            (-0.035, 0.068, 0.128, 0.246, 0.038, 0.018),
            (-0.095, -0.072, -0.052, 0.264, 0.034, 0.017),
            (-0.098, -0.116, -0.132, 0.244, 0.036, 0.018),
            (-0.095, -0.148, -0.168, 0.214, 0.034, 0.017),
            (0.052, 0.128, 0.166, 0.222, 0.036, 0.018),
        ]
    elif style == "curtain":
        specs = [
            (0.008, 0.056, 0.110, 0.238, 0.044, 0.019),
            (-0.008, -0.056, -0.110, 0.238, 0.044, 0.019),
            (0.024, 0.102, 0.156, 0.194, 0.042, 0.019),
            (-0.024, -0.102, -0.156, 0.194, 0.042, 0.019),
            (0.044, 0.138, 0.184, 0.148, 0.034, 0.018),
            (-0.044, -0.138, -0.184, 0.148, 0.034, 0.018),
        ]
    else:  # airy parted
        specs = [
            (-0.008, -0.026, -0.038, 0.264, 0.034, 0.017),
            (0.008, 0.030, 0.044, 0.264, 0.036, 0.017),
            (0.024, 0.076, 0.104, 0.256, 0.040, 0.018),
            (-0.024, -0.076, -0.104, 0.256, 0.040, 0.018),
            (0.046, 0.122, 0.156, 0.232, 0.038, 0.018),
            (-0.046, -0.122, -0.156, 0.232, 0.038, 0.018),
        ]
    # Silky curved underlay forehead fringe so zero comb-like gaps peek between locks
    ubm = bmesh.new()
    cols = 10
    rows = 4
    grid = []
    for r in range(rows):
        v = r / (rows - 1)
        row_verts = []
        for c in range(cols):
            u = c / (cols - 1) * 2.0 - 1.0  # -1..1
            x = u * 0.168
            # Gentle forehead curve hugging head slightly behind outer strands
            arch = (1.0 - u * u)
            z_top = 0.405 + arch * 0.025
            z_bot_base = 0.282 if style == "curtain" else (0.278 if style in ("parted", "swept") else 0.268)
            if style == "curtain":
                z_bot = z_bot_base + arch * 0.042 - (u * u) * 0.032
            else:
                z_bot = z_bot_base - (u * u) * 0.018
            z = z_top + (z_bot - z_top) * v
            y_base = -0.115 - v * 0.104 + (u * u) * 0.095
            row_verts.append(ubm.verts.new((x, y_base, z)))
        grid.append(row_verts)
    for r in range(rows - 1):
        for c in range(cols - 1):
            ubm.faces.new((grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]))
    bmesh.ops.recalc_face_normals(ubm, faces=ubm.faces)
    under = make_obj(f"{prefix}_underlay", ubm, "Mat_Hair", smooth=True, subsurf=0)
    sol = under.modifiers.new("Solidify", "SOLIDIFY")
    sol.thickness = 0.010
    sol.offset = 0.0
    bpy.ops.object.select_all(action="DESELECT")
    under.select_set(True)
    bpy.context.view_layer.objects.active = under
    bpy.ops.object.modifier_apply(modifier=sol.name)
    locks.append(under)

    for i, (sx, mx, ex, ez, w, th) in enumerate(specs):
        p0 = Vector((sx, -0.060, 0.422))
        p1 = Vector((mx, -0.208, 0.352))
        p2 = Vector((ex, -0.228, ez))
        locks.append(create_tapered_lock(
            f"{prefix}_bang_{i}", "Mat_Hair", [p0, p1, p2],
            [(w * 0.72, th * 1.05), (w, th), (w * 0.18, th * 0.35)],
            samples_per_seg=3, sides=8, ref_head=None,
            flat_axis_hint=(0.0, -1.0, 0.26),
        ))
    return locks


def build_side_wisps(prefix, ref_head, end_z=0.045, flare_x=0.010, width=0.044):
    locks = []
    for s in (1.0, -1.0):
        pts = [
            Vector((s * 0.165, -0.088, 0.338)),
            Vector((s * 0.214, -0.114, 0.226)),
            Vector((s * (0.218 + flare_x * 0.4), -0.108, 0.120)),
            Vector((s * (0.194 + flare_x), -0.086, end_z)),
        ]
        locks.append(create_tapered_lock(
            f"{prefix}_side_{s}", "Mat_Hair", pts,
            [(width * 0.75, 0.024), (width, 0.026), (width * 0.80, 0.022), (width * 0.18, 0.010)],
            samples_per_seg=3, sides=8, ref_head=ref_head, min_clear=0.014,
            flat_axis_hint=(s, -0.35, 0.0),
        ))
    return locks


def add_ahoge(parts, prefix):
    parts.append(create_tapered_lock(
        f"{prefix}_ahoge", "Mat_Hair",
        [(0.0, -0.02, 0.432), (0.025, -0.04, 0.492), (0.082, -0.03, 0.482), (0.110, -0.02, 0.448)],
        [(0.024, 0.016), (0.020, 0.014), (0.012, 0.009), (0.004, 0.004)],
        samples_per_seg=3, sides=7, ref_head=None,
    ))


def build_hairs(ref_head):
    hairs = []

    # 1. Bob (齐刘海波波头 + 俏皮小呆毛)
    parts = [create_hair_cap("_hb_cap", scale_xyz=(1.07, 1.08, 1.08), crown_lift=0.015, back_drop=0.075, front_cut_z=0.312, side_cut_x=0.186, bottom_z=0.018, subsurf=1)]
    parts += build_feathered_bangs("_hb", "full")
    parts += build_side_wisps("_hb", ref_head, end_z=0.016, flare_x=0.004, width=0.048)
    add_ahoge(parts, "_hb")
    for idx, x_off in enumerate((-0.135, -0.046, 0.046, 0.135)):
        pts = [
            Vector((x_off, 0.175, 0.255)),
            Vector((x_off * 1.12, 0.228, 0.125)),
            Vector((x_off * 0.96, 0.188, 0.008)),
        ]
        parts.append(create_tapered_lock(
            f"_hb_back_{idx}", "Mat_Hair", pts,
            [(0.062, 0.030), (0.068, 0.034), (0.038, 0.020)],
            samples_per_seg=3, sides=8, ref_head=ref_head, min_clear=0.014,
            flat_axis_hint=(x_off * 2.0, 1.0, 0.0),
        ))
    obj = join_objects("Part_Hair_Bob", parts, Vector((0, 0, 0)))
    obj.location = PIVOT_HEAD
    hairs.append(obj)

    # 2. Fluffy (蓬松短发 + 灵动碎发尖尖)
    parts = [create_hair_cap("_hf_cap", scale_xyz=(1.08, 1.08, 1.09), crown_lift=0.022, back_drop=0.03, front_cut_z=0.315, side_cut_x=0.185, bottom_z=0.065, subsurf=1)]
    parts += build_feathered_bangs("_hf", "swept")
    parts += build_side_wisps("_hf", ref_head, end_z=0.105, flare_x=0.018, width=0.038)
    add_ahoge(parts, "_hf")
    for i, (pts, rads) in enumerate([
        ([(0.01, 0.02, 0.44), (-0.06, -0.01, 0.495), (-0.13, 0.03, 0.45)], [(0.038, 0.026), (0.026, 0.020), (0.007, 0.006)]),
        ([(0.0, 0.13, 0.36), (0.02, 0.23, 0.34), (0.04, 0.265, 0.27)], [(0.046, 0.028), (0.036, 0.022), (0.012, 0.009)]),
    ]):
        parts.append(create_tapered_lock(f"_hf_tuft_{i}", "Mat_Hair", pts, rads, samples_per_seg=3, sides=7, ref_head=None))
    obj = join_objects("Part_Hair_Fluffy", parts, Vector((0, 0, 0)))
    obj.location = PIVOT_HEAD
    hairs.append(obj)

    # 3. Buns (元气双丸子 + 飘逸丝带结!)
    parts = [create_hair_cap("_hu_cap", scale_xyz=(1.055, 1.06, 1.07), crown_lift=0.014, back_drop=0.02, front_cut_z=0.316, side_cut_x=0.184, bottom_z=0.065, subsurf=1)]
    parts += build_feathered_bangs("_hu", "parted")
    parts += build_side_wisps("_hu", ref_head, end_z=0.088, flare_x=0.010, width=0.038)
    for s in (1.0, -1.0):
        bbm = create_ellipsoid_bm(0.095, 0.092, 0.090, segs=14, rings=10, center=Vector((s * 0.175, 0.040, 0.435)))
        parts.append(make_obj(f"_hu_bun_{s}", bbm, "Mat_Hair", smooth=True, subsurf=0))
        mat = Matrix.Translation(Vector((s * 0.146, 0.032, 0.386))) @ Euler((0.15, s * 0.72, 0.0)).to_matrix().to_4x4()
        parts.append(create_torus_obj(f"_hu_tie_{s}", "Mat_HairTie", 0.064, 0.016, segs=14, sides=7, matrix=mat))
        # Cute flowing ribbon tail behind each bun
        parts.append(create_tapered_lock(
            f"_hu_rib_{s}", "Mat_HairTie",
            [(s * 0.175, 0.085, 0.375), (s * 0.215, 0.135, 0.305), (s * 0.225, 0.155, 0.235)],
            [(0.016, 0.006), (0.020, 0.006), (0.008, 0.004)],
            samples_per_seg=2, sides=6,
        ))
    obj = join_objects("Part_Hair_Buns", parts, Vector((0, 0, 0)))
    obj.location = PIVOT_HEAD
    hairs.append(obj)

    # 4. Ponytail (灵动高马尾 + 蝴蝶结发圈)
    parts = [create_hair_cap("_hp_cap", scale_xyz=(1.055, 1.065, 1.075), crown_lift=0.015, back_drop=0.02, front_cut_z=0.316, side_cut_x=0.184, bottom_z=0.065, subsurf=1)]
    parts += build_feathered_bangs("_hp", "parted")
    parts += build_side_wisps("_hp", ref_head, end_z=0.082, flare_x=0.012, width=0.038)
    smat = Matrix.Translation(Vector((0.0, 0.200, 0.342))) @ Euler((1.10, 0.0, 0.0)).to_matrix().to_4x4()
    parts.append(create_torus_obj("_hp_tie", "Mat_HairTie", 0.048, 0.018, segs=14, sides=7, matrix=smat))
    for s in (1.0, -1.0):
        parts.append(create_tapered_lock(
            f"_hp_rib_{s}", "Mat_HairTie",
            [(s * 0.016, 0.212, 0.340), (s * 0.062, 0.255, 0.270), (s * 0.072, 0.270, 0.195)],
            [(0.014, 0.006), (0.018, 0.006), (0.008, 0.004)],
            samples_per_seg=2, sides=6,
        ))
    parts.append(create_tapered_lock(
        "_hp_tail", "Mat_Hair",
        [(0.0, 0.185, 0.342), (0.0, 0.290, 0.372), (0.0, 0.342, 0.245), (0.0, 0.300, 0.085), (0.0, 0.332, -0.055)],
        [(0.040, 0.040), (0.076, 0.066), (0.088, 0.068), (0.062, 0.046), (0.014, 0.012)],
        samples_per_seg=3, sides=10, ref_head=None,
    ))
    obj = join_objects("Part_Hair_Ponytail", parts, Vector((0, 0, 0)))
    obj.location = PIVOT_HEAD
    hairs.append(obj)

    # 5. Parted (温柔中分微卷)
    parts = [create_hair_cap("_hr_cap", scale_xyz=(1.07, 1.08, 1.08), crown_lift=0.016, back_drop=0.065, front_cut_z=0.332, side_cut_x=0.190, bottom_z=0.012, subsurf=1)]
    parts += build_feathered_bangs("_hr", "curtain")
    for idx, x_off in enumerate((-0.155, -0.078, 0.0, 0.078, 0.155)):
        pts = [
            Vector((x_off, 0.155, 0.270)),
            Vector((x_off * 1.12, 0.224, 0.115)),
            Vector((x_off * 1.04, 0.196, -0.025)),
            Vector((x_off * 1.15, 0.232, -0.115)),
        ]
        parts.append(create_tapered_lock(
            f"_hr_wave_{idx}", "Mat_Hair", pts,
            [(0.058, 0.028), (0.064, 0.031), (0.058, 0.028), (0.026, 0.014)],
            samples_per_seg=3, sides=8, ref_head=ref_head, min_clear=0.014,
            flat_axis_hint=(x_off * 2.0, 1.0, 0.0),
        ))
    obj = join_objects("Part_Hair_Parted", parts, Vector((0, 0, 0)))
    obj.location = PIVOT_HEAD
    hairs.append(obj)

    # 6. Long (海风柔顺长直发)
    parts = [create_hair_cap("_hl_cap", scale_xyz=(1.07, 1.08, 1.08), crown_lift=0.015, back_drop=0.065, front_cut_z=0.315, side_cut_x=0.186, bottom_z=0.012, subsurf=1)]
    parts += build_feathered_bangs("_hl", "full")
    parts += build_side_wisps("_hl", ref_head, end_z=-0.095, flare_x=0.008, width=0.044)
    for idx, x_off in enumerate((-0.162, -0.081, 0.0, 0.081, 0.162)):
        pts = [
            Vector((x_off, 0.160, 0.260)),
            Vector((x_off * 1.08, 0.224, 0.080)),
            Vector((x_off * 1.06, 0.214, -0.115)),
            Vector((x_off * 1.02, 0.226, -0.275)),
        ]
        parts.append(create_tapered_lock(
            f"_hl_back_{idx}", "Mat_Hair", pts,
            [(0.060, 0.026), (0.066, 0.028), (0.060, 0.024), (0.030, 0.014)],
            samples_per_seg=3, sides=8, ref_head=None,
            flat_axis_hint=(x_off * 2.0, 1.0, 0.0),
        ))
    obj = join_objects("Part_Hair_Long", parts, Vector((0, 0, 0)))
    obj.location = PIVOT_HEAD
    hairs.append(obj)

    # 7. Twintails (元气双马尾 + 飘逸丝带结!)
    parts = [create_hair_cap("_ht_cap", scale_xyz=(1.055, 1.065, 1.075), crown_lift=0.015, back_drop=0.03, front_cut_z=0.315, side_cut_x=0.184, bottom_z=0.062, subsurf=1)]
    parts += build_feathered_bangs("_ht", "full")
    parts += build_side_wisps("_ht", ref_head, end_z=0.072, flare_x=0.010, width=0.040)
    for s in (1.0, -1.0):
        tmat = Matrix.Translation(Vector((s * 0.205, 0.055, 0.345))) @ Euler((0.20, s * 1.25, 0.0)).to_matrix().to_4x4()
        parts.append(create_torus_obj(f"_ht_tie_{s}", "Mat_HairTie", 0.044, 0.015, segs=12, sides=6, matrix=tmat))
        parts.append(create_tapered_lock(
            f"_ht_tail_{s}", "Mat_Hair",
            [
                Vector((s * 0.202, 0.062, 0.348)),
                Vector((s * 0.305, 0.105, 0.315)),
                Vector((s * 0.335, 0.125, 0.145)),
                Vector((s * 0.300, 0.118, -0.045)),
                Vector((s * 0.342, 0.148, -0.185)),
            ],
            [(0.038, 0.038), (0.072, 0.060), (0.078, 0.060), (0.056, 0.042), (0.016, 0.012)],
            samples_per_seg=3, sides=8, ref_head=None,
        ))
        parts.append(create_tapered_lock(
            f"_ht_rib_{s}", "Mat_HairTie",
            [(s * 0.215, 0.088, 0.332), (s * 0.258, 0.125, 0.255), (s * 0.268, 0.140, 0.178)],
            [(0.014, 0.005), (0.018, 0.005), (0.008, 0.004)],
            samples_per_seg=2, sides=6,
        ))
    obj = join_objects("Part_Hair_Twintails", parts, Vector((0, 0, 0)))
    obj.location = PIVOT_HEAD
    hairs.append(obj)

    # 8. Wolf (微卷层次短发)
    parts = [create_hair_cap("_hw_cap", scale_xyz=(1.08, 1.09, 1.09), crown_lift=0.020, back_drop=0.06, front_cut_z=0.318, side_cut_x=0.186, bottom_z=0.042, subsurf=1)]
    parts += build_feathered_bangs("_hw", "swept")
    parts += build_side_wisps("_hw", ref_head, end_z=0.010, flare_x=0.026, width=0.044)
    add_ahoge(parts, "_hw")
    for idx, x_off in enumerate((-0.145, -0.050, 0.050, 0.145)):
        pts = [
            Vector((x_off, 0.175, 0.245)),
            Vector((x_off * 1.12, 0.228, 0.095)),
            Vector((x_off * 1.24, 0.265, -0.055)),
        ]
        parts.append(create_tapered_lock(
            f"_hw_nape_{idx}", "Mat_Hair", pts,
            [(0.052, 0.024), (0.056, 0.026), (0.022, 0.012)],
            samples_per_seg=3, sides=7, ref_head=None,
            flat_axis_hint=(x_off * 2.0, 1.0, 0.0),
        ))
    obj = join_objects("Part_Hair_Wolf", parts, Vector((0, 0, 0)))
    obj.location = PIVOT_HEAD
    hairs.append(obj)

    return hairs


# ─────────────────────────────────────────────────────────────────────────────
# 4. Graceful Tailored Outfits (~2.95-head Petit Planet proportions!)
# ─────────────────────────────────────────────────────────────────────────────

def build_leg_shoe(prefix, side, leg_mat="Mat_Skin", sock_mat="Mat_White", shoe_mat="Mat_Shoe", sole_mat="Mat_White", sock_top=0.160, pant_mat=None, pant_bottom=0.235, boot=False):
    px = side * PIVOT_LEG_L.x
    parts = []
    if pant_mat:
        parts.append(create_lathe_obj(
            f"{prefix}_pant", [(0.046, pant_bottom), (0.052, 0.285), (0.060, 0.365)],
            12, pant_mat, scale_xy=(1.0, 0.96), center=Vector((px, 0.0, 0.0)),
        ))
    top_z = 0.365 if not pant_mat else pant_bottom + 0.018
    if not pant_mat or pant_bottom > 0.145:
        parts.append(create_lathe_obj(
            f"{prefix}_skinleg", [(0.036, max(0.075, sock_top - 0.012)), (0.046, top_z)],
            10, leg_mat, center=Vector((px, 0.0, 0.0)),
        ))
    if sock_top > 0.090:
        parts.append(create_lathe_obj(
            f"{prefix}_sock", [(0.039, 0.068), (0.042, sock_top)],
            10, sock_mat, center=Vector((px, 0.0, 0.0)),
        ))

    shoe_h = 0.062 if boot else 0.044
    sbm = create_ellipsoid_bm(0.050, 0.078, shoe_h, segs=12, rings=8, center=Vector((px, -0.020, 0.042 if not boot else 0.054)))
    for v in sbm.verts:
        if v.co.z < 0.012:
            v.co.z = 0.012
    parts.append(make_obj(f"{prefix}_shoe", sbm, shoe_mat, smooth=True, subsurf=0))
    parts.append(create_lathe_obj(
        f"{prefix}_sole", [(0.049, 0.0), (0.051, 0.010), (0.049, 0.019)],
        12, sole_mat, scale_xy=(1.0, 1.48), center=Vector((px, -0.020, 0.0)),
    ))
    pivot = PIVOT_LEG_L if side > 0 else PIVOT_LEG_R
    return join_objects(prefix, parts, pivot)


def build_natural_arm(prefix, side, sleeve_mat="Mat_Top", cuff_mat=None, short_sleeve=False):
    pivot = PIVOT_ARM_L if side > 0 else PIVOT_ARM_R
    angle = side * math.radians(18.0)
    rot_m = Euler((0.0, -angle, 0.0)).to_matrix().to_4x4()
    parts = []

    sh = create_ellipsoid_bm(0.044, 0.043, 0.045, segs=10, rings=7, center=Vector((0.0, 0.0, -0.004)))
    parts.append(make_obj(f"{prefix}_sh", sh, sleeve_mat, smooth=True, subsurf=0))

    if short_sleeve:
        parts.append(create_lathe_obj(f"{prefix}_sl", [(0.040, -0.095), (0.045, -0.032), (0.042, 0.004)], 11, sleeve_mat))
        if cuff_mat:
            parts.append(create_lathe_obj(f"{prefix}_cf", [(0.041, -0.102), (0.043, -0.084)], 11, cuff_mat))
        parts.append(create_lathe_obj(f"{prefix}_fa", [(0.029, -0.212), (0.035, -0.088)], 10, "Mat_Skin"))
    else:
        parts.append(create_lathe_obj(f"{prefix}_sl", [(0.038, -0.204), (0.044, -0.095), (0.043, 0.004)], 11, sleeve_mat))
        if cuff_mat:
            parts.append(create_lathe_obj(f"{prefix}_cf", [(0.040, -0.212), (0.041, -0.184)], 11, cuff_mat))

    hbm = create_ellipsoid_bm(0.036, 0.033, 0.040, segs=10, rings=7, center=Vector((0.0, -0.003, -0.238)))
    parts.append(make_obj(f"{prefix}_hand", hbm, "Mat_Skin", smooth=True, subsurf=0))
    tbm = create_ellipsoid_bm(0.014, 0.014, 0.019, segs=8, rings=5, center=Vector((-side * 0.027, -0.016, -0.228)))
    parts.append(make_obj(f"{prefix}_thumb", tbm, "Mat_Skin", smooth=True, subsurf=0))

    xform = Matrix.Translation(pivot) @ rot_m
    for o in parts:
        o.data.transform(xform)
        o.location = Vector((0, 0, 0))
    return join_objects(prefix, parts, pivot)


def build_base_neck(prefix):
    return create_lathe_obj(
        f"{prefix}_neck", [(0.052, 0.615), (0.048, 0.655), (0.052, 0.695)],
        12, "Mat_Skin", center=Vector((0, 0, 0)),
    )


def build_outfits():
    outfits = []

    # 1. Cardigan (温柔针织开衫 — CLEAN flat V-neck inner shirt, zero bulging egg!)
    t_parts = [build_base_neck("_oc")]
    t_parts.append(create_lathe_obj(
        "_oc_body",
        [(0.132, 0.335), (0.148, 0.388), (0.136, 0.505), (0.128, 0.612), (0.088, 0.648)],
        16, "Mat_Top", scale_xy=(1.04, 0.78), subsurf=1,
    ))
    # Clean crisp flat collared V-neck placket inset flush with chest
    vbm = bmesh.new()
    bmesh.ops.create_cube(vbm, size=1.0)
    bmesh.ops.bevel(vbm, geom=vbm.edges, offset=0.14, segments=2, affect="EDGES")
    for v in vbm.verts:
        t = (v.co.z + 0.5)
        w = 0.026 + t * 0.052
        v.co = Vector((v.co.x * w, v.co.y * 0.012 - 0.104 + t * 0.012, v.co.z * 0.118 + 0.578))
    t_parts.append(make_obj("_oc_inner", vbm, "Mat_White", smooth=True, subsurf=0))
    # Slim center cardigan placket rib
    pbm = bmesh.new()
    bmesh.ops.create_cube(pbm, size=1.0)
    for v in pbm.verts:
        v.co = Vector((v.co.x * 0.018, v.co.y * 0.010 - 0.114, v.co.z * 0.195 + 0.435))
    t_parts.append(make_obj("_oc_placket", pbm, "Mat_Top", smooth=True, subsurf=0))
    # Bottom shorts hem
    t_parts.append(create_lathe_obj(
        "_oc_hem", [(0.134, 0.320), (0.148, 0.348), (0.142, 0.376)],
        16, "Mat_Bottom", scale_xy=(1.04, 0.79),
    ))
    for i, bz in enumerate((0.495, 0.440, 0.388)):
        t_parts.append(make_obj(
            f"_oc_btn_{i}",
            create_ellipsoid_bm(0.011, 0.007, 0.011, segs=8, rings=5, center=Vector((0.0, -0.120, bz))),
            "Mat_Brass",
        ))
    cmat = Matrix.Translation(Vector((0.0, 0.0, 0.642))) @ Euler((0.12, 0.0, 0.0)).to_matrix().to_4x4()
    t_parts.append(create_torus_obj("_oc_collar", "Mat_White", 0.064, 0.013, segs=14, sides=7, matrix=cmat))
    outfits.append((
        "Cardigan",
        join_objects("Outfit_Cardigan_Torso", t_parts, PIVOT_TORSO),
        build_natural_arm("Outfit_Cardigan_ArmL", 1.0, "Mat_Top", "Mat_White", short_sleeve=False),
        build_natural_arm("Outfit_Cardigan_ArmR", -1.0, "Mat_Top", "Mat_White", short_sleeve=False),
        build_leg_shoe("Outfit_Cardigan_LegL", 1.0, shoe_mat="Mat_Shoe", sock_top=0.165, pant_mat="Mat_Bottom", pant_bottom=0.285),
        build_leg_shoe("Outfit_Cardigan_LegR", -1.0, shoe_mat="Mat_Shoe", sock_top=0.165, pant_mat="Mat_Bottom", pant_bottom=0.285),
    ))

    # 2. Hoodie (元气叠穿连帽卫衣 + 白T下摆)
    t_parts = [build_base_neck("_oh")]
    t_parts.append(create_lathe_obj(
        "_oh_body",
        [(0.146, 0.340), (0.164, 0.398), (0.152, 0.515), (0.138, 0.612), (0.094, 0.648)],
        16, "Mat_Top", scale_xy=(1.04, 0.82), subsurf=1,
    ))
    # Crisp layered white shirt hem peeking below hoodie
    t_parts.append(create_lathe_obj(
        "_oh_teehem", [(0.142, 0.312), (0.150, 0.332), (0.146, 0.352)],
        16, "Mat_White", scale_xy=(1.04, 0.80),
    ))
    hood = make_obj("_oh_hood", create_ellipsoid_bm(0.128, 0.088, 0.064, segs=12, rings=8, center=Vector((0.0, 0.060, 0.630))), "Mat_Top")
    hood.rotation_euler = Euler((0.24, 0.0, 0.0))
    t_parts.append(hood)
    hmat = Matrix.Translation(Vector((0.0, -0.008, 0.642))) @ Euler((0.18, 0.0, 0.0)).to_matrix().to_4x4()
    t_parts.append(create_torus_obj("_oh_neckrim", "Mat_Accent", 0.078, 0.017, segs=14, sides=7, matrix=hmat))
    # Flat clean kangaroo pocket
    pbm = bmesh.new()
    bmesh.ops.create_cube(pbm, size=1.0)
    bmesh.ops.bevel(pbm, geom=pbm.edges, offset=0.16, segments=2, affect="EDGES")
    for v in pbm.verts:
        v.co = Vector((v.co.x * 0.165, v.co.y * 0.020 - 0.126, v.co.z * 0.072 + 0.425))
    t_parts.append(make_obj("_oh_pocket", pbm, "Mat_Top", smooth=True, subsurf=0))
    for s in (1.0, -1.0):
        t_parts.append(create_tapered_lock(
            f"_oh_str_{s}", "Mat_Accent",
            [(s * 0.032, -0.088, 0.624), (s * 0.036, -0.118, 0.565), (s * 0.034, -0.122, 0.512)],
            [(0.0065, 0.0065), (0.006, 0.006), (0.0095, 0.0095)],
            samples_per_seg=2, sides=6,
        ))
    outfits.append((
        "Hoodie",
        join_objects("Outfit_Hoodie_Torso", t_parts, PIVOT_TORSO),
        build_natural_arm("Outfit_Hoodie_ArmL", 1.0, "Mat_Top", "Mat_Accent", short_sleeve=False),
        build_natural_arm("Outfit_Hoodie_ArmR", -1.0, "Mat_Top", "Mat_Accent", short_sleeve=False),
        build_leg_shoe("Outfit_Hoodie_LegL", 1.0, shoe_mat="Mat_Shoe", sock_top=0.120, pant_mat="Mat_Bottom", pant_bottom=0.110),
        build_leg_shoe("Outfit_Hoodie_LegR", -1.0, shoe_mat="Mat_Shoe", sock_top=0.120, pant_mat="Mat_Bottom", pant_bottom=0.110),
    ))

    # 3. Overalls (海岛背带裤 — slim tailored denim bib & slender straps)
    t_parts = [build_base_neck("_oo")]
    t_parts.append(create_lathe_obj(
        "_oo_tee",
        [(0.132, 0.340), (0.142, 0.455), (0.130, 0.585), (0.122, 0.625), (0.086, 0.648)],
        16, "Mat_Top", scale_xy=(1.02, 0.78), subsurf=1,
    ))
    t_parts.append(create_lathe_obj(
        "_oo_base", [(0.142, 0.320), (0.154, 0.390), (0.144, 0.445)],
        16, "Mat_Bottom", scale_xy=(1.05, 0.80),
    ))
    bbm = bmesh.new()
    bmesh.ops.create_cube(bbm, size=1.0)
    bmesh.ops.bevel(bbm, geom=bbm.edges, offset=0.18, segments=2, affect="EDGES")
    for v in bbm.verts:
        v.co = Vector((v.co.x * 0.154, v.co.y * 0.024 - 0.104, v.co.z * 0.128 + 0.498))
    t_parts.append(make_obj("_oo_bib", bbm, "Mat_Bottom", smooth=True, subsurf=0))
    for s in (1.0, -1.0):
        t_parts.append(create_tapered_lock(
            f"_oo_strap_{s}", "Mat_Bottom",
            [(s * 0.062, -0.100, 0.548), (s * 0.070, -0.048, 0.635), (s * 0.066, 0.042, 0.632), (s * 0.062, 0.106, 0.445)],
            [(0.018, 0.009), (0.018, 0.010), (0.018, 0.010), (0.018, 0.009)],
            samples_per_seg=3, sides=6,
        ))
        t_parts.append(make_obj(
            f"_oo_btn_{s}",
            create_ellipsoid_bm(0.013, 0.008, 0.013, segs=8, rings=5, center=Vector((s * 0.060, -0.118, 0.542))),
            "Mat_Brass",
        ))
    outfits.append((
        "Overalls",
        join_objects("Outfit_Overalls_Torso", t_parts, PIVOT_TORSO),
        build_natural_arm("Outfit_Overalls_ArmL", 1.0, "Mat_Top", None, short_sleeve=True),
        build_natural_arm("Outfit_Overalls_ArmR", -1.0, "Mat_Top", None, short_sleeve=True),
        build_leg_shoe("Outfit_Overalls_LegL", 1.0, shoe_mat="Mat_Shoe", sock_top=0.145, pant_mat="Mat_Bottom", pant_bottom=0.135, boot=True),
        build_leg_shoe("Outfit_Overalls_LegR", -1.0, shoe_mat="Mat_Shoe", sock_top=0.145, pant_mat="Mat_Bottom", pant_bottom=0.135, boot=True),
    ))

    # 4. Sailor (海风学院水手裙 — authentic square trim collar + flared pleated skirt)
    t_parts = [build_base_neck("_os")]
    t_parts.append(create_lathe_obj(
        "_os_top",
        [(0.128, 0.435), (0.136, 0.535), (0.124, 0.618), (0.088, 0.648)],
        16, "Mat_White", scale_xy=(1.02, 0.78), subsurf=1,
    ))
    t_parts.append(create_lathe_obj(
        "_os_skirt",
        [(0.194, 0.282), (0.172, 0.365), (0.134, 0.448)],
        18, "Mat_Bottom", scale_xy=(1.04, 0.88), subsurf=1,
    ))
    # Crisp sailor collar + white accent stripe
    cmat = Matrix.Translation(Vector((0.0, 0.012, 0.624))) @ Euler((0.16, 0.0, 0.0)).to_matrix().to_4x4()
    t_parts.append(create_torus_obj("_os_collar", "Mat_Top", 0.094, 0.019, segs=16, sides=7, matrix=cmat))
    t_parts.append(create_torus_obj("_os_stripe", "Mat_White", 0.104, 0.0055, segs=16, sides=6, matrix=cmat @ Matrix.Translation(Vector((0, 0, -0.004)))))
    fbm = bmesh.new()
    bmesh.ops.create_cube(fbm, size=1.0)
    bmesh.ops.bevel(fbm, geom=fbm.edges, offset=0.12, segments=2, affect="EDGES")
    for v in fbm.verts:
        v.co = Vector((v.co.x * 0.20, v.co.y * 0.022 + 0.102, v.co.z * 0.115 + 0.578))
    t_parts.append(make_obj("_os_flap", fbm, "Mat_Top", smooth=True, subsurf=0))
    # Crisp sailor ribbon bow seated cleanly flush on front of blouse
    t_parts.append(make_obj("_os_bowc", create_ellipsoid_bm(0.017, 0.016, 0.016, segs=8, rings=5, center=Vector((0.0, -0.130, 0.568))), "Mat_Accent"))
    for s in (1.0, -1.0):
        bl = make_obj(f"_os_bowl_{s}", create_ellipsoid_bm(0.028, 0.013, 0.019, segs=8, rings=5, center=Vector((s * 0.020, -0.126, 0.568))), "Mat_Accent")
        bl.rotation_euler = Euler((0.0, s * -0.22, 0.0))
        t_parts.append(bl)
        t_parts.append(create_tapered_lock(
            f"_os_bowt_{s}", "Mat_Accent",
            [(s * 0.008, -0.128, 0.558), (s * 0.022, -0.131, 0.498)],
            [(0.013, 0.006), (0.008, 0.004)], samples_per_seg=2, sides=6,
        ))
    outfits.append((
        "Sailor",
        join_objects("Outfit_Sailor_Torso", t_parts, PIVOT_TORSO),
        build_natural_arm("Outfit_Sailor_ArmL", 1.0, "Mat_White", "Mat_Top", short_sleeve=True),
        build_natural_arm("Outfit_Sailor_ArmR", -1.0, "Mat_White", "Mat_Top", short_sleeve=True),
        build_leg_shoe("Outfit_Sailor_LegL", 1.0, shoe_mat="Mat_Shoe", sock_top=0.205, pant_mat=None, pant_bottom=0.28),
        build_leg_shoe("Outfit_Sailor_LegR", -1.0, shoe_mat="Mat_Shoe", sock_top=0.205, pant_mat=None, pant_bottom=0.28),
    ))

    # 5. Vest (学院毛衣背心 — clean V-neck knit + crisp collared shirt)
    t_parts = [build_base_neck("_ov")]
    t_parts.append(create_lathe_obj(
        "_ov_body",
        [(0.132, 0.338), (0.146, 0.425), (0.136, 0.545), (0.124, 0.618), (0.088, 0.648)],
        16, "Mat_Top", scale_xy=(1.03, 0.78), subsurf=1,
    ))
    vbm = bmesh.new()
    bmesh.ops.create_cube(vbm, size=1.0)
    bmesh.ops.bevel(vbm, geom=vbm.edges, offset=0.14, segments=2, affect="EDGES")
    for v in vbm.verts:
        t = v.co.z + 0.5
        v.co = Vector((v.co.x * (0.028 + t * 0.050), v.co.y * 0.012 - 0.104 + t * 0.010, v.co.z * 0.095 + 0.592))
    t_parts.append(make_obj("_ov_v", vbm, "Mat_White", smooth=True, subsurf=0))
    cmat = Matrix.Translation(Vector((0.0, 0.0, 0.642))) @ Euler((0.12, 0.0, 0.0)).to_matrix().to_4x4()
    t_parts.append(create_torus_obj("_ov_collar", "Mat_White", 0.064, 0.015, segs=14, sides=7, matrix=cmat))
    t_parts.append(create_lathe_obj("_ov_rib", [(0.134, 0.332), (0.142, 0.365)], 16, "Mat_Accent", scale_xy=(1.03, 0.79)))
    t_parts.append(make_obj("_ov_tie", create_ellipsoid_bm(0.018, 0.010, 0.026, segs=8, rings=5, center=Vector((0.0, -0.114, 0.588))), "Mat_Accent"))
    outfits.append((
        "Vest",
        join_objects("Outfit_Vest_Torso", t_parts, PIVOT_TORSO),
        build_natural_arm("Outfit_Vest_ArmL", 1.0, "Mat_White", "Mat_Accent", short_sleeve=False),
        build_natural_arm("Outfit_Vest_ArmR", -1.0, "Mat_White", "Mat_Accent", short_sleeve=False),
        build_leg_shoe("Outfit_Vest_LegL", 1.0, shoe_mat="Mat_Shoe", sock_top=0.120, pant_mat="Mat_Bottom", pant_bottom=0.095),
        build_leg_shoe("Outfit_Vest_LegR", -1.0, shoe_mat="Mat_Shoe", sock_top=0.120, pant_mat="Mat_Bottom", pant_bottom=0.095),
    ))

    # 6. Dress (田园泡泡袖连衣裙)
    t_parts = [build_base_neck("_od")]
    t_parts.append(create_lathe_obj(
        "_od_bodice",
        [(0.122, 0.455), (0.132, 0.545), (0.122, 0.618), (0.088, 0.648)],
        16, "Mat_Top", scale_xy=(1.02, 0.78), subsurf=1,
    ))
    t_parts.append(create_lathe_obj(
        "_od_skirt",
        [(0.220, 0.238), (0.194, 0.340), (0.132, 0.462)],
        18, "Mat_Top", scale_xy=(1.04, 0.90), subsurf=1,
    ))
    # Crisp white hem lace + collar + waist sash bow
    t_parts.append(create_lathe_obj(
        "_od_lace", [(0.224, 0.224), (0.221, 0.246)],
        18, "Mat_White", scale_xy=(1.04, 0.90),
    ))
    cmat = Matrix.Translation(Vector((0.0, 0.0, 0.642))) @ Euler((0.12, 0.0, 0.0)).to_matrix().to_4x4()
    t_parts.append(create_torus_obj("_od_collar", "Mat_White", 0.068, 0.015, segs=14, sides=7, matrix=cmat))
    smat = Matrix.Translation(Vector((0.0, 0.0, 0.458))) @ Matrix.Diagonal((1.04, 0.80, 1.0, 1.0))
    t_parts.append(create_torus_obj("_od_sash", "Mat_Accent", 0.126, 0.014, segs=16, sides=6, matrix=smat))
    t_parts.append(make_obj("_od_bowc", create_ellipsoid_bm(0.016, 0.012, 0.014, segs=8, rings=5, center=Vector((0.0, -0.114, 0.458))), "Mat_Accent"))
    for s in (1.0, -1.0):
        bl = make_obj(f"_od_bowl_{s}", create_ellipsoid_bm(0.026, 0.011, 0.018, segs=8, rings=5, center=Vector((s * 0.021, -0.112, 0.458))), "Mat_Accent")
        bl.rotation_euler = Euler((0.0, s * -0.22, 0.0))
        t_parts.append(bl)
    # Puffed short sleeves built right around shoulder pivot
    def build_puff_arm(prefix, side):
        arm = build_natural_arm(prefix, side, "Mat_Top", "Mat_White", short_sleeve=True)
        puff = make_obj(f"{prefix}_puff", create_ellipsoid_bm(0.056, 0.052, 0.054, segs=10, rings=7, center=Vector((side * 0.014, 0.0, -0.024))), "Mat_Top")
        puff.location = PIVOT_ARM_L if side > 0 else PIVOT_ARM_R
        return join_objects(prefix, [arm, puff], PIVOT_ARM_L if side > 0 else PIVOT_ARM_R)
    outfits.append((
        "Dress",
        join_objects("Outfit_Dress_Torso", t_parts, PIVOT_TORSO),
        build_puff_arm("Outfit_Dress_ArmL", 1.0),
        build_puff_arm("Outfit_Dress_ArmR", -1.0),
        build_leg_shoe("Outfit_Dress_LegL", 1.0, shoe_mat="Mat_Shoe", sock_top=0.195, pant_mat=None, pant_bottom=0.28),
        build_leg_shoe("Outfit_Dress_LegR", -1.0, shoe_mat="Mat_Shoe", sock_top=0.195, pant_mat=None, pant_bottom=0.28),
    ))

    # 7. Jacket (海风棒球夹克)
    t_parts = [build_base_neck("_oj")]
    t_parts.append(create_lathe_obj(
        "_oj_body",
        [(0.144, 0.340), (0.160, 0.410), (0.150, 0.525), (0.136, 0.612), (0.092, 0.648)],
        16, "Mat_Top", scale_xy=(1.04, 0.80), subsurf=1,
    ))
    # Crisp open center white tee panel
    tbm = bmesh.new()
    bmesh.ops.create_cube(tbm, size=1.0)
    bmesh.ops.bevel(tbm, geom=tbm.edges, offset=0.14, segments=2, affect="EDGES")
    for v in tbm.verts:
        v.co = Vector((v.co.x * 0.068, v.co.y * 0.014 - 0.122, v.co.z * 0.250 + 0.492))
    t_parts.append(make_obj("_oj_tee", tbm, "Mat_White", smooth=True, subsurf=0))
    # Striped varsity collar & waist rib
    cmat = Matrix.Translation(Vector((0.0, 0.0, 0.640))) @ Euler((0.12, 0.0, 0.0)).to_matrix().to_4x4()
    t_parts.append(create_torus_obj("_oj_collar", "Mat_Accent", 0.072, 0.015, segs=14, sides=6, matrix=cmat))
    t_parts.append(create_lathe_obj("_oj_rib", [(0.142, 0.326), (0.150, 0.356)], 16, "Mat_Accent", scale_xy=(1.04, 0.80)))
    outfits.append((
        "Jacket",
        join_objects("Outfit_Jacket_Torso", t_parts, PIVOT_TORSO),
        build_natural_arm("Outfit_Jacket_ArmL", 1.0, "Mat_White", "Mat_Accent", short_sleeve=False),
        build_natural_arm("Outfit_Jacket_ArmR", -1.0, "Mat_White", "Mat_Accent", short_sleeve=False),
        build_leg_shoe("Outfit_Jacket_LegL", 1.0, shoe_mat="Mat_Shoe", sock_top=0.115, pant_mat="Mat_Bottom", pant_bottom=0.105),
        build_leg_shoe("Outfit_Jacket_LegR", -1.0, shoe_mat="Mat_Shoe", sock_top=0.115, pant_mat="Mat_Bottom", pant_bottom=0.105),
    ))

    return outfits


# ─────────────────────────────────────────────────────────────────────────────
# 5. Head Accessories (tuned to HEAD_CENTER_LOCAL z=0.222, eye_z=0.188)
# ─────────────────────────────────────────────────────────────────────────────

def build_accessories(ref_head):
    accs = []

    # 1. Glasses (delicate round brass rims)
    parts = []
    gy, gz = -0.222, 0.186
    for s in (1.0, -1.0):
        gmat = Matrix.Translation(Vector((s * 0.084, gy, gz))) @ Euler((math.pi * 0.5, 0.0, s * -0.22)).to_matrix().to_4x4()
        parts.append(create_torus_obj(f"_ag_rim_{s}", "Mat_Brass", 0.052, 0.0058, segs=18, sides=6, matrix=gmat))
        parts.append(create_tapered_lock(
            f"_ag_arm_{s}", "Mat_Brass",
            [(s * 0.136, gy + 0.012, gz), (s * 0.214, -0.085, gz + 0.005), (s * 0.226, 0.032, gz + 0.006)],
            [(0.0045, 0.0045)] * 3, samples_per_seg=2, sides=6,
        ))
    parts.append(create_tapered_lock(
        "_ag_bridge", "Mat_Brass",
        [(-0.032, gy - 0.006, gz + 0.004), (0.0, gy - 0.014, gz + 0.009), (0.032, gy - 0.006, gz + 0.004)],
        [(0.0045, 0.0045)] * 3, samples_per_seg=2, sides=6,
    ))
    obj = join_objects("Part_Acc_Glasses", parts, Vector((0, 0, 0)))
    obj.location = PIVOT_HEAD
    accs.append(obj)

    # 2. Beret
    parts = []
    b_xform = Matrix.Translation(Vector((0.032, 0.014, 0.422))) @ Euler((0.12, -0.24, 0.0)).to_matrix().to_4x4()
    bobj = make_obj("_ab_top", create_ellipsoid_bm(0.232, 0.220, 0.082, segs=18, rings=10), "Mat_AccPrimary")
    bobj.data.transform(b_xform)
    parts.append(bobj)
    parts.append(create_torus_obj("_ab_band", "Mat_AccTrim", 0.176, 0.020, segs=18, sides=7, matrix=b_xform @ Matrix.Translation(Vector((0, 0, -0.035)))))
    parts.append(create_tapered_lock("_ab_stem", "Mat_AccTrim", [(0.045, 0.020, 0.502), (0.058, 0.026, 0.538)], [(0.012, 0.012), (0.009, 0.009)], samples_per_seg=2, sides=6))
    obj = join_objects("Part_Acc_Beret", parts, Vector((0, 0, 0)))
    obj.location = PIVOT_HEAD
    accs.append(obj)

    # 3. Sunhat
    parts = []
    h_xform = Matrix.Translation(Vector((0.0, 0.014, 0.412))) @ Euler((0.08, 0.0, 0.0)).to_matrix().to_4x4()
    brim = create_lathe_obj(
        "_as_brim",
        [(0.188, 0.0), (0.295, -0.010), (0.378, -0.030), (0.396, -0.022), (0.302, 0.004), (0.188, 0.015)],
        24, "Mat_AccPrimary", scale_xy=(1.04, 1.0),
    )
    brim.data.transform(h_xform)
    parts.append(brim)
    crown = create_lathe_obj(
        "_as_crown",
        [(0.214, 0.0), (0.218, 0.060), (0.196, 0.126), (0.135, 0.156), (0.02, 0.162)],
        20, "Mat_AccPrimary", scale_xy=(1.02, 0.98),
    )
    crown.data.transform(h_xform)
    parts.append(crown)
    parts.append(create_torus_obj("_as_band", "Mat_AccTrim", 0.212, 0.018, segs=22, sides=7, matrix=h_xform @ Matrix.Translation(Vector((0, 0, 0.030)))))
    for s in (1.0, -1.0):
        bl = make_obj(f"_as_bow_{s}", create_ellipsoid_bm(0.020, 0.040, 0.025, segs=8, rings=6), "Mat_AccTrim")
        bl.data.transform(h_xform @ Matrix.Translation(Vector((0.222, s * 0.036, 0.034))))
        parts.append(bl)
    obj = join_objects("Part_Acc_Sunhat", parts, Vector((0, 0, 0)))
    obj.location = PIVOT_HEAD
    accs.append(obj)

    # 4. Hairpin
    parts = []
    for i, (cx, cz, scale) in enumerate(((-0.124, 0.285, 1.0), (-0.156, 0.254, 0.72))):
        p, _ = project_to_head(ref_head, Vector((cx, -0.25, cz)), offset=0.032)
        bm = bmesh.new()
        vf = bm.verts.new(Vector((0, -0.009, 0)))
        vb = bm.verts.new(Vector((0, 0.009, 0)))
        ring = [bm.verts.new(Vector((math.cos(2 * math.pi * k / 8 + 0.35) * ((0.026 if k % 2 == 0 else 0.011) * scale), 0.0, math.sin(2 * math.pi * k / 8 + 0.35) * ((0.026 if k % 2 == 0 else 0.011) * scale)))) for k in range(8)]
        for k in range(8):
            nk = (k + 1) % 8
            bm.faces.new((vf, ring[k], ring[nk]))
            bm.faces.new((vb, ring[nk], ring[k]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        star = make_obj(f"_ah_star_{i}", bm, "Mat_Brass", smooth=False, subsurf=0)
        star.location = p
        star.rotation_euler = Euler((0.22, -0.20, 0.42))
        parts.append(star)
    obj = join_objects("Part_Acc_Hairpin", parts, Vector((0, 0, 0)))
    obj.location = PIVOT_HEAD
    accs.append(obj)

    # 5. Catears (星绒猫耳发箍)
    parts = []
    # Slim curved headband over crown
    band_pts = [Vector((math.cos(a) * 0.242, 0.015, 0.215 + math.sin(a) * 0.248)) for a in [math.radians(d) for d in (12, 42, 72, 90, 108, 138, 168)]]
    parts.append(create_tapered_lock("_ac_band", "Mat_AccTrim", band_pts, [(0.012, 0.016)] * len(band_pts), samples_per_seg=2, sides=6))
    for s in (1.0, -1.0):
        # Cute sculpted rounded triangular cat ear
        ebm = bmesh.new()
        bmesh.ops.create_cone(ebm, cap_ends=True, cap_tris=False, segments=8, radius1=0.064, radius2=0.014, depth=0.115)
        for v in ebm.verts:
            v.co.y *= 0.45
        eobj = make_obj(f"_ac_ear_{s}", ebm, "Mat_Hair", smooth=True, subsurf=0)
        eobj.location = Vector((s * 0.148, 0.012, 0.470))
        eobj.rotation_euler = Euler((0.08, s * 0.36, 0.0))
        parts.append(eobj)
        ibm = bmesh.new()
        bmesh.ops.create_cone(ibm, cap_ends=True, cap_tris=False, segments=6, radius1=0.036, radius2=0.008, depth=0.070)
        for v in ibm.verts:
            v.co.y *= 0.30
        iobj = make_obj(f"_ac_in_{s}", ibm, "Mat_SkinWarm", smooth=True, subsurf=0)
        iobj.location = Vector((s * 0.148, -0.016, 0.464))
        iobj.rotation_euler = Euler((0.08, s * 0.36, 0.0))
        parts.append(iobj)
    obj = join_objects("Part_Acc_Catears", parts, Vector((0, 0, 0)))
    obj.location = PIVOT_HEAD
    accs.append(obj)

    # 6. Headphones (复古头戴耳机)
    parts = []
    band_pts = [Vector((math.cos(a) * 0.258, 0.015, 0.215 + math.sin(a) * 0.268)) for a in [math.radians(d) for d in (0, 30, 60, 90, 120, 150, 180)]]
    parts.append(create_tapered_lock("_ap_band", "Mat_AccTrim", band_pts, [(0.022, 0.014)] * len(band_pts), samples_per_seg=2, sides=6))
    for s in (1.0, -1.0):
        cup = make_obj(f"_ap_cup_{s}", create_ellipsoid_bm(0.038, 0.078, 0.078, segs=12, rings=8, center=Vector((s * 0.268, 0.015, 0.210))), "Mat_AccPrimary")
        parts.append(cup)
        pad = make_obj(f"_ap_pad_{s}", create_ellipsoid_bm(0.022, 0.070, 0.070, segs=10, rings=7, center=Vector((s * 0.244, 0.015, 0.210))), "Mat_White")
        parts.append(pad)
    obj = join_objects("Part_Acc_Headphones", parts, Vector((0, 0, 0)))
    obj.location = PIVOT_HEAD
    accs.append(obj)

    return accs


# ─────────────────────────────────────────────────────────────────────────────
# 6. Bright Porcelain AO Baking + Export + Verification + Preview Contact Sheet
# ─────────────────────────────────────────────────────────────────────────────

def bake_vertex_ao(obj):
    mesh = obj.data
    ca = mesh.color_attributes[0] if mesh.color_attributes else mesh.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")
    zs = [(obj.location.z + v.co.z) for v in mesh.vertices]
    z_min, z_max = (min(zs), max(zs)) if zs else (0.0, 1.0)
    span = max(0.05, z_max - z_min)
    is_head = obj.name.startswith("Part_Head") or obj.name.startswith("Part_Face")
    floor_ao = 0.90 if is_head else 0.86
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            v = mesh.vertices[mesh.loops[li].vertex_index]
            wz = obj.location.z + v.co.z
            h_t = max(0.0, min(1.0, (wz - z_min) / span * 1.15))
            ao = floor_ao + (1.0 - floor_ao) * h_t
            ao *= 0.94 + 0.06 * max(0.0, v.normal.z * 0.5 + 0.5)
            ao = max(floor_ao, min(1.0, ao))
            ca.data[li].color = (ao, ao, ao, 1.0)


def export_glb(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.hide_set(False)
        o.hide_render = False
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    rna_keys = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    kwargs = {
        "filepath": str(OUT_GLB),
        "use_selection": True,
        "export_format": "GLB",
        "export_yup": True,
        "export_texcoords": False,
        "export_normals": True,
        "export_materials": "EXPORT",
        "export_apply": True,
    }
    if "export_vertex_color" in rna_keys:
        kwargs["export_vertex_color"] = "ACTIVE"
    if "export_all_vertex_colors" in rna_keys:
        kwargs["export_all_vertex_colors"] = False
    if "export_attributes" in rna_keys:
        kwargs["export_attributes"] = True
    bpy.ops.export_scene.gltf(**kwargs)


def verify_glb():
    data = OUT_GLB.read_bytes()
    magic, version, _ = struct.unpack_from("<III", data, 0)
    assert magic == 0x46546C67 and version == 2
    jlen, _ = struct.unpack_from("<II", data, 12)
    gltf = json.loads(data[20:20 + jlen])
    bin_bytes = data[20 + jlen + 8:]
    nodes, meshes = gltf["nodes"], gltf["meshes"]
    names = {n.get("name") for n in nodes}
    for nm in ("Part_Head_Base", "Part_Face_Classic", "Part_Face_Sparkle", "Part_Face_Gentle",
               "Part_Face_Sleepy", "Part_Face_Button", "Part_Hair_Bob", "Part_Hair_Fluffy",
               "Part_Hair_Buns", "Part_Hair_Ponytail", "Part_Hair_Parted", "Part_Hair_Long",
               "Part_Hair_Twintails", "Part_Hair_Wolf",
               "Part_Acc_Glasses", "Part_Acc_Beret", "Part_Acc_Sunhat", "Part_Acc_Hairpin",
               "Part_Acc_Catears", "Part_Acc_Headphones"):
        assert nm in names, f"Missing {nm}"
    for o in ("Cardigan", "Hoodie", "Overalls", "Sailor", "Vest", "Dress", "Jacket"):
        for p in ("Torso", "ArmL", "ArmR", "LegL", "LegR"):
            assert f"Outfit_{o}_{p}" in names, f"Missing Outfit_{o}_{p}"
    fc_node = next(n for n in nodes if n.get("name") == "Part_Face_Classic")
    z_sum, cnt = 0.0, 0
    for prim in meshes[fc_node["mesh"]]["primitives"]:
        acc = gltf["accessors"][prim["attributes"]["POSITION"]]
        bv = gltf["bufferViews"][acc["bufferView"]]
        off = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
        for i in range(acc["count"]):
            z_sum += struct.unpack_from("<fff", bin_bytes, off + i * 12)[2]
            cnt += 1
    avg_z = z_sum / max(1, cnt)
    assert avg_z > 0.10, f"avg_face_z too low: {avg_z}"
    total_verts = sum(gltf["accessors"][p["attributes"]["POSITION"]]["count"] for m in meshes for p in m["primitives"])
    print(f"[build_chibi_avatar] OK: {len(nodes)} nodes, {total_verts} verts, avg_face_z={avg_z:.3f}, size={len(data)/1024:.1f} KB -> {OUT_GLB}")


def render_preview(preview_path, head_base, faces, hairs, outfits, accs):
    all_parts = [head_base] + faces + hairs + accs
    for _, t, al, ar, ll, lr in outfits:
        all_parts += [t, al, ar, ll, lr]
    for o in all_parts:
        o.hide_render = True
        o.hide_set(True)

    combos = [
        (-1.62, 16, 0, 1, 0, 3, {"Mat_Hair": (0.42, 0.25, 0.18), "Mat_Top": (0.26, 0.64, 0.60), "Mat_Bottom": (0.94, 0.89, 0.80), "Mat_EyeIris": (0.28, 0.56, 0.84), "Mat_IrisLight": (0.60, 0.84, 1.0), "Mat_Skin": (0.99, 0.88, 0.81)}),
        (-0.54, 14, 6, 0, 5, 4, {"Mat_Hair": (0.93, 0.62, 0.72), "Mat_HairTie": (0.98, 0.84, 0.48), "Mat_Top": (0.86, 0.58, 0.64), "Mat_Accent": (0.98, 0.88, 0.54), "Mat_AccTrim": (0.96, 0.72, 0.78), "Mat_EyeIris": (0.56, 0.42, 0.84), "Mat_IrisLight": (0.82, 0.72, 1.0), "Mat_Skin": (0.99, 0.90, 0.84)}),
        (0.54, -15, 7, 3, 6, 5, {"Mat_Hair": (0.22, 0.25, 0.34), "Mat_Top": (0.34, 0.50, 0.72), "Mat_Bottom": (0.28, 0.32, 0.40), "Mat_Accent": (0.94, 0.74, 0.36), "Mat_AccPrimary": (0.92, 0.78, 0.52), "Mat_AccTrim": (0.34, 0.50, 0.72), "Mat_EyeIris": (0.28, 0.62, 0.46), "Mat_IrisLight": (0.58, 0.88, 0.72), "Mat_Skin": (0.94, 0.76, 0.60)}),
        (1.62, -14, 2, 2, 3, 2, {"Mat_Hair": (0.66, 0.42, 0.24), "Mat_Top": (0.28, 0.46, 0.72), "Mat_Bottom": (0.22, 0.34, 0.52), "Mat_Accent": (0.90, 0.38, 0.42), "Mat_AccPrimary": (0.94, 0.83, 0.60), "Mat_AccTrim": (0.86, 0.40, 0.38), "Mat_Skin": (0.96, 0.80, 0.68)}),
    ]

    for idx, (xo, yaw_deg, hi, fi, oi, ai, colmap) in enumerate(combos):
        root = bpy.data.objects.new(f"_preview_{idx}", None)
        bpy.context.collection.objects.link(root)
        root.location = Vector((xo, 0.0, 0.0))
        root.rotation_euler = Euler((0.0, 0.0, math.radians(yaw_deg)))
        _, t, al, ar, ll, lr = outfits[oi]
        chosen = [head_base, faces[fi], hairs[hi], t, al, ar, ll, lr] + ([accs[ai]] if ai >= 0 else [])
        for src in chosen:
            dup = src.copy()
            dup.data = src.data.copy()
            dup.hide_render = False
            dup.hide_set(False)
            bpy.context.collection.objects.link(dup)
            for i, m in enumerate(dup.data.materials):
                if m and m.name in colmap:
                    r, g, b = colmap[m.name]
                    new_m = m.copy()
                    new_m.diffuse_color = (srgb_to_lin(r), srgb_to_lin(g), srgb_to_lin(b), 1.0)
                    dup.data.materials[i] = new_m
            dup.parent = root

    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=10.0)
    floor = make_obj("_preview_floor", bm, "Mat_White")
    fmat = bpy.data.materials.new("_preview_floor_mat")
    fmat.diffuse_color = (0.78, 0.87, 0.90, 1.0)
    floor.data.materials.clear()
    floor.data.materials.append(fmat)

    scene = bpy.context.scene
    world = bpy.data.worlds.new("_pw")
    scene.world = world
    world.color = (0.80, 0.90, 0.95)
    cam_d = bpy.data.cameras.new("_cam")
    cam_d.lens = 38.0
    cam_o = bpy.data.objects.new("_cam", cam_d)
    bpy.context.collection.objects.link(cam_o)
    cam_o.location = Vector((0.0, -5.05, 0.94))
    cam_o.rotation_euler = (Vector((0.0, 0.0, 0.62)) - cam_o.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_o

    scene.render.resolution_x = 1280
    scene.render.resolution_y = 600
    scene.render.filepath = preview_path
    scene.render.image_settings.file_format = "PNG"
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "MATERIAL"
    scene.display.shading.show_shadows = True
    scene.display.shading.show_cavity = True
    scene.display.shading.cavity_type = "WORLD"
    bpy.ops.render.render(write_still=True)
    print(f"[build_chibi_avatar] Preview rendered -> {preview_path}")


def main():
    preview_path = None
    if "--" in sys.argv:
        extra = sys.argv[sys.argv.index("--") + 1:]
        if "--preview" in extra and extra.index("--preview") + 1 < len(extra):
            preview_path = extra[extra.index("--preview") + 1]
    clear_scene()
    head_base, ref_head = build_head_and_ref()
    faces = build_faces(ref_head)
    hairs = build_hairs(ref_head)
    outfits = build_outfits()
    accs = build_accessories(ref_head)
    bpy.data.objects.remove(ref_head, do_unlink=True)
    export_objs = [head_base] + faces + hairs + accs
    for _, t, al, ar, ll, lr in outfits:
        export_objs += [t, al, ar, ll, lr]
    for obj in export_objs:
        bake_vertex_ao(obj)
    export_glb(export_objs)
    verify_glb()
    if preview_path:
        render_preview(preview_path, head_base, faces, hairs, outfits, accs)


if __name__ == "__main__":
    main()
