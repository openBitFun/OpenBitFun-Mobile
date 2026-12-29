#!/usr/bin/env python3
"""
Build the upgraded stylized designer-toy 3D open-world island ("Bifang World Island")
with:
  - Architectural craft (eaves, rafters, stone chimney, glowing arched window, knee-braces)
  - Built-in reading terrace, two-cup tea setting, studio chairs and keyboards
  - Draped festoon fairy string lights around the central plaza
  - Organic branching trees with multi-puff crowns, bushes, and moored wooden rowboat
  - World-space box-projected UVs (TEXCOORD_0)
  - BVHTree hemisphere raycast Vertex-Color Ambient Occlusion (COLOR_0)

Output:
  src/apps/mobile/ai-messenger/world-scene/assets/world_island.glb
"""

import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent
OUT_DIR = REPO_ROOT / "src/apps/mobile/ai-messenger/world-scene/assets"
OUT_DIR.mkdir(parents=True, exist_ok=True)
OUT_GLB = OUT_DIR / "world_island.glb"

EMISSIVE_OR_GLASS = {"M_GlassTint", "M_LanternGlow", "M_HoloAccent", "M_WindowGlow"}


# ---------------------------------------------------------------------------
# Coordinate helpers: Three.js Y-up (tx, ty, tz) <-> Blender Z-up (bx, by, bz)
# glTF export with export_yup=True maps Blender (X, Y, Z) -> Three.js (X, Z, -Y)
# ---------------------------------------------------------------------------
def to_bl(tx: float, ty: float, tz: float) -> Vector:
    return Vector((tx, -tz, ty))


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def sample_terrain_y(x: float, z: float) -> float:
    """Analytical island height matching engine/NavWorld.ts identically."""
    r = math.hypot(x, z)
    angle = math.atan2(z, x)
    shore_warp = 0.35 * math.sin(angle * 3.0 + 0.6) + 0.22 * math.cos(angle * 5.0 - 0.8)
    eff_r = r + shore_warp

    cabin_d = math.hypot(x - (-4.6), z - (-4.0))
    studio_d = math.hypot(x - 4.8, z - (-3.6))
    cabin_t = 1.0 - smoothstep(3.15, 4.15, cabin_d)
    studio_t = 1.0 - smoothstep(3.45, 4.55, studio_d)
    terrace = max(cabin_t, studio_t) * 0.28

    garden_t = 0.0
    if z > 2.4:
        plaza_clear = smoothstep(4.2, 6.2, r)
        garden_t = 0.04 * plaza_clear * (0.5 + 0.5 * math.sin(x * 0.45) * math.cos(z * 0.35))

    rim_drop = smoothstep(10.8, 12.6, eff_r) * 0.34
    cliff_drop = smoothstep(12.2, 15.0, eff_r) * 1.15

    if abs(x) < 1.55 and z > 7.4 and z < 12.2:
        pier_blend = 1.0 - smoothstep(1.15, 1.55, abs(x))
        base = terrace + garden_t - rim_drop - cliff_drop
        return base * (1.0 - pier_blend * smoothstep(7.4, 8.2, z)) + (-0.12) * (pier_blend * smoothstep(7.4, 8.2, z))

    return terrace + garden_t - rim_drop - cliff_drop


# ---------------------------------------------------------------------------
# Material library (semantic names for dual-theme runtime retinting)
# ---------------------------------------------------------------------------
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
    make_mat("M_GlassTint", "#b4e3f2", roughness=0.14, metallic=0.08, alpha=0.38)
    make_mat("M_DeskSurface", "#e6d4ba", roughness=0.58)
    make_mat("M_MonitorFrame", "#333f52", roughness=0.38, metallic=0.45)
    make_mat("M_FabricAccent", "#46948c", roughness=0.88)
    make_mat("M_CoralCanvas", "#d9583f", roughness=0.92)
    make_mat("M_IvoryCanvas", "#fff0cc", roughness=0.92)
    make_mat("M_GlazedTeal", "#206e73", roughness=0.29)
    make_mat("M_HoneyOak", "#bd7d47", roughness=0.44)
    make_mat("M_Clay", "#bc523b", roughness=0.59)
    make_mat("M_Marigold", "#ffb541", roughness=0.52)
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


def apply_bevel(obj, width=0.025, segments=1):
    mod = obj.modifiers.new("Bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(32)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def add_box(name, tx, ty, tz, sx, sy, sz, mat_name, bevel=0.02, rot_y_deg=0.0, rot_x_deg=0.0, rot_z_deg=0.0, parent=None, smooth=False):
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
    if parent:
        obj.parent = parent
    return obj


def add_cyl(name, tx, ty, tz, r_top, r_bot, h, mat_name, segs=16, rot_y_deg=0.0, rot_x_deg=0.0, rot_z_deg=0.0, parent=None, smooth=True, bevel=0.01):
    bpy.ops.mesh.primitive_cone_add(
        vertices=segs,
        radius1=r_bot,
        radius2=r_top,
        depth=h,
        location=to_bl(tx, ty, tz),
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.rotation_euler = Euler((math.radians(rot_x_deg), math.radians(rot_z_deg), math.radians(rot_y_deg)), "XYZ")
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel > 0.0:
        apply_bevel(obj, width=min(bevel, h * 0.25), segments=1)
    obj.data.materials.clear()
    obj.data.materials.append(MATS[mat_name])
    set_smooth(obj, smooth)
    if parent:
        obj.parent = parent
    return obj


def add_sphere(name, tx, ty, tz, rx, ry, rz, mat_name, segs=12, rings=8, parent=None, smooth=True):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=1.0, location=to_bl(tx, ty, tz))
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (rx, rz, ry)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    obj.data.materials.clear()
    obj.data.materials.append(MATS[mat_name])
    set_smooth(obj, smooth)
    if parent:
        obj.parent = parent
    return obj


def add_puff(name, tx, ty, tz, rx, ry, rz, mat_name, segs=10, rings=6, warp_seed=0.0, warp_amp=0.09, parent=None, smooth=True):
    """Smooth organic foliage puff using warped UV sphere (~1/3 tris of subdiv=2 ico)."""
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=rings, radius=1.0, location=to_bl(tx, ty, tz))
    obj = bpy.context.active_object
    obj.name = name
    for v in obj.data.vertices:
        n = 1.0 + warp_amp * math.sin(v.co.x * 3.1 + warp_seed) * math.cos(v.co.y * 2.7 - warp_seed)
        n += (warp_amp * 0.55) * math.sin(v.co.z * 3.8 + warp_seed * 1.7)
        v.co.x *= rx * n
        v.co.y *= rz * n
        v.co.z *= ry * n
    obj.data.update()
    obj.data.materials.clear()
    obj.data.materials.append(MATS[mat_name])
    set_smooth(obj, smooth)
    if parent:
        obj.parent = parent
    return obj


def add_ico(name, tx, ty, tz, rx, ry, rz, mat_name, subdiv=2, warp_seed=0.0, warp_amp=0.14, parent=None, smooth=False):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdiv, radius=1.0, location=to_bl(tx, ty, tz))
    obj = bpy.context.active_object
    obj.name = name
    if warp_seed != 0.0:
        for v in obj.data.vertices:
            n = 1.0 + warp_amp * math.sin(v.co.x * 3.1 + warp_seed) * math.cos(v.co.y * 2.7 - warp_seed)
            n += (warp_amp * 0.55) * math.sin(v.co.z * 3.8 + warp_seed * 1.7)
            v.co.x *= rx * n
            v.co.y *= rz * n
            v.co.z *= ry * n
        obj.data.update()
    else:
        obj.scale = (rx, rz, ry)
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    obj.data.materials.clear()
    obj.data.materials.append(MATS[mat_name])
    set_smooth(obj, smooth)
    if parent:
        obj.parent = parent
    return obj


def add_tube_curve(name, pts_three, radius_start, radius_end, mat_name, sides=7, parent=None, smooth=True):
    bm = bmesh.new()
    rings = []
    n = len(pts_three)
    for i, pt in enumerate(pts_three):
        p = to_bl(*pt)
        if i == 0:
            tangent = (to_bl(*pts_three[1]) - p).normalized()
        elif i == n - 1:
            tangent = (p - to_bl(*pts_three[-2])).normalized()
        else:
            tangent = (to_bl(*pts_three[i + 1]) - to_bl(*pts_three[i - 1])).normalized()
        ref = Vector((0, 0, 1)) if abs(tangent.z) < 0.92 else Vector((1, 0, 0))
        binorm = tangent.cross(ref).normalized()
        norm = binorm.cross(tangent).normalized()
        t = i / max(1, n - 1)
        r = radius_start + (radius_end - radius_start) * t
        ring = []
        for s in range(sides):
            a = (s / sides) * math.tau
            v = bm.verts.new(p + (norm * math.cos(a) + binorm * math.sin(a)) * r)
            ring.append(v)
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
    set_smooth(obj, smooth)
    if parent:
        obj.parent = parent
    return obj


def make_empty(name, tx=0.0, ty=0.0, tz=0.0):
    emp = bpy.data.objects.new(name, None)
    emp.location = to_bl(tx, ty, tz)
    bpy.context.collection.objects.link(emp)
    return emp


def add_torus(name, tx, ty, tz, major_r, minor_r, mat_name, major_segs=32, minor_segs=10, rot_x_deg=0.0, rot_y_deg=0.0, rot_z_deg=0.0, parent=None, smooth=True):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major_r,
        minor_radius=minor_r,
        major_segments=major_segs,
        minor_segments=minor_segs,
        location=to_bl(tx, ty, tz),
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.rotation_euler = Euler((math.radians(rot_x_deg), math.radians(rot_z_deg), math.radians(rot_y_deg)), "XYZ")
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    obj.data.materials.clear()
    obj.data.materials.append(MATS[mat_name])
    set_smooth(obj, smooth)
    if parent:
        obj.parent = parent
    return obj


def join_children_preserve_empty(empty_obj, target_name, pivot_three=None):
    meshes = [c for c in empty_obj.children if c.type == "MESH"]
    if not meshes:
        return None
    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    joined = bpy.context.active_object
    joined.name = target_name
    joined.parent = None
    bpy.data.objects.remove(empty_obj, do_unlink=True)
    if pivot_three is not None:
        pivot_bl = to_bl(*pivot_three)
        offset = joined.location - pivot_bl
        for v in joined.data.vertices:
            v.co += offset
        joined.data.update()
        joined.location = pivot_bl
    joined.name = target_name
    return joined



