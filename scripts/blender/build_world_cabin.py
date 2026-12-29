#!/usr/bin/env python3
"""
Build the Animal-Crossing cutaway seaside Personal Cabin ("Bifang Cabin")
with:
  - Stilt seaside plinth + right-side wooden porch + stone entry step
  - Genuine open panoramic seaside window on the back wall (live sky + ocean visible through!)
  - Two warm cutaway walls (back + left) with non-coplanar wainscot, baseboard, crown beams
  - Cozy interior furniture (upholstered sofa, bookcase, floor lamp, coffee table, open guestbook,
    standing mirror, personal workbench with monitor & charging phone dock, terracotta goal plant pot)
  - Right-side front entrance archway door, brass houseplate plaque, and porch mailbox
  - World-space box-projected UVs (TEXCOORD_0)
  - BVHTree hemisphere raycast Vertex-Color Ambient Occlusion (COLOR_0)

Output:
  src/apps/mobile/ai-messenger/world-scene/assets/world_cabin.glb
"""

import math
from pathlib import Path

import bpy
from mathutils import Euler, Vector
from mathutils.bvhtree import BVHTree

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent.parent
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


def apply_bevel(obj, width=0.02, segments=1):
    mod = obj.modifiers.new("Bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(32)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def add_box(name, tx, ty, tz, sx, sy, sz, mat_name, bevel=0.018, rot_y_deg=0.0, rot_x_deg=0.0, rot_z_deg=0.0, smooth=False, segments=1):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=to_bl(tx, ty, tz))
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (sx, sz, sy)
    obj.rotation_euler = Euler((math.radians(rot_x_deg), math.radians(rot_z_deg), math.radians(rot_y_deg)), "XYZ")
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if bevel > 0.0:
        apply_bevel(obj, width=min(bevel, min(sx, sy, sz) * 0.47), segments=segments)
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


def add_surface(name, vertices, faces, mat_name, smooth=False):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([to_bl(*v) for v in vertices], [], faces)
    mesh.materials.append(MATS[mat_name])
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    set_smooth(obj, smooth)
    return obj


def build_compass_rug():
    # Keep the embroidery below the ground FX and the walking surface at 2 cm.
    cx, cz = 0.05, 0.35
    for i, (radius, top, mat) in enumerate([
        (1.59, 0.010, "M_FabricAccent"), (1.55, 0.013, "M_IvoryCanvas"),
        (1.45, 0.016, "M_FabricAccent"), (0.72, 0.018, "M_IvoryCanvas"),
        (0.67, 0.020, "M_FabricAccent"),
    ]):
        add_cyl(f"Cab_Weave_{i}", cx, top / 2, cz, radius, radius, top, mat, segs=64, smooth=False)
    # Two-tone compass points. Adjacent triangles share their edges, never their faces.
    for side, mat in [(-1, "M_Sand"), (1, "M_PlasterWall")]:
        vertices, faces = [], []
        for i in range(8):
            theta = i * math.pi / 4
            radius = 1.16 if i % 2 == 0 else 0.83
            for a, r in [(theta, 0), (theta, radius), (theta + side * math.pi / 8, 0.26)]:
                vertices.append((cx + r * math.sin(a), 0.023, cz - r * math.cos(a)))
            j = len(vertices) - 3
            faces.append((j, j + 1, j + 2) if side < 0 else (j, j + 2, j + 1))
        add_surface(f"Cab_Compass_{side}", vertices, faces, mat)
    add_cyl("Cab_CompassHub", cx, 0.022, cz, 0.11, 0.11, 0.008, "M_Clay", segs=24, smooth=False)


def build_curtains():
    # Gather the folds at each brass tie, widening toward the rod and the hem.
    add_cyl("Cab_Rod", 0, 2.75, -2.45, 0.025, 0.025, 3.97, "M_WoodDark", rot_z_deg=90)
    for side in (-1, 1):
        add_puff("Cab_Finial", side * 2.00, 2.75, -2.45, 0.062, 0.062, 0.062, "M_MetalTrim")
        profile = [(2.76, 1.48, 0.70), (2.31, 1.50, 0.63), (1.80, 1.56, 0.50),
                   (1.40, 1.62, 0.34), (1.18, 1.65, 0.20), (0.97, 1.64, 0.29),
                   (0.67, 1.61, 0.43), (0.60, 1.60, 0.45), (0.53, 1.60, 0.47)]
        verts, faces = [], []
        steps = 24
        for row, (y, center, width) in enumerate(profile):
            for col in range(steps + 1):
                t = col / steps
                fold = math.cos(t * 8 * math.pi)
                hem = 0.016 * fold if row >= 6 else 0.0
                verts.append((side * (center + (t - 0.5) * width), y + hem, -2.45 + width * fold * 0.080))
                if row and col:
                    k = len(verts) - 1
                    face = (k - steps - 2, k - 1, k, k - steps - 1)
                    faces.append(face if side > 0 else face[::-1])
        panel = add_surface("Cab_Drape", verts, faces, "M_IvoryCanvas", smooth=True)
        panel.data.materials.append(MATS["M_FabricAccent"])
        for poly in panel.data.polygons:
            if poly.index // steps == 6 or poly.index % steps == 0:
                poly.material_index = 1
        add_box("Cab_Tie", side * 1.65, 1.18, -2.45, 0.25, 0.074, 0.10, "M_MetalTrim", bevel=0.02)
        add_cyl("Cab_Tassel", side * 1.56, 1.074, -2.37, 0.036, 0.012, 0.14, "M_MetalTrim", segs=10)
    # A warm string of bulbs droops between the two curtain brackets.
    for i in range(13):
        x = (i - 6) * 0.3
        y = 2.87 + x * x * 0.065
        if i < 12:
            dy = ((x + 0.3) ** 2 - x ** 2) * 0.065
            add_box("Cab_Cord", x + 0.15, y + dy / 2, -2.53, math.hypot(0.3, dy) + 0.004,
                    0.013, 0.013, "M_WoodDark", bevel=0, rot_z_deg=-math.degrees(math.atan2(dy, 0.3)))
        if i % 2:
            add_cyl("Cab_Socket", x, y - 0.03, -2.53, 0.026, 0.019, 0.064, "M_MetalTrim", segs=8)
            add_puff("Cab_Bulb", x, y - 0.09, -2.53, 0.044, 0.055, 0.044, "M_LanternGlow")


def add_quilted_pillow(side):
    # Both faces share the same seam. Gather the cloth at the button and
    # project the appliqué onto the inflated surface, including the folds.
    center = to_bl(-0.35 + side * 0.524, 0.637, -1.767)
    rotation = Euler(tuple(map(math.radians, (-16, side * 10, -side * 21))), "XYZ").to_matrix()
    cloth, trim = ("M_CoralCanvas", "M_IvoryCanvas") if side < 0 else ("M_IvoryCanvas", "M_FabricAccent")

    def point(x, y, face=1, relief=0.0):
        r = x**4 + y**4
        falloff = max(0, 1 - r) ** 0.54
        pull = math.exp(-13 * (x*x + y*y))
        pleat = math.sin(14*x + 2*y) * math.sin(13*y - x)
        z = (0.116 - 0.029 * pull + 0.009 * pleat * r) * falloff
        q = center + rotation @ to_bl(0.208*x, 0.207*y, face*z + relief)
        return (q.x, q.z, -q.y)

    def ring(r, i, face=1, relief=0.0):
        angle = i * math.tau / count
        x, y = math.cos(angle), math.sin(angle)
        k = r / (x**4 + y**4)**0.25
        return point(k*x, k*y, face, relief)

    count = 40
    verts, faces = [ring(1.0, i) for i in range(count)], []
    for sign in (1, -1):
        last = 0
        for radius in (0.986, 0.94, 0.86, 0.74, 0.61, 0.47, 0.34, 0.22, 0.12):
            first = len(verts)
            verts.extend(ring(radius, i, sign) for i in range(count))
            for i in range(count):
                j = (i + 1) % count
                faces.append((last+i, last+j, first+j, first+i)[::sign])
            last = first
        verts.append(point(0, 0, sign))
        for i in range(count):
            faces.append((last+i, last+(i+1)%count, len(verts)-1)[::sign])
    add_surface("Cab_Quilt", verts, faces, cloth, smooth=True)

    stitches, panels = [], []
    for i in range(count):
        stitches.extend((ring(0.922, i, relief=0.004), ring(0.898, i, relief=0.004)))
        j = (i + 1) % count
        panels.append((2*i, 2*j, 2*j+1, 2*i+1))
    for petal in range(7):
        a = petal * math.tau / 7 + 0.20
        vx, vy = math.cos(a), math.sin(a)
        for j in range(9):
            t = j / 8
            d = 0.045 + 0.56*t
            width = 0.012 + 0.119 * math.sin(t*math.pi)**0.55
            k = len(stitches)
            for w in (-width, width):
                stitches.append(point(vx*d - vy*w, vy*d + vx*w, relief=0.005))
            if j:
                panels.append((k-2, k, k+1, k-1))
    add_surface("Cab_Applique", stitches, panels, trim, smooth=True)
    add_puff("Cab_Tuft", *point(0, 0, relief=0.014), 0.031, 0.029, 0.021, "M_Marigold")


def build_reading_corner():
    # Wood plinth, two padded seats, softly rolled arms and contrast piping.
    for x in (-1.08, 0.38):
        for z in (-2.05, -1.52):
            add_cyl("Cab_SofaFoot", x, 0.075, z, 0.047, 0.061, 0.15, "M_WoodDark", segs=10)
    add_box("Cab_SofaRail", -0.35, 0.15, -1.78, 1.77, 0.11, 0.78, "M_WoodDark", bevel=0.025)
    add_box("Cab_SofaBase", -0.35, 0.235, -1.78, 1.86, 0.16, 0.85, "M_FabricAccent", bevel=0.055, segments=3)
    for side in (-1, 1):
        x = -0.35 + side * 0.385
        add_box("Cab_Seat", x, 0.364, -1.685, 0.756, 0.175, 0.70, "M_FabricAccent", bevel=0.080, segments=3)
        add_box("Cab_Piping", x, 0.36, -1.334, 0.64, 0.012, 0.012, "M_Sand", bevel=0.003)
        add_box("Cab_Backrest", x, 0.61, -2.075, 0.792, 0.69, 0.265, "M_FabricAccent",
                bevel=0.11, rot_x_deg=-9, segments=4)
        add_box("Cab_Arm", -0.35 + side * 0.856, 0.46, -1.78, 0.207, 0.43, 0.86,
                "M_FabricAccent", bevel=0.095, segments=4)
        add_quilted_pillow(side)
        # Shallow button tufts and a welt over the front corners.
        for dx in (-0.174, 0.174):
            add_puff("Cab_BackButton", x + dx, 0.746, -1.96, 0.025, 0.025, 0.016, "M_GlazedTeal")
        add_box("Cab_Welt", x, 0.314, -1.777, 0.772, 0.022, 0.755, "M_GlazedTeal", bevel=0.01, segments=2)

    # A folded woven throw follows the seat cushion over its front edge.
    profile = [(-1.82, 0.466), (-1.61, 0.48), (-1.52, 0.482), (-1.42, 0.47),
               (-1.355, 0.45), (-1.316, 0.415), (-1.31, 0.385), (-1.304, 0.33),
               (-1.300, 0.286), (-1.299, 0.261), (-1.296, 0.24), (-1.29, 0.195)]
    verts, faces = [], []
    for row, (z, y) in enumerate(profile):
        for col in range(13):
            fold = math.sin(col * 1.45 + row * 0.12) * 0.009
            verts.append((-0.961 + col * 0.031 + 0.007 * row, y + fold, z + fold))
            if col and row:
                k = len(verts) - 1
                faces.append((k - 14, k - 1, k, k - 13))
    throw = add_surface("Cab_Throw", verts, faces, "M_IvoryCanvas", smooth=True)
    throw.data.materials.append(MATS["M_CoralCanvas"])
    throw.data.materials.append(MATS["M_Marigold"])
    throw.data.materials.append(MATS["M_FabricAccent"])
    for poly in throw.data.polygons:
        row, col = divmod(poly.index, 12)
        if row in (1, 7, 9) or col in (1, 10):
            poly.material_index = 1
        elif row == 5:
            poly.material_index = 2 if col % 2 else 3
    for i, (x, y, z) in enumerate(verts[-13::2]):
        add_cyl(f"Cab_Fringe_{i}", x, y - 0.024, z, 0.009, 0.005, 0.054, "M_IvoryCanvas", segs=6)

    # Shelves and books use one local coordinate frame. The open side faces the room.
    def shelf_box(name, x, y, z, w, h, d, mat, bevel=0.009):
        return add_box("Cab_" + name, -2.52 + x, y, -1.65 + z, w, h, d, mat, bevel=bevel)

    shelf_box("ShelfBack", -0.218, 0.92, 0, 0.046, 1.73, 1.09, "M_WoodDark")
    for side in (-1, 1):
        shelf_box("ShelfSide", 0, 0.89, side * 0.54, 0.50, 1.78, 0.076, "M_HoneyOak")
    for level in range(4):
        y = 0.16 + 0.412 * level
        shelf_box("Shelf", 0, y - 0.03, 0, 0.49, 0.06, 1.04, "M_HoneyOak")
        colors = ["M_GlazedTeal", "M_Clay", "M_Sand", "M_PlasterWall", "M_MonitorFrame"]
        side = 1 if level % 2 else -1
        for i in range(5):
            h = (0.28, 0.32, 0.24, 0.30, 0.26)[i]
            z = side * (0.42 - i * 0.095)
            shelf_box("Volume", 0.059, y + h / 2, z, 0.30, h, 0.09, colors[(i + level) % 5])
            if i % 2 == 0:
                shelf_box("Spine", 0.211, y + h - 0.067, z, 0.008, 0.023, 0.078, "M_MetalTrim", 0)
        for i in range(2 + level % 2):
            shelf_box("Journal", 0.05, y + 0.038 + i * 0.077, -side * 0.274,
                      0.29, 0.076, 0.325, colors[(i * 2 + level) % 5])
    shelf_box("ShelfCap", 0, 1.78, 0, 0.58, 0.095, 1.24, "M_HoneyOak", 0.023)
    add_cyl("Cab_HerbPot", -2.49, 1.92, -1.42, 0.105, 0.135, 0.19, "M_PlasterWall")
    for i in range(7):
        a = i * math.tau / 7
        leaf = add_puff("Cab_Leaf", -2.49 + math.cos(a) * 0.10, 2.077 + 0.044 * (i % 3),
                        -1.42 + math.sin(a) * 0.10, 0.061, 0.156, 0.062,
                        "M_FoliageA" if i % 2 else "M_FoliageB")
        leaf.rotation_euler = Euler((0, 0.56, -a))
    shelf_box("Keepsake", 0.04, 1.935, -0.247, 0.27, 0.213, 0.33, "M_Clay")
    shelf_box("KeepsakeLid", 0.04, 2.047, -0.247, 0.29, 0.048, 0.35, "M_Sand")


def build_mirror():
    # All layers share a single tilted frame. A rounded brass rim sits proud of the body.
    angle = -53
    rad = math.radians(angle)
    def layer(name, offset, width, height, thickness, mat, radius):
        return add_box("Cab_Mir" + name, -2.45 + math.cos(rad) * offset, 0.98,
                       1.15 - math.sin(rad) * offset, thickness, height, width, mat,
                       bevel=radius, rot_y_deg=angle, segments=3)

    layer("Frame", 0, 0.85, 1.57, 0.12, "M_WoodDark", 0.05)
    layer("Trim", 0.059, 0.775, 1.485, 0.034, "M_MetalTrim", 0.015)
    layer("Silver", 0.080, 0.689, 1.399, 0.016, "M_MonitorFrame", 0.006)
    layer("Glass", 0.098, 0.68, 1.39, 0.012, "M_GlassTint", 0)
    add_box("Cab_MirBase", -2.45, 0.045, 1.15, 0.42, 0.09, 0.96, "M_WoodDark", bevel=0.031, rot_y_deg=angle)
    for s in (-1, 1):
        add_cyl("Cab_MirUpright", -2.45 + s * math.sin(rad) * 0.455, 0.56,
                1.15 + s * math.cos(rad) * 0.455, 0.042, 0.035, 1.04, "M_WoodWarm")
        add_puff("Cab_MirHinge", -2.45 + s * math.sin(rad) * 0.455, 1.08,
                 1.15 + s * math.cos(rad) * 0.455, 0.062, 0.062, 0.062, "M_MetalTrim")


def build_harbor():
    # Beyond the walkable deck, a striped beacon marks the far side of the cove.
    x, z = -5.65, -14.0
    for dx, dz, radius, height in [(0, 0, 2.1, 0.91), (1.9, 0.25, 1.06, 0.56), (-2.1, 0.4, 0.94, 0.50),
                                     (9.9, -2.0, 1.9, 1.05), (8.4, -1.5, 0.98, 0.63), (12, -2.1, 1.17, 0.78)]:
        add_puff("Cove_Stone", x + dx, -0.5, z + dz, radius, height, radius * 0.74,
                 "M_PathStone", segs=10, rings=8, smooth=False)
        add_puff("Cove_Grass", x + dx, height * 0.66 - 0.46, z + dz, radius * 0.74,
                 height * 0.43, radius * 0.54, "M_FoliageB")
    for dx, dz, y, scale in [(-1.2, 0.3, 0.30, 0.75), (1.28, -0.1, 0.28, 1.12), (1.78, 0, 0.06, 0.74),
                              (9.25, -1.6, 0.44, 1.15), (10.2, -2.0, 0.57, 1.48), (11.2, -2.0, 0.3, 0.88)]:
        add_cyl("Cove_Trunk", x + dx, y + 0.16, z + dz, 0.09, 0.065, 0.45, "M_Trunk", segs=8)
        for level in range(3):
            add_cyl("Cove_Pine", x + dx, y + (0.58 + level * 0.36) * scale, z + dz,
                    (0.49 - level * 0.083) * scale, 0.035, 0.93 * scale,
                    "M_FoliageB" if level == 2 else "M_FoliageA", segs=9)
    for i in range(5):
        add_cyl("Cove_Tower", x, 0.52 + i * 0.45, z, 0.57 - i * 0.045, 0.525 - i * 0.045,
                0.45, "M_Clay" if i % 2 else "M_PlasterWall")
    add_cyl("Cove_Gallery", x, 2.63, z, 0.46, 0.57, 0.16, "M_MonitorFrame")
    add_cyl("Cove_Beacon", x, 2.99, z, 0.34, 0.34, 0.58, "M_LanternGlow")
    for i in range(6):
        a = i * math.tau / 6
        add_cyl("Cove_Post", x + 0.35 * math.cos(a), 2.99, z + 0.35 * math.sin(a),
                0.032, 0.032, 0.61, "M_MonitorFrame", segs=6)
    add_cyl("Cove_Roof", x, 3.43, z, 0.55, 0.078, 0.37, "M_RoofTile")
    add_puff("Cove_Cap", x, 3.67, z, 0.098, 0.114, 0.098, "M_MetalTrim")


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

    build_compass_rug()


def build_walls_and_window():
    # Wall height 3.15m; thick 0.22m diorama cutaway shells.
    # Back wall centered at z = -2.75 (inner face z = -2.64, outer face z = -2.86).
    # Open panoramic seaside window: x in [-1.65, 1.65], y in [0.44, 2.62]
    add_box("Cab_BackLeft", -2.40, 1.575, -2.75, 1.50, 3.15, 0.22, "M_PlasterWall", bevel=0.015)
    add_box("Cab_BackRight", 2.40, 1.575, -2.75, 1.50, 3.15, 0.22, "M_PlasterWall", bevel=0.015)
    add_box("Cab_BackSillWall", 0.0, 0.22, -2.75, 3.30, 0.44, 0.22, "M_PlasterWall", bevel=0.012)
    add_box("Cab_BackLintel", 0.0, 2.885, -2.75, 3.30, 0.53, 0.22, "M_PlasterWall", bevel=0.012)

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


    # Exterior coastal balcony ledge & railing outside the panoramic window
    add_box("Cab_BalconyDeck", 0.0, -0.06, -3.16, 4.10, 0.14, 0.68, "M_WoodWarm", bevel=0.016)
    add_box("Cab_BalconyRailTop", 0.0, 0.72, -3.44, 4.06, 0.07, 0.09, "M_WoodDark", bevel=0.012)
    for px in (-1.92, -0.96, 0.0, 0.96, 1.92):
        add_box(f"Cab_BalconyPost_{px:.1f}", px, 0.34, -3.44, 0.08, 0.72, 0.08, "M_WoodDark", bevel=0.010)

    # Two small coastal potted greenery planters sitting outside the window sill
    for idx, px in enumerate((-1.32, 1.32)):
        add_cyl(f"Cab_ExtPot_{idx}", px, 0.14, -3.14, 0.15, 0.19, 0.28, "M_Clay", segs=12)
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
    add_box("Cab_ArtSea", -2.845, 1.63, -0.18, 0.014, 0.34, 1.04, "M_GlazedTeal", bevel=0.003)
    add_puff("Cab_ArtSun", -2.84, 1.98, 0.02, 0.015, 0.12, 0.12, "M_Clay", segs=12, rings=8)

    # Warm wall sconce lamp on left wall between painting and front edge
    add_box("Cab_SconceBase", -2.91, 1.92, 1.88, 0.06, 0.24, 0.14, "M_WoodDark", bevel=0.010)
    add_cyl("Cab_SconceShade", -2.75, 1.98, 1.88, 0.11, 0.08, 0.19, "M_LanternGlow", segs=14)
    add_box("Cab_SconceArm", -2.83, 1.89, 1.88, 0.16, 0.035, 0.035, "M_MetalTrim", bevel=0.006)


def build_furniture():
    build_reading_corner()
    build_mirror()

    # 2. Floor lamp beside sofa at (-1.75, 0.0, -2.05)
    add_cyl("Cab_LampBase", -1.75, 0.03, -2.05, 0.22, 0.19, 0.06, "M_WoodDark", segs=18)
    add_cyl("Cab_LampPole", -1.75, 0.80, -2.05, 0.03, 0.025, 1.50, "M_MetalTrim", segs=12)
    add_cyl("Cab_LampShade", -1.75, 1.58, -2.05, 0.25, 0.16, 0.32, "M_LanternGlow", segs=20)

    for y, r in [(1.433, 0.249), (1.73, 0.17)]:
        add_cyl("Cab_LampBraid", -1.75, y, -2.05, r, r, 0.025, "M_MetalTrim", segs=24)
    add_cyl("Cab_LampPull", -1.63, 1.32, -2.05, 0.007, 0.007, 0.28, "M_MetalTrim", segs=6)
    add_puff("Cab_LampBead", -1.63, 1.181, -2.05, 0.026, 0.037, 0.026, "M_Clay")

    # 3. Low coffee table + open guestbook (`target: "guestbook"`) at (0.05, 0.0, -0.45)
    add_box("Cab_TableTop", 0.05, 0.34, -0.45, 1.18, 0.07, 0.67, "M_DeskSurface", bevel=0.031, segments=3)
    add_box("Cab_TableShelf", 0.05, 0.146, -0.45, 1.00, 0.043, 0.53, "M_HoneyOak")
    for lx, lz in ((-0.42, -0.68), (0.52, -0.68), (-0.42, -0.22), (0.52, -0.22)):
        add_cyl(f"Cab_TableLeg_{lx:.2f}_{lz:.2f}", lx, 0.16, lz, 0.038, 0.048, 0.32, "M_WoodDark", segs=10)
    add_box("Cab_TableApron", 0.05, 0.278, -0.45, 1.035, 0.07, 0.54, "M_HoneyOak", bevel=0.014)
    for i in range(2):
        add_box("Cab_Journal", 0.225, 0.192 + i * 0.048, -0.41, 0.32, 0.046, 0.235,
                "M_GlazedTeal" if i else "M_CoralCanvas", rot_y_deg=12 - 15 * i, bevel=0.008)
    # Bookmatched oak edge and a narrow brass string inlay.
    add_box("Cab_EdgeBand", 0.05, 0.312, -0.45, 1.164, 0.021, 0.655, "M_HoneyOak", bevel=0.009, segments=2)
    for side in (-1, 1):
        add_box("Cab_Inlay", 0.05, 0.3755, -0.45 + 0.277*side, 1.05, 0.002, 0.006, "M_MetalTrim", bevel=0)
        add_box("Cab_Inlay", 0.05 + 0.525*side, 0.3755, -0.45, 0.006, 0.002, 0.56, "M_MetalTrim", bevel=0)
    # Open leather-bound guestbook
    add_box("Cab_GuestCover", -0.05, 0.388, -0.45, 0.44, 0.024, 0.30, "M_Clay", bevel=0.006, rot_y_deg=10.0)
    add_box("Cab_GuestPageL", -0.15, 0.408, -0.43, 0.18, 0.016, 0.25, "M_PlasterWall", bevel=0.004, rot_y_deg=10.0)
    add_box("Cab_GuestPageR", 0.04, 0.408, -0.465, 0.18, 0.016, 0.25, "M_PlasterWall", bevel=0.004, rot_y_deg=10.0)
    add_box("Cab_GuestRibbon", -0.055, 0.419, -0.448, 0.028, 0.008, 0.32, "M_MetalTrim", bevel=0.002, rot_y_deg=10.0)
    # Ceramic tea mug next to the guestbook
    add_cyl("Cab_Mug", 0.38, 0.439, -0.36, 0.052, 0.062, 0.106, "M_PlasterWall", segs=28)
    add_cyl("Cab_MugDip", 0.38, 0.413, -0.36, 0.053, 0.058, 0.045, "M_GlazedTeal", segs=28)
    add_cyl("Cab_MugLip", 0.38, 0.491, -0.36, 0.064, 0.064, 0.009, "M_GlazedTeal", segs=28)
    add_cyl("Cab_MugTea", 0.38, 0.495, -0.36, 0.053, 0.053, 0.003, "M_WoodDark", segs=28, smooth=False)
    for i in range(12):
        a = i * math.tau / 12
        add_puff("Cab_GlazeDot", 0.38 + 0.058*math.cos(a), 0.461, -0.36 + 0.058*math.sin(a),
                 0.007, 0.010, 0.007, "M_GlazedTeal", segs=6, rings=4)

    add_cyl("Cab_Coaster", 0.38, 0.381, -0.36, 0.101, 0.101, 0.012, "M_GlazedTeal")
    bpy.ops.mesh.primitive_torus_add(major_radius=0.036, minor_radius=0.009, major_segments=14,
                                    minor_segments=6, location=to_bl(0.446, 0.441, -0.36),
                                    rotation=(math.pi / 2, 0, 0))
    handle = bpy.context.active_object
    handle.name = "Cab_MugHandle"
    handle.data.materials.append(MATS["M_PlasterWall"])
    for i in range(3):
        add_box("Cab_GuestLines", -0.15, 0.418, -0.47 + 0.043 * i, 0.124 - i * 0.017,
                0.003, 0.010, "M_WoodWarm", bevel=0, rot_y_deg=10)
    add_cyl("Cab_Seal", 0.075, 0.42, -0.39, 0.028, 0.028, 0.006, "M_Clay")
    add_cyl("Cab_SealStamp", 0.075, 0.424, -0.39, 0.014, 0.014, 0.003, "M_Marigold", segs=6)
    for i in range(3):
        add_box("Cab_Ink", 0.03, 0.418, -0.552 + 0.024*i, 0.126 - i*0.021,
                0.003, 0.005, "M_WoodDark", bevel=0, rot_y_deg=10)
    # A thin keepsake ribbon spilling over the leather cover.
    add_box("Cab_Bookmark", -0.026, 0.425, -0.31, 0.020, 0.005, 0.124,
            "M_CoralCanvas", bevel=0, rot_y_deg=10)
    add_box("Cab_BookmarkEnd", -0.012, 0.402, -0.235, 0.020, 0.006, 0.060,
            "M_CoralCanvas", rot_x_deg=56, rot_y_deg=10, bevel=0)

    # 6. Personal Workbench (`target: "workbench"`) at (2.18, 0.0, -1.72) rotated -26 deg
    wb_x, wb_z, wb_rot = 2.18, -1.72, -26.0
    wb_rad = math.radians(wb_rot)
    add_box("Cab_DeskTop", wb_x, 0.72, wb_z, 1.42, 0.075, 0.78, "M_DeskSurface", bevel=0.018, rot_y_deg=wb_rot)
    for lx, lz in ((-0.60, -0.30), (0.60, -0.30), (-0.60, 0.30), (0.60, 0.30)):
        wx = wb_x + lx * math.cos(wb_rad) + lz * math.sin(wb_rad)
        wz = wb_z - lx * math.sin(wb_rad) + lz * math.cos(wb_rad)
        add_box(f"Cab_DeskLeg_{lx:.2f}_{lz:.2f}", wx, 0.35, wz, 0.075, 0.70, 0.075, "M_HoneyOak", bevel=0.010, rot_y_deg=wb_rot)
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

    def desk_box(name, lx, y, lz, w, h, d, mat):
        add_box("Cab_" + name, wb_x + lx * math.cos(wb_rad) + lz * math.sin(wb_rad), y,
                wb_z - lx * math.sin(wb_rad) + lz * math.cos(wb_rad), w, h, d, mat,
                bevel=0.009, rot_y_deg=wb_rot)

    desk_box("Drawer", 0, 0.617, 0.0, 1.12, 0.156, 0.66, "M_HoneyOak")
    desk_box("Handle", 0, 0.62, 0.347, 0.21, 0.036, 0.048, "M_MetalTrim")
    desk_box("DeskPad", -0.024, 0.764, 0.192, 0.839, 0.012, 0.314, "M_FabricAccent")
    desk_box("Keyboard", -0.095, 0.788, 0.19, 0.536, 0.036, 0.181, "M_MonitorFrame")
    for i in range(3):
        desk_box("KeyRow", -0.095, 0.809, 0.142 + i * 0.047, 0.465, 0.011, 0.032, "M_PlasterWall")
    add_puff("Cab_Mouse", wb_x + 0.16, 0.80, wb_z + 0.30, 0.053, 0.04, 0.075, "M_PlasterWall")

    # 7. Indoor Goal Plant Pot (`target: "plant"`) sunlit between sofa & workbench at (0.98, 0.0, -2.26)
    add_cyl("Cab_GoalPot", 0.98, 0.21, -2.26, 0.19, 0.25, 0.42, "M_Clay", segs=18)
    add_cyl("Cab_GoalPotRim", 0.98, 0.40, -2.26, 0.275, 0.275, 0.065, "M_Clay", segs=18)
    add_cyl("Cab_GoalGlaze", 0.98, 0.329, -2.26, 0.236, 0.247, 0.073, "M_PlasterWall", segs=20)
    add_cyl("Cab_GoalFoot", 0.98, 0.035, -2.26, 0.215, 0.226, 0.055, "M_GlazedTeal", segs=20)
    add_cyl("Cab_GoalSoil", 0.98, 0.415, -2.26, 0.225, 0.225, 0.05, "M_WoodDark", segs=16)

    # 8. Front Entrance Archway & Door (`target: "door"`) at (2.98, 0.0, 0.95)
    add_box("Cab_DoorJambL", 2.98, 1.16, 0.38, 0.18, 2.32, 0.14, "M_WoodDark", bevel=0.014)
    add_box("Cab_DoorJambR", 2.98, 1.16, 1.52, 0.18, 2.32, 0.14, "M_WoodDark", bevel=0.014)
    add_box("Cab_DoorLintel", 2.98, 2.36, 0.95, 0.22, 0.18, 1.38, "M_WoodDark", bevel=0.016)
    # The open leaf swings out onto the porch, leaving the way to the island visible.
    angle = math.radians(57)
    def door_pos(dx, dz):
        return (3 + dx * math.cos(angle) + dz * math.sin(angle),
                0.44 - dx * math.sin(angle) + dz * math.cos(angle))

    x, z = door_pos(0, 0.51)
    add_box("Cab_DoorLeaf", x, 1.12, z, 0.09, 2.22, 1.02, "M_GlazedTeal", rot_y_deg=57)
    for offset, r, mat in [(-0.053, 0.307, "M_WoodDark"), (-0.071, 0.278, "M_MetalTrim"),
                           (-0.090, 0.223, "M_MonitorFrame"), (-0.109, 0.216, "M_GlassTint")]:
        x, z = door_pos(offset, 0.51)
        add_cyl("Cab_PortHole", x, 1.58, z, r, r, 0.019, mat, segs=32,
                rot_z_deg=90, rot_y_deg=57, smooth=False)
    for offset in (-0.08, 0.08):
        x, z = door_pos(offset, 0.88)
        add_puff("Cab_Knob", x, 0.96, z, 0.062, 0.062, 0.062, "M_MetalTrim")
    for height in (0.20, 0.79):
        x, z = door_pos(-0.058, 0.51)
        add_box("Cab_Rail", x, height, z, 0.036, 0.074, 0.84, "M_HoneyOak", rot_y_deg=57)
    # Welcome doormat inside the door
    add_box("Cab_Doormat", 2.42, 0.014, 0.95, 0.62, 0.028, 0.96, "M_FabricAccent", bevel=0.010)
    add_box("Cab_DoormatTrim", 2.42, 0.010, 0.95, 0.70, 0.018, 1.04, "M_WoodDark", bevel=0.008)

    for i in range(2):
        add_box("Cab_MatBand", 2.42, 0.03, 0.95 + (i - 0.5) * 0.755,
                0.58, 0.004, 0.034, "M_Sand", bevel=0)

    # 9. Houseplate Plaque (`target: "doorplate"`) mounted on the upper back-right warm wall
    # facing straight +Z so NO.XXX is crisp & unobstructed from every cutaway angle
    add_box("Cab_PlateBack", 2.36, 2.02, -2.60, 0.74, 0.36, 0.05, "M_WoodDark", bevel=0.012)
    add_box("Cab_PlateBrass", 2.36, 2.02, -2.565, 0.66, 0.29, 0.024, "M_MetalTrim", bevel=0.008)

    # 10. Porch Mailbox (`target: "mailbox"`) at (3.55, -0.04, 1.85)
    add_box("Cab_MailPost", 3.55, 0.44, 1.85, 0.10, 0.96, 0.10, "M_WoodDark", bevel=0.012)
    add_box("Cab_MailBase", 3.55, 0.94, 1.85, 0.28, 0.05, 0.46, "M_WoodDark", bevel=0.008)
    add_box("Cab_MailBody", 3.55, 1.09, 1.85, 0.26, 0.26, 0.44, "M_Clay", bevel=0.045)
    add_box("Cab_MailRoof", 3.55, 1.24, 1.85, 0.28, 0.08, 0.48, "M_WoodDark", bevel=0.020)
    add_box("Cab_MailSlot", 3.55, 1.13, 2.078, 0.18, 0.05, 0.020, "M_MetalTrim", bevel=0.004)


def generate_world_box_uvs():
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        mesh = obj.data
        uv_layer = mesh.uv_layers.active or mesh.uv_layers.new(name="UVMap")
        mw = obj.matrix_world
        rot_m = mw.to_3x3().normalized()
        upright = obj.dimensions.z > max(obj.dimensions.x, obj.dimensions.y)
        for poly in mesh.polygons:
            mat = mesh.materials[poly.material_index].name
            cloth = mat in ("M_FabricAccent", "M_IvoryCanvas", "M_CoralCanvas")
            scale = 0.99 if cloth else 0.52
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
                if upright and mat in ("M_WoodDark", "M_HoneyOak"):
                    u, v_uv = v_uv, u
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
    build_curtains()
    build_furniture()
    build_harbor()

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
