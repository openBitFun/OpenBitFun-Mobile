"""Build plush-Bifang accessory kits for the companion skins.

Exports 4 named root meshes into:
  src/apps/mobile/ai-messenger/world-scene/assets/world_characters.glb

  - PlushAcc_Whale, PlushAcc_Dragon, PlushAcc_Scholar, PlushAcc_Starcat
    (local puffball space: center at (0, 0, 0), body radius R ≈ 0.30, facing +Z)

Run:
  /opt/homebrew/bin/blender --background --python scripts/blender/build_characters.py
"""

from __future__ import annotations

import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

REPO_ROOT = Path(__file__).resolve().parents[2]
OUT_PATH = REPO_ROOT / "src/apps/mobile/ai-messenger/world-scene/assets/world_characters.glb"

BASIS_T2B = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
BASIS_B2T = BASIS_T2B.transposed()


def rot_three_to_bl(rot_deg=(0.0, 0.0, 0.0)) -> Euler:
    r_t = Euler(
        (math.radians(rot_deg[0]), math.radians(rot_deg[1]), math.radians(rot_deg[2])),
        "XYZ",
    ).to_matrix().to_4x4()
    return (BASIS_T2B @ r_t @ BASIS_B2T).to_euler("XYZ")


def to_bl(tx: float, ty: float, tz: float) -> Vector:
    return Vector((tx, -tz, ty))


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def srgb_to_lin(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_rgba(h: int, alpha: float = 1.0):
    r = srgb_to_lin(((h >> 16) & 0xFF) / 255.0)
    g = srgb_to_lin(((h >> 8) & 0xFF) / 255.0)
    b = srgb_to_lin((h & 0xFF) / 255.0)
    return (r, g, b, alpha)


MATS: dict[str, bpy.types.Material] = {}


def make_mat(
    name: str,
    hex_col: int,
    rough: float = 0.55,
    metal: float = 0.0,
    emissive_hex: int | None = None,
    emissive_strength: float = 0.0,
):
    if name in MATS:
        return MATS[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is not None:
        bsdf.inputs["Base Color"].default_value = hex_to_rgba(hex_col)
        bsdf.inputs["Roughness"].default_value = rough
        bsdf.inputs["Metallic"].default_value = metal
        if emissive_hex is not None and emissive_strength > 0.0:
            bsdf.inputs["Emission Color"].default_value = hex_to_rgba(emissive_hex)
            bsdf.inputs["Emission Strength"].default_value = emissive_strength
    MATS[name] = mat
    return mat


def set_smooth(obj, smooth: bool = True):
    mesh = obj.data
    if hasattr(mesh, "polygons"):
        vals = [smooth] * len(mesh.polygons)
        mesh.polygons.foreach_set("use_smooth", vals)
        mesh.update()


def add_empty(name: str):
    e = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(e)
    return e


def add_ellipsoid(name, parent, tx, ty, tz, rx, ry, rz, mat, segs=18, rings=12, rot_deg=(0.0, 0.0, 0.0), smooth=True):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1.0)
    for v in bm.verts:
        v.co.x *= rx
        v.co.y *= rz
        v.co.z *= ry
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = to_bl(tx, ty, tz)
    obj.rotation_euler = rot_three_to_bl(rot_deg)
    obj.data.materials.append(mat)
    set_smooth(obj, smooth)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    return obj


def add_tapered_cyl(name, parent, tx, ty, tz, r_top, r_bot, h, mat, segs=18, rot_deg=(0.0, 0.0, 0.0), smooth=True):
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=r_bot,
        radius2=r_top,
        depth=h,
    )
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = to_bl(tx, ty, tz)
    obj.rotation_euler = rot_three_to_bl(rot_deg)
    obj.data.materials.append(mat)
    set_smooth(obj, smooth)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    return obj