# ---------------------------------------------------------------------------
# Terrain mesh
# ---------------------------------------------------------------------------
def build_island_terrain():
    bm = bmesh.new()
    rings = 20
    segs = 48
    max_r = 15.6

    center_v = bm.verts.new(to_bl(0.0, sample_terrain_y(0.0, 0.0), 0.0))
    ring_verts = []
    for ri in range(1, rings + 1):
        rr = (ri / rings) * max_r
        row = []
        for si in range(segs):
            ang = (si / segs) * math.tau
            tx = math.cos(ang) * rr
            tz = math.sin(ang) * rr
            ty = sample_terrain_y(tx, tz)
            row.append(bm.verts.new(to_bl(tx, ty, tz)))
        ring_verts.append(row)

    under_center = bm.verts.new(to_bl(0.0, -2.2, 0.0))

    def face_mat(verts):
        avg_y = sum(v.co.z for v in verts) / len(verts)
        avg_r = sum(math.hypot(v.co.x, v.co.y) for v in verts) / len(verts)
        if avg_y < -0.58:
            return 2
        if avg_r > 10.6 or avg_y < -0.09:
            return 1
        return 0

    for si in range(segs):
        v1 = ring_verts[0][si]
        v2 = ring_verts[0][(si + 1) % segs]
        f = bm.faces.new((center_v, v2, v1))
        f.material_index = face_mat([center_v, v1, v2])

    for ri in range(rings - 1):
        for si in range(segs):
            sn = (si + 1) % segs
            v00 = ring_verts[ri][si]
            v01 = ring_verts[ri][sn]
            v11 = ring_verts[ri + 1][sn]
            v10 = ring_verts[ri + 1][si]
            f = bm.faces.new((v00, v01, v11, v10))
            f.material_index = face_mat([v00, v01, v11, v10])

    outer = ring_verts[-1]
    for si in range(segs):
        v1 = outer[si]
        v2 = outer[(si + 1) % segs]
        f = bm.faces.new((v1, v2, under_center))
        f.material_index = 2

    bm.normal_update()
    mesh = bpy.data.meshes.new("IslandTerrainMesh")
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new("Terrain_Island", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(MATS["M_Grass"])
    obj.data.materials.append(MATS["M_Sand"])
    obj.data.materials.append(MATS["M_Cliff"])
    set_smooth(obj, True)
    return obj


# ---------------------------------------------------------------------------
# Central Plaza, Terraces, Paths, Coastal Pier & Moored Rowboat
# ---------------------------------------------------------------------------
def add_inlay(name, root, vertices, faces, material):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([to_bl(*p) for p in vertices], [], faces)
    mesh.materials.append(MATS[material])
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.parent = root
    return obj


def build_wind_rose(root):
    """Flush plaza inlay. The four long points mark north, east, south and west."""
    def point(angle, radius, y):
        return (radius * math.cos(angle), y, -radius * math.sin(angle))

    def ring(name, inner, outer, y, materials, count=64):
        for k, material in enumerate(materials):
            vertices, faces = [], []
            for i in range(k, count, len(materials)):
                j = len(vertices)
                a, b = math.tau * i / count, math.tau * (i + 1) / count
                vertices.extend([point(a, inner, y), point(a, outer, y),
                                 point(b, outer, y), point(b, inner, y)])
                faces.append((j, j+1, j+2, j+3))
            add_inlay(name, root, vertices, faces, material)

    add_cyl("Plaza_Dial", 0, 0.040, 0, 2.29, 2.29, 0.016, "M_GlazedTeal", segs=64,
            parent=root, smooth=False, bevel=0)
    ring("Plaza_Edge", 2.23, 2.29, 0.051, ["M_MetalTrim"])
    ring("Plaza_Checks", 2.01, 2.18, 0.051, ["M_Clay", "M_PlasterWall"])
    ring("Plaza_Bead", 1.92, 1.97, 0.051, ["M_DeskSurface"])
    ring("Plaza_Face", 0.91, 1.88, 0.051, ["M_PlasterWall"])
    ring("Plaza_Inner", 0.98, 1.02, 0.053, ["M_MetalTrim"])
    for side, material in [(-1, "M_Marigold"), (1, "M_Clay")]:
        vertices, faces = [], []
        for i in range(8):
            a = i * math.pi / 4
            tip = 1.78 if i % 2 == 0 else 1.22
            j = len(vertices)
            vertices.extend([point(a, 0, 0.056), point(a, tip, 0.056),
                             point(a + side * math.pi / 8, 0.49, 0.056)])
            faces.append((j, j + 1, j + 2) if side > 0 else (j, j + 2, j + 1))
        add_inlay("Plaza_Rose", root, vertices, faces, material)
    add_cyl("Plaza_Boss", 0, 0.055, 0, 0.24, 0.26, 0.010, "M_MetalTrim",
            segs=24, parent=root, smooth=False, bevel=0)
    add_cyl("Plaza_Enamel", 0, 0.060, 0, 0.17, 0.17, 0.006, "M_GlazedTeal",
            segs=24, parent=root, smooth=False, bevel=0)


def build_plaza_and_paths():
    root = make_empty("PlazaAndPaths")

    add_cyl("Plaza_Base", 0.0, 0.012, 0.0, 4.95, 5.15, 0.06, "M_PlazaStone", segs=32, parent=root, smooth=False, bevel=0.018)
    build_wind_rose(root)

    cy = 0.28
    add_cyl("Cabin_Deck", -4.6, cy - 0.14, -4.0, 3.25, 3.45, 0.32, "M_WoodWarm", segs=28, parent=root, smooth=False, bevel=0.03)
    add_cyl("Cabin_DeckRim", -4.6, cy - 0.26, -4.0, 3.48, 3.60, 0.14, "M_WoodDark", segs=28, parent=root, smooth=False, bevel=0.02)

    add_cyl("Studio_Deck", 4.8, cy - 0.14, -3.6, 3.65, 3.85, 0.32, "M_PlazaStone", segs=28, parent=root, smooth=False, bevel=0.03)
    add_cyl("Studio_DeckTrim", 4.8, cy - 0.25, -3.6, 3.88, 3.98, 0.12, "M_MetalTrim", segs=28, parent=root, smooth=False, bevel=0.015)
    # Recessed warm wood floor inlay under Studio workstations
    add_box("Studio_Inlay", 4.8, cy + 0.02, -3.6, 4.35, 0.025, 3.95, "M_WoodWarm", bevel=0.02, parent=root)

    def stones_between(prefix, pts, rx=0.52, rz=0.38):
        for i, (px, pz, ry) in enumerate(pts):
            py = sample_terrain_y(px, pz) + 0.018
            add_box(f"{prefix}_{i}", px, py, pz, rx * 2, 0.07, rz * 2, "M_PathStone", bevel=0.03, rot_y_deg=ry, parent=root)

    stones_between("Path_Garden", [(-1.60, 5.55, 14), (-0.78, 6.78, -14), (-0.32, 7.25, -18), (0.0, 7.55, 2)], 0.40, 0.30)
    stones_between("Path_Radio", [(-5.55, 1.25, 18), (-6.15, 1.55, 14)], 0.36, 0.28)
    stones_between("Path_Arcade", [(5.55, 1.35, -18), (6.15, 1.65, -14)], 0.36, 0.28)

    # Southern Wooden Coastal Pier
    pier_y = 0.14
    for i in range(13):
        pz = 7.82 + i * 0.32
        add_box(f"Pier_Plank_{i}", 0.0, pier_y - 0.035, pz, 2.34, 0.07, 0.27, "M_WoodWarm" if i % 2 == 0 else "M_HoneyOak", bevel=0.0, parent=root)
    for sx in (-0.98, 0.98):
        add_box(f"Pier_Beam_{sx:.1f}", sx, pier_y - 0.12, 9.85, 0.16, 0.12, 4.10, "M_WoodDark", bevel=0.01, parent=root)
        for pz in (8.2, 9.8, 11.45):
            add_cyl(f"Pier_Post_{sx:.1f}_{pz:.1f}", sx, -0.35, pz, 0.11, 0.12, 1.65, "M_WoodDark", segs=10, parent=root, bevel=0.0)
            add_cyl(f"Pier_Cap_{sx:.1f}_{pz:.1f}", sx, 0.50, pz, 0.13, 0.13, 0.08, "M_MetalTrim", segs=10, parent=root, bevel=0.01)
        # Draped rope along pier bollards
        add_tube_curve(f"Pier_Rope_{sx:.1f}", [
            (sx, 0.40, 8.2), (sx, 0.28, 9.0), (sx, 0.40, 9.8), (sx, 0.28, 10.6), (sx, 0.40, 11.45),
        ], 0.025, 0.025, "M_Sand", sides=6, parent=root)
        add_sphere(f"Pier_Lantern_{sx:.1f}", sx, 0.65, 11.45, 0.11, 0.13, 0.11, "M_LanternGlow", segs=10, rings=8, parent=root)

    # Stylized moored wooden rowboat next to southern pier (kept as standalone Prop_Rowboat for gentle bobbing)
    # The shoreline extends beyond the end of the pier. Moor the hull in the cove.
    bx, by, bz = 1.53, -0.26, 13.90
    add_tube_curve("Boat_Rope", [(0.98, 0.32, 11.45), (1.21, 0.08, 12.14),
                   (bx, by + 0.21, bz - 1.10)], 0.022, 0.022, "M_Sand", sides=6, parent=root)
    join_children_preserve_empty(root, "Env_PlazaAndPaths")

    boat_root = make_empty("Prop_Rowboat")
    add_cyl("Boat_Hull", bx, by - 0.01, bz, 0.59, 0.39, 0.42, "M_GlazedTeal", segs=20,
            parent=boat_root, smooth=False, bevel=0.04).scale.y = 2.0
    rim = add_torus("Boat_Rim", bx, by + 0.18, bz, 0.575, 0.055, "M_HoneyOak",
                    major_segs=24, minor_segs=6, parent=boat_root)
    rim.scale.y = 2.0
    # Bake the oval before joining so the pivot and rocking animation remain in meters.
    bpy.ops.object.select_all(action="DESELECT")
    for obj in boat_root.children:
        obj.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    for side in (-1, 1):
        add_box("Boat_Bench", bx, by + 0.235, bz + side * 0.42, 1.06, 0.06, 0.235,
                "M_DeskSurface", bevel=0.018, parent=boat_root)
    add_torus("Boat_Buoy", bx, by + 0.286, bz + 0.44, 0.195, 0.055, "M_Clay",
              major_segs=16, minor_segs=6, parent=boat_root)
    for side in (-1, 1):
        add_box("Boat_Band", bx + side * 0.193, by + 0.287, bz + 0.44,
                0.12, 0.118, 0.090, "M_PlasterWall", bevel=0.023, parent=boat_root)
    join_children_preserve_empty(boat_root, "Prop_Rowboat", pivot_three=(bx, by, bz))


# ---------------------------------------------------------------------------
# Upgraded Cozy Cabin Pavilion (eaves, rafters, shutters, chimney, upholstered settle)
# ---------------------------------------------------------------------------
def flower_patch(root, x, y, z, radius, seed):
    """Low groundcover with cupped, five-lobed flowers. Keep paths clear at eye level."""
    add_puff("Bed_Leaves", x, y, z, radius, 0.46 * radius, radius * 0.87, "M_FoliageA",
             segs=8, rings=5, warp_seed=seed, parent=root)
    add_puff("Bed_Tips", x + radius * 0.4, y + radius * 0.14, z, radius * 0.66,
             radius * 0.43, radius * 0.63, "M_FoliageB", segs=7, rings=4, warp_seed=seed+4, parent=root)
    for j in range(4):
        angle = seed + j * 2.4
        cx = x + math.cos(angle) * radius * 0.53
        cz = z + math.sin(angle) * radius * 0.48
        cy = y + radius * (0.48 + 0.13 * math.cos(angle))
        size = 0.21 * radius
        verts = [(cx, cy, cz)]
        for k in range(15):
            a = angle + math.tau * k / 15
            r = size * (0.48 if k % 3 == 0 else 1)
            verts.append((cx + r * math.cos(a), cy + r * (0.26 - 0.56 * math.sin(a)),
                          cz + r * math.sin(a)))
        faces = [(0, 1 + (k+1) % 15, k+1) for k in range(15)]
        mat = ("M_IvoryCanvas", "M_Marigold", "M_CoralCanvas")[(seed+j) % 3]
        add_inlay("Bed_Blossom", root, verts, faces, mat)
        add_sphere("Bed_Pollen", cx, cy + 0.012, cz, size * 0.37, size * 0.32, size * 0.37,
                   "M_Marigold" if mat != "M_Marigold" else "M_Clay", segs=5, rings=3, parent=root)


def build_cabin_pavilion():
    root = make_empty("Landmark_CabinPavilion")
    cx, cy, cz = -4.6, 0.28, -4.0

    # Right-handed frame rotated by 42° so front opens cleanly SE toward plaza
    yaw = math.radians(42)
    rx = Vector((math.cos(yaw), math.sin(yaw), 0.0))
    ry = Vector((-math.sin(yaw), math.cos(yaw), 0.0))
    origin = to_bl(cx - 0.50, cy, cz - 0.22)

    def add_local_box(name, lx, ly, lz, sx, sy, sz, mat_name, pitch_deg=0.0, bevel=0.025):
        world_p = origin + rx * lx + ry * ly + Vector((0.0, 0.0, lz))
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=world_p)
        obj = bpy.context.active_object
        obj.name = name
        obj.scale = (sx, sy, sz)
        rot_m = Matrix.Rotation(yaw, 4, "Z") @ Matrix.Rotation(math.radians(pitch_deg), 4, "X")
        obj.rotation_euler = rot_m.to_euler("XYZ")
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        if bevel > 0.0:
            apply_bevel(obj, width=min(bevel, min(sx, sy, sz) * 0.47), segments=3 if bevel > 0.04 else 1)
        obj.data.materials.clear()
        obj.data.materials.append(MATS[mat_name])
        set_smooth(obj, False)
        obj.parent = root
        return obj

    # Rear plaster wall at ly = +1.10 (Three -Z / NW) so the glowing window & sofa open straight SE toward plaza!
    add_local_box("Cab_BackWall", 0.0, 1.10, 1.16, 2.72, 0.24, 2.32, "M_PlasterWall", bevel=0.03)
    add_local_box("Cab_Wainscot", 0.0, 1.08, 0.42, 2.78, 0.30, 0.84, "M_WoodWarm", bevel=0.02)
    add_local_box("Cab_WinFrame", 0.0, 0.96, 1.38, 1.12, 0.14, 0.94, "M_WoodDark", bevel=0.02)
    add_local_box("Cab_WinGlow", 0.0, 0.915, 1.38, 0.92, 0.09, 0.74, "M_WindowGlow", bevel=0.005)
    add_local_box("Cab_MullV", 0.0, 0.872, 1.38, 0.06, 0.068, 0.76, "M_WoodDark", bevel=0.005)
    add_local_box("Cab_MullH", 0.0, 0.878, 1.38, 0.94, 0.068, 0.06, "M_WoodDark", bevel=0.005)
    add_local_box("Cab_WinSill", 0.0, 0.85, 0.90, 1.24, 0.28, 0.09, "M_WoodWarm", bevel=0.015)
    add_local_box("Cab_FlowerBox", 0.0, 0.80, 0.98, 0.98, 0.20, 0.14, "M_RoofTile", bevel=0.015)
    for j, fx in enumerate((-0.31, 0.0, 0.31)):
        pp = origin + rx * fx + ry * 0.78
        flower_patch(root, pp.x, cy + 1.065, -pp.y, 0.175, j)

    # 4 corner timber columns on carved stone plinths
    for i, (lx, ly) in enumerate([(-1.26, 1.04), (1.26, 1.04), (-1.26, -0.96), (1.26, -0.96)]):
        p = origin + rx * lx + ry * ly
        add_box(f"Cab_Plinth_{i}", p.x, cy + 0.12, -p.y, 0.32, 0.24, 0.32, "M_PathStone", bevel=0.025, rot_y_deg=42, parent=root)
        add_cyl(f"Cab_Post_{i}", p.x, cy + 1.20, -p.y, 0.10, 0.115, 2.16, "M_WoodDark", segs=10, parent=root, bevel=0.015)

    # Tie beams & under-eave rafters
    add_local_box("Cab_TieFront", 0.0, -0.96, 2.26, 2.86, 0.16, 0.18, "M_WoodDark", bevel=0.02)
    add_local_box("Cab_TieBack", 0.0, 1.04, 2.26, 2.86, 0.16, 0.18, "M_WoodDark", bevel=0.02)
    for rx_off in (-1.15, -0.58, 0.0, 0.58, 1.15):
        add_local_box(f"Cab_RafterL_{rx_off:.2f}", rx_off, 0.72, 2.52, 0.09, 1.98, 0.09, "M_WoodDark", pitch_deg=-26, bevel=0.01)
        add_local_box(f"Cab_RafterR_{rx_off:.2f}", rx_off, -0.72, 2.52, 0.09, 1.98, 0.09, "M_WoodDark", pitch_deg=26, bevel=0.01)

    # Dual-slope overhanging tiled roof + ridge beam + stone chimney on rear NW slope
    add_local_box("Cab_RoofL", 0.0, 0.82, 2.66, 3.22, 2.04, 0.18, "M_RoofTile", pitch_deg=-26, bevel=0.035)
    add_local_box("Cab_RoofR", 0.0, -0.82, 2.66, 3.22, 2.04, 0.18, "M_RoofTile", pitch_deg=26, bevel=0.035)
    add_local_box("Cab_FasciaF", 0.0, -1.72, 2.22, 3.26, 0.08, 0.18, "M_WoodWarm", bevel=0.015)
    add_local_box("Cab_FasciaB", 0.0, 1.72, 2.22, 3.26, 0.08, 0.18, "M_WoodWarm", bevel=0.015)
    add_local_box("Cab_Ridge", 0.0, 0.0, 3.12, 3.34, 0.24, 0.20, "M_WoodDark", bevel=0.04)
    add_local_box("Cab_Chimney", 0.86, 0.82, 3.05, 0.56, 0.56, 1.15, "M_PathStone", bevel=0.03)
    add_local_box("Cab_ChimneyCap", 0.86, 0.82, 3.66, 0.68, 0.68, 0.14, "M_WoodDark", bevel=0.025)

    # Striped scalloped valance, shutters and brass tie-backs on the reading terrace.
    for side in (-1, 1):
        add_local_box("Cab_Shutter", side * 0.78, 0.92, 1.39, 0.35, 0.08, 0.91, "M_GlazedTeal")
        for row in range(5):
            add_local_box("Cab_Louver", side * 0.78, 0.87, 1.10 + row * 0.14,
                          0.29, 0.055, 0.075, "M_FabricAccent", pitch_deg=18, bevel=0.009)
        for level in (0.28, 1.84):
            pp = origin + side * rx * 1.26 - ry * 0.96
            add_cyl("Cab_BrassBand", pp.x, cy + level, -pp.y, 0.123, 0.123, 0.061,
                    "M_MetalTrim", segs=10, bevel=0, parent=root)
    for i in range(11):
        mat = "M_IvoryCanvas" if i % 2 else "M_FabricAccent"
        u = (i - 5) * 0.294
        add_local_box("Cab_Awning", u, -1.79, 2.20, 0.294, 0.34, 0.062, mat, pitch_deg=19, bevel=0.009)
        add_local_box("Cab_Valance", u, -1.94, 2.09, 0.294, 0.052, 0.12, mat, bevel=0.004)
        pp = origin + rx * u - ry * 1.94
        add_cyl("Cab_Scallop", pp.x, cy + 2.044, -pp.y, 0.144, 0.144, 0.052, mat,
                segs=16, rot_y_deg=42, rot_x_deg=90, parent=root, smooth=False, bevel=0)
    for z in (3.15, 3.51):
        add_local_box("Cab_ChimneyBand", 0.86, 0.82, z, 0.62, 0.62, 0.082, "M_Clay", bevel=0.01)

    # Tea nook. Align the seat with the back wall, keeping both armrests inside the posts.
    add_cyl("Cab_Rug", cx + 0.12, cy + 0.028, cz + 0.22, 1.42, 1.42, 0.032, "M_FabricAccent", segs=28, parent=root, bevel=0.008)
    add_torus("Cab_Braid", cx + 0.12, cy + 0.043, cz + 0.22, 1.32, 0.020,
              "M_IvoryCanvas", major_segs=48, minor_segs=5, parent=root)
    add_local_box("Cab_Settle", 0, 0.13, 0.20, 1.84, 0.78, 0.19, "M_HoneyOak")
    for side in (-1, 1):
        add_local_box("Cab_Seat", side * 0.398, 0.09, 0.357, 0.779, 0.72, 0.18, "M_FabricAccent", bevel=0.075)
        add_local_box("Cab_Cushion", side * 0.398, 0.40, 0.592, 0.78, 0.23, 0.63,
                      "M_FabricAccent", pitch_deg=-9, bevel=0.095)
        add_local_box("Cab_Arm", side * 0.88, 0.10, 0.428, 0.18, 0.77, 0.41, "M_FabricAccent", bevel=0.08)
        add_local_box("Cab_Pillow", side * 0.526, 0.13, 0.64, 0.365, 0.21, 0.36,
                      "M_CoralCanvas" if side < 0 else "M_IvoryCanvas", pitch_deg=-16, bevel=0.086)
        add_local_box("Cab_Piping", side * 0.398, -0.271, 0.355, 0.686, 0.014, 0.017,
                      "M_IvoryCanvas", bevel=0)
        for y in (-0.15, 0.39):
            add_local_box("Cab_Foot", side * 0.74, y, 0.082, 0.115, 0.138, 0.161, "M_WoodDark")
    add_cyl("Cab_TeaTable", cx + 0.35, cy + 0.28, cz + 0.35, 0.48, 0.46, 0.08, "M_WoodWarm", segs=20, parent=root, bevel=0.02)
    add_cyl("Cab_TeaLeg", cx + 0.35, cy + 0.14, cz + 0.35, 0.11, 0.18, 0.26, "M_WoodDark", segs=12, parent=root, bevel=0.01)
    for side in (-1, 1):
        x, z = cx + 0.35 + side * 0.153, cz + 0.35 - side * 0.115
        add_cyl("Tea_Saucer", x, cy + 0.337, z, 0.133, 0.102, 0.026, "M_PlasterWall", parent=root)
        add_cyl("Tea_Cup", x, cy + 0.415, z, 0.09, 0.064, 0.135,
                "M_GlazedTeal" if side > 0 else "M_Clay", parent=root)
        add_cyl("Tea_Brew", x, cy + 0.481, z, 0.073, 0.073, 0.005, "M_WoodDark", parent=root)
        add_torus("Tea_Handle", x + side * 0.086, cy + 0.422, z, 0.038, 0.012,
                  "M_MetalTrim", major_segs=10, minor_segs=5, rot_x_deg=90, parent=root)

    for j, offset in enumerate((-1.41, 1.41)):
        pp = origin + rx * offset - ry * 1.31
        add_cyl("Cab_Urn", pp.x, cy + 0.24, -pp.y, 0.245, 0.173, 0.44, "M_Clay", parent=root)
        add_cyl("Cab_UrnRim", pp.x, cy + 0.424, -pp.y, 0.265, 0.265, 0.075, "M_DeskSurface", parent=root)
        flower_patch(root, pp.x, cy + 0.49, -pp.y, 0.336, j)
    # Hanging lantern
    p_ln = origin + ry * 0.15
    add_cyl("Cab_LanternChain", p_ln.x, cy + 2.52, -p_ln.y, 0.018, 0.018, 0.48, "M_MetalTrim", segs=8, parent=root, bevel=0.0)
    add_sphere("Cab_Lantern", p_ln.x, cy + 2.18, -p_ln.y, 0.15, 0.18, 0.15, "M_LanternGlow", segs=10, rings=8, parent=root)

    join_children_preserve_empty(root, "Landmark_CabinPavilion")


