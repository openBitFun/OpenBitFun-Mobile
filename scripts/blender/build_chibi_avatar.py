#!/usr/bin/env python3
"""
Build the modular Bifang island residents and export world_player_avatars.glb.

The head, faces, hair and accessories share one frame. Keep their coordinates
in sync with the facial poses in world_gpu/glb.rs and material gradients in
world_gpu/shader.wgsl. Runtime rig scaling is shared by players and residents.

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
from mathutils.bvhtree import BVHTree

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent
OUT_GLB = REPO_ROOT / "src/apps/mobile/ai-messenger/world-scene/assets/world_player_avatars.glb"
OUT_GLB.parent.mkdir(parents=True, exist_ok=True)

# Bind pose in metres before the runtime head and body transforms.
PIVOT_TORSO = Vector((0.0, 0.0, 0.34))
PIVOT_HEAD = Vector((0.0, 0.0, 0.655))
PIVOT_ARM_L = Vector((0.124, 0.0, 0.592))
PIVOT_ARM_R = Vector((-0.124, 0.0, 0.592))
PIVOT_LEG_L = Vector((0.062, 0.0, 0.35))
PIVOT_LEG_R = Vector((-0.062, 0.0, 0.35))

HEAD_CENTER_LOCAL = Vector((0.0, 0.0, 0.222))
HEAD_RX = 0.211
HEAD_RY = 0.210
HEAD_RZ = 0.214
# Local eye line shared by the six expressions, glasses and profile checks.
EYE_X = 0.084
EYE_Z = 0.159

# Preview palette colors (sRGB) for Blender Workbench contact sheet
PREVIEW_COLORS = {
    "Mat_Skin": (0.99, 0.87, 0.80),
    "Mat_SkinWarm": (0.96, 0.74, 0.68),
    "Mat_Hair": (0.44, 0.28, 0.20),
    "Mat_HairTie": (0.95, 0.60, 0.68),
    "Mat_Top": (0.26, 0.64, 0.60),
    "Mat_Linen": (0.26, 0.64, 0.60),
    "Mat_Bottom": (0.26, 0.36, 0.50),
    "Mat_Accent": (0.96, 0.78, 0.38),
    "Mat_White": (0.98, 0.97, 0.96),
    "Mat_Shoe": (0.38, 0.24, 0.17),
    "Mat_Boot": (0.26, 0.64, 0.60),
    "Mat_Leather": (0.67, 0.36, 0.17),
    "Mat_Brass": (0.94, 0.78, 0.34),
    "Mat_EyeOpen": (0.20, 0.34, 0.52),
    "Mat_EyeStar": (0.22, 0.40, 0.60),
    "Mat_EyeSclera": (0.98, 0.98, 1.00),
    "Mat_EyeDark": (0.10, 0.09, 0.14),
    "Mat_EyeIris": (0.28, 0.52, 0.80),
    "Mat_IrisLight": (0.58, 0.82, 0.99),
    "Mat_EyeWhite": (1.00, 1.00, 1.00),
    "Mat_Mouth": (0.54, 0.23, 0.22),
    "Mat_Freckle": (0.73, 0.42, 0.31),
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
    if isinstance(mat_name, tuple):
        for slot in mat_name:
            mesh.materials.append(MATS[slot])
    elif mat_name:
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
    active = objs[0]
    bpy.context.view_layer.objects.active = active
    for o in objs:
        o.select_set(True)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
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
    """A round cranium with a shallow, forward-set lower face."""
    down = max(0.0, -nz)
    cheek = math.exp(-((nz + 0.57) / 0.28) ** 2)
    jaw = max(0.0, (down - 0.53) / 0.47)
    x = nx * HEAD_RX * (1.0 + 0.083 * cheek - 0.029 * down - 0.13 * jaw ** 2)
    y = ny * HEAD_RY * (1.0 + 0.044 * cheek - 0.032 * min(ny, 0.0) ** 2)
    z = nz * HEAD_RZ + 0.027 * down ** 4
    # Move the lower rings towards the mouth as they narrow. This leaves
    # the chin in front of the neck, including in a true side view.
    y -= 0.069 * down ** 2 + 0.047 * down ** 5
    if ny < 0:
        h = z + HEAD_CENTER_LOCAL.z
        def mound(cx, cz, rx, rz):
            return math.exp(-((abs(x) - cx) / rx) ** 2 - ((h - cz) / rz) ** 2)
        y -= ny * ny * (0.012 * mound(0.099, 0.104, 0.065, 0.045)
                        + 0.008 * mound(0.0, 0.125, 0.031, 0.026)
                        - 0.009 * mound(0.051, 0.167, 0.057, 0.033)
                        + 0.018 * mound(0.0, 0.083, 0.073, 0.037))
    return HEAD_CENTER_LOCAL + Vector((x, y, z)) * scale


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
    # A scalar running across, rather than along, each lock. The shader
    # interpolates it through bends and follows the hair when it swings.
    flow = bm.verts.layers.float.new("_COMB") if mat_name == "Mat_Hair" else None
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
            point = bm.verts.new(vpos)
            if flow is not None:
                point[flow] = 2.0 + math.cos(a)
            ring.append(point)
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
        if flow is not None:
            c0[flow] = ct[flow] = 2.0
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
    bmesh.ops.create_uvsphere(bm, u_segments=72, v_segments=48, radius=1.0)
    for v in bm.verts:
        d = v.co.normalized()
        v.co = head_surface_point(d.x, d.y, d.z)
    # Project onto precisely the same surface that is exported.
    ref_head = make_obj("_ref_head", bm.copy(), "Mat_Skin")
    head = make_obj("Part_Head_Main", bm, "Mat_Skin")

    ears = []
    for side in (1.0, -1.0):
        ebm = create_ellipsoid_bm(0.036, 0.027, 0.042, segs=16, rings=10)
        eobj = make_obj(f"_ear_{side}", ebm, "Mat_Skin", smooth=True, subsurf=0)
        eobj.rotation_euler = Euler((0.0, side * -0.14, side * 0.28))
        eobj.location = Vector((side * 0.203, -0.029, 0.145))
        ears.append(eobj)
        ibm = create_ellipsoid_bm(0.022, 0.011, 0.025, segs=12, rings=8)
        iobj = make_obj(f"_ear_in_{side}", ibm, "Mat_SkinWarm", smooth=True, subsurf=0)
        iobj.rotation_euler = Euler((0.0, side * -0.14, side * 0.28))
        iobj.location = Vector((side * 0.211, -0.047, 0.147))
        ears.append(iobj)

    n_pos, _ = project_to_head(ref_head, Vector((0.0, -0.24, 0.122)), offset=0.0012)
    nose = make_obj("_nose", create_ellipsoid_bm(0.0054, 0.0031, 0.0045, segs=16, rings=10), "Mat_SkinWarm")
    for v in nose.data.vertices:
        v.co.x *= 1.0 + 0.22 * v.co.z / 0.0045
    nose.location = n_pos

    head_joined = join_objects("Part_Head_Base", [head, nose] + ears, pivot=Vector((0, 0, 0)))
    head_joined.location = PIVOT_HEAD
    return head_joined, ref_head


# ─────────────────────────────────────────────────────────────────────────────
# 2. Projected face parts, with a common eye line for animation and glasses
# ─────────────────────────────────────────────────────────────────────────────

def create_projected_oval(name, ref_head, mat_name, cx, cz, rx, rz, offset=0.005, segs=24, depth=0.0035, y_bot_clip=None, y_top_clip=None):
    bm = bmesh.new()
    inner_ring = []
    front_ring = []
    back_ring = []
    segs = max(16, segs * 2)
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
        # A second contour tracks the cheek curvature. A single triangle fan
        # cuts through the next iris layer near the edge of a large eye.
        mid, _ = project_to_head(ref_head, Vector((cx + dx * 0.56, -0.25, cz + dz * 0.56)), offset=offset)
        inner_ring.append(bm.verts.new(mid))
        front_ring.append(bm.verts.new(p))
        back_ring.append(bm.verts.new(p - n * depth))
    for i in range(segs):
        ni = (i + 1) % segs
        bm.faces.new((vf_c, inner_ring[i], inner_ring[ni]))
        bm.faces.new((inner_ring[i], front_ring[i], front_ring[ni], inner_ring[ni]))
        bm.faces.new((vb_c, back_ring[ni], back_ring[i]))
        bm.faces.new((front_ring[i], back_ring[i], back_ring[ni], front_ring[ni]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return make_obj(name, bm, mat_name, smooth=True, subsurf=0)


def create_projected_arc(name, ref_head, mat_name, pts_xz, radii, offset=0.007, sides=6):
    ctrl = [project_to_head(ref_head, Vector((x, -0.25, z)), offset=offset)[0] for x, z in pts_xz]
    return create_tapered_lock(
        name, mat_name, ctrl, [(r, r * 0.66) for r in radii],
        samples_per_seg=5, sides=sides, ref_head=None, close_tips=True,
        flat_axis_hint=(0.0, -1.0, 0.0),
    )


def build_open_eye(parts, prefix, head, side, eye_x, eye_z, sparkle):
    """Fit one continuous corneal patch to the face. The shader draws the
    moving iris inside this boundary, so it never slides over a lid."""
    ex = side * eye_x
    rx, rz = (0.049, 0.043) if sparkle else (0.046, 0.038)

    def edge(t, upper):
        # Round at the outer canthus, tapered towards the bridge of the nose.
        height = math.sqrt(max(0, 1.0 - t * t)) * (1.0 + 0.066 * t)
        h = (0.96 if upper else -0.96) * height + 0.046 * t
        return ex + side * rx * t, eye_z + rz * h

    bm = bmesh.new()
    columns = []
    steps = 24
    for i in range(steps + 1):
        t = -math.cos(math.pi * i / steps)
        x, lo = edge(t, False)
        _, hi = edge(t, True)
        column = []
        for j in range(7 if i not in (0, steps) else 1):
            z = lo + (hi - lo) * j / 6
            p, _ = project_to_head(head, Vector((x, -0.25, z)), offset=0.0)
            bulge = (1 - t * t) * (1 - (j / 3 - 1) ** 2)
            p.y -= 0.0018 + 0.0028 * bulge
            column.append(bm.verts.new(p))
        columns.append(column if len(column) > 1 else column * 7)
    for left, right in zip(columns, columns[1:]):
        for j in range(6):
            corners = (left[j], right[j], right[j+1], left[j+1])
            bm.faces.new(list(dict.fromkeys(corners[::side])))
    mat = "Mat_EyeStar" if sparkle else "Mat_EyeOpen"
    parts.append(make_obj(f"{prefix}_eye_{side}", bm, mat))

    def line(tag, points, sizes):
        parts.append(create_projected_arc(
            f"{prefix}_{tag}_{side}", head, "Mat_EyeDark", points, sizes, offset=0.006,
        ))

    line("lid", [edge(t, True) for t in (-1, -0.89, -0.60, -0.10, 0.44, 0.81, 0.966, 1)],
         [0.0006, 0.0018, 0.0033, 0.0042, 0.0054, 0.0056, 0.0035, 0.001])
    line("wing", [edge(0.51, True), edge(0.79, True),
                  (ex + side * rx * 1.07, eye_z + rz * 0.82)],
         [0.0017, 0.0044, 0.0004])
    if sparkle:
        line("lash", [edge(0.86, True), edge(0.945, True),
                      (ex + side * rx * 1.10, eye_z + rz * 0.39)],
             [0.0013, 0.0025, 0.0004])
        # Offset the lower lash inward to compensate for its projection
        # along the cheek normal at the outside of the eye.
        corner = [edge(t, False) for t in (0.68, 0.81, 0.93)]
        line("corner", [(x - side * 0.0027, z + 0.0013) for x, z in corner],
             [0.0003, 0.0009, 0.00035])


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
            [0.0014, 0.0038, 0.0015], offset=0.0072,
        ))


def bake_lid_depths(face, ref_head):
    """Follow the actual cheek and eye socket during blinks and smiles.

    Project the original and closed positions on the same head. Moving by
    their difference preserves the small spacing between the eye layers.
    """
    mesh = face.data
    for name, smile in (("_BLINK", False), ("_SQUINT", True)):
        attr = mesh.attributes.new(name, "FLOAT", "POINT")
        depths = []
        for v in mesh.vertices:
            x, _, z = v.co
            dx = (abs(x) - EYE_X) / 0.044
            # Match the lid curve in ModularPart::append_posed.
            lid = EYE_Z - 0.012 + 0.012 * dx ** 2
            if smile:
                lid += 0.030 - 0.034 * dx ** 2
            start, _ = project_to_head(ref_head, v.co, offset=0)
            end, _ = project_to_head(ref_head, Vector((x, 0, lid)), offset=0)
            depths.append(start.y - end.y)  # Blender -Y is glTF +Z.
        attr.data.foreach_set("value", depths)


def build_faces(ref_head):
    faces = []
    eye_x, eye_z = EYE_X, EYE_Z
    mouth_z = 0.093

    for style in ("Classic", "Sparkle"):
        prefix = f"_{style}"
        parts = []
        add_eyebrows(parts, prefix, ref_head, eye_x, eye_z, lift=0.070, tilt=-0.003)
        for side in (1, -1):
            build_open_eye(parts, prefix, ref_head, side, eye_x, eye_z, style == "Sparkle")
        parts.append(create_projected_arc(
            f"{prefix}_mouth", ref_head, "Mat_Mouth",
            [(-0.020, mouth_z + 0.002), (-0.012, mouth_z), (0, mouth_z - 0.0015),
             (0.013, mouth_z + 0.0005), (0.0205, mouth_z + 0.0045)],
            [0.0008, 0.0021, 0.0023, 0.0020, 0.0007], offset=0.0035,
        ))
        obj = join_objects(f"Part_Face_{style}", parts)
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

    # 6. Freckles — upright oval eyes, scattered freckles and an open grin.
    parts = []
    add_eyebrows(parts, "_ff", ref_head, eye_x, eye_z, lift=0.060, tilt=-0.006)
    for side in (-1, 1):
        ex = side * eye_x
        for mat, dx, dz, rx, rz, offset in [
            ("Mat_EyeDark", 0, 0, 0.026, 0.041, 0.0035),
            ("Mat_EyeIris", 0, -0.005, 0.021, 0.032, 0.0050),
            ("Mat_EyeDark", 0, 0.009, 0.017, 0.025, 0.0065),
            ("Mat_EyeWhite", -0.007, 0.018, 0.009, 0.010, 0.0085),
        ]:
            parts.append(create_projected_oval(
                f"_ff_eye_{side}", ref_head, mat, ex + dx, eye_z + dz, rx, rz,
                offset=offset, depth=0.0015, segs=13,
            ))
        for dx, dz, r in [(0.101, 0.124, 0.0037), (0.122, 0.114, 0.0035), (0.136, 0.132, 0.0043)]:
            parts.append(create_projected_oval(
                f"_ff_spot_{side}", ref_head, "Mat_Freckle", side * dx, dz, r, r,
                offset=0.0015, depth=0.001, segs=8,
            ))
    parts.append(create_projected_oval(
        "_ff_grin", ref_head, "Mat_Mouth", 0, mouth_z + 0.004, 0.028, 0.022,
        offset=0.004, depth=0.002, y_top_clip=0.004, segs=16,
    ))
    obj = join_objects("Part_Face_Freckles", parts)
    obj.location = PIVOT_HEAD
    faces.append(obj)

    return faces


# ─────────────────────────────────────────────────────────────────────────────
# 3. Silky Feathered Anime Hairstyles (swept fringe, wisps and ribbons)
# ─────────────────────────────────────────────────────────────────────────────

def create_hair_cap(name, scale_xyz=(1.06, 1.07, 1.08), crown_lift=0.014, back_drop=0.04, front_cut_z=0.315, side_cut_x=0.185, bottom_z=0.02, subsurf=1):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=28, v_segments=18, radius=1.0)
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
        # Tuck the cap under the temple locks even above the widest head ring.
        cut = side_cut_x - 0.040 * max(0.0, (p.z - 0.18) / 0.14)
        if p.y < -0.02 and p.z < front_cut_z and abs(p.x) < cut:
            to_del.append(v)
        elif p.z < bottom_z:
            to_del.append(v)
    if to_del:
        bmesh.ops.delete(bm, geom=to_del, context="VERTS")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = make_obj(name, bm, "Mat_Hair", smooth=True, subsurf=0)
    sol = obj.modifiers.new("Solidify", "SOLIDIFY")
    sol.use_rim_only = True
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
    """Fan overlapping, rounded locks from a parting on the crown.

    Edges are angles around the face. Each lock has its own landing height,
    so the brow line and the negative space between tips survive in profile.
    """
    part, edges, tips = {
        "bob": (-0.28, (-1.10, -0.728, -0.466, -0.245, 0.110, 0.57, 1.11),
                (0.209, 0.214, 0.213, 0.195, 0.219, 0.220)),
        "full": (-0.14, (-1.13, -0.76, -0.50, -0.241, 0.196, 0.61, 1.10),
                 (0.190, 0.229, 0.267, 0.212, 0.251, 0.202)),
        "swept": (-0.62, (-1.14, -0.78, -0.48, -0.10, 0.34, 0.61, 1.10),
                  (0.220, 0.287, 0.264, 0.233, 0.286, 0.217)),
        "curtain": (0.0, (-1.12, -0.71, -0.40, -0.04, 0.44, 0.74, 1.12),
                    (0.191, 0.251, 0.318, 0.304, 0.244, 0.195)),
        "parted": (0.12, (-1.12, -0.65, -0.29, 0.08, 0.36, 0.73, 1.12),
                   (0.210, 0.263, 0.283, 0.301, 0.245, 0.208)),
    }[style]
    bm = bmesh.new()
    flow = bm.verts.layers.float.new("_COMB")
    # The last rings roll under the fringe, back toward the forehead.
    profile = [
        # travel, radius, half-width multiplier, depth
        (0.00, 0.204, 0.48, 0.011), (0.12, 0.222, 0.88, 0.019),
        (0.26, 0.232, 1.02, 0.025), (0.40, 0.237, 1.12, 0.028),
        (0.54, 0.240, 1.15, 0.032), (0.68, 0.241, 1.17, 0.034),
        (0.80, 0.242, 1.15, 0.032), (0.88, 0.242, 1.08, 0.028),
        (0.94, 0.241, 0.93, 0.022), (0.98, 0.237, 0.67, 0.015),
        (1.00, 0.232, 0.32, 0.008), (1.00, 0.224, 0.08, 0.003),
    ]
    sides = 14
    for i, (lo, hi, tip) in enumerate(zip(edges, edges[1:], tips)):
        center = (lo + hi) * 0.5
        spread = (hi - lo) * 0.5
        sweep = center - part
        if style == "bob":
            sweep_tip = (-0.055, -0.041, -0.011, 0.051, 0.087, 0.086)[i]
            slant = (0.060, 0.045, -0.036, -0.010, -0.052, -0.030)[i]
        end = math.acos((tip - HEAD_CENTER_LOCAL.z) / 0.24)
        rings = []
        for t, radius, width, depth in profile:
            theta = 0.12 + (end - 0.12) * t
            az = part + sweep * (0.48 + 0.52 * t) + 0.039 * math.sin(4 * t + i)
            if style == "bob":
                # Leave the part together, then fall past the brow with
                # slightly different sweeps and a thinner edge on each lock.
                az += sweep_tip * t ** 3 - 0.057 * math.sin(math.pi * t)
                # Keep the fringe full through the brow, but fan the last
                # few rings apart so light can slip between adjacent tips.
                az += sweep_tip * 0.42 * t ** 13
                width += 0.22 * t ** 8 - 0.15 * t ** 18
                depth *= 0.86 - 0.54 * t ** 4
                radius += 0.012 * t ** 4
            elif style == "full" and i == 3:
                az += 0.06 * t ** 6
            else:
                az += math.copysign(0.088, sweep) * t ** 6
            # Lift each fringe off the forehead through the middle of
            # its arc. Keep the parting and rolled ends where they were.
            loft = math.sin(t * math.pi) ** 2
            radius += (0.008 + 0.003 * math.cos(2.2 * i)) * loft
            depth *= 1.0 + 0.19 * loft
            width *= 1.0 + 0.075 * loft
            ring = []
            for k in range(sides):
                a = math.tau * k / sides
                across = math.cos(a)
                phi = az + across * spread * width
                roll = theta + across * 0.026 * math.sin(i * 2.3) * t * width
                if style == "bob":
                    # Bias each cut across its width. The tips follow gravity
                    # instead of curling back up under the hairline.
                    roll += (slant * across - 0.020 * across ** 2) * t ** 5 * width
                r = radius + depth * (math.sin(a) + 0.16 * math.cos(i * 3))
                ring.append(bm.verts.new((
                    r * math.sin(roll) * math.sin(phi),
                    -r * math.sin(roll) * math.cos(phi),
                    HEAD_CENTER_LOCAL.z + r * math.cos(roll),
                )))
                # Offset each lock so neighboring highlights are out of phase.
                ring[-1][flow] = 2.0 + 3.0 * i + across
            rings.append(ring)
        for row, nxt in zip(rings, rings[1:]):
            for k in range(sides):
                bm.faces.new((row[k-1], row[k], nxt[k], nxt[k-1]))
        bm.faces.new(rings[0])
        bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    parts = [make_obj(f"{prefix}_fringe", bm, "Mat_Hair")]
    # Fine separated ends follow the two main part lines, rather than
    # distributing an even comb of spikes across the eyebrows.
    if style == "bob":
        # Two fine tips share the parting with the larger sections. Their
        # ends sit in the gaps above the bridge and the outer corner.
        for i, path in enumerate((
            [(-0.072, -0.215, 0.350), (-0.078, -0.252, 0.298),
             (-0.076, -0.264, 0.251), (-0.066, -0.261, 0.217), (-0.053, -0.253, 0.207)],
            [(0.066, -0.202, 0.366), (0.085, -0.229, 0.317),
             (0.119, -0.232, 0.256), (0.144, -0.211, 0.224), (0.161, -0.186, 0.217)],
        )):
            parts.append(create_tapered_lock(
                f"{prefix}_tendril_{i}", "Mat_Hair", path,
                [(0.010, 0.005), (0.012, 0.006), (0.009, 0.005),
                 (0.005, 0.003), (0.001, 0.001)],
                samples_per_seg=4, sides=8, flat_axis_hint=(0, -1, 0),
            ))
    if style in ("full", "swept"):
        for side in (-1, 1):
            offset = 0.043 if style == "swept" else 0.0
            x = side * 0.066 + offset
            parts.append(create_tapered_lock(
                f"{prefix}_split_{side}", "Mat_Hair",
                [(0.3 * x, -0.153, 0.397), (x * 0.7, -0.222, 0.351),
                 (x, -0.257, 0.292), (x * 0.94, -0.256, 0.254),
                 (x * 0.69, -0.247, 0.231 + side * 0.008)],
                [(0.011, 0.005), (0.014, 0.007), (0.009, 0.006),
                 (0.005, 0.0035), (0.001, 0.001)],
                samples_per_seg=3, sides=8, flat_axis_hint=(0, -1, 0),
            ))
    return parts


def build_bob_nape():
    """Five overlapping sections, welded into a single smooth crown."""
    bm = bmesh.new()
    comb = bm.verts.layers.float.new("_COMB")
    # Half width, back depth, height, opening angle from the forehead.
    # Carry the volume downwards before turning under at the cut edge.
    profile = [
        (0.036, 0.042, 0.471, 0.78), (0.088, 0.093, 0.459, 0.82),
        (0.135, 0.145, 0.432, 0.89), (0.173, 0.183, 0.398, 0.95),
        (0.202, 0.210, 0.355, 1.03), (0.221, 0.228, 0.306, 1.13),
        (0.231, 0.238, 0.258, 1.21), (0.235, 0.240, 0.208, 1.27),
        (0.235, 0.237, 0.164, 1.30), (0.233, 0.232, 0.127, 1.32),
        (0.230, 0.225, 0.095, 1.35), (0.226, 0.216, 0.070, 1.38),
        (0.221, 0.205, 0.048, 1.41), (0.214, 0.190, 0.029, 1.44),
        (0.205, 0.172, 0.018, 1.45), (0.197, 0.156, 0.014, 1.46),
        (0.187, 0.140, 0.016, 1.46), (0.164, 0.114, 0.029, 1.46),
        # Turn back up inside the cut. The underside is visible below
        # the cheeks and when looking up at the head from the island.
        (0.152, 0.108, 0.052, 1.40), (0.165, 0.125, 0.117, 1.26),
    ]
    # Add intermediate rings where the silhouette bends over the crown.
    rows = catmull_rom([Vector(point) for point in profile[:10]], samples_per_seg=2)
    rows.extend(profile[10:])
    # Each boundary has a shared angular drift, so the overlaps remain
    # closed even where the two locks finish at different heights.
    breaks = (0.0, 0.165, 0.388, 0.610, 0.835, 1.0)
    drifts = (-0.137, -0.204, -0.103, 0.046, 0.167, 0.137)
    cuts = [(-0.009, 0.024), (-0.012, 0.016), (0.012, 0.001),
            (0.025, -0.006), (0.014, -0.003)]
    roots = []
    for section, (left, right) in enumerate(cuts):
        lo, hi = breaks[section:section+2]
        previous = []
        for width, depth, z, opening in rows:
            fall = max(0.0, min(1.0, (0.300 - z) / 0.20))
            fall = fall * fall * (3 - 2 * fall)
            end = max(0.0, min(1.0, (0.235 - z) / 0.23))
            end = end * end * (3 - 2 * end)
            row = []
            for i in range(17):
                u = i / 16
                across = 2 * u - 1
                az = opening + (lo + u * (hi - lo)) * (math.tau - 2 * opening)
                # Overlap at mid-length. The tips swing forward together,
                # with a little more freedom on the outside sections.
                drift = (1 - u) * drifts[section] + u * drifts[section+1]
                az += (0.030 * (2.5 - section - u) * fall + drift * end ** 2
                       + across * (0.061 * fall - 0.040 * end ** 3))
                relief = fall * (0.003 - 0.013 * across ** 6)
                height = z + end ** 2 * (left + u * (right - left) + 0.014 * across ** 4)
                vert = bm.verts.new(((width + relief) * math.sin(az),
                                     -(depth + relief) * math.cos(az), height))
                vert[comb] = 1.0 + 2.0 * (section + u)
                if fall == 0.0 and i in (0, 16):
                    roots.append(vert)
                row.append(vert)
            for i in range(len(previous) - 1):
                bm.faces.new((previous[i], row[i], row[i+1], previous[i+1]))
            previous = row
    bmesh.ops.remove_doubles(bm, verts=roots, dist=0.00001)
    sheet = make_obj("_hb_nape", bm, "Mat_Hair")
    solid = sheet.modifiers.new("Lining", "SOLIDIFY")
    solid.use_rim_only = True
    solid.thickness = 0.010
    solid.offset = -1
    bpy.context.view_layer.objects.active = sheet
    bpy.ops.object.modifier_apply(modifier=solid.name)
    # Round the lip without subdividing the entire crown.
    bevel = sheet.modifiers.new("Rolled ends", "BEVEL")
    bevel.width = 0.003
    bevel.segments = 1
    bevel.angle_limit = math.radians(62)
    bpy.ops.object.modifier_apply(modifier=bevel.name)
    return sheet


def build_bob():
    """Layer the side locks over the nape, leaving space beside the cheek."""
    parts = [build_bob_nape()]
    for s in (-1, 1):
        def lock(name, path, radii):
            parts.append(create_tapered_lock(
                f"_hb_{name}_{s}", "Mat_Hair", [(s * x, y, z) for x, y, z in path], radii,
                samples_per_seg=4, sides=12, flat_axis_hint=(s, -0.46, 0.0),
            ))

        # A shorter temple lock opens up beside the cheek. The broader
        # section behind it falls past the jaw and overlaps the nape.
        lock("temple", [
            (0.088, -0.069, 0.433), (0.153, -0.097, 0.368), (0.184, -0.110, 0.294),
            (0.202, -0.095, 0.222), (0.211, -0.074, 0.161), (0.214, -0.060, 0.116),
            (0.211, -0.060, 0.081), (0.198, -0.071, 0.058), (0.174, -0.093, 0.042 + 0.003 * s),
        ], [(0.018, 0.009), (0.049, 0.023), (0.056, 0.027), (0.052, 0.024),
            (0.042, 0.022), (0.035, 0.018), (0.027, 0.014), (0.017, 0.009), (0.002, 0.001)])
        lock("sweep", [
            (0.121, -0.018, 0.427), (0.179, -0.044, 0.365), (0.211, -0.053, 0.288),
            (0.225, -0.033, 0.207), (0.229, -0.013, 0.137), (0.231, -0.007, 0.083),
            (0.222, -0.023, 0.046), (0.194, -0.065, 0.020 - s * 0.004),
        ], [(0.012, 0.006), (0.039, 0.017), (0.051, 0.021), (0.058, 0.022),
            (0.059, 0.021), (0.050, 0.020), (0.032, 0.012), (0.002, 0.001)])
        lock("wisp", [
            (0.153, -0.153, 0.350), (0.168, -0.156, 0.281), (0.178, -0.147, 0.213),
            (0.184, -0.137, 0.163), (0.158, -0.146, 0.129 + 0.007 * s),
        ], [(0.007, 0.004), (0.017, 0.012), (0.017, 0.010),
            (0.016, 0.009), (0.001, 0.001)])
    return parts


def build_side_wisps(prefix, ref_head, end_z=0.045, flare_x=0.010, width=0.044):
    locks = []
    for s in (1.0, -1.0):
        pts = [
            Vector((s * 0.110, -0.078, 0.380)),
            Vector((s * 0.175, -0.142, 0.304)),
            Vector((s * 0.203, -0.146, 0.224)),
            Vector((s * (0.212 + flare_x * 0.4), -0.123, (0.224 + end_z) * 0.5)),
            Vector((s * (0.199 + flare_x), -0.096, end_z)),
        ]
        locks.append(create_tapered_lock(
            f"{prefix}_side_{s}", "Mat_Hair", pts,
            [(0.019, 0.009), (width, 0.028), (width, 0.035),
             (width * 0.74, 0.026), (0.002, 0.002)],
            samples_per_seg=5, sides=12, ref_head=ref_head, min_clear=0.011,
            flat_axis_hint=(s, -0.54, 0.0),
        ))
    return locks


def add_ahoge(parts, prefix):
    parts.append(create_tapered_lock(
        f"{prefix}_ahoge", "Mat_Hair",
        [(0.0, -0.02, 0.432), (0.035, -0.04, 0.487), (0.086, -0.03, 0.493), (0.129, -0.02, 0.466)],
        [(0.019, 0.014), (0.016, 0.012), (0.009, 0.006), (0.0015, 0.0015)],
        samples_per_seg=5, sides=10, ref_head=None,
    ))


def build_hairs(ref_head):
    hairs = []

    # 1. Bob (齐刘海波波头 + 俏皮小呆毛)
    parts = [create_hair_cap("_hb_cap", scale_xyz=(1.034, 1.038, 1.084), crown_lift=0.015, back_drop=0.012, front_cut_z=0.318, side_cut_x=0.211, bottom_z=0.107, subsurf=1)]
    parts += build_feathered_bangs("_hb", "bob")
    parts += build_bob()
    add_ahoge(parts, "_hb")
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
    parts += build_side_wisps("_hr", ref_head, end_z=0.062, flare_x=0.012, width=0.042)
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
            Vector((x_off * 1.06, 0.201, -0.115)),
            Vector((x_off * 1.07, 0.198, -0.268 + abs(x_off) * 0.22)),
        ]
        parts.append(create_tapered_lock(
            f"_hl_back_{idx}", "Mat_Hair", pts,
            [(0.060, 0.036), (0.081, 0.048), (0.072, 0.046), (0.048, 0.020)],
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


def lift_crown(obj):
    """Add volume above the temples, tapering to zero at the face and neck.
    Use the same envelope on fitted accessories before baking hair shadows."""
    for vert in obj.data.vertices:
        p = vert.co
        fullness = math.exp(-((p.z - 0.307) / 0.153) ** 2)
        temples = min(1.0, abs(p.x) / 0.18) ** 2
        p.x *= 1 + 0.016 * fullness * temples
        p.y *= 1 + (0.036 if p.y < 0 else 0.064) * fullness
        p.z += 0.015 * math.exp(-((p.z - 0.409) / 0.079) ** 2)
    obj.data.update()


# ─────────────────────────────────────────────────────────────────────────────
# 4. Modular clothing, shoes and accessories
# ─────────────────────────────────────────────────────────────────────────────

def leg_panel(name, mat, side, start, end, r0, r1, trouser=False):
    """A shared curved centre line keeps the ribbing, sock and calf together.
    Heights are in bind space, from the sole up through the knee at 0.215."""
    zs = [start] + [z for z in (0.088, 0.106, 0.122, 0.141, 0.157, 0.174, 0.190,
                                0.203, 0.215, 0.228, 0.248, 0.270, 0.303)
                    if start + 0.004 < z < end - 0.004] + [end]
    profile = []
    for z in zs:
        base = r0 + (r1 - r0) * (z - start) / (end - start)
        calf = math.exp(-((z - 0.166) / 0.035) ** 2)
        ankle = math.exp(-((z - 0.106) / 0.035) ** 2)
        knee = math.exp(-((z - 0.211) / 0.027) ** 2)
        taper = 0.0030 * calf - 0.0055 * ankle - 0.0012 * knee
        if trouser:
            # A soft break just above the shoe, with room over the knee.
            taper = taper * 0.52 + 0.004 * math.exp(-((z - 0.122) / 0.014) ** 2)
        profile.append((base + taper, z))
    obj = create_lathe_obj(name, profile, 14, mat, scale_xy=(1.0, 0.96 if trouser else 1.0))
    for v in obj.data.vertices:
        z = v.co.z
        calf = math.exp(-((z - 0.160) / 0.039) ** 2)
        knee = math.exp(-((z - 0.215) / 0.046) ** 2)
        v.co.x += side * (PIVOT_LEG_L.x + 0.0019 * calf - 0.0044 * knee)
        v.co.y += 0.006 * calf - 0.010 * knee
    return obj


def build_leg_shoe(prefix, side, leg_mat="Mat_Skin", sock_mat="Mat_White", shoe_mat="Mat_Shoe", sole_mat="Mat_White", sock_top=0.160, pant_mat=None, pant_bottom=0.235, boot=False):
    px = side * PIVOT_LEG_L.x
    parts = []
    if pant_mat:
        parts.append(leg_panel(f"{prefix}_pant", pant_mat, side, pant_bottom, 0.365,
                               0.048, 0.058, trouser=True))
    top_z = 0.365 if not pant_mat else pant_bottom + 0.018
    if not pant_mat or pant_bottom > 0.145:
        parts.append(leg_panel(f"{prefix}_skinleg", leg_mat, side, max(0.075, sock_top - 0.012),
                               top_z, 0.029, 0.039))
    if sock_top > 0.090:
        parts.append(leg_panel(f"{prefix}_sock", sock_mat, side, 0.068, sock_top, 0.031, 0.038))
        parts.append(leg_panel(f"{prefix}_rib", "Mat_Accent", side, sock_top - 0.024,
                               sock_top - 0.014, 0.038, 0.039))

    shoe_h = 0.064 if boot else 0.048
    sbm = create_ellipsoid_bm(0.059, 0.088, shoe_h, segs=18, rings=12, center=Vector((px, -0.020, 0.042 if not boot else 0.054)))
    for v in sbm.verts:
        if v.co.z < 0.012:
            v.co.z = 0.012
    parts.append(make_obj(f"{prefix}_shoe", sbm, shoe_mat, smooth=True, subsurf=0))
    parts.append(create_lathe_obj(
        f"{prefix}_sole", [(0.052, 0.0), (0.058, 0.006), (0.060, 0.019), (0.058, 0.024)],
        18, sole_mat, scale_xy=(1.0, 1.48), center=Vector((px, -0.020, 0.0)),
    ))
    if boot:
        # Collar hides the join where the sock goes inside the boot.
        parts.append(create_lathe_obj(
            f"{prefix}_boot_rim", [(0.048, 0.081), (0.053, 0.102), (0.051, 0.120), (0.046, 0.126)],
            18, shoe_mat, center=Vector((px, 0, 0)),
        ))
        parts.append(create_lathe_obj(
            f"{prefix}_binding", [(0.053, 0.110), (0.054, 0.117), (0.050, 0.122)],
            18, sole_mat, center=Vector((px, 0, 0)),
        ))
        parts.append(create_lathe_obj(
            f"{prefix}_welt", [(0.060, 0.020), (0.061, 0.023), (0.059, 0.029)],
            18, "Mat_Shoe", scale_xy=(1.0, 1.48), center=Vector((px, -0.020, 0.0)),
        ))
        if shoe_mat == "Mat_Boot":
            # A contrasting toe cap follows the last. Tuck the hidden
            # underside into the welt so the sole stays flat in every pose.
            cap = bmesh.new()
            rows = []
            for i in range(24):
                a = math.tau * i / 24
                row = []
                start = 0.93 - 0.09 * math.sin(a) ** 2
                for j in range(6):
                    b = start + (math.pi / 2 - start) * j / 6
                    x = 0.061 * math.sin(a) * math.cos(b)
                    y = -0.020 - 0.090 * math.sin(b)
                    z = 0.054 + 0.066 * math.cos(a) * math.cos(b)
                    row.append(cap.verts.new((px + x, y, max(0.021, z))))
                rows.append(row)
            tip = cap.verts.new((px, -0.110, 0.054))
            for i, row in enumerate(rows):
                prev = rows[i-1]
                for j in range(5):
                    cap.faces.new((prev[j], prev[j+1], row[j+1], row[j]))
                cap.faces.new((prev[-1], tip, row[-1]))
            seam = [tuple(row[0].co) for row in rows]
            parts.append(make_obj(f"{prefix}_cap", cap, "Mat_Leather"))
            parts.append(create_tapered_lock(
                f"{prefix}_cap_edge", "Mat_White", seam + seam[:1], [(0.0025, 0.0025)] * (len(seam) + 1),
                flat_axis_hint=(0, -1, 0), samples_per_seg=1, sides=6, close_tips=False,
            ))
            parts.append(create_lathe_obj(
                f"{prefix}_ankle", [(0.054, 0.096), (0.055, 0.102), (0.054, 0.110)],
                20, "Mat_Leather", center=Vector((px, 0, 0)), close_bottom=False, close_top=False,
            ))
            parts.append(make_obj(f"{prefix}_snap", create_ellipsoid_bm(
                0.009, 0.007, 0.009, 12, 6, Vector((px + side * 0.039, -0.039, 0.103))), "Mat_Brass"))
        # A pair of laces draped over the curved toe box.
        laces = (-0.054, -0.072, -0.084) if shoe_mat == "Mat_Boot" else (-0.062, -0.081)
        for j, y in enumerate(laces):
            pts = []
            for x in (-0.030, -0.015, 0, 0.015, 0.030):
                z = 0.056 + shoe_h * math.sqrt(max(0, 1 - (x / 0.059) ** 2 - ((y + 0.020) / 0.088) ** 2))
                pts.append((px + x, y, z))
            parts.append(create_tapered_lock(f"{prefix}_lace_{j}", "Mat_White", pts,
                         [(0.004, 0.004)] * 5, flat_axis_hint=(0, -0.5, 1), samples_per_seg=2))
    else:
        # Loafer strap follows the curved vamp with a small brass keeper.
        z = 0.042
        strap = [(px + 0.055 * math.sin(a), -0.056, z + shoe_h * 0.934 * math.cos(a))
                 for a in (-1.22, -0.65, 0.0, 0.65, 1.22)]
        parts.append(create_tapered_lock(
            f"{prefix}_strap", shoe_mat, strap, [(0.012, 0.003)] * 5,
            flat_axis_hint=(0, -0.5, 1), sides=6, samples_per_seg=2,
        ))
        parts.append(make_obj(
            f"{prefix}_keeper", create_ellipsoid_bm(0.018, 0.011, 0.006, segs=12, rings=8,
                center=Vector((px, -0.063, z + shoe_h * 0.94))), "Mat_Brass",
        ))
    pivot = PIVOT_LEG_L if side > 0 else PIVOT_LEG_R
    return join_objects(prefix, parts, pivot)


def set_fold_weights(obj, weights):
    """Store valleys (-1) and ridges (+1) for the painted fabric shader."""
    assert all(-1.0 <= w <= 1.0 for w in weights), f"Invalid fold weight on {obj.name}"
    attr = obj.data.attributes.new(name="_FOLD", type="FLOAT", domain="POINT")
    attr.data.foreach_set("value", weights)


def build_natural_arm(prefix, side, sleeve_mat="Mat_Top", cuff_mat=None, short_sleeve=False):
    pivot = PIVOT_ARM_L if side > 0 else PIVOT_ARM_R
    angle = side * math.radians(18.0)
    rot_m = Euler((0.0, -angle, 0.0)).to_matrix().to_4x4()
    parts = []

    # Continuous sleeve dome avoids the hard join between the sphere and the arm.
    hem = -0.095 if short_sleeve else -0.204
    sleeve = [(0.038, hem), (0.043, hem + 0.032), (0.046, -0.032), (0.044, 0.004),
              (0.037, 0.025), (0.022, 0.036), (0.002, 0.041)]
    if not short_sleeve:
        sleeve[2:2] = [(0.043, -0.153), (0.043, -0.141), (0.044, -0.132),
                       (0.045, -0.122), (0.046, -0.110), (0.046, -0.098)]
    cloth = create_lathe_obj(f"{prefix}_sl", sleeve, 14, sleeve_mat)
    if not short_sleeve:
        # A pair of diagonal creases collapse on the inside of the elbow.
        # Keep the wrist and the shoulder dome smooth through a wave.
        weights = []
        for v in cloth.data.vertices:
            x = side * v.co.x
            crease = v.co.z + 0.131 + 0.23 * x
            pinch = math.exp(-(crease / 0.009) ** 2)
            roll = math.exp(-((crease - 0.014) / 0.011) ** 2)
            cuff = math.exp(-((v.co.z + 0.160 - 0.22 * x) / 0.008) ** 2)
            weight = (0.67 - 5.0 * x) * (0.87 * roll - pinch) - 0.48 * cuff
            weights.append(weight)
            v.co.xy *= 1 + 0.082 * weight
        set_fold_weights(cloth, weights)
    parts.append(cloth)
    if cuff_mat:
        parts.append(create_lathe_obj(
            f"{prefix}_cf", [(0.037, hem - 0.009), (0.042, hem - 0.005),
                              (0.044, hem + 0.018), (0.041, hem + 0.022)], 14, cuff_mat))
        parts.append(create_lathe_obj(
            f"{prefix}_stripe", [(0.044, hem + 0.009), (0.045, hem + 0.014)], 14, "Mat_Accent"))
    # One uninterrupted surface from palm to elbow. Flatten the hand
    # below the wrist and ease into a round forearm above it.
    skin = [(0.014, -0.264), (0.030, -0.255), (0.033, -0.243),
            (0.031, -0.233), (0.025, -0.218), (0.021, -0.207), (0.021, -0.199)]
    if short_sleeve:
        skin += [(0.023, -0.187), (0.027, -0.168), (0.030, -0.151),
                 (0.030, -0.142), (0.029, -0.130), (0.029, -0.118),
                 (0.032, -0.105), (0.035, -0.088)]
    arm = create_lathe_obj(f"{prefix}_hand", skin, 16, "Mat_Skin")
    for v in arm.data.vertices:
        z = v.co.z
        elbow = math.exp(-((z + 0.126) / 0.033) ** 2)
        flatten = max(0.0, min(1.0, (-z - 0.201) / 0.031))
        v.co.x += side * 0.004 * elbow
        v.co.y *= 0.94 - 0.18 * flatten
        v.co.y += 0.006 * elbow - max(0, -z - 0.209) * 0.12
    parts.append(arm)
    parts.append(create_tapered_lock(
        f"{prefix}_thumb", "Mat_Skin",
        [(-side * 0.014, -0.006, -0.219), (-side * 0.030, -0.013, -0.234),
         (-side * 0.038, -0.019, -0.246), (-side * 0.037, -0.022, -0.253)],
        [(0.012, 0.010), (0.013, 0.012), (0.010, 0.010), (0.004, 0.004)],
        flat_axis_hint=(0, -1, 0), samples_per_seg=2, sides=8,
    ))
    for i, length in enumerate((0.038, 0.042, 0.038, 0.031)):
        x = side * (i - 1.5) * 0.0145
        parts.append(create_tapered_lock(
            f"{prefix}_finger_{i}", "Mat_Skin",
            [(x * 0.89, -0.006, -0.244), (x, -0.006, -0.246 - length * 0.47),
             (x * 1.04, -0.010, -0.246 - length * 0.84),
             (x * 1.03, -0.015 - 0.001 * i, -0.246 - length)],
            [(0.011, 0.014), (0.009, 0.012), (0.0078, 0.008), (0.003, 0.003)],
            flat_axis_hint=(0, -1, 0), samples_per_seg=2, sides=8,
        ))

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


def rounded_patch(name, material, size, center, bevel):
    """Rounded rectangle with a rolled edge and flat centre on both sides."""
    bm = bmesh.new()
    w, d, h = Vector(size) * 0.5
    prev = []
    for y, radius in [(-d, bevel * 0.50), (-d + bevel * 0.45, bevel),
                      (d - bevel * 0.45, bevel), (d, bevel * 0.50)]:
        ring = []
        for corner, (sx, sz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
            for step in range(5):
                a = (corner + step / 4) * math.pi / 2
                x = sx * (w - bevel) + radius * math.cos(a)
                z = sz * (h - bevel) + radius * math.sin(a)
                ring.append(bm.verts.new(Vector(center) + Vector((x, y, z))))
        if prev:
            for i in range(len(ring)):
                bm.faces.new((prev[i-1], prev[i], ring[i], ring[i-1]))
        else:
            bm.faces.new(ring)
        prev = ring
    bm.faces.new(prev)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return make_obj(name, bm, material)


def envelope_badge(prefix, center, scale):
    # A raised paper envelope, piping along the fold and a lacquer seal.
    parts = [rounded_patch(prefix, "Mat_White", (0.098, 0.016, 0.062), (0, 0, 0), 0.007)]
    parts.append(create_tapered_lock(
        prefix + "_fold", "Mat_Leather",
        [(-0.043, -0.009, 0.023), (0, -0.010, -0.005), (0.043, -0.009, 0.023)],
        [(0.0028, 0.002)] * 3, flat_axis_hint=(0, -1, 0),
    ))
    parts.append(make_obj(prefix + "_seal", create_ellipsoid_bm(
        0.011, 0.005, 0.011, segs=12, rings=6, center=Vector((0, -0.013, -0.004))), "Mat_Accent"))
    transform = Matrix.Translation(Vector(center)) @ Matrix.Scale(scale, 4)
    for part in parts:
        part.data.transform(transform)
    return parts


def build_postman():
    parts = [build_base_neck("_post")]
    for name, mat, profile in [
        ("shorts", "Mat_Bottom", [(0.136, 0.311), (0.149, 0.335), (0.144, 0.381)]),
        ("shirt", "Mat_Top", [(0.148, 0.351), (0.158, 0.37), (0.155, 0.414),
                               (0.135, 0.555), (0.127, 0.617), (0.088, 0.646)]),
        ("hem", "Mat_White", [(0.156, 0.366), (0.160, 0.375), (0.159, 0.382)]),
        ("collar", "Mat_White", [(0.085, 0.619), (0.085, 0.645), (0.064, 0.659)]),
    ]:
        parts.append(create_lathe_obj("_post_" + name, profile, 24, mat, scale_xy=(1.03, 0.81)))
    # Rolled neckerchief with uneven tails.
    for side in (-1, 1):
        parts.append(create_tapered_lock(
            f"_post_scarf_{side}", "Mat_Accent",
            [(0.056 * side, 0.023, 0.644), (0.079 * side, -0.060, 0.625),
             (0.048 * side, -0.105, 0.602), (0, -0.120, 0.581),
             (0.025 * side, -0.127, 0.542 + 0.010 * side)],
            [(0.022, 0.012), (0.025, 0.012), (0.024, 0.012), (0.014, 0.009), (0.009, 0.004)],
            flat_axis_hint=(0, -1, 0), sides=10,
        ))
    parts.append(make_obj("_post_knot", create_ellipsoid_bm(
        0.021, 0.013, 0.018, center=Vector((0, -0.133, 0.580))), "Mat_Brass"))
    for index, z in enumerate((0.515, 0.460, 0.405)):
        parts.append(make_obj(f"_post_button_{index}", create_ellipsoid_bm(
            0.009, 0.007, 0.009, segs=10, rings=6, center=Vector((0, -0.119 - 0.005 * index, z))), "Mat_Brass"))
    strap = [
        (-0.114, -0.130, 0.394), (-0.151, -0.064, 0.392), (-0.155, 0, 0.398),
        (-0.135, 0.075, 0.413), (-0.042, 0.124, 0.500), (0.085, 0.075, 0.608),
        (0.106, 0.008, 0.638), (0.082, -0.085, 0.608), (0.025, -0.123, 0.548),
        (-0.045, -0.132, 0.480), (-0.123, -0.111, 0.400),
    ]
    parts.append(create_tapered_lock("_post_strap", "Mat_Shoe", strap, [(0.016, 0.006)] * len(strap),
                                     samples_per_seg=5, flat_axis_hint=(0, -1, 0)))
    bag = [
        rounded_patch("_satchel", "Mat_Shoe", (0.160, 0.070, 0.134), (0, 0, 0), 0.023),
        rounded_patch("_flap", "Mat_Leather", (0.161, 0.036, 0.085), (0, -0.025, 0.024), 0.016),
        rounded_patch("_tab", "Mat_Leather", (0.027, 0.014, 0.035), (0, -0.036, -0.029), 0.006),
        make_obj("_snap", create_ellipsoid_bm(0.008, 0.005, 0.008, segs=10, rings=6,
                 center=Vector((0, -0.045, -0.032))), "Mat_Brass"),
    ] + envelope_badge("_post_letter", (0, -0.045, 0.023), 0.87)
    xf = Matrix.Translation(Vector((-0.083, -0.130, 0.391))) @ Euler((0.02, -0.09, -0.37)).to_matrix().to_4x4()
    for part in bag:
        part.data.transform(xf)
    return (
        "Postman",
        join_objects("Outfit_Postman_Torso", parts + bag, PIVOT_TORSO),
        build_natural_arm("Outfit_Postman_ArmL", 1, "Mat_Top", "Mat_White", short_sleeve=True),
        build_natural_arm("Outfit_Postman_ArmR", -1, "Mat_Top", "Mat_White", short_sleeve=True),
        build_leg_shoe("Outfit_Postman_LegL", 1, sock_top=0.176, pant_mat="Mat_Bottom", pant_bottom=0.267, boot=True),
        build_leg_shoe("Outfit_Postman_LegR", -1, sock_top=0.176, pant_mat="Mat_Bottom", pant_bottom=0.267, boot=True),
    )


def build_dress():
    """Petal collar, fitted waist and a side-gathered tulip skirt."""
    parts = [build_base_neck("_od")]
    parts.append(create_lathe_obj(
        "_od_bodice", [(0.111, 0.480), (0.104, 0.512), (0.112, 0.534),
                       (0.129, 0.566), (0.129, 0.604), (0.102, 0.630), (0.064, 0.642)],
        28, "Mat_Bottom", scale_xy=(1.0, 0.81), subsurf=1,
    ))

    # Sample all hems with a common fold phase to keep the trim sewn to
    # the cloth through the walking deformation. Avoid disks across the waist.
    segments = 96

    def skirt_layer(name, mat, profile, folds, closed=False, drape=False):
        layer = create_lathe_obj(
            f"_od_{name}", profile, segments, mat, scale_xy=(1.03, 0.89),
            close_bottom=closed, close_top=closed,
        )
        # Signed position across the pleat, shared by all rings and retained
        # when the panel bends. Leave trim and embroidery unpainted.
        paint = name in ("pleats", "underskirt")
        folds_map = []
        for v in layer.data.vertices:
            a = math.atan2(v.co.y / 0.89, v.co.x / 1.03)
            drop = max(0.0, min(1.0, (0.49 - v.co.z) / 0.24))
            # Long folds open out from the belt. Their valleys pinch in, while
            # the bias-cut front pulls diagonally towards the knot on the left.
            gather = (0.5 + 0.5 * math.cos(a + 2.13)) ** 9
            bow_pull = 1.65 * gather * (1.0 - drop) if drape else 0.0
            phase = (10 if drape else 8) * a + 0.72 * math.sin(3 * a + 0.55)
            phase += 0.57 * math.sin(4.1 * drop) - 0.61 * drop + bow_pull
            if paint:
                depth = math.cos(phase) * (0.86 + 0.14 * math.sin(3 * a + drop))
                folds_map.append(depth if v.co.xy.length > 0.10 else 0.0)
            ridge = math.cos(phase) - 0.22 * math.cos(2 * phase)
            fullness = 0.86 - 0.14 * math.sin(4 * a + 1.2)
            flare = 1 + folds * fullness * (0.32 + 0.68 * math.sqrt(drop)) * ridge
            # Keep the deep rear pleats outside the lining even where a
            # valley on the outer panel meets a ridge on the inner one.
            if drape:
                flare += 0.030 * drop + 0.40 * max(0.0, 1.0 - flare)
            else:
                flare *= 1.0 - 0.041 * drop
            v.co.x *= flare
            v.co.y *= flare
            # The lining falls in broader arcs and hangs lower at the back.
            fall = 0.006 * ridge - 0.010 * math.sin(a) + 0.006 * math.cos(3 * a + 0.5)
            if drape:
                # Pick up the shorter panel under the bow. The seam fades
                # toward the waist and opens into a pair of rounded hems.
                vent = (0.5 + 0.5 * math.cos(a + 1.96)) ** 72
                fall += 0.049 * gather + 0.048 * vent * drop - 0.014 * math.cos(a - 0.32) - 0.009
            else:
                fall += 0.003
            v.co.z += drop * fall
        if paint:
            set_fold_weights(layer, folds_map)
        parts.append(layer)
        return layer

    # Recess the lining above the lifted edge, so its center fan cannot
    # cut across the lace when the front of the skirt rises over a knee.
    skirt_layer("underskirt", "Mat_Bottom",
                [(0.148, 0.292), (0.192, 0.251), (0.203, 0.243),
                 (0.215, 0.251), (0.213, 0.270),
                 (0.206, 0.293), (0.193, 0.316), (0.157, 0.379), (0.099, 0.482)], 0.040, True)
    skirt_layer("lace", "Mat_White",
                [(0.192, 0.246), (0.201, 0.234), (0.207, 0.235),
                 (0.211, 0.241), (0.214, 0.249)], 0.040)
    # A turned-under hem with a short facing leaves the two layers free to
    # separate. A flat cap here would bridge the gap under the lifted panel.
    facing = [(0.175, 0.359), (0.207, 0.313), (0.222, 0.296)]
    pleats = [(0.229, 0.296), (0.234, 0.303), (0.224, 0.330), (0.210, 0.354),
              (0.198, 0.377), (0.181, 0.410), (0.166, 0.436), (0.156, 0.453),
              (0.144, 0.465), (0.128, 0.476), (0.114, 0.491), (0.107, 0.502)]
    fold_depth = 0.105
    overskirt = skirt_layer("pleats", "Mat_Linen", facing + pleats, fold_depth, drape=True)
    skirt_layer("binding", "Mat_Bottom", [(0.222, 0.293), (0.233, 0.293),
                (0.238, 0.301), (0.235, 0.312)], fold_depth, drape=True)
    skirt_layer("piping", "Mat_Accent", [(0.235, 0.311), (0.233, 0.316)], fold_depth, drape=True)
    skirt_layer("petticoat_trim", "Mat_Linen", [(0.217, 0.265), (0.216, 0.271)], 0.040)
    # Embroider four-point stars against the actual folded panel, following
    # its tangent so they don't float above the valleys of the pleats.
    stars = bmesh.new()
    overskirt.data.update()
    for i in range(0, segments, 6):
        vertex = overskirt.data.vertices[(len(facing) + 2) * segments + i]
        center = vertex.co + vertex.normal * 0.003 + Vector((0, 0, 0.006))
        across = vertex.normal.cross(Vector((0, 0, 1))).normalized()
        up = across.cross(vertex.normal)
        size = 0.014 if i % 12 == 0 else 0.007
        points = []
        for k in range(8):
            a = math.tau * k / 8
            direction = math.cos(a) * across + math.sin(a) * up
            points.append(stars.verts.new(center + size * (0.38 if k % 2 else 1) * direction))
        stars.faces.new(points[::-1])
    parts.append(make_obj("_od_stars", stars, "Mat_Accent"))
    # The lower edge drops to a shallow point in front. Cut the belt and
    # its binding on the same curve so the layers move as a single piece.
    def waistband(label, material, profile):
        band = create_lathe_obj(f"_od_{label}", profile, 48, material,
                                scale_xy=(1.04, 0.89), close_top=False, close_bottom=False)
        for v in band.data.vertices:
            front = max(0.0, -v.co.y / 0.116)
            dip = 0.019 * front * max(0.0, 1.0 - abs(v.co.x) / 0.111)
            v.co.z -= dip
            v.co.y -= 0.71 * dip
        parts.append(band)

    waistband("sash", "Mat_Linen", [(0.138, 0.476), (0.137, 0.485), (0.119, 0.509),
                                      (0.112, 0.521)])
    waistband("belt", "Mat_Leather", [(0.139, 0.481), (0.138, 0.488), (0.124, 0.505)])
    waistband("welt", "Mat_Accent", [(0.139, 0.479), (0.140, 0.482)])

    # Ribbon lacing and a back collar, visible as the player walks away.
    for s in (-1, 1):
        parts.append(create_tapered_lock(
            f"_od_cape_{s}", "Mat_White",
            [(s * 0.079, -0.015, 0.636), (s * 0.092, 0.044, 0.626),
             (s * 0.063, 0.085, 0.615), (0, 0.102, 0.607)],
            [(0.010, 0.006), (0.018, 0.007), (0.024, 0.007), (0.012, 0.006)],
            flat_axis_hint=(0, 1, 0.55),
        ))
        for i in range(2):
            z = 0.584 - i * 0.034
            y = 0.106 - i * 0.004
            parts.append(create_tapered_lock(
                f"_od_lacing_{s}_{i}", "Mat_Linen",
                [(s * 0.035, y, z), (0, y + s * 0.002, z - 0.017),
                 (-s * 0.035, y - 0.005, z - 0.034)],
                [(0.0045, 0.002)] * 3, flat_axis_hint=(0, 1, 0),
            ))

    # Loft two separate petals over the shoulders. Each row runs from the
    # neckline to the rolled outer edge, curving over the chest in between.
    collar = [
        ((0.008, 0.055, 0.647), (0.003, 0.115, 0.599)),
        ((0.023, 0.053, 0.647), (0.016, 0.117, 0.584)),
        ((0.035, 0.046, 0.647), (0.041, 0.111, 0.575)),
        ((0.041, 0.034, 0.648), (0.066, 0.098, 0.583)),
        ((0.049, 0.022, 0.648), (0.088, 0.080, 0.604)),
        ((0.053, 0.010, 0.647), (0.103, 0.052, 0.620)),
        ((0.053, -0.010, 0.647), (0.100, 0.013, 0.632)),
        ((0.044, -0.036, 0.645), (0.081, -0.028, 0.633)),
    ]
    for s in (-1, 1):
        def trim(label, mat, path, widths, depth=0.002):
            parts.append(create_tapered_lock(
                f"_od_{label}_{s}", mat, [(s * x, -y, z) for x, y, z in path],
                [(w, depth) for w in widths], flat_axis_hint=(0, -1, 0),
                samples_per_seg=3, sides=6,
            ))

        petal = bmesh.new()
        previous = None
        for inner, outer in collar:
            row = []
            for t, lift, facing in [(0, 0, 0), (0.38, 0.013, 0.009), (0.70, 0.012, 0.012),
                                    (0.83, 0.009, 0.009), (0.88, 0.007, 0.007),
                                    (0.95, 0.004, 0.004), (1, 0, 0), (1, -0.003, -0.004)]:
                x, y, z = Vector(inner).lerp(Vector(outer), t)
                row.append(petal.verts.new((s * x, -y - facing, z + lift)))
            if previous:
                for j in range(len(row) - 1):
                    quad = (previous[j], row[j], row[j+1], previous[j+1])
                    # Cut the inset stripe into the same surface so the
                    # piping can follow the lapel without a second outline.
                    face = petal.faces.new(quad[::-s])
                    face.material_index = 1 if j == 3 else 0
            previous = row
        parts.append(make_obj(f"_od_lapel_{s}", petal, ("Mat_White", "Mat_Linen"), subsurf=1))
        trim("collar_edge", "Mat_Linen", [edge for _, edge in collar],
             [0.0015, 0.003, 0.003, 0.003, 0.003, 0.003, 0.002, 0.001], 0.0025)
        # Princess seams narrow at the waist, framing the central placket.
        trim("seam", "Mat_Linen", [(0.084, 0.080, 0.600), (0.066, 0.091, 0.568),
             (0.048, 0.086, 0.539), (0.039, 0.086, 0.508)], [0.005, 0.004, 0.003, 0.003])
        trim("tie", "Mat_Leather", [(0.004, 0.119, 0.596), (0.009, 0.122, 0.581),
             (0.010, 0.116, 0.565), (0.019, 0.109, 0.552 + s * 0.006)],
             [0.005, 0.008, 0.006, 0.009], 0.004)

        # Full ribbon loops curve away from the band, with their lower
        # halves doubled back under the knot and uneven tails below.
        x = -0.068
        def bow(label, path, widths):
            parts.append(create_tapered_lock(
                f"_od_bow_{label}_{s}", "Mat_Accent",
                [(x + s * u, -y - 0.28 * s * u, z) for u, y, z in path],
                [(w, 0.004) for w in widths], flat_axis_hint=(-0.29, -1, 0),
                samples_per_seg=4, sides=8,
            ))

        bow("loop", [(0, 0.132, 0.493), (0.031, 0.134, 0.502), (0.050, 0.123, 0.505),
             (0.053, 0.106, 0.499), (0.031, 0.106, 0.493), (0, 0.112, 0.491)],
             [0.007, 0.020, 0.023, 0.017, 0.013, 0.007])
        bow("tail", [(0, 0.122, 0.491), (0.018, 0.155, 0.464),
             (0.028, 0.177, 0.441), (0.035, 0.194, 0.411 - 0.009 * s),
             (0.049, 0.208, 0.382 - 0.012 * s)],
             [0.010, 0.015, 0.017, 0.019, 0.014])
    # A star-shaped clasp echoes the hairpin and the hem embroidery.
    clasp = bmesh.new()
    apex = clasp.verts.new((0.0, -0.142, 0.592))
    back = clasp.verts.new((0.0, -0.118, 0.592))
    edge = []
    for i in range(8):
        a = math.tau * i / 8
        r = 0.020 if i % 2 == 0 else 0.010
        edge.append(clasp.verts.new((r * math.cos(a), -0.130, 0.592 + 1.11 * r * math.sin(a))))
    for i in range(8):
        clasp.faces.new((edge[i-1], edge[i], apex))
        clasp.faces.new((edge[i], edge[i-1], back))
    parts.append(make_obj("_od_clasp", clasp, "Mat_Brass"))
    for x, y, z, r in [(0, -0.103, 0.539, 0.006), (0, -0.100, 0.518, 0.005),
                       (-0.068, -0.139, 0.494, 0.015)]:
        parts.append(make_obj("_od_button", create_ellipsoid_bm(r, 0.007, r, 14, 8, Vector((x, y, z))), "Mat_Brass"))

    def puff_arm(side):
        prefix = "Outfit_Dress_Arm" + ("L" if side > 0 else "R")
        pivot = PIVOT_ARM_L if side > 0 else PIVOT_ARM_R
        arm = build_natural_arm(prefix, side, "Mat_Bottom", "Mat_White", short_sleeve=True)
        puff = make_obj(f"{prefix}_puff", create_ellipsoid_bm(
            0.061, 0.059, 0.063, segs=24, rings=14, center=Vector((side * 0.014, 0.0, -0.028)),
        ), "Mat_Bottom")
        # Gather the sleeve into the cuff without making the shoulder angular.
        weights = []
        sleeve_drop = max(-v.co.z for v in puff.data.vertices)
        for v in puff.data.vertices:
            a = math.atan2(v.co.y, v.co.x - side * 0.014)
            pleat = math.cos(8 * a) * max(0.0, -v.co.z)
            pinch = 0.96 * pleat
            weights.append(pleat / sleeve_drop)
            v.co.x += (v.co.x - side * 0.014) * pinch
            v.co.y *= 1.0 + pinch
        set_fold_weights(puff, weights)
        puff.location = pivot
        # Fluted cuffs follow the 18-degree bind pose of the sleeve.
        frill = create_lathe_obj(
            f"{prefix}_ruffle", [(0.051, -0.147), (0.054, -0.143), (0.049, -0.130),
                                (0.040, -0.110), (0.039, -0.095)], 48, "Mat_White", close_bottom=False,
        )
        for v in frill.data.vertices:
            wave = math.cos(8 * math.atan2(v.co.y, v.co.x))
            amount = max(0, (-v.co.z - 0.096) / 0.051)
            v.co.xy *= 1.0 + 0.078 * amount * wave
            v.co.z += amount * (0.006 * wave - 0.19 * side * v.co.x)
        band = create_lathe_obj(f"{prefix}_band", [(0.042, -0.106), (0.044, -0.099),
                                (0.045, -0.094)], 20, "Mat_Linen")
        for piece in (frill, band):
            piece.location = pivot
            piece.rotation_euler.y = -side * math.radians(18.0)
        return join_objects(prefix, [arm, puff, frill, band], pivot)

    return (
        "Dress", join_objects("Outfit_Dress_Torso", parts, PIVOT_TORSO),
        puff_arm(1.0), puff_arm(-1.0),
        build_leg_shoe("Outfit_Dress_LegL", 1.0, shoe_mat="Mat_Boot", sock_mat="Mat_Bottom", sock_top=0.33, boot=True),
        build_leg_shoe("Outfit_Dress_LegR", -1.0, shoe_mat="Mat_Boot", sock_mat="Mat_Bottom", sock_top=0.33, boot=True),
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
    # Shape the shirt front from the collar to the V. Its sides tuck under the lapels.
    vbm = bmesh.new()
    previous = []
    for z, depth, half_width in [(0.529, 0.114, 0.003), (0.563, 0.112, 0.025),
                                 (0.605, 0.108, 0.048), (0.627, 0.096, 0.052),
                                 (0.641, 0.062, 0.052)]:
        row = [vbm.verts.new((u * half_width, -depth + (u * half_width) ** 2 * 3.1, z))
               for u in (-1, -0.5, 0, 0.5, 1)]
        if previous:
            for j in range(4):
                vbm.faces.new((previous[j], previous[j+1], row[j+1], row[j]))
        previous = row
    t_parts.append(make_obj("_oc_inner", vbm, "Mat_White"))
    # A neckerchief tucked inside the V, with a pair of tails and a brass clasp.
    for side in (-1, 1):
        t_parts.append(create_tapered_lock(
            f"_oc_scarf_{side}", "Mat_Bottom",
            [(side * 0.049, -0.090, 0.618), (side * 0.035, -0.110, 0.612),
             (0, -0.118, 0.598), (side * 0.013, -0.123, 0.57),
             (side * 0.019, -0.126, 0.554 + side * 0.004)],
            [(0.008, 0.004), (0.012, 0.005), (0.007, 0.005), (0.010, 0.005), (0.007, 0.003)],
            flat_axis_hint=(0, -1, 0),
        ))
    t_parts.append(make_obj("_oc_clasp", create_ellipsoid_bm(
        0.014, 0.009, 0.013, segs=10, rings=6, center=Vector((0, -0.124, 0.597))), "Mat_Brass"))
    t_parts.append(create_lathe_obj(
        "_oc_rib", [(0.144, 0.36), (0.147, 0.366), (0.148, 0.389)],
        24, "Mat_Top", scale_xy=(1.04, 0.79),
    ))
    t_parts.append(create_lathe_obj(
        "_oc_edge", [(0.147, 0.368), (0.148, 0.374)], 24, "Mat_White", scale_xy=(1.04, 0.80),
    ))
    # Slim center cardigan placket rib
    pbm = bmesh.new()
    bmesh.ops.create_cube(pbm, size=1.0)
    for v in pbm.verts:
        v.co = Vector((v.co.x * 0.018, v.co.y * 0.010 - 0.114, v.co.z * 0.162 + 0.451))
    t_parts.append(make_obj("_oc_placket", pbm, "Mat_Top", smooth=True, subsurf=0))
    for side in (-1, 1):
        t_parts.append(create_tapered_lock(
            f"_oc_lapel_{side}", "Mat_White",
            [(0.054 * side, -0.056, 0.640), (0.051 * side, -0.093, 0.623),
             (0.048 * side, -0.106, 0.607),
             (0.026 * side, -0.112, 0.560), (0.0, -0.116, 0.529)],
            [(0.015, 0.009), (0.015, 0.009), (0.014, 0.008), (0.010, 0.006), (0.004, 0.005)],
            flat_axis_hint=(0, -1, 0),
        ))
        t_parts.append(create_tapered_lock(
            f"_oc_welt_{side}", "Mat_White",
            [(0.056 * side, -0.104, 0.430), (0.081 * side, -0.094, 0.439),
             (0.105 * side, -0.077, 0.45)], [(0.006, 0.005)] * 3,
            flat_axis_hint=(0, -1, 0),
        ))
    # A cluster of embroidered four-point stars echoes the hair pin.
    for i, (cx, z, r) in enumerate(((0.075, 0.533, 0.019), (0.099, 0.552, 0.009))):
        for axis in range(2):
            star = make_obj(f"_oc_star_{i}_{axis}", create_ellipsoid_bm(
                r * (0.33 if axis else 0.91), 0.0045, r * (1.2 if axis else 0.38),
                segs=10, rings=6), "Mat_Accent" if i == 0 else "Mat_White")
            star.location = Vector((cx, -0.110 + cx * cx * 2.9, z))
            star.rotation_euler = Euler((0, 0.23, 0.42))
            t_parts.append(star)
    # Bottom shorts hem
    t_parts.append(create_lathe_obj(
        "_oc_hem", [(0.134, 0.320), (0.148, 0.348), (0.142, 0.376)],
        16, "Mat_Bottom", scale_xy=(1.04, 0.79),
    ))
    for i, bz in enumerate((0.497, 0.448, 0.399)):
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
    hood = make_obj("_oh_hood", create_ellipsoid_bm(0.132, 0.085, 0.074, segs=16, rings=10), "Mat_Top")
    hood.location = Vector((0.0, 0.071, 0.596))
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
            f"_oh_str_{s}", "Mat_White",
            [(s * 0.032, -0.095, 0.624), (s * 0.036, -0.124, 0.565), (s * 0.034, -0.133, 0.508 + 0.009 * s)],
            [(0.0065, 0.0065), (0.006, 0.006), (0.0095, 0.0095)],
            samples_per_seg=2, sides=6,
        ))
    # Slanted pocket welts and a tiny letter patch echo the island postbox.
    for s in (-1, 1):
        t_parts.append(create_tapered_lock(
            f"_oh_welt_{s}", "Mat_Accent", [(s * 0.054, -0.138, 0.458),
            (s * 0.068, -0.138, 0.432), (s * 0.083, -0.135, 0.405)],
            [(0.004, 0.002)] * 3, flat_axis_hint=(0, -1, 0),
        ))
    t_parts.extend(envelope_badge("_oh_letter", (0, -0.139, 0.426), 0.60))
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
        v.co = Vector((v.co.x * 0.154, v.co.y * 0.017 - 0.112 + 0.018 * (v.co.x * 2) ** 2, v.co.z * 0.128 + 0.498))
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
    # The bib pocket has a turned top edge and a small contrasting tab.
    t_parts.append(rounded_patch("_oo_pocket", "Mat_Bottom", (0.088, 0.014, 0.059),
                                 (0.0, -0.120, 0.486), 0.010))
    t_parts.append(rounded_patch("_oo_pocket_edge", "Mat_Top", (0.086, 0.006, 0.007),
                                 (0.0, -0.129, 0.509), 0.002))
    t_parts.append(rounded_patch("_oo_tab", "Mat_Accent", (0.020, 0.007, 0.014),
                                 (0.022, -0.130, 0.493), 0.003))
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
    # Pressed knife pleats and two parallel stripes cut on the same bias.
    def pleated_skirt(name, mat, profile):
        panel = create_lathe_obj(name, profile, 96, mat, scale_xy=(1.04, 0.88),
                                 close_top=False, close_bottom=False)
        weights = []
        for v in panel.data.vertices:
            a = math.atan2(v.co.y / 0.88, v.co.x / 1.04)
            flare = max(0, (0.45 - v.co.z) / 0.18)
            fold = 16 * a + 0.48 * flare
            weights.append(math.cos(fold - 0.36) * (0.47 + 0.5 * flare))
            v.co.xy *= 1 + (0.013 + 0.042 * flare) * (math.cos(fold) + 0.37 * math.sin(2 * fold))
            v.co.z += flare * (0.003 * math.cos(fold) - 0.010 * math.sin(a) + 0.005 * math.cos(3 * a))
        if mat == "Mat_Bottom":
            set_fold_weights(panel, weights)
        t_parts.append(panel)

    pleated_skirt("_os_skirt", "Mat_Bottom",
                  [(0.181, 0.277), (0.198, 0.270), (0.200, 0.278), (0.178, 0.349),
                   (0.143, 0.433), (0.132, 0.451)])
    pleated_skirt("_os_line", "Mat_White", [(0.198, 0.291), (0.195, 0.300)])
    pleated_skirt("_os_line2", "Mat_White", [(0.193, 0.307), (0.192, 0.311)])
    t_parts.append(create_lathe_obj(
        "_os_band", [(0.148, 0.425), (0.144, 0.450), (0.140, 0.455)], 28,
        "Mat_Bottom", scale_xy=(1.04, 0.88),
    ))
    for s in (-1, 1):
        t_parts.append(make_obj("_os_stud", create_ellipsoid_bm(
            0.008, 0.005, 0.008, 10, 6, Vector((s * 0.052, -0.120, 0.440))), "Mat_Brass"))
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
    # Piped collar curves around the shoulders and under the bow.
    for side in (-1, 1):
        for mat, width, relief in [("Mat_Bottom", 0.021, 0), ("Mat_White", 0.0035, 0.008)]:
            t_parts.append(create_tapered_lock(
                f"_os_piping_{side}_{mat}", mat,
                [(side * x, -depth - relief, z) for x, depth, z in
                 [(0.102, 0.025, 0.621), (0.082, 0.080, 0.610),
                  (0.046, 0.103, 0.583), (0.008, 0.114, 0.567)]],
                [(width, width * 0.35)] * 4, flat_axis_hint=(0, -1, 0),
            ))
    # Crisp sailor ribbon bow seated cleanly flush on front of blouse
    t_parts.append(make_obj("_os_bowc", create_ellipsoid_bm(0.017, 0.016, 0.016, segs=8, rings=5, center=Vector((0.0, -0.130, 0.568))), "Mat_Accent"))
    for s in (1.0, -1.0):
        bl = make_obj(f"_os_bowl_{s}", create_ellipsoid_bm(0.032, 0.014, 0.022, segs=12, rings=8), "Mat_Accent")
        bl.location = Vector((s * 0.030, -0.124, 0.571))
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
    # Knit-in argyle diamonds follow the curvature of the vest front.
    vest = t_parts[1]
    for i in range(-1, 2):
        for label, mat, y, scale in [("frame", "Mat_White", 0.002, 1.0),
                                    ("inset", "Mat_Accent", 0.004, 0.74)]:
            patch = bmesh.new()
            rows = []
            for j in range(-5, 6):
                z = 0.455 + scale * j * 0.010
                half = max(0.0005, 0.035 * (1 - abs(j) / 5) * scale)
                row = []
                for k in (-1, -0.5, 0, 0.5, 1):
                    x = i * 0.073 + k * half
                    hit, pt, _, _ = vest.ray_cast(Vector((x, -0.21, z)), Vector((0, 1, 0)))
                    assert hit, "vest motif outside panel"
                    row.append(patch.verts.new(pt - Vector((0, y, 0))))
                rows.append(row)
            for lo, hi in zip(rows, rows[1:]):
                for k in range(4):
                    patch.faces.new((lo[k], lo[k+1], hi[k+1], hi[k]))
            t_parts.append(make_obj(f"_ov_{label}_{i}", patch, mat))
    outfits.append((
        "Vest",
        join_objects("Outfit_Vest_Torso", t_parts, PIVOT_TORSO),
        build_natural_arm("Outfit_Vest_ArmL", 1.0, "Mat_White", "Mat_Accent", short_sleeve=False),
        build_natural_arm("Outfit_Vest_ArmR", -1.0, "Mat_White", "Mat_Accent", short_sleeve=False),
        build_leg_shoe("Outfit_Vest_LegL", 1.0, shoe_mat="Mat_Shoe", sock_top=0.120, pant_mat="Mat_Bottom", pant_bottom=0.095),
        build_leg_shoe("Outfit_Vest_LegR", -1.0, shoe_mat="Mat_Shoe", sock_top=0.120, pant_mat="Mat_Bottom", pant_bottom=0.095),
    ))

    outfits.append(build_dress())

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
        v.co = Vector((v.co.x * 0.064, v.co.y * 0.014 - 0.130, v.co.z * 0.270 + 0.490))
    t_parts.append(make_obj("_oj_tee", tbm, "Mat_White", smooth=True, subsurf=0))
    for side in (-1, 1):
        for i in range(3):
            t_parts.append(make_obj(f"_oj_snap_{side}_{i}", create_ellipsoid_bm(
                0.008, 0.005, 0.008, segs=8, rings=5,
                center=Vector((side * 0.049, -0.118 + 0.006 * i, 0.415 + 0.068 * i))), "Mat_Brass"))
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

    outfits.append(build_postman())
    return outfits


# ─────────────────────────────────────────────────────────────────────────────
# 5. Head Accessories (tuned to HEAD_CENTER_LOCAL z=0.222, eye_z=0.181)
# ─────────────────────────────────────────────────────────────────────────────

def build_accessories(ref_head):
    accs = []

    # 1. Glasses (delicate round brass rims)
    parts = []
    gy, gz = -0.227, EYE_Z
    for s in (1.0, -1.0):
        gmat = Matrix.Translation(Vector((s * EYE_X, gy, gz))) @ Euler((math.pi * 0.5, 0.0, s * 0.22)).to_matrix().to_4x4()
        parts.append(create_torus_obj(f"_ag_rim_{s}", "Mat_Brass", 0.059, 0.0041, segs=32, sides=6, matrix=gmat))
        parts.append(create_tapered_lock(
            f"_ag_arm_{s}", "Mat_Brass",
            [(s * 0.142, gy + 0.013, gz), (s * 0.214, -0.085, gz + 0.005), (s * 0.226, 0.032, gz + 0.006)],
            [(0.0045, 0.0045)] * 3, samples_per_seg=2, sides=6,
        ))
    parts.append(create_tapered_lock(
        "_ag_bridge", "Mat_Brass",
        [(-0.025, gy - 0.012, gz + 0.004), (0.0, gy - 0.014, gz + 0.009), (0.025, gy - 0.012, gz + 0.004)],
        [(0.0045, 0.0045)] * 3, samples_per_seg=2, sides=6,
    ))
    obj = join_objects("Part_Acc_Glasses", parts, Vector((0, 0, 0)))
    obj.location = PIVOT_HEAD
    accs.append(obj)

    # 2. Beret
    parts = []
    b_xform = Matrix.Translation(Vector((0.021, -0.018, 0.454))) @ Euler((0.13, -0.17, 0.0)).to_matrix().to_4x4()
    bobj = make_obj("_ab_top", create_ellipsoid_bm(0.268, 0.266, 0.113, segs=28, rings=16), "Mat_AccPrimary")
    bobj.data.transform(b_xform)
    parts.append(bobj)
    parts.append(create_torus_obj("_ab_band", "Mat_AccTrim", 0.206, 0.016, segs=28, sides=8, matrix=b_xform @ Matrix.Translation(Vector((0, 0, -0.068)))))
    parts.append(create_tapered_lock("_ab_stem", "Mat_AccTrim", [(0.014, -0.022, 0.546), (0.034, -0.018, 0.584)], [(0.012, 0.012), (0.009, 0.009)], samples_per_seg=2, sides=6))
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
    # A narrow, rolled band carries the two star pins. Sink its ends under
    # the temple locks to fit both loose hair and tied-up styles.
    angles = [i * 0.125 for i in range(-11, 12)]
    def band_path(edge):
        return [((0.235 - 0.039 * (t / 1.375) ** 6) * math.sin(t),
                 -0.048 - 0.073 * math.cos(t) + edge,
                 0.222 + (0.248 + 0.013 * math.sin(2 * t) ** 2 + 0.45 * edge) * math.cos(t)) for t in angles]

    parts.append(create_tapered_lock(
        "_ah_band", "Mat_Bottom", band_path(0),
        [(0.004, 0.002), (0.021, 0.011), (0.024, 0.013), (0.021, 0.011), (0.004, 0.002)],
        samples_per_seg=2, sides=10,
    ))
    for edge in (-0.015, 0.015):
        parts.append(create_tapered_lock(
            "_ah_piping", "Mat_Leather", [(x, y, z + 0.007) for x, y, z in band_path(edge)],
            [(0.001, 0.001), (0.004, 0.004), (0.004, 0.004), (0.004, 0.004), (0.001, 0.001)],
            samples_per_seg=2, sides=6,
        ))
    for sign in (-1, 1):
        loop = make_obj("_ah_loop", create_ellipsoid_bm(0.031, 0.013, 0.016), "Mat_Top")
        loop.location = (-0.159 + sign * 0.018, -0.201 + sign * 0.002, 0.351 + sign * 0.024)
        loop.rotation_euler = Euler((-0.32, -0.93, -0.11))
        parts.append(loop)
    for i, (cx, cz, scale) in enumerate(((-0.156, 0.348, 1.24), (-0.181, 0.299, 0.67))):
        # Seat the pin on the fringe instead of embedding it in the scalp.
        p = Vector((cx, -math.sqrt(0.292 ** 2 - cx ** 2 - (cz - 0.222) ** 2), cz))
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
        star.rotation_euler = Euler((-0.32, 0.16, -0.52))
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

    # 7. Island post cap. Keep the visor above the brows from every camera angle.
    parts = [
        create_lathe_obj("_post_crown", [(0.215, 0.388), (0.248, 0.418), (0.267, 0.447),
                         (0.262, 0.495), (0.215, 0.543), (0.125, 0.563), (0.020, 0.568)],
                         36, "Mat_Top", subsurf=1),
        create_lathe_obj("_post_band", [(0.219, 0.365), (0.231, 0.374), (0.234, 0.407),
                         (0.230, 0.418)], 36, "Mat_Bottom"),
        create_lathe_obj("_post_edge", [(0.232, 0.398), (0.237, 0.401),
                         (0.236, 0.409)], 36, "Mat_Brass"),
        make_obj("_post_peak", create_ellipsoid_bm(0.214, 0.121, 0.018, segs=36, rings=10,
                 center=Vector((0.0, -0.193, 0.371))), "Mat_Bottom"),
        make_obj("_post_cap_button", create_ellipsoid_bm(0.032, 0.032, 0.014,
                 center=Vector((0.0, 0.0, 0.566))), "Mat_Brass"),
    ] + envelope_badge("_post_emblem", (0, -0.257, 0.465), 1.13)
    for side in (-1, 1):
        for i in range(2):
            parts.append(create_tapered_lock(
                f"_post_wing_{side}_{i}", "Mat_Brass",
                [(side * 0.061, -0.255, 0.472 - i * 0.021),
                 (side * (0.105 - 0.012 * i), -0.238, 0.487 - i * 0.027)],
                [(0.009, 0.006), (0.003, 0.004)], flat_axis_hint=(0, -1, 0),
            ))
    obj = join_objects("Part_Acc_Postcap", parts)
    obj.location = PIVOT_HEAD
    accs.append(obj)
    return accs


# ─────────────────────────────────────────────────────────────────────────────
# 6. Bright Porcelain AO Baking + Export + Verification + Preview Contact Sheet
# ─────────────────────────────────────────────────────────────────────────────

def verify_bob_profile(mesh, tree, ref_head):
    """Check the fitted mesh after crown lift, with the camera on either side."""
    width = 2 * max(abs(v.co.x) for v in mesh.vertices)
    height = max(v.co.z for v in mesh.vertices) - min(v.co.z for v in mesh.vertices)
    assert 0.92 < width / height < 1.10, f"Bob silhouette ratio: {width / height:.3f}"
    # Check the overlaps below the scalp cap. Sight lines through the
    # nape must hit hair all the way around, including at the panel joins.
    for z in (0.072, 0.105):
        for i in range(161):
            az = math.pi * i / 160
            ray = Vector((math.cos(az), math.sin(az), 0.0))
            hit = tree.ray_cast(Vector((0.0, 0.0, z)), ray)[0]
            assert hit is not None, f"Open seam in bob at z={z}, angle={az}"
    # Sight lines from the projected eye, nose and chin into the temple area.
    # A forward-swept lock can pass the width check yet hide the entire face.
    for side in (-1, 1):
        for x, z in ((EYE_X, EYE_Z), (0.103, 0.102), (0.0, 0.122), (0.0, 0.060)):
            pt, _ = project_to_head(ref_head, Vector((side * x, -0.25, z)), offset=0)
            hit = tree.ray_cast(pt, Vector((side, 0.0, 0.0)))[0]
            assert hit is None, f"Bob obscures profile at {pt}, hit {hit}"


def bake_fringe_shadows(head, hairs, ref_head):
    """A soft contact shadow for each haircut, in shared head-local space.

    Only short rays are used. A separate light in the renderer still handles
    changes of time, weather, camera and head direction.
    """
    samples = [Vector((0.0, -1.0, 0.85))] + [
        Vector((0.72 * math.cos(a), -1.0, 0.85 + 0.70 * math.sin(a)))
        for a in (math.tau * k / 12 for k in range(12))
    ]
    for i, hair in enumerate(hairs):
        mesh = hair.data
        tree = BVHTree.FromPolygons([v.co for v in mesh.vertices], [list(f.vertices) for f in mesh.polygons])
        if hair.name == "Part_Hair_Bob":
            verify_bob_profile(mesh, tree, ref_head)
        shadow = head.data.attributes.new(f"_FRINGE_{i}", "FLOAT", "POINT")
        shades = []
        for v in head.data.vertices:
            amount = 0.0
            if v.co.y < 0.0:
                start = v.co + v.normal * 0.002
                for ray in samples:
                    distance = tree.ray_cast(start, ray, 0.13)[3]
                    if distance is not None:
                        amount += 1 - (distance / 0.13) ** 2
            shades.append(amount / len(samples))
        shadow.data.foreach_set("value", shades)


def bake_vertex_ao(obj):
    mesh = obj.data
    # The tint is shared by all corners of a vertex. Write one attribute per
    # point in bulk to avoid recomputing vertex normals after each color edit.
    ca = mesh.color_attributes.new(name="Color", type="BYTE_COLOR", domain="POINT")
    zs = [v.co.z for v in mesh.vertices]
    z_min, z_max = min(zs), max(zs)
    span = max(0.05, z_max - z_min)
    floor_ao = 0.90 if obj.name.startswith(("Part_Head", "Part_Face")) else 0.86
    # Bake short-range contact shadows into each interchangeable part only.
    # Face overlays stay flat, without darkening neighbouring eye layers.
    tree = None
    if not obj.name.startswith("Part_Face"):
        tree = BVHTree.FromPolygons([v.co for v in mesh.vertices], [list(f.vertices) for f in mesh.polygons])
    directions = [(0.0, 0.0)] + [(math.sin(k * math.pi / 4), math.cos(k * math.pi / 4)) for k in range(8)]
    colors = []
    for v in mesh.vertices:
        h_t = min(1.0, (v.co.z - z_min) / span * 1.15)
        ao = floor_ao + (1.0 - floor_ao) * h_t
        ao *= 0.94 + 0.06 * max(0.0, v.normal.z * 0.5 + 0.5)
        ao = max(floor_ao, min(1.0, ao))
        if tree and v.normal.length_squared > 1e-5:
            normal = v.normal.copy()
            tangent = normal.orthogonal().normalized()
            bitangent = normal.cross(tangent)
            start = v.co + normal * 0.0018
            occlusion = 0.0
            for x, y in directions:
                ray = normal * 0.72 + tangent * x + bitangent * y
                distance = tree.ray_cast(start, ray, 0.065)[3]
                if distance is not None:
                    occlusion += (1 - distance / 0.065) ** 2
            ao *= 1.0 - 0.55 * occlusion / len(directions)
        # The skin of the neck belongs to the outfit, so the head is absent
        # from its local raycasts. Feather in the shadow under the jaw.
        if obj.name.endswith("_Torso") and v.co.z > 0.265 and v.co.xy.length < 0.055:
            ao *= 1.0 - 0.41 * min(1.0, (v.co.z - 0.265) / 0.055)
        colors.extend((ao, ao, ao, 1.0))
    ca.data.foreach_set("color", colors)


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
               "Part_Face_Sleepy", "Part_Face_Button", "Part_Face_Freckles", "Part_Hair_Bob", "Part_Hair_Fluffy",
               "Part_Hair_Buns", "Part_Hair_Ponytail", "Part_Hair_Parted", "Part_Hair_Long",
               "Part_Hair_Twintails", "Part_Hair_Wolf",
               "Part_Acc_Glasses", "Part_Acc_Beret", "Part_Acc_Sunhat", "Part_Acc_Hairpin",
               "Part_Acc_Catears", "Part_Acc_Headphones", "Part_Acc_Postcap"):
        assert nm in names, f"Missing {nm}"
    for o in ("Cardigan", "Hoodie", "Overalls", "Sailor", "Vest", "Dress", "Jacket", "Postman"):
        for p in ("Torso", "ArmL", "ArmR", "LegL", "LegR"):
            assert f"Outfit_{o}_{p}" in names, f"Missing Outfit_{o}_{p}"
    for n in nodes:
        name = n.get("name")
        if name == "Part_Head_Base":
            for prim in meshes[n["mesh"]]["primitives"]:
                assert all(f"_FRINGE_{i}" in prim["attributes"] for i in range(8)), name
        if name.startswith("Part_Hair_"):
            assert any("_COMB" in prim["attributes"] for prim in meshes[n["mesh"]]["primitives"]), name
        if name in ("Outfit_Dress_Torso", "Outfit_Dress_ArmL", "Outfit_Dress_ArmR",
                    "Outfit_Sailor_Torso", "Outfit_Hoodie_ArmL", "Outfit_Hoodie_ArmR"):
            assert all("_FOLD" in prim["attributes"] for prim in meshes[n["mesh"]]["primitives"]), name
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
        (0.54, -15, 7, 5, 6, 5, {"Mat_Hair": (0.22, 0.25, 0.34), "Mat_Top": (0.34, 0.50, 0.72), "Mat_Bottom": (0.28, 0.32, 0.40), "Mat_Accent": (0.94, 0.74, 0.36), "Mat_AccPrimary": (0.92, 0.78, 0.52), "Mat_AccTrim": (0.34, 0.50, 0.72), "Mat_EyeIris": (0.28, 0.62, 0.46), "Mat_IrisLight": (0.58, 0.88, 0.72), "Mat_Skin": (0.94, 0.76, 0.60)}),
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
            # Mirror the two rig scales used by render_chibi_character.
            body_scale = Vector((0.895, 0.95, 1.16))
            dup.location = src.location * body_scale
            if src in (t, al, ar, ll, lr):
                dup.scale = body_scale
            else:
                dup.location.z -= 0.009 * body_scale.z
                dup.scale = (0.826,) * 3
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
    for face in faces:
        bake_lid_depths(face, ref_head)
    hairs = build_hairs(ref_head)
    outfits = build_outfits()
    accs = build_accessories(ref_head)
    for obj in hairs + accs:
        if obj.name != "Part_Acc_Glasses":
            lift_crown(obj)
    export_objs = [head_base] + faces + hairs + accs
    for _, t, al, ar, ll, lr in outfits:
        export_objs += [t, al, ar, ll, lr]
    bake_fringe_shadows(head_base, hairs, ref_head)
    bpy.data.objects.remove(ref_head, do_unlink=True)
    for obj in export_objs:
        bake_vertex_ao(obj)
    export_glb(export_objs)
    verify_glb()
    if preview_path:
        render_preview(preview_path, head_base, faces, hairs, outfits, accs)


if __name__ == "__main__":
    main()