def add_box(name, parent, tx, ty, tz, sx, sy, sz, mat, bevel=0.0, rot_deg=(0.0, 0.0, 0.0), smooth=False):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x *= sx
        v.co.y *= sz
        v.co.z *= sy
    if bevel > 0.0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect="EDGES", clamp_overlap=True)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = to_bl(tx, ty, tz)
    obj.rotation_euler = rot_three_to_bl(rot_deg)
    obj.data.materials.append(mat)
    set_smooth(obj, smooth)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    return obj


def add_torus(name, parent, tx, ty, tz, major_r, minor_r, mat, major_segs=20, minor_segs=8, rot_deg=(0.0, 0.0, 0.0), smooth=True):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major_r,
        minor_radius=minor_r,
        major_segments=major_segs,
        minor_segments=minor_segs,
        location=to_bl(tx, ty, tz),
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.rotation_euler = rot_three_to_bl(rot_deg)
    obj.data.materials.append(mat)
    set_smooth(obj, smooth)
    obj.parent = parent
    return obj


def add_swept_tube(name, parent, pts_three, radii, mat, sides=14, rib_amp=0.0, smooth=True):
    bm = bmesh.new()
    pts = [to_bl(*p) for p in pts_three]
    n = len(pts)
    tangents = []
    for i, p in enumerate(pts):
        if i == 0:
            t = (pts[1] - p).normalized()
        elif i == n - 1:
            t = (p - pts[-2]).normalized()
        else:
            t = (pts[i + 1] - pts[i - 1]).normalized()
        tangents.append(t)

    # Smooth parallel-transport frame along the curve so vertical bends never twist/pinch
    t0 = tangents[0]
    init_ref = Vector((0, 0, 1)) if abs(t0.z) < 0.85 else Vector((1, 0, 0))
    prev_n = (init_ref - t0 * init_ref.dot(t0)).normalized()

    rings = []
    for i, (p, t) in enumerate(zip(pts, tangents)):
        nm = prev_n - t * prev_n.dot(t)
        if nm.length < 1e-5:
            fallback = Vector((0, 0, 1)) if abs(t.z) < 0.85 else Vector((1, 0, 0))
            nm = fallback - t * fallback.dot(t)
        nm.normalize()
        b = t.cross(nm).normalized()
        prev_n = nm
        r = radii[i]
        if rib_amp > 0.0 and 0 < i < n - 1:
            r *= 1.0 + rib_amp * (1.0 if i % 2 == 0 else -0.55)
        ring = []
        for s in range(sides):
            a = (s / sides) * math.tau
            ring.append(bm.verts.new(p + (nm * math.cos(a) + b * math.sin(a)) * r))
        rings.append(ring)
    for i in range(n - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(sides):
            sn = (s + 1) % sides
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    set_smooth(obj, smooth)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    return obj


def add_star4(name, parent, tx, ty, tz, r_outer, r_inner, depth, mat, rot_deg=(0.0, 0.0, 0.0)):
    bm = bmesh.new()
    front = bm.verts.new((0.0, depth * 0.5, 0.0))
    back = bm.verts.new((0.0, -depth * 0.5, 0.0))
    ring = []
    for i in range(8):
        a = (i / 8.0) * math.tau
        rad = r_outer if i % 2 == 0 else r_inner
        ring.append(bm.verts.new((math.sin(a) * rad, 0.0, math.cos(a) * rad)))
    for i in range(8):
        ni = (i + 1) % 8
        bm.faces.new((front, ring[i], ring[ni]))
        bm.faces.new((back, ring[ni], ring[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = to_bl(tx, ty, tz)
    obj.rotation_euler = rot_three_to_bl(rot_deg)
    obj.data.materials.append(mat)
    set_smooth(obj, False)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    return obj


def add_winglet(name, parent, tx, ty, tz, side, mat, scale=1.0):
    bm = bmesh.new()
    pts_2d = [
        (0.0, 0.01),
        (0.045, 0.055),
        (0.11, 0.072),
        (0.145, 0.045),
        (0.125, 0.008),
        (0.095, -0.025),
        (0.055, -0.018),
        (0.018, -0.032),
    ]
    thickness = 0.011 * scale
    front = [bm.verts.new((side * x * scale, thickness, y * scale)) for (x, y) in pts_2d]
    back = [bm.verts.new((side * x * scale, -thickness, y * scale)) for (x, y) in pts_2d]
    bm.faces.new(front if side > 0 else front[::-1])
    bm.faces.new(back[::-1] if side > 0 else back)
    n = len(pts_2d)
    for i in range(n):
        ni = (i + 1) % n
        if side > 0:
            bm.faces.new((front[i], back[i], back[ni], front[ni]))
        else:
            bm.faces.new((front[ni], back[ni], back[i], front[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = to_bl(tx, ty, tz)
    obj.rotation_euler = Euler((0.0, 0.0, math.radians(-side * 18.0)), "XYZ")
    obj.data.materials.append(mat)
    set_smooth(obj, True)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    return obj


def join_group(empty_obj, target_name: str):
    meshes = [c for c in empty_obj.children if c.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        world_m = m.matrix_world.copy()
        m.parent = None
        m.matrix_world = world_m
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    joined = bpy.context.active_object
    joined.name = target_name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    bpy.data.objects.remove(empty_obj, do_unlink=True)
    return joined


# ---------------------------------------------------------------------------
# Plush-Bifang Accessory Kits (kept intact & crisp)
# ---------------------------------------------------------------------------
def build_plush_mats():
    return {
        "lace": make_mat("M_Lace", 0xFAF8FF, rough=0.58),
        "whale_blue": make_mat("M_WhaleBlue", 0x2058D2, rough=0.38),
        "whale_cyan": make_mat("M_WhaleCyan", 0x28C4F0, rough=0.32),
        "bow_aqua": make_mat("M_BowAqua", 0x22CBEF, rough=0.26),
        "horn_pearl": make_mat("M_HornPearl", 0xF2EEFA, rough=0.24),
        "silver": make_mat("M_Silver", 0xE2E7F4, rough=0.18, metal=0.92),
        "dragon_lilac": make_mat("M_DragonLilac", 0xDBD2F8, rough=0.42),
        "petal_orange": make_mat("M_PetalOrange", 0xEE712C, rough=0.40),
        "petal_deep": make_mat("M_PetalDeep", 0xC94C1E, rough=0.46),
        "gold": make_mat("M_Gold", 0xF6C956, rough=0.22, metal=0.82, emissive_hex=0xF6C956, emissive_strength=0.18),
        "ribbon_choc": make_mat("M_RibbonChoc", 0x5A3622, rough=0.50),
        "book_leather": make_mat("M_BookLeather", 0x6F4126, rough=0.55),
        "book_page": make_mat("M_BookPage", 0xFAF0DC, rough=0.72),
        "cat_blue": make_mat("M_CatBlue", 0x7A8BF7, rough=0.52),
        "cat_pink": make_mat("M_CatPink", 0xF69ED6, rough=0.46),
        "cat_ear_in": make_mat("M_CatEarIn", 0xFABBE2, rough=0.62),
        "star_cyan": make_mat("M_StarCyan", 0x8EF0FF, rough=0.16, emissive_hex=0x8EF0FF, emissive_strength=0.35),
        "star_pink": make_mat("M_StarPink", 0xFFB0DE, rough=0.18, emissive_hex=0xFFB0DE, emissive_strength=0.30),
    }


def build_plush_kits(m):
    p_whale = add_empty("PlushAcc_Whale")
    for i in range(14):
        t = i / 13.0
        a = (t - 0.5) * 1.56
        add_ellipsoid(
            f"WhaleLace_{i}", p_whale,
            math.sin(a) * 0.225, 0.25 + (math.cos(a) - 0.52) * 0.14, 0.11 + 0.04 * math.cos(a * 0.8),
            0.036, 0.044, 0.018, m["lace"], segs=10, rings=6, rot_deg=(12.0, 0.0, -math.degrees(a)),
        )
    bx, by, bz = 0.135, 0.275, 0.165
    for s in (-1.0, 1.0):
        add_ellipsoid(f"WhaleBowLoop_{s}", p_whale, bx + s * 0.034, by, bz, 0.042, 0.028, 0.020, m["bow_aqua"], segs=10, rings=8, rot_deg=(0.0, 0.0, -18.0 + s * 14.0))
        add_tapered_cyl(f"WhaleBowTail_{s}", p_whale, bx + s * 0.022, by - 0.042, bz - 0.005, 0.010, 0.018, 0.055, m["bow_aqua"], segs=8, rot_deg=(0.0, 0.0, -14.0 - s * 24.0))
    add_ellipsoid("WhaleBowKnot", p_whale, bx, by, bz + 0.008, 0.018, 0.018, 0.018, m["whale_cyan"], segs=8, rings=6)
    add_swept_tube("WhaleTailStem", p_whale, [(-0.21, -0.05, -0.07), (-0.32, -0.03, -0.11), (-0.40, 0.04, -0.12), (-0.42, 0.12, -0.11)], [0.068, 0.050, 0.034, 0.022], m["whale_blue"], sides=14)
    for s in (-1.0, 1.0):
        add_ellipsoid(f"WhaleFluke_{s}", p_whale, -0.42 + s * 0.055, 0.14, -0.11, 0.068, 0.022, 0.028, m["whale_cyan"], segs=12, rings=8, rot_deg=(12.0, s * 18.0, -s * 32.0))
    join_group(p_whale, "PlushAcc_Whale")

    p_dragon = add_empty("PlushAcc_Dragon")
    for s in (-1.0, 1.0):
        add_swept_tube(f"DragonHorn_{s}", p_dragon, [(s * 0.125, 0.19, 0.03), (s * 0.165, 0.265, 0.015), (s * 0.185, 0.335, -0.005), (s * 0.155, 0.405, 0.015), (s * 0.115, 0.455, 0.050)], [0.044, 0.036, 0.028, 0.019, 0.008], m["horn_pearl"], sides=12, rib_amp=0.14)
        add_winglet(f"DragonWing_{s}", p_dragon, s * 0.25, 0.03, -0.06, s, m["dragon_lilac"], scale=1.0)
    add_torus("DragonKnotA", p_dragon, 0.145, 0.145, 0.205, 0.032, 0.009, m["silver"], major_segs=16, minor_segs=6, rot_deg=(90.0, 0.0, 0.0))
    add_torus("DragonKnotB", p_dragon, 0.145, 0.145, 0.205, 0.032, 0.009, m["silver"], major_segs=16, minor_segs=6, rot_deg=(90.0, 0.0, 62.0))
    join_group(p_dragon, "PlushAcc_Dragon")

    p_scholar = add_empty("PlushAcc_Scholar")
    fx, fy, fz = -0.14, 0.19, 0.17
    for i in range(10):
        a = (i / 10.0) * math.tau
        add_ellipsoid(f"FP_{i}", p_scholar, fx + math.cos(a) * 0.046, fy + math.sin(a) * 0.046, fz, 0.036, 0.019, 0.013, m["petal_orange"], segs=8, rings=6, rot_deg=(18.0, 0.0, math.degrees(a)))
    for i in range(5):
        a = (i / 5.0) * math.tau + 0.3
        add_ellipsoid(f"FPI_{i}", p_scholar, fx + math.cos(a) * 0.026, fy + math.sin(a) * 0.026, fz + 0.010, 0.022, 0.014, 0.011, m["petal_deep"], segs=8, rings=6, rot_deg=(18.0, 0.0, math.degrees(a)))
    add_ellipsoid("FC", p_scholar, fx, fy, fz + 0.016, 0.022, 0.022, 0.016, m["gold"], segs=10, rings=8)
    for i, ang in enumerate((-22.0, 14.0)):
        rx = fx + (-0.022 if i == 0 else 0.012)
        add_box(f"Rib_{i}", p_scholar, rx, fy - 0.078, fz - 0.004, 0.022, 0.086, 0.009, m["ribbon_choc"], bevel=0.002, rot_deg=(0.0, 0.0, ang), smooth=True)
        add_tapered_cyl(f"Tas_{i}", p_scholar, rx - 0.012 * (1 if i == 0 else -1), fy - 0.126, fz - 0.002, 0.006, 0.014, 0.028, m["gold"], segs=8)
    add_box("BkC", p_scholar, -0.20, -0.10, 0.16, 0.095, 0.125, 0.028, m["book_leather"], bevel=0.004, rot_deg=(8.0, 22.0, 14.0), smooth=True)
    add_box("BkP", p_scholar, -0.194, -0.102, 0.162, 0.082, 0.112, 0.019, m["book_page"], bevel=0.002, rot_deg=(8.0, 22.0, 14.0), smooth=False)
    add_star4("BkS", p_scholar, -0.196, -0.098, 0.178, 0.028, 0.010, 0.008, m["gold"], rot_deg=(8.0, 22.0, 14.0))
    join_group(p_scholar, "PlushAcc_Scholar")

    p_starcat = add_empty("PlushAcc_Starcat")
    for s in (-1.0, 1.0):
        add_tapered_cyl(f"CE_{s}", p_starcat, s * 0.19, 0.31, 0.03, 0.024, 0.105, 0.20, m["cat_blue"], segs=14, rot_deg=(-8.0, 0.0, -s * 22.0))
        add_ellipsoid(f"CET_{s}", p_starcat, s * 0.228, 0.402, 0.020, 0.028, 0.028, 0.024, m["cat_blue"], segs=10, rings=8)
        add_ellipsoid(f"CEI_{s}", p_starcat, s * 0.19, 0.30, 0.088, 0.052, 0.068, 0.018, m["cat_ear_in"], segs=10, rings=8, rot_deg=(-8.0, 0.0, -s * 22.0))
    add_star4("SC1", p_starcat, 0.20, 0.18, 0.255, 0.072, 0.024, 0.022, m["star_cyan"], rot_deg=(12.0, -14.0, 12.0))
    add_star4("SC2", p_starcat, 0.20, 0.18, 0.262, 0.048, 0.018, 0.024, m["star_pink"], rot_deg=(12.0, -14.0, 12.0))
    add_star4("SC3", p_starcat, 0.275, 0.125, 0.225, 0.032, 0.011, 0.014, m["star_pink"], rot_deg=(8.0, -22.0, -18.0))
    add_swept_tube(
        "CatTail",
        p_starcat,
        [
            (0.22, -0.10, -0.10),
            (0.31, -0.11, -0.09),
            (0.39, -0.07, -0.07),
            (0.44, 0.00, -0.05),
            (0.45, 0.08, -0.04),
            (0.42, 0.15, -0.03),
            (0.37, 0.19, -0.03),
            (0.32, 0.19, -0.04),
        ],
        [0.046, 0.048, 0.049, 0.048, 0.046, 0.044, 0.042, 0.038],
        m["cat_pink"],
        sides=14,
    )
    add_ellipsoid("CatTailTip", p_starcat, 0.32, 0.19, -0.04, 0.040, 0.040, 0.040, m["cat_pink"], segs=12, rings=8)
    join_group(p_starcat, "PlushAcc_Starcat")


def main():
    reset_scene()
    build_plush_kits(build_plush_mats())

    total_verts = 0
    total_tris = 0
    for obj in bpy.data.objects:
        if obj.type == "MESH":
            v = len(obj.data.vertices)
            t = sum(max(0, len(p.vertices) - 2) for p in obj.data.polygons)
            total_verts += v
            total_tris += t
            print(f"[build_characters] {obj.name}: {v} verts, {t} tris")

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT_PATH),
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
    )
    kb = OUT_PATH.stat().st_size / 1024.0
    print(f"[build_characters] Exported {OUT_PATH} ({kb:.1f} KB, {total_verts} verts, {total_tris} tris)")


if __name__ == "__main__":
    main()