# ---------------------------------------------------------------------------
# Upgraded Studio Colonnade & Desks (wide monitors, keyboards, ergo chairs)
# ---------------------------------------------------------------------------
def build_studio_colonnade():
    root = make_empty("Landmark_StudioColonnade")
    sx, sy, sz = 4.8, 0.28, -3.6

    corners = [(-2.35, -2.15), (2.35, -2.15), (-2.35, 2.15), (2.35, 2.15)]
    for i, (ox, oz) in enumerate(corners):
        add_cyl(f"Stu_Col_{i}", sx + ox, sy + 1.38, sz + oz, 0.095, 0.115, 2.76, "M_WoodDark", segs=12, parent=root, bevel=0.015)
        add_cyl(f"Stu_Base_{i}", sx + ox, sy + 0.09, sz + oz, 0.17, 0.20, 0.18, "M_MetalTrim", segs=12, parent=root, bevel=0.015)
        # Angled knee braces
        kx = -1 if ox > 0 else 1
        kz = -1 if oz > 0 else 1
        add_box(f"Stu_BraceX_{i}", sx + ox + kx * 0.24, sy + 2.46, sz + oz, 0.48, 0.08, 0.09, "M_WoodDark", rot_z_deg=kx * 42, bevel=0.01, parent=root)
        add_box(f"Stu_BraceZ_{i}", sx + ox, sy + 2.46, sz + oz + kz * 0.24, 0.09, 0.08, 0.48, "M_WoodDark", rot_x_deg=-kz * 42, bevel=0.01, parent=root)

    add_box("Stu_BeamN", sx, sy + 2.72, sz - 2.15, 5.18, 0.18, 0.20, "M_WoodDark", bevel=0.02, parent=root)
    add_box("Stu_BeamS", sx, sy + 2.72, sz + 2.15, 5.18, 0.18, 0.20, "M_WoodDark", bevel=0.02, parent=root)
    add_box("Stu_BeamW", sx - 2.35, sy + 2.72, sz, 0.20, 0.18, 4.58, "M_WoodDark", bevel=0.02, parent=root)
    add_box("Stu_BeamE", sx + 2.35, sy + 2.72, sz, 0.20, 0.18, 4.58, "M_WoodDark", bevel=0.02, parent=root)

    # Under-beam glowing LED strips
    add_box("Stu_CoveS", sx, sy + 2.61, sz + 2.15, 4.2, 0.04, 0.08, "M_HoloAccent", bevel=0.005, parent=root)
    add_box("Stu_CoveN", sx, sy + 2.61, sz - 2.15, 4.2, 0.04, 0.08, "M_HoloAccent", bevel=0.005, parent=root)

    for i in range(-3, 4):
        add_box(f"Stu_Louver_{i}", sx + i * 0.68, sy + 2.87, sz, 0.10, 0.11, 4.58, "M_WoodWarm", bevel=0.015, parent=root)
    for side in (-1, 1):
        add_box("Stu_GlassTrim", sx, sy + 2.96, sz + 2.3 * side, 5.12, 0.095, 0.080,
                "M_GlazedTeal", bevel=0.014, parent=root)
        add_box("Stu_GlassTrim", sx + 2.51 * side, sy + 2.96, sz, 0.080, 0.095, 4.64,
                "M_GlazedTeal", bevel=0.014, parent=root)
    add_box("Stu_GlassRoof", sx, sy + 2.95, sz, 5.02, 0.04, 4.62, "M_GlassTint", bevel=0.01, parent=root)

    join_children_preserve_empty(root, "Landmark_StudioColonnade")

    desks = [
        (3.6, -4.8, 20),
        (6.0, -4.8, -20),
        (3.7, -2.4, 25),
        (6.1, -2.4, -25),
    ]
    for idx, (dx, dz, rot) in enumerate(desks):
        droot = make_empty(f"Landmark_StudioDesk_{idx}")
        dy = sample_terrain_y(dx, dz)
        add_box(f"Desk_{idx}_Top", dx, dy + 0.56, dz, 1.44, 0.08, 0.74, "M_DeskSurface", bevel=0.025, rot_y_deg=rot, parent=droot)
        rad = math.radians(rot)
        for lx in (-0.58, 0.58):
            rx_p = dx + lx * math.cos(rad)
            rz_p = dz - lx * math.sin(rad)
            add_box(f"Desk_{idx}_Leg_{lx:.1f}", rx_p, dy + 0.27, rz_p, 0.09, 0.54, 0.56, "M_WoodDark", bevel=0.015, rot_y_deg=rot, parent=droot)
        # Wide monitor shell + keyboard + mug
        mx = dx - math.sin(rad) * 0.16
        mz = dz - math.cos(rad) * 0.16
        add_box(f"Desk_{idx}_MonStand", mx, dy + 0.68, mz, 0.14, 0.20, 0.10, "M_MetalTrim", bevel=0.01, rot_y_deg=rot, parent=droot)
        add_box(f"Desk_{idx}_MonFrame", mx, dy + 0.88, mz, 0.90, 0.46, 0.06, "M_MonitorFrame", bevel=0.018, rot_y_deg=rot, parent=droot)
        kx = dx + math.sin(rad) * 0.15
        kz = dz + math.cos(rad) * 0.15
        add_box("Desk_Blotter", kx, dy + 0.608, kz, 0.83, 0.014, 0.34, "M_FabricAccent",
                bevel=0, rot_y_deg=rot, parent=droot)
        add_box("Desk_Keyboard", kx, dy + 0.636, kz, 0.48, 0.035, 0.17, "M_MonitorFrame",
                bevel=0.007, rot_y_deg=rot, parent=droot)
        for off in (-0.05, 0, 0.05):
            add_box("Desk_Keys", kx + math.sin(rad) * off, dy + 0.66, kz + math.cos(rad) * off,
                    0.432, 0.014, 0.035, "M_PlasterWall", bevel=0, rot_y_deg=rot, parent=droot)
        # Warm desk lamp & ceramic mug
        lmx = dx + math.cos(rad) * 0.52
        lmz = dz - math.sin(rad) * 0.52
        add_cyl(f"Desk_{idx}_LampBase", lmx, dy + 0.62, lmz, 0.07, 0.08, 0.04, "M_MetalTrim", segs=10, parent=droot, bevel=0.008)
        add_sphere(f"Desk_{idx}_LampBulb", lmx, dy + 0.77, lmz, 0.075, 0.09, 0.075, "M_LanternGlow", segs=8, rings=6, parent=droot)
        mgx = dx - math.cos(rad) * 0.52
        mgz = dz + math.sin(rad) * 0.52
        add_cyl(f"Desk_{idx}_Mug", mgx, dy + 0.64, mgz, 0.045, 0.042, 0.09, "M_Clay" if idx % 2 == 0 else "M_GlazedTeal", segs=10, parent=droot, bevel=0.006)
        # Teak swivel chairs with a contrasting seat and curved back.
        chx = dx + math.sin(rad) * 0.67
        chz = dz + math.cos(rad) * 0.67
        add_cyl("Desk_Foot", chx, dy + 0.061, chz, 0.17, 0.235, 0.07, "M_MonitorFrame",
                segs=12, parent=droot)
        add_cyl("Desk_Stem", chx, dy + 0.19, chz, 0.046, 0.06, 0.24, "M_MetalTrim",
                segs=8, parent=droot)
        fabric = "M_FabricAccent" if idx % 2 == 0 else "M_CoralCanvas"
        add_cyl("Desk_Seat", chx, dy + 0.333, chz, 0.263, 0.245, 0.108, fabric,
                segs=16, parent=droot, bevel=0.025)
        for side in (-1, 1):
            x = chx + math.sin(rad) * 0.193 + side * math.cos(rad) * 0.145
            z = chz + math.cos(rad) * 0.193 - side * math.sin(rad) * 0.145
            add_cyl("Desk_Stile", x, dy + 0.49, z, 0.024, 0.032, 0.372,
                    "M_HoneyOak", segs=8, parent=droot, bevel=0)
        arc = [(chx + math.sin(rad+a) * 0.257, dy + 0.67, chz + math.cos(rad+a) * 0.257)
               for a in (-1.05, -0.52, 0, 0.52, 1.05)]
        add_tube_curve("Desk_Rail", arc, 0.059, 0.059, "M_HoneyOak", sides=8, parent=droot)
        join_children_preserve_empty(droot, f"Landmark_StudioDesk_{idx}")


# ---------------------------------------------------------------------------
# Interactive Landmarks
# ---------------------------------------------------------------------------
def build_interactive_landmarks():
    # 1. Corkboard A-frame (Community Issue Board)
    croot = make_empty("Landmark_Corkboard")
    cx, cz = -6.3, -2.5
    cy = sample_terrain_y(cx, cz)
    add_box("Cork_Panel", cx, cy + 0.92, cz, 1.32, 0.92, 0.12, "M_WoodWarm", bevel=0.03, rot_y_deg=52, parent=croot)
    add_box("Cork_Frame", cx, cy + 0.92, cz, 1.46, 1.06, 0.08, "M_WoodDark", bevel=0.025, rot_y_deg=52, parent=croot)
    add_box("Cork_TopCap", cx, cy + 1.50, cz, 1.58, 0.12, 0.22, "M_RoofTile", bevel=0.025, rot_y_deg=52, parent=croot)
    add_cyl("Cork_BeaconPedestal", cx, cy + 1.60, cz, 0.08, 0.11, 0.10, "M_MetalTrim", segs=10, parent=croot, bevel=0.01)
    rad = math.radians(52)
    for lx in (-0.54, 0.54):
        add_box(f"Cork_Leg_{lx:.1f}", cx + lx * math.cos(rad), cy + 0.45, cz - lx * math.sin(rad), 0.10, 0.94, 0.14, "M_WoodDark", bevel=0.015, rot_y_deg=52, parent=croot)
    join_children_preserve_empty(croot, "Landmark_Corkboard")

    # 2. Calendar easel totem
    cal = make_empty("Landmark_Calendar")
    tx, tz = -5.8, -5.2
    ty = sample_terrain_y(tx, tz)
    add_cyl("Cal_Pedestal", tx, ty + 0.35, tz, 0.16, 0.22, 0.70, "M_WoodDark", segs=12, parent=cal, bevel=0.015)
    add_box("Cal_Board", tx, ty + 1.02, tz, 0.88, 1.02, 0.14, "M_PlasterWall", bevel=0.035, rot_y_deg=32, parent=cal)
    add_box("Cal_TopCap", tx, ty + 1.48, tz, 0.94, 0.22, 0.16, "M_RoofTile", bevel=0.03, rot_y_deg=32, parent=cal)
    join_children_preserve_empty(cal, "Landmark_Calendar")

    # 3. Bookshelf (open front facing +Z plaza!)
    bk = make_empty("Landmark_Bookshelf")
    bx, bz = -3.2, -5.8
    by = sample_terrain_y(bx, bz)
    bk_yaw = math.radians(-18)
    bk_rx = Vector((math.cos(bk_yaw), math.sin(bk_yaw), 0.0))
    bk_ry = Vector((-math.sin(bk_yaw), math.cos(bk_yaw), 0.0))
    bk_origin = to_bl(bx, by, bz)

    def add_bk_box(name, lx, ly, lz, sx, sy, sz, mat_name, tilt_y=0.0, bevel=0.016):
        p = bk_origin + bk_rx * lx + bk_ry * lz + Vector((0.0, 0.0, ly))
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=p)
        obj = bpy.context.active_object
        obj.name = name
        obj.scale = (sx, sz, sy)
        rot_m = Matrix.Rotation(bk_yaw, 4, "Z") @ Matrix.Rotation(math.radians(tilt_y), 4, "Y")
        obj.rotation_euler = rot_m.to_euler("XYZ")
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        if bevel > 0.0:
            apply_bevel(obj, width=min(bevel, min(sx, sy, sz) * 0.25), segments=1)
        obj.data.materials.clear()
        obj.data.materials.append(MATS[mat_name])
        obj.parent = bk

    add_bk_box("Bk_Back", 0.0, 0.88, 0.18, 1.44, 1.76, 0.08, "M_WoodDark")
    add_bk_box("Bk_SideL", -0.66, 0.88, 0.0, 0.12, 1.76, 0.44, "M_WoodDark")
    add_bk_box("Bk_SideR", 0.66, 0.88, 0.0, 0.12, 1.76, 0.44, "M_WoodDark")
    add_bk_box("Bk_Top", 0.0, 1.74, 0.0, 1.52, 0.12, 0.50, "M_WoodWarm")
    add_bk_box("Bk_Bottom", 0.0, 0.08, 0.0, 1.44, 0.16, 0.46, "M_WoodDark")
    for r_idx, row in enumerate((0.145, 0.54, 0.94, 1.34)):
        add_bk_box(f"Bk_Shelf_{r_idx}", 0.0, row, 0.0, 1.24, 0.07, 0.42, "M_WoodWarm")
        for bi, col_mat in enumerate(["M_Clay", "M_GlazedTeal", "M_Marigold", "M_PlasterWall", "M_CoralCanvas"]):
            ox = -0.44 + bi * 0.22
            bh = 0.216 + ((bi + r_idx) % 3) * 0.05
            tilt = -9 if (bi == 4 and r_idx == 1) else 0
            add_bk_box(f"Bk_Book_{r_idx}_{bi}", ox, row + 0.04 + bh * 0.5, -0.04, 0.14, bh, 0.28, col_mat, tilt_y=tilt, bevel=0.0)
    join_children_preserve_empty(bk, "Landmark_Bookshelf")

    # 4. Hollow brass torus Mirror
    mr = make_empty("Landmark_Mirror")
    mx, mz = -2.0, -3.9
    my = sample_terrain_y(mx, mz)
    add_cyl("Mr_Base", mx, my + 0.07, mz, 0.40, 0.46, 0.14, "M_WoodWarm", segs=16, parent=mr, bevel=0.02)
    add_cyl("Mr_Neck", mx, my + 0.36, mz, 0.08, 0.10, 0.46, "M_WoodDark", segs=10, parent=mr, bevel=0.01)
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.45,
        minor_radius=0.055,
        major_segments=28,
        minor_segments=10,
        location=to_bl(mx, my + 1.02, mz),
    )
    mring = bpy.context.active_object
    mring.name = "Mr_FrameTorus"
    mring.rotation_euler = Euler((math.radians(90), 0.0, math.radians(-18)), "XYZ")
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    mring.data.materials.clear()
    mring.data.materials.append(MATS["M_MetalTrim"])
    set_smooth(mring, True)
    mring.parent = mr
    add_cyl("Mr_Glass", mx, my + 1.02, mz, 0.42, 0.42, 0.05, "M_GlassTint", segs=24, rot_x_deg=90, rot_y_deg=-18, parent=mr, bevel=0.005)
    join_children_preserve_empty(mr, "Landmark_Mirror")

    # 5. Radio Signal Tower
    rd = make_empty("Landmark_RadioTower")
    rx_p, rz_p = -6.8, 1.8
    ry_p = sample_terrain_y(rx_p, rz_p)
    add_box("Rd_Crate", rx_p, ry_p + 0.42, rz_p, 1.15, 0.84, 0.86, "M_WoodWarm", bevel=0.04, rot_y_deg=72, parent=rd)
    add_box("Rd_Panel", rx_p, ry_p + 0.50, rz_p + 0.02, 0.86, 0.48, 0.90, "M_MonitorFrame", bevel=0.02, rot_y_deg=72, parent=rd)
    add_cyl("Rd_Mast", rx_p, ry_p + 1.48, rz_p, 0.055, 0.09, 1.45, "M_MetalTrim", segs=10, parent=rd, bevel=0.008)
    add_cyl("Rd_Dish", rx_p + 0.12, ry_p + 1.98, rz_p - 0.04, 0.46, 0.10, 0.24, "M_PlasterWall", segs=18, rot_x_deg=55, rot_z_deg=-40, parent=rd, bevel=0.02)
    join_children_preserve_empty(rd, "Landmark_RadioTower")

    # 6. Central Command Pedestal / Workbench
    wb = make_empty("Landmark_Workbench")
    wx, wz = 1.6, -1.6
    wy = sample_terrain_y(wx, wz)
    add_cyl("Wb_Step", wx, wy + 0.08, wz, 1.22, 1.32, 0.16, "M_PathStone", segs=28, parent=wb, bevel=0.025)
    add_cyl("Wb_Pedestal", wx, wy + 0.52, wz, 0.56, 0.68, 0.72, "M_MonitorFrame", segs=24, parent=wb, bevel=0.03)
    add_cyl("Wb_TopRing", wx, wy + 0.90, wz, 0.76, 0.72, 0.10, "M_MetalTrim", segs=28, parent=wb, bevel=0.02)
    add_cyl("Wb_GlowRing", wx, wy + 0.96, wz, 0.56, 0.56, 0.04, "M_HoloAccent", segs=28, parent=wb, bevel=0.01)
    join_children_preserve_empty(wb, "Landmark_Workbench")

    # 7. MiniApp Arcade Kiosk
    ak = make_empty("Landmark_ArcadeKiosk")
    ax, az = 6.2, 2.2
    ay = sample_terrain_y(ax, az)
    add_box("Ak_Body", ax, ay + 0.72, az, 0.98, 1.44, 0.78, "M_PlasterWall", bevel=0.05, rot_y_deg=-52, parent=ak)
    add_box("Ak_Bezel", ax, ay + 0.98, az, 0.86, 0.72, 0.82, "M_MonitorFrame", bevel=0.03, rot_y_deg=-52, parent=ak)
    add_box("Ak_TopSign", ax, ay + 1.54, az, 1.04, 0.24, 0.66, "M_RoofTile", bevel=0.04, rot_y_deg=-52, parent=ak)
    add_box("Ak_Deck", ax - 0.12, ay + 0.56, az + 0.10, 0.88, 0.12, 0.96, "M_GlazedTeal", bevel=0.02, rot_y_deg=-52, parent=ak)
    join_children_preserve_empty(ak, "Landmark_ArcadeKiosk")

    # 8. Hollow Garden Goal Planter
    gp = make_empty("Landmark_GoalPlanter")
    gx, gz = 0.4, 5.2
    gy = sample_terrain_y(gx, gz)
    add_cyl("Gp_Ring", gx, gy + 0.19, gz, 1.28, 1.38, 0.38, "M_PathStone", segs=28, parent=gp, bevel=0.03)
    add_cyl("Gp_Soil", gx, gy + 0.37, gz, 1.14, 1.14, 0.06, "M_WoodDark", segs=24, parent=gp, bevel=0.01)
    bpy.ops.mesh.primitive_torus_add(
        major_radius=1.22,
        minor_radius=0.14,
        major_segments=30,
        minor_segments=10,
        location=to_bl(gx, gy + 0.40, gz),
    )
    rim = bpy.context.active_object
    rim.name = "Gp_RimTorus"
    rim.data.materials.clear()
    rim.data.materials.append(MATS["M_HoneyOak"])
    set_smooth(rim, True)
    rim.parent = gp
    add_cyl("Gp_Trim", gx, gy + 0.237, gz, 1.352, 1.362, 0.044, "M_GlazedTeal", segs=36, parent=gp)
    add_cyl("Gp_Base", gx, gy + 0.041, gz, 1.309, 1.313, 0.06, "M_Cliff", segs=36, parent=gp)
    for j in range(12):
        a = j * math.tau / 12
        flower_patch(gp, gx + 0.81 * math.cos(a), gy + 0.46, gz + 0.81 * math.sin(a),
                     0.32 + 0.043 * math.sin(a * 3), j)
    join_children_preserve_empty(gp, "Landmark_GoalPlanter")

    # 9. Semi-open Wooden Round-Table Meeting Pavilion (Community Lobby & Threads)
    mp = make_empty("Landmark_MeetingPavilion")
    mx, mz = -4.4, 4.5
    my = sample_terrain_y(mx, mz)
    deck_top = my + 0.22
    add_cyl("Mp_Deck", mx, my + 0.11, mz, 1.82, 1.92, 0.22, "M_WoodWarm", segs=12, parent=mp, smooth=False, bevel=0.025)
    add_cyl("Mp_DeckRim", mx, my + 0.04, mz, 1.94, 1.98, 0.10, "M_WoodDark", segs=12, parent=mp, smooth=False, bevel=0.015)

    # 4 slender timber corner posts rotated 45° for clear sightlines toward the center table
    post_r = 1.32
    post_h = 2.26
    post_top = deck_top + post_h
    post_offsets = [(post_r, -post_r), (-post_r, -post_r), (-post_r, post_r), (post_r, post_r)]
    for i, (ox, oz) in enumerate(post_offsets):
        add_cyl(f"Mp_Post_{i}", mx + ox, deck_top + post_h * 0.5, mz + oz, 0.072, 0.088, post_h, "M_WoodDark", segs=8, parent=mp, bevel=0.01)
        add_cyl(f"Mp_PostBase_{i}", mx + ox, deck_top + 0.06, mz + oz, 0.12, 0.14, 0.12, "M_PathStone", segs=8, parent=mp, bevel=0.015)
        # Diagonal knee brace pointing slightly inward toward beam
        add_box(f"Mp_Brace_{i}", mx + ox * 0.86, post_top - 0.18, mz + oz * 0.86, 0.42, 0.06, 0.07, "M_WoodDark", bevel=0.01, rot_y_deg=math.degrees(math.atan2(-oz, ox)), parent=mp)

    # Upper perimeter beams forming a clean square frame
    beam_span = post_r * 2.0 + 0.36
    for i in range(4):
        x0, z0 = post_offsets[i]
        x1, z1 = post_offsets[(i + 1) % 4]
        bx_m, bz_m = mx + 0.5 * (x0 + x1), mz + 0.5 * (z0 + z1)
        ang = math.degrees(math.atan2(-(z1 - z0), x1 - x0))
        add_box(f"Mp_Beam_{i}", bx_m, post_top + 0.05, bz_m, beam_span, 0.11, 0.11, "M_WoodDark", bevel=0.015, rot_y_deg=ang, parent=mp)

    # Airy semi-open hexagonal terracotta shingle eaves + exposed rafters (open center skylight for top-down visibility)
    add_torus("Mp_RoofEave", mx, post_top + 0.18, mz, 1.92, 0.16, "M_RoofTile", major_segs=12, minor_segs=6, parent=mp, smooth=False)
    add_torus("Mp_RoofUpper", mx, post_top + 0.36, mz, 1.38, 0.12, "M_RoofTile", major_segs=12, minor_segs=6, parent=mp, smooth=False)
    for i in range(6):
        ra = (i / 6.0) * math.tau + math.pi / 6.0
        rx_c, rz_c = mx + math.cos(ra) * 0.96, mz + math.sin(ra) * 0.96
        add_box(f"Mp_Rafter_{i}", rx_c, post_top + 0.28, rz_c, 1.95, 0.065, 0.075, "M_WoodWarm", bevel=0.008, rot_y_deg=-math.degrees(ra), parent=mp)

    # Warm pendant lantern suspended from cross-beam above the round table
    add_cyl("Mp_LanternCord", mx, post_top - 0.14, mz, 0.016, 0.016, 0.56, "M_MetalTrim", segs=8, parent=mp, bevel=0.0)
    add_cyl("Mp_LanternCap", mx, post_top - 0.42, mz, 0.08, 0.22, 0.09, "M_MetalTrim", segs=10, parent=mp, bevel=0.01)
    add_sphere("Mp_LanternGlow", mx, post_top - 0.54, mz, 0.14, 0.15, 0.14, "M_LanternGlow", segs=12, rings=8, parent=mp)

    # Central sculpted wooden Round Table with holographic agenda emitter puck
    add_cyl("Mp_TableBase", mx, deck_top + 0.05, mz, 0.34, 0.42, 0.10, "M_WoodDark", segs=16, parent=mp, bevel=0.015)
    add_cyl("Mp_TablePedestal", mx, deck_top + 0.30, mz, 0.14, 0.18, 0.48, "M_WoodDark", segs=12, parent=mp, bevel=0.01)
    add_cyl("Mp_TableTop", mx, deck_top + 0.58, mz, 0.84, 0.84, 0.09, "M_WoodWarm", segs=24, parent=mp, bevel=0.025)
    add_torus("Mp_TableRim", mx, deck_top + 0.58, mz, 0.84, 0.032, "M_WoodDark", major_segs=24, minor_segs=6, parent=mp, smooth=True)
    add_cyl("Mp_HoloEmitter", mx, deck_top + 0.64, mz, 0.22, 0.28, 0.06, "M_MonitorFrame", segs=16, parent=mp, bevel=0.01)
    add_torus("Mp_HoloRingBase", mx, deck_top + 0.67, mz, 0.26, 0.018, "M_HoloAccent", major_segs=20, minor_segs=6, parent=mp, smooth=True)

    # 4 cozy round meeting chairs/stools around the table
    for i, (sx, sz) in enumerate([(0.92, -0.92), (-0.92, -0.92), (-0.92, 0.92), (0.92, 0.92)]):
        yaw_deg = math.degrees(math.atan2(sz, -sx))
        add_cyl(f"Mp_StoolLeg_{i}", mx + sx, deck_top + 0.17, mz + sz, 0.16, 0.20, 0.34, "M_WoodDark", segs=10, parent=mp, bevel=0.01)
        add_cyl(f"Mp_StoolSeat_{i}", mx + sx, deck_top + 0.36, mz + sz, 0.31, 0.29, 0.08, "M_FabricAccent", segs=14, parent=mp, bevel=0.02)
        # Low rounded backrest positioned outside seated puffball clearance
        bx_off = sx * 1.30
        bz_off = sz * 1.30
        add_box(f"Mp_StoolBack_{i}", mx + bx_off, deck_top + 0.54, mz + bz_off, 0.07, 0.28, 0.36, "M_WoodWarm", bevel=0.02, rot_y_deg=yaw_deg, parent=mp)
    join_children_preserve_empty(mp, "Landmark_MeetingPavilion")

    # 10. Pier Sky Sundial
    sd = make_empty("Landmark_Sundial")
    dx, dz = 0.0, 11.0
    dy = 0.14
    add_cyl("Sd_Base", dx, dy + 0.22, dz, 0.42, 0.50, 0.44, "M_PlazaStone", segs=18, parent=sd, bevel=0.03)
    add_cyl("Sd_Dial", dx, dy + 0.50, dz, 0.34, 0.34, 0.08, "M_MetalTrim", segs=20, parent=sd, bevel=0.015)
    add_cyl("Sd_Ring", dx, dy + 0.86, dz, 0.30, 0.30, 0.05, "M_MetalTrim", segs=20, rot_x_deg=90, rot_z_deg=30, parent=sd, bevel=0.01)
    add_sphere("Sd_Orb", dx, dy + 0.86, dz, 0.12, 0.12, 0.12, "M_LanternGlow", segs=10, rings=8, parent=sd)
    join_children_preserve_empty(sd, "Landmark_Sundial")


# ---------------------------------------------------------------------------
# Festoon String Lights Draped Across the Plaza
# ---------------------------------------------------------------------------
def build_string_lights():
    root = make_empty("Env_StringLights")
    spans = [
        ((-1.32, 1.85, -1.86), (2.6, 1.85, -0.8)),
        ((2.6, 1.85, -0.8), (2.8, 1.85, 2.6)),
        ((-2.8, 1.85, 2.2), (-1.4, 1.85, 6.2)),
        ((2.8, 1.85, 2.6), (2.2, 1.85, 5.4)),
    ]
    for s_idx, (a, b) in enumerate(spans):
        pts = []
        steps = 8
        for i in range(steps + 1):
            t = i / steps
            px = a[0] + (b[0] - a[0]) * t
            pz = a[2] + (b[2] - a[2]) * t
            sag = 4.0 * t * (1.0 - t) * 0.42
            py = a[1] + (b[1] - a[1]) * t - sag
            pts.append((px, py, pz))
            if 0 < i < steps and i % 2 == 0:
                add_sphere(f"Bulb_{s_idx}_{i}", px, py - 0.06, pz, 0.055, 0.065, 0.055, "M_LanternGlow", segs=6, rings=4, parent=root)
        add_tube_curve(f"Cable_{s_idx}", pts, 0.016, 0.016, "M_WoodDark", sides=5, parent=root)
    join_children_preserve_empty(root, "Env_StringLights")


# ---------------------------------------------------------------------------
# Organic Branching Trees, Bushes, Rocks, Lampposts & Scenic Islets
# ---------------------------------------------------------------------------
def build_shore_outcrop(root, idx, x, z, width, height):
    # Eroded planes with a rolled lip. Keep the footprint inside the
    # original obstacle. Only ankle-height shingle extends onto the sand.
    phase = 1.27 * (idx + 1)
    mat = "M_Cliff"
    base = sample_terrain_y(x, z)
    rock = add_ico(f"Rock_{idx}", x, base + height * 0.14, z, width, height, width * 0.82,
                   mat, subdiv=3, warp_seed=phase, warp_amp=0.103, parent=root)
    for vertex in rock.data.vertices:
        p = vertex.co
        top = height * (0.81 + 0.09 * math.sin(phase)) + 0.12 * p.x - 0.05 * p.y
        p.z = min(p.z, top)
        p.x += 0.14 * p.z * math.sin(phase)
    rock.data.update()
    set_smooth(rock, True)

    # A short shelf of stone, loose pebbles and sea pinks on the inland side.
    for j, (u, v, size) in enumerate(((0.70, 0.38, 0.48), (-0.68, 0.26, 0.32),
                                     (0.28, 0.72, 0.21), (0.02, 0.87, 0.105),
                                     (-0.67, 0.56, 0.12), (0.62, -0.61, 0.20))):
        px, pz = x + width * u, z + width * v
        radius = width * size
        add_puff("Shore_Pebble", px, sample_terrain_y(px, pz) + radius * 0.10, pz,
                 radius, radius * 0.56, radius * 0.82, ("M_Cliff", "M_Cliff", "M_Sand")[j % 3],
                 segs=9, rings=6, warp_seed=phase + j, warp_amp=0.14, parent=root)
    for side in (-1, 1):
        px, pz = x + side * 0.91*width, z + (0.57 if side == -1 else -0.30)*width
        flower_patch(root, px, sample_terrain_y(px, pz) + 0.088, pz, width * 0.31, idx + side)
    for j in range(5):
        a = j * math.tau / 5 + phase
        px, pz = x + width * 1.03 * math.cos(a), z + width * 0.91 * math.sin(a)
        py = sample_terrain_y(px, pz) - 0.03
        for k in range(5):
            b = k * 2.4 + a
            reach = 0.12 + (k % 4) * 0.032
            vx, vz = math.cos(b), math.sin(b)
            h = (0.22 + 0.067 * (k % 3)) * width
            verts = [(px, py, pz), (px + vx*reach*0.48 + vz*0.036, py+h*0.68, pz + vz*reach*0.48 - vx*0.036),
                     (px + vx*reach, py+h, pz + vz*reach),
                     (px + vx*reach*0.48 - vz*0.036, py+h*0.68, pz + vz*reach*0.48 + vx*0.036),
                     (px + vx*reach*0.32, py+h*0.65, pz + vz*reach*0.32)]
            add_inlay("Sea_Grass", root, verts, [((i+1)%4, i, 4) for i in range(4)],
                      "M_FoliageA" if k % 3 == 0 else "M_FoliageB")


def build_nature_and_surroundings():
    root = make_empty("Env_Nature")

    trees = [
        (-8.9, -2.4, 1.15), (-8.2, -5.8, 1.0), (-5.2, -8.8, 1.2),
        (-1.2, -9.2, 1.08), (2.4, -8.9, 1.12), (8.4, -6.2, 1.18),
        (9.2, -1.6, 1.05), (8.6, 3.8, 0.96), (5.2, 7.6, 1.02),
        (-6.8, 6.2, 1.14), (-8.8, 3.8, 0.95), (-3.0, 8.2, 0.92),
    ]
    for idx, (tx, tz, sc) in enumerate(trees):
        ty = sample_terrain_y(tx, tz)
        lean_x = math.sin(idx * 2.1) * 0.14 * sc
        lean_z = math.cos(idx * 1.7) * 0.14 * sc
        add_tube_curve(f"Tree_Trunk_{idx}", [
            (tx, ty - 0.05, tz),
            (tx + lean_x * 0.4, ty + 0.65 * sc, tz + lean_z * 0.4),
            (tx + lean_x, ty + 1.48 * sc, tz + lean_z),
        ], 0.23 * sc, 0.10 * sc, "M_Trunk", sides=7, parent=root, smooth=True)
        # Two small branching limbs
        for b_i, ang in enumerate((idx * 1.3, idx * 1.3 + 2.4)):
            bx_e = tx + lean_x + math.cos(ang) * 0.56 * sc
            bz_e = tz + lean_z + math.sin(ang) * 0.56 * sc
            add_tube_curve(f"Tree_B_{idx}_{b_i}", [
                (tx + lean_x * 0.6, ty + 1.02 * sc, tz + lean_z * 0.6),
                (bx_e, ty + 1.56 * sc, bz_e),
            ], 0.09 * sc, 0.045 * sc, "M_Trunk", sides=5, parent=root)

        # Organic layered multi-puff foliage crown
        cx_t, cy_t, cz_t = tx + lean_x, ty + 1.88 * sc, tz + lean_z
        puffs = [
            (0.0, 0.14, 0.0, 0.86, 0.66, 0.86, "M_FoliageA"),
            (0.46, -0.05, 0.24, 0.58, 0.48, 0.56, "M_FoliageB"),
            (-0.48, -0.08, 0.26, 0.56, 0.46, 0.54, "M_FoliageB"),
            (0.28, -0.06, -0.44, 0.54, 0.46, 0.52, "M_FoliageA"),
            (-0.28, 0.36, -0.18, 0.58, 0.48, 0.56, "M_FoliageB"),
            (0.22, 0.42, 0.14, 0.48, 0.40, 0.46, "M_FoliageA"),
        ]
        for p_i, (ox, oy, oz, rx_p, ry_p, rz_p, mat_n) in enumerate(puffs):
            add_puff(f"Tree_P_{idx}_{p_i}", cx_t + ox * sc, cy_t + oy * sc, cz_t + oz * sc,
                     rx_p * sc, ry_p * sc, rz_p * sc, mat_n, segs=10, rings=6, warp_seed=idx * 3.1 + p_i * 1.4, warp_amp=0.115, parent=root, smooth=True)

    # Low sculpted garden & cabin bushes
    bushes = [
        (-7.4, -3.5, 0.9), (-7.0, -4.6, 0.75), (-1.4, -6.2, 0.85),
        (1.6, -6.4, 0.9), (7.6, -2.6, 0.85), (7.2, 0.8, 0.78),
        (-6.1, 7.2, 0.85), (2.8, 6.8, 0.9), (-1.6, 7.6, 0.78),
    ]
    for idx, (bx, bz, sc) in enumerate(bushes):
        by = sample_terrain_y(bx, bz)
        add_puff(f"BushA_{idx}", bx, by + 0.24 * sc, bz, 0.48 * sc, 0.34 * sc, 0.44 * sc, "M_FoliageA", segs=7, rings=4, warp_seed=idx * 2.3, warp_amp=0.09, parent=root, smooth=True)
        add_puff(f"BushB_{idx}", bx + 0.26 * sc, by + 0.18 * sc, bz + 0.14 * sc, 0.32 * sc, 0.24 * sc, 0.30 * sc, "M_FoliageB", segs=7, rings=4, warp_seed=idx * 4.1, warp_amp=0.09, parent=root, smooth=True)

    # Wooden crossroads signpost pointing to Cabin, Studio & Garden
    sp_x, sp_z = -3.37, -0.28
    sp_y = sample_terrain_y(sp_x, sp_z)
    add_cyl("Sign_Plinth", sp_x, sp_y + 0.08, sp_z, 0.14, 0.18, 0.16, "M_PathStone", segs=8, parent=root, bevel=0.015)
    add_cyl("Sign_Post", sp_x, sp_y + 0.82, sp_z, 0.055, 0.068, 1.56, "M_WoodDark", segs=8, parent=root, bevel=0.0)
    add_sphere("Sign_Finial", sp_x, sp_y + 1.64, sp_z, 0.075, 0.085, 0.075, "M_MetalTrim", segs=6, rings=4, parent=root)
    # Broad faces read from the plaza. Tips are in the same vertical plane as the boards.
    for j, (yaw, height, direction, mat) in enumerate([
        (34, 1.42, -1, "M_Clay"), (17, 1.22, 1, "M_GlazedTeal"), (54, 1.02, 1, "M_HoneyOak"),
    ]):
        a = math.radians(yaw)
        pts = []
        for d in (0.068, 0.123):
            for x, y in [(-0.23, -0.077), (0.32, -0.077), (0.444, 0), (0.32, 0.077), (-0.23, 0.077)]:
                pts.append((sp_x + x * direction * math.cos(a) + d * math.sin(a), sp_y + height + y,
                            sp_z - x * direction * math.sin(a) + d * math.cos(a)))
        faces = [(4, 3, 2, 1, 0), (5, 6, 7, 8, 9)]
        faces += [(k, (k+1) % 5, (k+1) % 5+5, k+5) for k in range(5)]
        add_inlay(f"Sign_Arm_{j}", root, pts, faces if direction > 0 else [f[::-1] for f in faces], mat)
        add_sphere("Sign_Stud", sp_x + 0.123 * math.sin(a), sp_y + height,
                   sp_z + 0.123 * math.cos(a), 0.025, 0.025, 0.025, "M_MetalTrim", segs=6, rings=4, parent=root)

    # Stylized red-cap garden mushrooms near meeting pavilion & tree roots
    mush_clusters = [
        (-6.6, 5.1, 1.0), (-2.3, 4.9, 0.88), (-6.4, 6.6, 0.92),
        (-7.7, -2.2, 0.95), (7.6, -4.8, 0.88),
    ]
    for m_idx, (mx_c, mz_c, m_sc) in enumerate(mush_clusters):
        my_c = sample_terrain_y(mx_c, mz_c)
        for sub, (ox, oz, s) in enumerate([(0.0, 0.0, 1.0), (0.18, 0.13, 0.65)]):
            ms = m_sc * s
            add_cyl(f"Mush_Stem_{m_idx}_{sub}", mx_c + ox, my_c + 0.09 * ms, mz_c + oz, 0.036 * ms, 0.048 * ms, 0.18 * ms, "M_PlasterWall", segs=6, parent=root, bevel=0.0)
            add_sphere(f"Mush_Cap_{m_idx}_{sub}", mx_c + ox, my_c + 0.18 * ms, mz_c + oz, 0.11 * ms, 0.068 * ms, 0.11 * ms, "M_RoofTile", segs=8, rings=5, parent=root)

    # Short wooden post-and-rail fence accents along western meadow rim
    fence_runs = [
        [(-8.0, 0.6), (-8.5, 1.8), (-8.3, 3.0)],
        [(-7.6, -6.2), (-6.7, -7.2), (-5.6, -7.8)],
    ]
    for f_idx, pts in enumerate(fence_runs):
        for p_i, (fx_p, fz_p) in enumerate(pts):
            fy_p = sample_terrain_y(fx_p, fz_p)
            add_cyl(f"Fence_Post_{f_idx}_{p_i}", fx_p, fy_p + 0.34, fz_p, 0.058, 0.068, 0.68, "M_WoodDark", segs=8, parent=root, bevel=0.0)
            add_sphere(f"Fence_Cap_{f_idx}_{p_i}", fx_p, fy_p + 0.70, fz_p, 0.068, 0.042, 0.068, "M_WoodWarm", segs=6, rings=4, parent=root)
            if p_i < len(pts) - 1:
                nx_p, nz_p = pts[p_i + 1]
                ny_p = sample_terrain_y(nx_p, nz_p)
                mid_x, mid_z = 0.5 * (fx_p + nx_p), 0.5 * (fz_p + nz_p)
                mid_y = 0.5 * (fy_p + ny_p)
                seg_len = math.hypot(nx_p - fx_p, nz_p - fz_p)
                seg_ang = math.degrees(math.atan2(-(nz_p - fz_p), nx_p - fx_p))
                for ry_off in (0.28, 0.52):
                    add_box(f"Fence_Rail_{f_idx}_{p_i}_{ry_off:.2f}", mid_x, mid_y + ry_off, mid_z, seg_len, 0.065, 0.055, "M_WoodWarm", bevel=0.0, rot_y_deg=seg_ang, parent=root)

    rocks = [
        (-10.2, 0.5, 0.95, 0.55), (10.4, 1.0, 1.05, 0.60), (-5.8, 8.5, 1.15, 0.65),
        (7.1, 7.1, 0.92, 0.52), (-9.6, -4.4, 0.85, 0.48), (9.8, -4.2, 1.02, 0.56),
        (2.8, 9.2, 0.88, 0.50), (-3.3, -9.6, 1.10, 0.62),
    ]
    for idx, (rx_r, rz_r, rw, rh) in enumerate(rocks):
        build_shore_outcrop(root, idx, rx_r, rz_r, rw, rh)

    # Daisies at the foot of the trees break up the bright lawn.
    for idx, (x, z, sc) in enumerate(trees):
        for j in range(1 + idx % 2):
            a = 1.8 * idx + j * 2.6
            px, pz = x + sc*0.37*math.cos(a), z + sc*0.37*math.sin(a)
            flower_patch(root, px, sample_terrain_y(px, pz) + 0.105, pz, 0.30*sc, idx+j)
    # 6 Island Lampposts
    lamps = [(-1.32, -1.86), (2.6, -0.8), (-2.8, 2.2), (2.8, 2.6), (-1.4, 6.2), (2.2, 5.4)]
    for idx, (lx, lz) in enumerate(lamps):
        ly = sample_terrain_y(lx, lz)
        add_cyl(f"Lamp_Plinth_{idx}", lx, ly + 0.10, lz, 0.12, 0.16, 0.20, "M_PathStone", segs=8, parent=root, bevel=0.015)
        add_cyl(f"Lamp_Pole_{idx}", lx, ly + 0.96, lz, 0.05, 0.075, 1.66, "M_WoodDark", segs=8, parent=root, bevel=0.008)
        add_box(f"Lamp_Arm_{idx}", lx + 0.14, ly + 1.76, lz, 0.36, 0.07, 0.07, "M_WoodDark", bevel=0.01, parent=root)
        add_cyl(f"Lamp_Cap_{idx}", lx + 0.24, ly + 1.71, lz, 0.05, 0.16, 0.08, "M_MetalTrim", segs=8, parent=root, bevel=0.008)
        add_sphere(f"Lamp_Globe_{idx}", lx + 0.24, ly + 1.56, lz, 0.14, 0.16, 0.14,
                   "M_LanternGlow", segs=14, rings=10, parent=root)
        for y, r in ((0.31, 0.082), (1.59, 0.067), (1.84, 0.084)):
            add_cyl("Lamp_Band", lx, ly + y, lz, r, r, 0.046, "M_MetalTrim", segs=12, parent=root)
        add_cyl("Lamp_Foot", lx+0.24, ly+1.428, lz, 0.052, 0.103, 0.063, "M_MetalTrim", segs=12, parent=root)
        add_puff("Lamp_Tip", lx+0.24, ly+1.39, lz, 0.035, 0.054, 0.035, "M_WoodDark", parent=root)
        for dx in (-0.126, 0.126):
            add_tube_curve("Lamp_Rib", [(lx+0.24+dx*0.62, ly+1.44, lz),
                                        (lx+0.24+dx*1.13, ly+1.56, lz),
                                        (lx+0.24+dx*0.79, ly+1.68, lz)],
                           0.012, 0.014, "M_WoodDark", sides=5, parent=root)

    # Low beds around existing obstacles keep the walkway and gathering spots clear.
    for j, (x, z) in enumerate(lamps + [(sp_x, sp_z)]):
        flower_patch(root, x, sample_terrain_y(x, z) + 0.125, z, 0.335, j + 2)
    for j, (x, z) in enumerate([(-5.55, -0.72), (-5.98, -0.91), (-6.51, -1.06),
                                (-1.31, -3.79), (-1.46, -4.37), (2.45, -1.45), (7.15, -1.45)]):
        flower_patch(root, x, sample_terrain_y(x, z) + 0.125, z, 0.40, j)
    # Distant scenic islets + lighthouse
    islets = [(20.5, -14.5, 4.6, 2.2), (-21.5, -11.0, 4.2, 1.9), (-16.0, 17.5, 3.8, 1.5)]
    for idx, (ix, iz, ir, ih) in enumerate(islets):
        add_cyl(f"Islet_Base_{idx}", ix, -0.55, iz, ir * 0.72, ir, ih * 0.65, "M_Cliff", segs=14, parent=root, smooth=False, bevel=0.12)
        add_cyl(f"Islet_Top_{idx}", ix, -0.55 + ih * 0.38, iz, ir * 0.66, ir * 0.74, 0.36, "M_Grass", segs=14, parent=root, smooth=False, bevel=0.08)
        if idx == 0:
            ly_l = -0.55 + ih * 0.56
            add_cyl("Lighthouse_Base", ix, ly_l + 1.15, iz, 0.52, 0.78, 2.30, "M_PlasterWall", segs=12, parent=root, bevel=0.03)
            add_cyl("Lighthouse_Band", ix, ly_l + 1.25, iz, 0.66, 0.70, 0.52, "M_RoofTile", segs=12, parent=root, bevel=0.02)
            add_sphere("Lighthouse_Glow", ix, ly_l + 2.48, iz, 0.36, 0.32, 0.36, "M_LanternGlow", segs=10, rings=8, parent=root)
            add_cyl("Lighthouse_Cap", ix, ly_l + 2.92, iz, 0.05, 0.62, 0.56, "M_RoofTile", segs=12, parent=root, bevel=0.02)
        else:
            ty_t = -0.55 + ih * 0.56
            add_cyl(f"Islet_TreeT_{idx}", ix + 0.6, ty_t + 0.7, iz, 0.16, 0.24, 1.4, "M_Trunk", segs=8, parent=root, bevel=0.01)
            add_ico(f"Islet_TreeC_{idx}", ix + 0.6, ty_t + 1.8, iz, 1.15, 0.85, 1.15, "M_FoliageA", subdiv=1, warp_seed=idx, parent=root, smooth=True)

    join_children_preserve_empty(root, "Env_NatureAndIslets")


# ---------------------------------------------------------------------------
# World-Space Box-Projected UVs + BVHTree Hemisphere Vertex AO
# ---------------------------------------------------------------------------
def generate_world_box_uvs():
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        mesh = obj.data
        while len(mesh.uv_layers) > 0:
            mesh.uv_layers.remove(mesh.uv_layers[0])
        uv_layer = mesh.uv_layers.new(name="UVMap")
        mw = obj.matrix_world
        rot_m = mw.to_3x3()
        mats = list(mesh.materials)
        for poly in mesh.polygons:
            mat = mats[poly.material_index] if poly.material_index < len(mats) else None
            mname = mat.name if mat else ""
            scale = 0.62 if mname in ("M_RoofTile", "M_PlasterWall") else 0.38
            if mname in ("M_FabricAccent", "M_CoralCanvas", "M_IvoryCanvas"):
                scale = 0.96
            elif mname == "M_Grass":
                scale = 0.28
            elif mname in ("M_PlazaStone", "M_PathStone"):
                scale = 0.44
            if mname in ("M_FoliageA", "M_FoliageB", "M_Cliff"):
                for li in poly.loop_indices:
                    v_idx = mesh.loops[li].vertex_index
                    wp = mw @ mesh.vertices[v_idx].co
                    uv_layer.data[li].uv = ((wp.x + wp.z * 0.45) * scale, (wp.y + wp.z * 0.45) * scale)
                continue
            wn = (rot_m @ poly.normal).normalized()
            ax, ay, az = abs(wn.x), abs(wn.y), abs(wn.z)
            for li in poly.loop_indices:
                v_idx = mesh.loops[li].vertex_index
                wp = mw @ mesh.vertices[v_idx].co
                if az >= ax and az >= ay:
                    u, v = wp.x * scale, wp.y * scale
                elif ax >= ay:
                    u, v = wp.y * scale, wp.z * scale
                else:
                    u, v = wp.x * scale, wp.z * scale
                # Orient roof rows parallel to each eave. Posts get vertical grain.
                if mname == "M_RoofTile" and obj.name == "Landmark_CabinPavilion":
                    a = math.radians(42)
                    u = (wp.x * math.cos(a) + wp.y * math.sin(a)) * scale
                    v = (wp.y * math.cos(a) - wp.x * math.sin(a)) * scale
                    if wn.y > 0:
                        v = -v
                elif mname in ("M_Trunk", "M_WoodDark") and az < 0.5:
                    u, v = v, u
                uv_layer.data[li].uv = (u, v)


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
    # 16 well-distributed Fibonacci hemisphere directions (+Z up)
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
        # Ensure clean BYTE_COLOR CORNER attribute named "Color"
        while len(mesh.color_attributes) > 0:
            mesh.color_attributes.remove(mesh.color_attributes[0])
        col_attr = mesh.color_attributes.new(name="Color", type="BYTE_COLOR", domain="CORNER")
        mesh.color_attributes.active_color = col_attr
        mesh.color_attributes.render_color_index = 0

        mw = obj.matrix_world
        rot_m = mw.to_3x3().normalized()
        mats = list(mesh.materials)
        is_terrain = obj.name == "Terrain_Island"

        # Cache AO per vertex index for speed
        vert_ao = [1.0] * len(mesh.vertices)
        for v_i, v in enumerate(mesh.vertices):
            wp = mw @ v.co
            wn = (rot_m @ v.normal).normalized()
            up_ref = Vector((0, 0, 1)) if abs(wn.z) < 0.92 else Vector((1, 0, 0))
            t1 = wn.cross(up_ref).normalized()
            t2 = wn.cross(t1).normalized()
            origin = wp + wn * 0.04
            hits = 0
            for s in samples:
                d = t1 * s.x + t2 * s.y + wn * s.z
                hit = bvh.ray_cast(origin, d, 2.2)
                if hit[0] is not None:
                    # Distance-weighted soft occlusion
                    hits += 1.0 - min(1.0, hit[3] / 2.2) * 0.55
            occ = hits / count
            ground_lift = 1.0
            if not is_terrain and wp.z < 0.22:
                ground_lift = 0.84 + 0.16 * max(0.0, wp.z / 0.22)
            vert_ao[v_i] = max(0.46, min(1.0, (1.0 - occ * 0.62) * ground_lift))

        for poly in mesh.polygons:
            mat = mats[poly.material_index] if poly.material_index < len(mats) else None
            mname = mat.name if mat else ""
            skip = mat is not None and mname in EMISSIVE_OR_GLASS
            is_foliage = mname in ("M_FoliageA", "M_FoliageB")
            for li in poly.loop_indices:
                v_idx = mesh.loops[li].vertex_index
                if skip:
                    ao = 1.0
                else:
                    ao = vert_ao[v_idx]
                    if is_foliage:
                        wn_z = (rot_m @ mesh.vertices[v_idx].normal).normalized().z
                        canopy_grad = 0.72 + 0.32 * (wn_z * 0.5 + 0.5)
                        ao = max(0.42, min(1.0, ao * canopy_grad))
                col_attr.data[li].color = (ao, ao, ao, 1.0)


def main():
    clear_scene()
    init_materials()
    build_island_terrain()
    build_plaza_and_paths()
    build_cabin_pavilion()
    build_studio_colonnade()
    build_interactive_landmarks()
    build_string_lights()
    build_nature_and_surroundings()

    print("[build_world_island] Generating world-space box UVs...")
    generate_world_box_uvs()
    print("[build_world_island] Baking BVHTree vertex ambient occlusion...")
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
    print(f"[build_world_island] Exported {OUT_GLB} ({size_kb:.1f} KB)")


if __name__ == "__main__":
    main()
