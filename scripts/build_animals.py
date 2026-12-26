"""
PawPop 3D — True Nintendo / Pop-Mart Ball-Socket Capsule Plush Animals (Blender 5.3.1)

Fixes bat-wing torso stretching, collarbone V-notches, puckered open mouth, and fuzzy markings:
  - Plump rounded torso + neck bridge weighted ONLY to hips/spine/chest/neck (belly stays 100% round!)
  - Deep-socket ball-joint 2-bone capsule arms/flippers, legs, 2-bone ears & 3-bone tails whose
    spherical hemisphere root domes sit concentric with the bone pivot buried deep inside the torso/head:
    ZERO flat caps, ZERO separation, ZERO bat-wing webbing, ZERO shoulder notch at ANY pose angle!
  - Seamless world-space COLOR_0 fur painting across subsurf-smooth high-res parts (crisp markings!)
  - Wide joyful half-moon 'D' open happy mouth (no puckered 'o'!), centered Panda cream ^_^ arcs
  - Snake kept as one continuous smooth 48-ring Catmull-Rom coiled serpent entering heart-shaped head
  - 11 smooth 30fps NLA animations exported to GLB + BOTH idle & mid-wave studio QA renders!

Axis convention (export_yup=True -> Three.js Y-up, +Z camera):
  +X = viewer's right (character's left)
  -Y = front (facing camera)
  +Z = up (feet seated cleanly at Z = 0.0)
"""

import os
import sys
import math
import json
import struct
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(SCRIPT_DIR)
MODELS_DIR = os.path.join(PROJECT_DIR, "public", "assets", "models")
SCRATCH_DIR = os.path.join(PROJECT_DIR, "tmp_previews")
PREVIEW_IDLE_PATH = os.path.join(SCRATCH_DIR, "animals_preview.png")
PREVIEW_WAVE_PATH = os.path.join(SCRATCH_DIR, "animals_wave_preview.png")
PREVIEW_EXPR_PATH = os.path.join(SCRATCH_DIR, "animals_expr_preview.png")
PREVIEW_NEW_ANIMALS_PATH = os.path.join(SCRATCH_DIR, "new_animals_preview.png")

os.makedirs(MODELS_DIR, exist_ok=True)
os.makedirs(SCRATCH_DIR, exist_ok=True)

ANIMALS = ["cat", "dog", "bunny", "panda", "penguin", "snake", "capybara", "fox", "owl"]
EXPECTED_CLIPS = [
    "idle", "wave", "look", "happy", "cheer", "shoot", "swap", "warn", "panic", "cast", "sad",
    "wink", "think", "yawn", "dance", "focus", "shock",
]


# ---------------------------------------------------------------------------
# Color, Math & Material Helpers (LDR-safe for Three.js selective Bloom)
# ---------------------------------------------------------------------------

def clamp01(x):
    return 0.0 if x < 0.0 else (1.0 if x > 1.0 else x)


def smoothstep(e0, e1, x):
    d = e1 - e0
    if abs(d) < 1e-6:
        return 1.0 if x >= e1 else 0.0
    t = clamp01((x - e0) / d)
    return t * t * (3.0 - 2.0 * t)


def srgb_to_linear_c(c):
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_to_rgba(hex_str, alpha=1.0):
    h = hex_str.lstrip("#")
    return (
        srgb_to_linear_c(int(h[0:2], 16) / 255.0),
        srgb_to_linear_c(int(h[2:4], 16) / 255.0),
        srgb_to_linear_c(int(h[4:6], 16) / 255.0),
        alpha,
    )


def mix_rgba(a, b, t):
    t = clamp01(t)
    return (
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
        a[3] + (b[3] - a[3]) * t,
    )


def mul_rgb(c, f):
    return (clamp01(c[0] * f), clamp01(c[1] * f), clamp01(c[2] * f), c[3])


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_plush_mat(name, base_hex=None, roughness=0.78, sheen=0.78, sheen_rough=0.50,
                   sheen_tint_hex="#fff4eb", use_vcol=False, coat=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    if use_vcol:
        vc = nt.nodes.new("ShaderNodeVertexColor")
        vc.layer_name = "Color"
        nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])
    elif base_hex:
        bsdf.inputs["Base Color"].default_value = hex_to_rgba(base_hex)

    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = sheen
    if "Sheen Roughness" in bsdf.inputs:
        bsdf.inputs["Sheen Roughness"].default_value = sheen_rough
    if "Sheen Tint" in bsdf.inputs:
        bsdf.inputs["Sheen Tint"].default_value = hex_to_rgba(sheen_tint_hex)
    if coat > 0.0 and "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.14
    return mat


def make_glossy_mat(name, base_hex, roughness=0.08, metallic=0.0, coat=1.0, emit_hex=None, emit_str=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    bsdf.inputs["Base Color"].default_value = hex_to_rgba(base_hex)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.04
    if emit_hex and emit_str > 0.0:
        bsdf.inputs["Emission Color"].default_value = hex_to_rgba(emit_hex)
        bsdf.inputs["Emission Strength"].default_value = emit_str
    return mat


def make_metal_mat(name, base_hex="#ffd25a", roughness=0.22, metallic=0.88):
    return make_glossy_mat(name, base_hex, roughness=roughness, metallic=metallic, coat=0.35)


# ---------------------------------------------------------------------------
# Smooth Ball-Socket Capsule & Subsurf Helpers
# ---------------------------------------------------------------------------

def set_smooth(obj):
    me = obj.data
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    me.update()


def apply_subsurf(obj, levels=1):
    if levels <= 0:
        return
    mod = obj.modifiers.new("Subsurf", "SUBSURF")
    mod.levels = levels
    mod.render_levels = levels
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)
    set_smooth(obj)


def apply_scale_rot(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)


def create_mesh_obj(name, bm, mat, bone_tag="body", subsurf=0):
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    set_smooth(obj)
    if subsurf > 0:
        apply_subsurf(obj, subsurf)
    obj["bone_tag"] = bone_tag
    return obj


def _catmull_rom_resample(points, radii, samples_per_seg=5, closed=False):
    n = len(points)
    pts_v = [Vector(p) for p in points]
    rads_t = [r if isinstance(r, (tuple, list)) else (r, r) for r in radii]
    if n < 3:
        out_p, out_r = [], []
        for s in range(samples_per_seg + 1):
            t = s / float(samples_per_seg)
            out_p.append(pts_v[0].lerp(pts_v[-1], t))
            out_r.append((
                rads_t[0][0] + (rads_t[-1][0] - rads_t[0][0]) * t,
                rads_t[0][1] + (rads_t[-1][1] - rads_t[0][1]) * t,
            ))
        return out_p, out_r
    out_p, out_r = [], []
    segs = n if closed else n - 1
    for i in range(segs):
        p0 = pts_v[(i - 1) % n] if closed else pts_v[max(0, i - 1)]
        p1 = pts_v[i % n]
        p2 = pts_v[(i + 1) % n]
        p3 = pts_v[(i + 2) % n] if closed else pts_v[min(n - 1, i + 2)]
        r1 = rads_t[i % n]
        r2 = rads_t[(i + 1) % n]
        steps = samples_per_seg if i < segs - 1 else samples_per_seg + 1
        for s in range(steps):
            t = s / float(samples_per_seg)
            t2, t3 = t * t, t * t * t
            pos = 0.5 * (
                (2.0 * p1)
                + (-p0 + p2) * t
                + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
                + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
            )
            out_p.append(pos)
            out_r.append((r1[0] + (r2[0] - r1[0]) * t, r1[1] + (r2[1] - r1[1]) * t))
    return out_p, out_r


def make_uv_sphere(name, center, radii, mat, segs=24, rings=18, sculpt_fn=None, rot=(0, 0, 0), bone_tag="body", subsurf=0):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1.0)
    rx, ry, rz = radii
    for v in bm.verts:
        p = Vector((v.co.x * rx, v.co.y * ry, v.co.z * rz))
        if sculpt_fn:
            p = sculpt_fn(p)
        v.co = p
    obj = create_mesh_obj(name, bm, mat, bone_tag=bone_tag, subsurf=subsurf)
    obj.location = Vector(center)
    obj.rotation_euler = Euler(rot, "XYZ")
    apply_scale_rot(obj)
    return obj


def make_rounded_capsule_tube(name, points, radii, mat, segs=24, smooth_subdiv=5, cap_rings=6, closed=False, bone_tag="body"):
    """
    Smooth Catmull-Rom swept tube with TRUE 6-ring spherical hemisphere domes at BOTH ends
    (concentric with points[0] and points[-1]). When buried inside a torso/head at the bone
    pivot, rotating NEVER exposes a flat cap, seam, or separation!
    """
    pts, rads = _catmull_rom_resample(points, radii, samples_per_seg=smooth_subdiv, closed=closed) if smooth_subdiv > 1 else (
        [Vector(p) for p in points],
        [r if isinstance(r, (tuple, list)) else (r, r) for r in radii],
    )
    bm = bmesh.new()
    n = len(pts)
    frames = []
    prev_n = Vector((0, 0, 1))
    prev_t = None
    for i in range(n):
        p = pts[i]
        if i == 0:
            t = (pts[1] - p).normalized()
        elif i == n - 1:
            t = (p - pts[n - 2]).normalized()
        else:
            t = (pts[i + 1] - pts[i - 1]).normalized()
        if prev_t is None:
            ref = Vector((0, -1, 0)) if abs(t.dot(Vector((0, -1, 0)))) < 0.9 else Vector((1, 0, 0))
            norm = t.cross(ref).normalized()
        else:
            axis = prev_t.cross(t)
            if axis.length > 1e-5:
                ang = math.acos(max(-1.0, min(1.0, prev_t.dot(t))))
                norm = (Matrix.Rotation(ang, 3, axis.normalized()) @ prev_n).normalized()
            else:
                norm = prev_n
        binorm = t.cross(norm).normalized()
        prev_t, prev_n = t, norm
        frames.append((p, t, norm, binorm, rads[i]))

    rings = []
    if not closed and cap_rings > 0:
        p0, t0, n0, b0, (rx0, ry0) = frames[0]
        r_avg0 = (rx0 + ry0) * 0.5
        for cr in range(cap_rings - 1, 0, -1):
            phi = (math.pi * 0.5) * (cr / float(cap_rings))
            sc = math.cos(phi)
            off = -t0 * (math.sin(phi) * r_avg0)
            rings.append([bm.verts.new(p0 + off + n0 * (math.cos(2 * math.pi * s / segs) * rx0 * sc) + b0 * (math.sin(2 * math.pi * s / segs) * ry0 * sc)) for s in range(segs)])

    for p, t, nrm, bnrm, (rx, ry) in frames:
        rings.append([bm.verts.new(p + nrm * (math.cos(2 * math.pi * s / segs) * rx) + bnrm * (math.sin(2 * math.pi * s / segs) * ry)) for s in range(segs)])

    if not closed and cap_rings > 0:
        pe, te, ne, be, (rxe, rye) = frames[-1]
        r_avge = (rxe + rye) * 0.5
        for cr in range(1, cap_rings):
            phi = (math.pi * 0.5) * (cr / float(cap_rings))
            sc = math.cos(phi)
            off = te * (math.sin(phi) * r_avge)
            rings.append([bm.verts.new(pe + off + ne * (math.cos(2 * math.pi * s / segs) * rxe * sc) + be * (math.sin(2 * math.pi * s / segs) * rye * sc)) for s in range(segs)])

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))

    if not closed and cap_rings > 0:
        p0, t0, _, _, (rx0, ry0) = frames[0]
        pe, te, _, _, (rxe, rye) = frames[-1]
        a0 = bm.verts.new(p0 - t0 * ((rx0 + ry0) * 0.5))
        ae = bm.verts.new(pe + te * ((rxe + rye) * 0.5))
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((a0, rings[0][sn], rings[0][s]))
            bm.faces.new((ae, rings[-1][s], rings[-1][sn]))

    return create_mesh_obj(name, bm, mat, bone_tag=bone_tag)


def make_smooth_mochi_head(name, center, rx, ry, rz, mat, subsurf=1):
    """Smooth oval Pop-Mart baby head — NO onion ridge, soft continuous cheek fullness."""
    def sculpt(p):
        zn = p.z / max(0.01, rz)
        cheek = 1.0 + 0.06 * math.exp(-((zn + 0.14) / 0.62) ** 2)
        p.x *= cheek
        if p.y < 0:
            muzzle = math.exp(-((p.x / (rx * 0.56)) ** 2 + ((zn + 0.22) / 0.42) ** 2))
            p.y -= 0.045 * ry * muzzle
        return p
    return make_uv_sphere(name, center, (rx, ry, rz), mat, segs=36, rings=26, sculpt_fn=sculpt, bone_tag="head", subsurf=subsurf)


def make_smooth_pear_torso(name, center, rx, ry, rz, mat, subsurf=1):
    """Plump rounded pear chibi torso with soft neck dome — stays 100% round when arms wave!"""
    def sculpt(p):
        zn = p.z / max(0.01, rz)
        taper = 1.0 - 0.17 * zn + 0.095 * math.exp(-((zn + 0.22) / 0.58) ** 2)
        p.x *= taper
        p.y *= taper * (1.05 if p.y < 0 else 0.96)
        return p
    return make_uv_sphere(name, center, (rx, ry, rz), mat, segs=36, rings=26, sculpt_fn=sculpt, bone_tag="torso", subsurf=subsurf)


def paint_vcol_surface(obj, color_fn):
    """Paint crisp smooth antialiased surface markings & soft AO directly into COLOR_0."""
    me = obj.data
    if "Color" in me.color_attributes:
        me.color_attributes.remove(me.color_attributes["Color"])
    attr = me.color_attributes.new(name="Color", type="FLOAT_COLOR", domain="CORNER")
    mw = obj.matrix_world
    rmw = mw.to_3x3()
    verts = me.vertices
    flat = []
    for poly in me.polygons:
        for li in poly.loop_indices:
            v = verts[me.loops[li].vertex_index]
            co = mw @ v.co
            no = (rmw @ v.normal).normalized()
            flat.extend(color_fn(co, no))
    attr.data.foreach_set("color", flat)
    me.update()


# ---------------------------------------------------------------------------
# Crisp Facial Features (Wide Joyful 'D' Smile + Centered Panda ^_^ Arcs!)
# ---------------------------------------------------------------------------

def make_eyelid_shell(name, eye_center, radius, mat, bone_tag):
    bm = bmesh.new()
    u_segs, v_segs = 18, 12
    r = radius * 1.13
    grid = []
    for iv in range(v_segs + 1):
        theta = -0.14 * math.pi + (0.94 * math.pi) * (iv / v_segs)
        row = []
        for iu in range(u_segs + 1):
            phi = -0.58 * math.pi + (1.16 * math.pi) * (iu / u_segs)
            z = math.cos(theta) * math.cos(phi * 0.52) * r
            y = math.sin(theta) * math.cos(phi * 0.52) * r
            x = math.sin(phi) * r * 1.04
            row.append(bm.verts.new(Vector((x, y, z)).normalized() * r))
        grid.append(row)
    for iv in range(v_segs):
        for iu in range(u_segs):
            bm.faces.new((grid[iv][iu], grid[iv][iu + 1], grid[iv + 1][iu + 1], grid[iv + 1][iu]))
    obj = create_mesh_obj(name, bm, mat, bone_tag=bone_tag)
    obj.location = Vector(eye_center)
    apply_scale_rot(obj)
    return obj


def make_doll_eye(prefix, side, center, iris_r, iris_hex, eyelid_hex, happy_hex="#2c1614", happy_z_off=0.0):
    cx, cy, cz = center
    eye_tag = f"eye_{side}"
    lid_tag = f"lid_{side}"
    happy_tag = f"happy_{side}"
    objs = []

    mat_liner = make_glossy_mat(f"{prefix}_liner_{side}_m", "#221210", roughness=0.32, coat=0.2)
    mat_iris = make_glossy_mat(f"{prefix}_iris_{side}_m", iris_hex, roughness=0.06, coat=1.0)
    mat_pupil = make_glossy_mat(f"{prefix}_pupil_{side}_m", "#120a0c", roughness=0.04, coat=1.0)
    mat_spec = make_glossy_mat(f"{prefix}_spec_{side}_m", "#ffffff", roughness=0.04, coat=0.8, emit_hex="#ffffff", emit_str=0.22)

    objs.append(make_uv_sphere(f"{prefix}_liner_{side}", (cx, cy + iris_r * 0.14, cz),
                               (iris_r * 1.04, iris_r * 0.58, iris_r * 1.07), mat_liner, segs=22, rings=16, bone_tag=eye_tag))
    objs.append(make_uv_sphere(f"{prefix}_iris_{side}", (cx, cy - iris_r * 0.04, cz),
                               (iris_r * 0.94, iris_r * 0.60, iris_r * 0.97), mat_iris, segs=24, rings=18, bone_tag=eye_tag))
    objs.append(make_uv_sphere(f"{prefix}_pupil_{side}", (cx, cy - iris_r * 0.25, cz + iris_r * 0.03),
                               (iris_r * 0.60, iris_r * 0.42, iris_r * 0.65), mat_pupil, segs=18, rings=14, bone_tag=eye_tag))
    objs.append(make_uv_sphere(f"{prefix}_spec1_{side}",
                               (cx - iris_r * 0.34, cy - iris_r * 0.54, cz + iris_r * 0.34),
                               (iris_r * 0.24, iris_r * 0.13, iris_r * 0.26), mat_spec, segs=14, rings=10, bone_tag=eye_tag))
    objs.append(make_uv_sphere(f"{prefix}_spec2_{side}",
                               (cx + iris_r * 0.28, cy - iris_r * 0.52, cz - iris_r * 0.25),
                               (iris_r * 0.12, iris_r * 0.08, iris_r * 0.12), mat_spec, segs=10, rings=8, bone_tag=eye_tag))

    mat_lid = make_plush_mat(f"{prefix}_lid_{side}_m", eyelid_hex, roughness=0.78, sheen=0.76)
    objs.append(make_eyelid_shell(f"{prefix}_lid_{side}", (cx, cy, cz), iris_r * 1.04, mat_lid, lid_tag))

    mat_happy = make_glossy_mat(f"{prefix}_happy_{side}_m", happy_hex, roughness=0.32, coat=0.15)
    arc_pts, arc_rads = [], []
    for i in range(11):
        t = (i / 10.0) * 2.0 - 1.0
        ax = cx + t * iris_r * 0.88
        az = cz + happy_z_off + (0.28 - 0.66 * t * t) * iris_r * 0.78
        ay = cy - iris_r * 0.56 - (1.0 - t * t) * iris_r * 0.10
        arc_pts.append((ax, ay, az))
        arc_rads.append(iris_r * (0.145 - 0.055 * t * t))
    objs.append(make_rounded_capsule_tube(f"{prefix}_happy_{side}", arc_pts, arc_rads, mat_happy, segs=10, smooth_subdiv=1, cap_rings=3, bone_tag=happy_tag))
    return objs


def make_eyebrows(prefix, eye_l, eye_r, iris_r, brow_hex="#3a1e18", z_mult=1.22):
    objs = []
    centers = {}
    for side, ec in [("L", eye_l), ("R", eye_r)]:
        cx, cy, cz = ec
        bx, by, bz = cx, cy - iris_r * 0.42, cz + iris_r * z_mult
        centers[side] = (bx, by, bz)
        mat_brow = make_plush_mat(f"{prefix}_brow_{side}_m", brow_hex, roughness=0.62, sheen=0.45)
        pts, rads = [], []
        for i in range(7):
            t = (i / 6.0) * 2.0 - 1.0
            px = bx + t * iris_r * 0.68
            py = by + (t * t) * iris_r * 0.14
            pz = bz + (1.0 - t * t) * iris_r * 0.12
            pts.append((px, py, pz))
            rads.append(iris_r * (0.145 - 0.04 * t * t))
        objs.append(
            make_rounded_capsule_tube(
                f"{prefix}_brow_{side}", pts, rads, mat_brow,
                segs=10, smooth_subdiv=1, cap_rings=3, bone_tag=f"brow_{side}"
            )
        )
    return objs, centers


def make_cheerful_mouth(prefix, center, width):
    """
    Three joyful/expressive mouth shapes:
      - `smile_closed`: cute upturned '◡' smile proudly in front of muzzle
      - `mouth_open`: WIDE smiling half-moon 'D' happy mouth (flattened top edge, rosy interior + lower tongue!)
      - `mouth_o`: cute round surprised/yawning 'O' oval mouth
    """
    cx, cy, cz = center
    mat_line = make_glossy_mat(f"{prefix}_mouth_line_m", "#3e1e1c", roughness=0.32, coat=0.15)
    mat_cavity = make_glossy_mat(f"{prefix}_mouth_cav_m", "#a82248", roughness=0.34, coat=0.22)
    mat_tongue = make_glossy_mat(f"{prefix}_mouth_tng_m", "#ff7aa0", roughness=0.26, coat=0.55)

    # Closed smiling '◡' arc
    pts, rads = [], []
    for i in range(13):
        t = (i / 12.0) * 2.0 - 1.0
        ax = cx + t * width
        az = cz + (t * t - 0.45) * width * 0.42
        ay = cy - (1.0 - abs(t) * 0.5) * width * 0.12
        pts.append((ax, ay, az))
        rads.append(width * 0.12 * (1.0 - 0.22 * t * t))
    smile_closed = make_rounded_capsule_tube(f"{prefix}_smile_closed", pts, rads, mat_line, segs=8, smooth_subdiv=1, cap_rings=2, bone_tag="smile_closed")

    # Wide cheerful half-moon 'D' open mouth (flat top smiling rim, rounded bottom curve!)
    def half_moon(p):
        if p.z > 0.0:
            p.z *= 0.22
        return p

    cav = make_uv_sphere(f"{prefix}_mouth_cav", (cx, cy - 0.012, cz + width * 0.06),
                         (width * 0.96, width * 0.30, width * 0.62), mat_cavity, segs=20, rings=14,
                         sculpt_fn=half_moon, bone_tag="mouth_open")
    tng = make_uv_sphere(f"{prefix}_mouth_tng", (cx, cy - width * 0.20, cz - width * 0.22),
                         (width * 0.58, width * 0.24, width * 0.26), mat_tongue, segs=16, rings=10,
                         bone_tag="mouth_open")
    # Crisp dark upper smiling lip line over the open mouth
    lip_pts = [(cx + ((i / 8.0) * 2.0 - 1.0) * width * 0.98, cy - width * 0.26, cz + width * 0.09 + ((((i / 8.0) * 2.0 - 1.0) ** 2) * width * 0.10)) for i in range(9)]
    lip = make_rounded_capsule_tube(f"{prefix}_mouth_lip", lip_pts, [width * 0.075] * 9, mat_line, segs=8, smooth_subdiv=1, cap_rings=2, bone_tag="mouth_open")

    # Cute round 'O' mouth for yawn / shock / warn / panic
    o_cav = make_uv_sphere(f"{prefix}_mouth_o_cav", (cx, cy - 0.014, cz - width * 0.02),
                           (width * 0.46, width * 0.28, width * 0.56), mat_cavity, segs=18, rings=12,
                           bone_tag="mouth_o")
    o_rim_pts = [
        (cx + math.cos(2.0 * math.pi * i / 16.0) * width * 0.48,
         cy - width * 0.20,
         cz - width * 0.02 + math.sin(2.0 * math.pi * i / 16.0) * width * 0.58)
        for i in range(17)
    ]
    o_rim = make_rounded_capsule_tube(f"{prefix}_mouth_o_rim", o_rim_pts, [width * 0.095] * 17, mat_line,
                                      segs=8, smooth_subdiv=1, cap_rings=0, closed=True, bone_tag="mouth_o")
    o_tng = make_uv_sphere(f"{prefix}_mouth_o_tng", (cx, cy - width * 0.15, cz - width * 0.26),
                           (width * 0.28, width * 0.16, width * 0.16), mat_tongue, segs=12, rings=8,
                           bone_tag="mouth_o")
    return [smile_closed, cav, tng, lip, o_cav, o_rim, o_tng]


def make_paw_pads(prefix, center, pad_hex="#ff9eb8", bone_tag="leg_L"):
    mat = make_plush_mat(f"{prefix}_pad_m", pad_hex, roughness=0.56, sheen=0.4)
    cx, cy, cz = center
    objs = [make_uv_sphere(f"{prefix}_pad_main", (cx, cy, cz - 0.015),
                           (0.058, 0.036, 0.028), mat, segs=12, rings=8, bone_tag=bone_tag)]
    for i, (ox, oz) in enumerate([(-0.048, 0.028), (0.0, 0.042), (0.048, 0.028)]):
        objs.append(make_uv_sphere(f"{prefix}_toe_{i}", (cx + ox, cy - 0.025, cz + oz - 0.01),
                                   (0.021, 0.018, 0.018), mat, segs=10, rings=8, bone_tag=bone_tag))
    return objs


def make_bow(prefix, pos, rot_euler, mat_rib, mat_pearl, bone_tag="prop_top"):
    objs = []
    rm = Euler(rot_euler, "XYZ").to_matrix()
    p0 = Vector(pos)

    def place(obj, local_pos, local_rot=(0, 0, 0)):
        obj.location = p0 + rm @ Vector(local_pos)
        obj.rotation_euler = (rm @ Euler(local_rot, "XYZ").to_matrix()).to_euler()
        apply_scale_rot(obj)
        objs.append(obj)

    for side, sgn in [("L", -1.0), ("R", 1.0)]:
        loop = make_uv_sphere(f"{prefix}_loop_{side}", (0, 0, 0), (0.14, 0.055, 0.095), mat_rib, segs=18, rings=12,
                              sculpt_fn=lambda p: Vector((p.x, p.y, p.z * (0.65 + 0.55 * abs(p.x / 0.14)))),
                              bone_tag=bone_tag)
        place(loop, (sgn * 0.14, 0, 0.01), (0, sgn * 0.16, 0))
        tail = make_uv_sphere(f"{prefix}_tail_{side}", (0, 0, 0), (0.046, 0.026, 0.125), mat_rib, segs=14, rings=10, bone_tag=bone_tag)
        place(tail, (sgn * 0.09, -0.01, -0.135), (0, -sgn * 0.42, 0))
    knot = make_uv_sphere(f"{prefix}_knot", (0, 0, 0), (0.062, 0.052, 0.062), mat_rib, segs=14, rings=10, bone_tag=bone_tag)
    place(knot, (0, -0.01, 0))
    pearl = make_uv_sphere(f"{prefix}_pearl", (0, 0, 0), (0.036, 0.034, 0.036), mat_pearl, segs=14, rings=10, bone_tag=bone_tag)
    place(pearl, (0, -0.056, 0.005))
    return objs


def make_star_clip(prefix, pos, rot_euler, mat_gold, bone_tag="prop_top"):
    bm = bmesh.new()
    vf, vb = [], []
    r_out, r_in, thick = 0.072, 0.032, 0.022
    for i in range(10):
        ang = math.pi / 2.0 + i * math.pi / 5.0
        r = r_out if i % 2 == 0 else r_in
        vf.append(bm.verts.new((math.cos(ang) * r, -thick, math.sin(ang) * r)))
        vb.append(bm.verts.new((math.cos(ang) * r, thick, math.sin(ang) * r)))
    cf = bm.verts.new((0, -thick * 1.4, 0))
    cb = bm.verts.new((0, thick * 1.4, 0))
    for i in range(10):
        j = (i + 1) % 10
        bm.faces.new((cf, vf[i], vf[j]))
        bm.faces.new((cb, vb[j], vb[i]))
        bm.faces.new((vf[i], vb[i], vb[j], vf[j]))
    obj = create_mesh_obj(f"{prefix}_star", bm, mat_gold, bone_tag=bone_tag)
    obj.location = Vector(pos)
    obj.rotation_euler = Euler(rot_euler, "XYZ")
    apply_scale_rot(obj)
    return obj


def _cheek_blush_mix(base, co, head_c, ox, cy, cz, rx, rz, blush_col, strength=0.68):
    dx = (abs(co.x) - ox) / max(0.01, rx)
    dz = (co.z - cz) / max(0.01, rz)
    if co.y < head_c[1] - 0.14:
        d = math.sqrt(dx * dx + dz * dz)
        w = (1.0 - smoothstep(0.25, 1.05, d)) * strength
        return mix_rgba(base, blush_col, w)
    return base


# ---------------------------------------------------------------------------
# Species Builders (Deep-Socket Ball-Joint Capsules — ZERO Bat-Wing / Gaps!)
# ---------------------------------------------------------------------------

def build_cat():
    mat_body = make_plush_mat("cat_fur", use_vcol=True, roughness=0.80, sheen=0.85, sheen_tint_hex="#ffe8cc")
    mat_collar = make_plush_mat("cat_collar", "#e83b5d", roughness=0.45, sheen=0.5, coat=0.25)
    mat_gold = make_metal_mat("cat_gold", "#ffd152")
    mat_dark = make_glossy_mat("cat_dark", "#3a1e18", roughness=0.28, coat=0.35)
    mat_nose = make_glossy_mat("cat_nose", "#ff7597", roughness=0.25, coat=0.65)
    mat_whisker = make_glossy_mat("cat_whisker", "#4a2c22", roughness=0.45, coat=0.1)
    mat_pad = make_plush_mat("cat_pad_m", "#ff9cb4", roughness=0.56, sheen=0.4)

    torso = make_smooth_pear_torso("cat_torso", (0, 0.02, 0.60), 0.41, 0.37, 0.47, mat_body, subsurf=1)
    head = make_smooth_mochi_head("cat_head", (0, 0.0, 1.38), 0.51, 0.46, 0.45, mat_body, subsurf=1)

    plush_parts = [
        (torso, "torso"),
        (head, "head"),
    ]
    arm_pts = {}
    ear_pts = {}
    for side, sgn in [("L", -1.0), ("R", 1.0)]:
        # Start arm capsule DEEP inside torso (|x| = 0.22) so rotating NEVER separates or notches!
        ap = [(sgn * 0.22, -0.01, 0.84), (sgn * 0.46, -0.06, 0.72), (sgn * 0.62, -0.10, 0.55)]
        arm_pts[side] = ap
        plush_parts.append((make_rounded_capsule_tube(f"cat_arm_{side}", ap, [0.148, 0.128, 0.118], mat_body, segs=22), f"arm_{side}"))
        plush_parts.append((make_rounded_capsule_tube(f"cat_leg_{side}",
                                                      [(sgn * 0.20, -0.01, 0.34), (sgn * 0.21, -0.05, 0.13)],
                                                      [0.148, 0.138], mat_body, segs=20), f"leg_{side}"))
        plush_parts.append((make_uv_sphere(f"cat_foot_{side}", (sgn * 0.21, -0.11, 0.11), (0.142, 0.19, 0.11), mat_body, segs=20, rings=14), f"leg_{side}"))
        # Ears embedded deep inside skull
        ep = [(sgn * 0.26, 0.02, 1.62), (sgn * 0.36, 0.01, 1.86), (sgn * 0.43, 0.0, 2.04)]
        ear_pts[side] = ep
        plush_parts.append((make_rounded_capsule_tube(f"cat_ear_{side}", ep, [(0.16, 0.105), (0.115, 0.075), (0.042, 0.032)], mat_body, segs=20), f"ear_{side}"))

    t_pts = [(0.06, 0.24, 0.34), (0.30, 0.46, 0.46), (0.48, 0.50, 0.72), (0.42, 0.44, 0.98), (0.34, 0.38, 1.14)]
    plush_parts.append((make_rounded_capsule_tube("cat_tail", t_pts, [0.108, 0.104, 0.102, 0.096, 0.084], mat_body, segs=20), "tail"))

    c_orange = hex_to_rgba("#f59c4c")
    c_orange_hi = hex_to_rgba("#fab56e")
    c_cream = hex_to_rgba("#fff4e3")
    c_stripe = hex_to_rgba("#cc6622")
    c_ear_pink = hex_to_rgba("#ff9eb8")
    c_blush = hex_to_rgba("#ff82a8")

    def cat_color(v, n):
        col = mix_rgba(c_orange, c_orange_hi, smoothstep(0.3, 1.8, v.z))
        if v.y < -0.10 and v.z > 0.18 and v.z < 0.96:
            bd = math.sqrt((v.x / 0.25) ** 2 + ((v.z - 0.55) / 0.34) ** 2)
            col = mix_rgba(col, c_cream, 1.0 - smoothstep(0.75, 1.08, bd))
        if v.z < 0.22:
            col = mix_rgba(col, c_cream, 1.0 - smoothstep(0.14, 0.22, v.z))
        if abs(v.x) > 0.52 and v.z > 0.40 and v.z < 0.72:
            col = mix_rgba(col, c_cream, smoothstep(0.52, 0.60, abs(v.x)))
        if v.y < -0.26 and v.z > 1.12 and v.z < 1.35:
            md = math.sqrt((v.x / 0.21) ** 2 + ((v.z - 1.24) / 0.115) ** 2)
            col = mix_rgba(col, c_cream, 1.0 - smoothstep(0.68, 1.05, md))
        if v.y < -0.22 and v.z > 1.57 and v.z < 1.77 and abs(v.x) < 0.19:
            ax = abs(v.x)
            z_span = smoothstep(1.57, 1.59, v.z) * (1.0 - smoothstep(1.74, 1.76, v.z))
            c_prong = (1.0 - smoothstep(0.016, 0.028, ax)) * z_span
            o_x = 0.092 + (v.z - 1.58) * 0.14
            o_prong = (1.0 - smoothstep(0.016, 0.028, abs(ax - o_x))) * z_span
            arch = (1.0 - smoothstep(0.015, 0.028, abs(v.z - (1.73 - ax * 0.22)))) * (1.0 - smoothstep(0.11, 0.13, ax))
            col = mix_rgba(col, c_stripe, max(c_prong, o_prong, arch) * 0.88)
        if v.z > 1.24 and v.z < 1.44 and abs(v.x) > 0.36 and v.y < 0.06 and v.y > -0.34:
            sd = abs((v.z - 1.34) % 0.08 - 0.04)
            col = mix_rgba(col, c_stripe, (1.0 - smoothstep(0.008, 0.02, sd)) * 0.65)
        if v.z > 1.72 and v.y < -0.02 and abs(v.x) > 0.24:
            ed = math.sqrt(((abs(v.x) - 0.35) / 0.085) ** 2 + ((v.z - 1.85) / 0.12) ** 2)
            col = mix_rgba(col, c_ear_pink, (1.0 - smoothstep(0.45, 0.95, ed)) * (1.0 - smoothstep(-0.2, 0.15, n.y)))
        if v.y > 0.30 and v.z > 0.42:
            ring = math.sin(v.z * 26.0 + v.y * 8.0)
            col = mix_rgba(col, c_stripe, smoothstep(0.25, 0.55, ring) * 0.88)
        col = _cheek_blush_mix(col, v, (0, 0, 1.38), 0.30, -0.36, 1.26, 0.11, 0.075, c_blush, 0.62)
        return mul_rgb(col, 0.90 + 0.10 * smoothstep(0.0, 0.9, v.z))

    for obj, _ in plush_parts:
        paint_vcol_surface(obj, cat_color)

    accs = []
    collar_pts = [(math.cos(a) * 0.30, math.sin(a) * 0.27 + 0.01, 0.99) for a in [2 * math.pi * i / 26 for i in range(27)]]
    accs.append(make_rounded_capsule_tube("cat_collar", collar_pts, [0.052] * 27, mat_collar, segs=12, smooth_subdiv=1, cap_rings=0, closed=True, bone_tag="chest"))
    accs.append(make_uv_sphere("cat_bell", (0, -0.305, 0.93), (0.082, 0.082, 0.082), mat_gold, segs=18, rings=14, bone_tag="chest"))
    accs.append(make_uv_sphere("cat_bell_slot", (0, -0.38, 0.90), (0.022, 0.016, 0.022), mat_dark, segs=10, rings=8, bone_tag="chest"))
    accs.append(make_uv_sphere("cat_pad_r", (0.64, -0.215, 0.55), (0.050, 0.022, 0.044), mat_pad, segs=12, rings=8, bone_tag="arm_R_low"))
    accs.append(make_uv_sphere("cat_pad_l", (-0.64, -0.215, 0.55), (0.050, 0.022, 0.044), mat_pad, segs=12, rings=8, bone_tag="arm_L_low"))
    for side, sgn in [("L", -1.0), ("R", 1.0)]:
        accs.extend(make_paw_pads(f"cat_fpad_{side}", (sgn * 0.21, -0.27, 0.085), "#ff9cb4", f"leg_{side}"))
    accs.extend(make_doll_eye("cat", "L", (-0.195, -0.405, 1.385), 0.112, "#8a4818", "#f7a85d"))
    accs.extend(make_doll_eye("cat", "R", (0.195, -0.405, 1.385), 0.112, "#8a4818", "#f7a85d"))
    cat_brows, cat_brow_c = make_eyebrows("cat", (-0.195, -0.405, 1.385), (0.195, -0.405, 1.385), 0.112, "#3a1e18", 1.22)
    accs.extend(cat_brows)
    accs.append(make_uv_sphere("cat_nose", (0, -0.48, 1.295), (0.044, 0.032, 0.032), mat_nose, segs=14, rings=10, bone_tag="head"))
    accs.extend(make_cheerful_mouth("cat", (0, -0.478, 1.215), 0.092))
    for sgn in [-1, 1]:
        for j, dz in enumerate([0.022, -0.022]):
            w_pts = [(sgn * 0.24, -0.42, 1.265 + dz), (sgn * 0.42, -0.39, 1.255 + dz * 1.4), (sgn * 0.58, -0.32, 1.24 + dz * 1.8)]
            accs.append(make_rounded_capsule_tube(f"cat_wh_{sgn}_{j}", w_pts, [0.008, 0.006, 0.004], mat_whisker, segs=6, smooth_subdiv=2, cap_rings=2, bone_tag="head"))

    spec = {
        "kind": "biped",
        "hips": (0, 0.02, 0.36),
        "spine": (0, 0.02, 0.60),
        "chest": (0, 0.01, 0.86),
        "neck": (0, 0.01, 1.00),
        "head": (0, 0.0, 1.38),
        "head_top": (0, 0.0, 1.82),
        "arm_L": arm_pts["L"],
        "arm_R": arm_pts["R"],
        "leg_L": ((-0.20, -0.02, 0.30), (-0.21, -0.05, 0.02)),
        "leg_R": ((0.20, -0.02, 0.30), (0.21, -0.05, 0.02)),
        "ear_L": ear_pts["L"],
        "ear_R": ear_pts["R"],
        "tail": t_pts,
        "eye_L": (-0.195, -0.405, 1.385),
        "eye_R": (0.195, -0.405, 1.385),
        "brow_L": cat_brow_c["L"],
        "brow_R": cat_brow_c["R"],
        "mouth": (0, -0.478, 1.215),
    }
    return plush_parts, accs, spec


def build_dog():
    mat_body = make_plush_mat("dog_fur", use_vcol=True, roughness=0.80, sheen=0.85, sheen_tint_hex="#ffeacc")
    mat_scarf = make_plush_mat("dog_scarf", "#e84a3d", roughness=0.68, sheen=0.7)
    mat_gold = make_metal_mat("dog_gold", "#ffd252")
    mat_dark = make_glossy_mat("dog_dark", "#241612", roughness=0.14, coat=0.9)
    mat_pink = make_plush_mat("dog_pink", "#ff89a6", roughness=0.45, sheen=0.5)

    torso = make_smooth_pear_torso("dog_torso", (0, 0.02, 0.60), 0.43, 0.39, 0.48, mat_body, subsurf=1)
    head = make_smooth_mochi_head("dog_head", (0, 0.0, 1.38), 0.53, 0.46, 0.46, mat_body, subsurf=1)

    plush_parts = [(torso, "torso"), (head, "head")]
    arm_pts, ear_pts = {}, {}
    for side, sgn in [("L", -1.0), ("R", 1.0)]:
        ap = [(sgn * 0.23, -0.01, 0.83), (sgn * 0.48, -0.06, 0.71), (sgn * 0.63, -0.10, 0.54)]
        arm_pts[side] = ap
        plush_parts.append((make_rounded_capsule_tube(f"dog_arm_{side}", ap, [0.152, 0.132, 0.120], mat_body, segs=22), f"arm_{side}"))
        plush_parts.append((make_rounded_capsule_tube(f"dog_leg_{side}",
                                                      [(sgn * 0.21, -0.01, 0.34), (sgn * 0.22, -0.05, 0.13)],
                                                      [0.152, 0.140], mat_body, segs=20), f"leg_{side}"))
        plush_parts.append((make_uv_sphere(f"dog_foot_{side}", (sgn * 0.22, -0.11, 0.11), (0.146, 0.195, 0.112), mat_body, segs=20, rings=14), f"leg_{side}"))
        ep = [(sgn * 0.27, 0.02, 1.62), (sgn * 0.39, 0.0, 1.86), (sgn * 0.47, -0.02, 2.04)]
        ear_pts[side] = ep
        plush_parts.append((make_rounded_capsule_tube(f"dog_ear_{side}", ep, [(0.168, 0.105), (0.122, 0.075), (0.046, 0.036)], mat_body, segs=20), f"ear_{side}"))

    t_pts = [(0.08, 0.24, 0.34), (0.34, 0.44, 0.48), (0.52, 0.46, 0.76), (0.40, 0.40, 0.96), (0.26, 0.34, 0.84)]
    plush_parts.append((make_rounded_capsule_tube("dog_tail", t_pts, [0.128, 0.140, 0.136, 0.122, 0.095], mat_body, segs=20), "tail"))

    c_shiba = hex_to_rgba("#e29843")
    c_shiba_hi = hex_to_rgba("#f0b264")
    c_cream = hex_to_rgba("#fff6e8")
    c_blush = hex_to_rgba("#ff92a8")

    def dog_color(v, n):
        col = mix_rgba(c_shiba, c_shiba_hi, smoothstep(0.3, 1.8, v.z))
        if v.y < -0.10 and v.z > 0.18 and v.z < 0.96:
            bd = math.sqrt((v.x / 0.28) ** 2 + ((v.z - 0.55) / 0.36) ** 2)
            col = mix_rgba(col, c_cream, 1.0 - smoothstep(0.75, 1.08, bd))
        if v.y < -0.14 and v.z > 1.08 and v.z < 1.38:
            md = math.sqrt((v.x / 0.42) ** 2 + ((v.z - 1.22) / 0.16) ** 2)
            col = mix_rgba(col, c_cream, 1.0 - smoothstep(0.68, 1.05, md))
        if v.y < -0.26 and v.z > 1.48 and v.z < 1.66:
            ed = math.sqrt(((abs(v.x) - 0.175) / 0.068) ** 2 + ((v.z - 1.565) / 0.044) ** 2)
            col = mix_rgba(col, c_cream, 1.0 - smoothstep(0.55, 0.98, ed))
        if v.z < 0.22:
            col = mix_rgba(col, c_cream, 1.0 - smoothstep(0.14, 0.22, v.z))
        if abs(v.x) > 0.52 and v.z > 0.40 and v.z < 0.72:
            col = mix_rgba(col, c_cream, smoothstep(0.52, 0.60, abs(v.x)))
        if v.z > 1.72 and v.y < -0.02 and abs(v.x) > 0.26:
            ed = math.sqrt(((abs(v.x) - 0.37) / 0.088) ** 2 + ((v.z - 1.86) / 0.12) ** 2)
            col = mix_rgba(col, c_cream, (1.0 - smoothstep(0.45, 0.95, ed)) * (1.0 - smoothstep(-0.2, 0.15, n.y)))
        if v.y > 0.30 and v.z > 0.74:
            col = mix_rgba(col, c_cream, smoothstep(0.74, 0.90, v.z) * 0.75)
        col = _cheek_blush_mix(col, v, (0, 0, 1.38), 0.32, -0.35, 1.26, 0.105, 0.072, c_blush, 0.58)
        return mul_rgb(col, 0.90 + 0.10 * smoothstep(0.0, 0.9, v.z))

    for obj, _ in plush_parts:
        paint_vcol_surface(obj, dog_color)

    accs = []
    scarf_pts = [(math.cos(a) * 0.33, math.sin(a) * 0.30 + 0.01, 1.00) for a in [2 * math.pi * i / 26 for i in range(27)]]
    accs.append(make_rounded_capsule_tube("dog_scarf", scarf_pts, [0.068] * 27, mat_scarf, segs=12, smooth_subdiv=1, cap_rings=0, closed=True, bone_tag="chest"))
    accs.append(make_rounded_capsule_tube("dog_scarf_tail", [(0.16, -0.30, 0.97), (0.20, -0.37, 0.80), (0.24, -0.38, 0.68)],
                                          [0.065, 0.058, 0.052], mat_scarf, segs=12, smooth_subdiv=2, cap_rings=3, bone_tag="chest"))
    accs.append(make_uv_sphere("dog_charm", (0, -0.365, 0.93), (0.068, 0.038, 0.068), mat_gold, segs=14, rings=10, bone_tag="chest"))
    for side, sgn in [("L", -1.0), ("R", 1.0)]:
        accs.extend(make_paw_pads(f"dog_fpad_{side}", (sgn * 0.22, -0.275, 0.085), "#ff9cb4", f"leg_{side}"))
    accs.extend(make_doll_eye("dog", "L", (-0.195, -0.41, 1.39), 0.108, "#4a2a14", "#e6a252"))
    accs.extend(make_doll_eye("dog", "R", (0.195, -0.41, 1.39), 0.108, "#4a2a14", "#e6a252"))
    dog_brows, dog_brow_c = make_eyebrows("dog", (-0.195, -0.41, 1.39), (0.195, -0.41, 1.39), 0.108, "#2b1410", 1.32)
    accs.extend(dog_brows)
    accs.append(make_uv_sphere("dog_nose", (0, -0.492, 1.29), (0.064, 0.048, 0.046), mat_dark, segs=16, rings=12, bone_tag="head"))
    accs.extend(make_cheerful_mouth("dog", (0, -0.488, 1.205), 0.102))
    accs.append(make_uv_sphere("dog_tongue", (0, -0.482, 1.155), (0.056, 0.048, 0.062), mat_pink, segs=14, rings=10, rot=(0.35, 0, 0), bone_tag="jaw"))

    spec = {
        "kind": "biped",
        "hips": (0, 0.02, 0.36),
        "spine": (0, 0.02, 0.60),
        "chest": (0, 0.01, 0.86),
        "neck": (0, 0.01, 1.00),
        "head": (0, 0.0, 1.38),
        "head_top": (0, 0.0, 1.83),
        "arm_L": arm_pts["L"],
        "arm_R": arm_pts["R"],
        "leg_L": ((-0.21, -0.02, 0.30), (-0.22, -0.05, 0.02)),
        "leg_R": ((0.21, -0.02, 0.30), (0.22, -0.05, 0.02)),
        "ear_L": ear_pts["L"],
        "ear_R": ear_pts["R"],
        "jaw": ((0, -0.39, 1.20), (0, -0.49, 1.13)),
        "tail": t_pts,
        "eye_L": (-0.195, -0.41, 1.39),
        "eye_R": (0.195, -0.41, 1.39),
        "brow_L": dog_brow_c["L"],
        "brow_R": dog_brow_c["R"],
        "mouth": (0, -0.488, 1.205),
    }
    return plush_parts, accs, spec


def build_bunny():
    mat_body = make_plush_mat("bunny_fur", use_vcol=True, roughness=0.82, sheen=0.88, sheen_tint_hex="#fff5fa")
    mat_rib = make_plush_mat("bunny_ribbon", "#ff87b2", roughness=0.38, sheen=0.55, coat=0.35)
    mat_pearl = make_glossy_mat("bunny_pearl", "#fff8fc", roughness=0.1, coat=1.0)
    mat_gold = make_metal_mat("bunny_gold", "#ffd252")
    mat_nose = make_glossy_mat("bunny_nose", "#ff7da0", roughness=0.28, coat=0.55)
    mat_pad = make_plush_mat("bunny_pad_m", "#ffa6bf", roughness=0.56, sheen=0.4)

    torso = make_smooth_pear_torso("bunny_torso", (0, 0.02, 0.58), 0.40, 0.37, 0.46, mat_body, subsurf=1)
    head = make_smooth_mochi_head("bunny_head", (0, 0.0, 1.36), 0.50, 0.45, 0.45, mat_body, subsurf=1)
    cotton_tail = make_uv_sphere("bunny_tail", (0, 0.36, 0.34), (0.19, 0.185, 0.185), mat_body, segs=22, rings=16)

    plush_parts = [(torso, "torso"), (head, "head"), (cotton_tail, "tail")]
    arm_pts, ear_pts = {}, {}
    for side, sgn in [("L", -1.0), ("R", 1.0)]:
        # Deep-socket rounded capsule arms embedded inside torso at |x|=0.21!
        ap = [(sgn * 0.21, -0.01, 0.80), (sgn * 0.43, -0.07, 0.67), (sgn * 0.54, -0.11, 0.51)]
        arm_pts[side] = ap
        plush_parts.append((make_rounded_capsule_tube(f"bunny_arm_{side}", ap, [0.132, 0.118, 0.110], mat_body, segs=22), f"arm_{side}"))
        plush_parts.append((make_rounded_capsule_tube(f"bunny_leg_{side}",
                                                      [(sgn * 0.19, -0.01, 0.33), (sgn * 0.19, -0.05, 0.13)],
                                                      [0.140, 0.132], mat_body, segs=20), f"leg_{side}"))
        plush_parts.append((make_uv_sphere(f"bunny_foot_{side}", (sgn * 0.19, -0.10, 0.105), (0.136, 0.195, 0.108), mat_body, segs=20, rings=14), f"leg_{side}"))
        # Smooth sweeping lop ears embedded inside head at |x|=0.28!
        ep = [
            (sgn * 0.28, 0.03, 1.60),
            (sgn * 0.56, 0.02, 1.48),
            (sgn * 0.77, -0.01, 1.24),
            (sgn * 0.83, -0.03, 0.96),
            (sgn * 0.77, -0.03, 0.76),
        ]
        ear_pts[side] = [ep[0], ep[2], ep[-1]]
        plush_parts.append((make_rounded_capsule_tube(f"bunny_ear_{side}", ep,
                                                      [(0.115, 0.085), (0.142, 0.095), (0.162, 0.098), (0.168, 0.092), (0.128, 0.075)],
                                                      mat_body, segs=24, smooth_subdiv=5), f"ear_{side}"))

    c_ivory = hex_to_rgba("#fbf4ee")
    c_ivory_lo = hex_to_rgba("#ede0d6")
    c_pink = hex_to_rgba("#ffb8cc")
    c_blush = hex_to_rgba("#ff95b6")

    def bunny_color(v, n):
        col = mix_rgba(c_ivory_lo, c_ivory, smoothstep(0.2, 1.7, v.z))
        if abs(v.x) > 0.60 and v.z > 0.74 and v.z < 1.46 and v.y < -0.01:
            ed = math.sqrt(((abs(v.x) - 0.76) / 0.108) ** 2 + ((v.z - 1.12) / 0.30) ** 2)
            col = mix_rgba(col, c_pink, (1.0 - smoothstep(0.35, 0.98, ed)) * (1.0 - smoothstep(-0.25, 0.15, n.y)) * 0.92)
        col = _cheek_blush_mix(col, v, (0, 0, 1.36), 0.28, -0.35, 1.24, 0.108, 0.074, c_blush, 0.65)
        return mul_rgb(col, 0.91 + 0.09 * smoothstep(0.0, 0.85, v.z))

    for obj, _ in plush_parts:
        paint_vcol_surface(obj, bunny_color)

    accs = []
    for side, sgn in [("L", -1.0), ("R", 1.0)]:
        accs.extend(make_paw_pads(f"bunny_fpad_{side}", (sgn * 0.19, -0.268, 0.08), "#ffa6bf", f"leg_{side}"))
    accs.append(make_uv_sphere("bunny_pad_r", (0.56, -0.215, 0.51), (0.045, 0.02, 0.040), mat_pad, segs=12, rings=8, bone_tag="arm_R_low"))
    accs.append(make_uv_sphere("bunny_pad_l", (-0.56, -0.215, 0.51), (0.045, 0.02, 0.040), mat_pad, segs=12, rings=8, bone_tag="arm_L_low"))
    accs.extend(make_bow("bunny_bow", (0.27, -0.17, 1.70), (0.35, 0.25, -0.45), mat_rib, mat_pearl, "prop_top"))
    accs.append(make_star_clip("bunny_clip", (0.21, -0.33, 1.57), (0.25, 0.15, -0.32), mat_gold, "prop_top"))
    accs.extend(make_doll_eye("bunny", "L", (-0.185, -0.398, 1.355), 0.108, "#634048", "#f7eee7"))
    accs.extend(make_doll_eye("bunny", "R", (0.185, -0.398, 1.355), 0.108, "#634048", "#f7eee7"))
    bunny_brows, bunny_brow_c = make_eyebrows("bunny", (-0.185, -0.398, 1.355), (0.185, -0.398, 1.355), 0.108, "#4f3238", 1.22)
    accs.extend(bunny_brows)
    accs.append(make_uv_sphere("bunny_nose", (0, -0.472, 1.26), (0.04, 0.03, 0.03), mat_nose, segs=12, rings=10, bone_tag="head"))
    accs.extend(make_cheerful_mouth("bunny", (0, -0.468, 1.185), 0.086))

    spec = {
        "kind": "biped",
        "hips": (0, 0.02, 0.34),
        "spine": (0, 0.02, 0.58),
        "chest": (0, 0.01, 0.84),
        "neck": (0, 0.01, 0.98),
        "head": (0, 0.0, 1.36),
        "head_top": (0, 0.0, 1.80),
        "arm_L": arm_pts["L"],
        "arm_R": arm_pts["R"],
        "leg_L": ((-0.19, -0.02, 0.30), (-0.19, -0.05, 0.02)),
        "leg_R": ((0.19, -0.02, 0.30), (0.19, -0.05, 0.02)),
        "ear_L": ear_pts["L"],
        "ear_R": ear_pts["R"],
        "prop_top": ((0.25, -0.15, 1.65), (0.29, -0.19, 1.86)),
        "tail": [(0, 0.30, 0.32), (0, 0.48, 0.36)],
        "eye_L": (-0.185, -0.398, 1.355),
        "eye_R": (0.185, -0.398, 1.355),
        "brow_L": bunny_brow_c["L"],
        "brow_R": bunny_brow_c["R"],
        "mouth": (0, -0.468, 1.185),
    }
    return plush_parts, accs, spec


def build_panda():
    mat_body = make_plush_mat("panda_fur", use_vcol=True, roughness=0.82, sheen=0.84, sheen_tint_hex="#ffffff")
    mat_leaf = make_plush_mat("panda_leaf", "#42c76b", roughness=0.45, sheen=0.4, coat=0.28)
    mat_stem = make_plush_mat("panda_stem", "#2e9650", roughness=0.55, sheen=0.2)
    mat_dark = make_glossy_mat("panda_dark", "#1a1718", roughness=0.16, coat=0.9)
    mat_pad = make_plush_mat("panda_pad_m", "#ff9cb4", roughness=0.56, sheen=0.4)

    torso = make_smooth_pear_torso("panda_torso", (0, 0.02, 0.60), 0.45, 0.40, 0.48, mat_body, subsurf=1)
    head = make_smooth_mochi_head("panda_head", (0, 0.0, 1.38), 0.52, 0.46, 0.45, mat_body, subsurf=2)
    tail_ball = make_uv_sphere("panda_tail", (0, 0.38, 0.33), (0.145, 0.14, 0.14), mat_body, segs=18, rings=14)

    plush_parts = [(torso, "torso"), (head, "head"), (tail_ball, "tail")]
    arm_pts, ear_pts = {}, {}
    for side, sgn in [("L", -1.0), ("R", 1.0)]:
        ap = [(sgn * 0.24, -0.01, 0.85), (sgn * 0.50, -0.06, 0.72), (sgn * 0.64, -0.10, 0.55)]
        arm_pts[side] = ap
        plush_parts.append((make_rounded_capsule_tube(f"panda_arm_{side}", ap, [0.160, 0.140, 0.130], mat_body, segs=22), f"arm_{side}"))
        plush_parts.append((make_rounded_capsule_tube(f"panda_leg_{side}",
                                                      [(sgn * 0.21, -0.01, 0.34), (sgn * 0.22, -0.05, 0.13)],
                                                      [0.158, 0.146], mat_body, segs=20), f"leg_{side}"))
        plush_parts.append((make_uv_sphere(f"panda_foot_{side}", (sgn * 0.22, -0.11, 0.11), (0.152, 0.20, 0.112), mat_body, segs=20, rings=14), f"leg_{side}"))
        ear_pts[side] = [(sgn * 0.34, 0.03, 1.64), (sgn * 0.41, 0.03, 1.76), (sgn * 0.46, 0.03, 1.84)]
        plush_parts.append((make_uv_sphere(f"panda_ear_{side}", (sgn * 0.39, 0.03, 1.74), (0.168, 0.118, 0.168), mat_body, segs=22, rings=16), f"ear_{side}"))

    c_white = hex_to_rgba("#faf5f0")
    c_black = hex_to_rgba("#302d30")
    c_blush = hex_to_rgba("#ff96b6")

    def panda_color_part(v, n, ptag):
        if ptag in ("arm_L", "arm_R", "leg_L", "leg_R", "ear_L", "ear_R", "tail"):
            return mul_rgb(c_black, 0.94 + 0.06 * smoothstep(0.0, 1.2, v.z))
        col = c_white
        if ptag == "torso":
            col = mix_rgba(col, c_black, smoothstep(0.75, 0.785, v.z))
        else:
            # Crisp tilted oval charcoal eye patches on subsurf-2 head!
            if v.y < -0.20 and v.z > 1.24 and v.z < 1.56:
                ex = abs(v.x) - 0.195
                ez = v.z - 1.385
                rx = ex * 0.94 - ez * 0.34
                rz = ex * 0.34 + ez * 0.94
                pd = math.sqrt((rx / 0.144) ** 2 + (rz / 0.118) ** 2)
                col = mix_rgba(col, c_black, 1.0 - smoothstep(0.86, 0.96, pd))
            col = _cheek_blush_mix(col, v, (0, 0, 1.38), 0.31, -0.35, 1.24, 0.098, 0.068, c_blush, 0.65)
        return mul_rgb(col, 0.94 + 0.06 * smoothstep(0.0, 0.9, v.z))

    for obj, ptag in plush_parts:
        paint_vcol_surface(obj, lambda v, n, _t=ptag: panda_color_part(v, n, _t))

    accs = []
    for side, sgn in [("L", -1.0), ("R", 1.0)]:
        accs.extend(make_paw_pads(f"panda_fpad_{side}", (sgn * 0.22, -0.275, 0.085), "#ff9cb4", f"leg_{side}"))
    accs.append(make_uv_sphere("panda_pad_l", (-0.66, -0.225, 0.55), (0.052, 0.022, 0.046), mat_pad, segs=12, rings=8, bone_tag="arm_L_low"))
    accs.append(make_uv_sphere("panda_pad_r", (0.66, -0.225, 0.55), (0.052, 0.022, 0.046), mat_pad, segs=12, rings=8, bone_tag="arm_R_low"))
    # Cream-white ^_^ happy arcs centered cleanly inside the dark eye patches!
    accs.extend(make_doll_eye("panda", "L", (-0.19, -0.415, 1.39), 0.102, "#2c1e3b", "#302d30", happy_hex="#fff5ee", happy_z_off=-0.012))
    accs.extend(make_doll_eye("panda", "R", (0.19, -0.415, 1.39), 0.102, "#2c1e3b", "#302d30", happy_hex="#fff5ee", happy_z_off=-0.012))
    panda_brows, panda_brow_c = make_eyebrows("panda", (-0.19, -0.415, 1.39), (0.19, -0.415, 1.39), 0.102, "#2c262a", 1.34)
    accs.extend(panda_brows)
    accs.append(make_uv_sphere("panda_nose", (0, -0.482, 1.285), (0.052, 0.036, 0.036), mat_dark, segs=14, rings=10, bone_tag="head"))
    accs.extend(make_cheerful_mouth("panda", (0, -0.478, 1.205), 0.088))
    accs.append(make_rounded_capsule_tube("panda_stem", [(0, 0, 1.80), (0.01, -0.02, 1.96), (0, -0.01, 2.08)],
                                          [0.026, 0.022, 0.018], mat_stem, segs=10, smooth_subdiv=2, cap_rings=3, bone_tag="prop_top"))
    for side, sgn in [("L", -1.0), ("R", 1.0)]:
        accs.append(make_uv_sphere(f"panda_leaf_{side}", (sgn * 0.115, -0.02, 2.04),
                                   (0.12, 0.036, 0.055), mat_leaf, segs=16, rings=10,
                                   rot=(0.15, -sgn * 0.42, 0), bone_tag="prop_top"))

    spec = {
        "kind": "biped",
        "hips": (0, 0.02, 0.36),
        "spine": (0, 0.02, 0.60),
        "chest": (0, 0.01, 0.86),
        "neck": (0, 0.01, 1.00),
        "head": (0, 0.0, 1.38),
        "head_top": (0, 0.0, 1.82),
        "arm_L": arm_pts["L"],
        "arm_R": arm_pts["R"],
        "leg_L": ((-0.21, -0.02, 0.30), (-0.22, -0.05, 0.02)),
        "leg_R": ((0.21, -0.02, 0.30), (0.22, -0.05, 0.02)),
        "ear_L": ear_pts["L"],
        "ear_R": ear_pts["R"],
        "prop_top": ((0, 0, 1.80), (0, -0.01, 2.12)),
        "tail": [(0, 0.32, 0.32), (0, 0.48, 0.35)],
        "eye_L": (-0.19, -0.415, 1.39),
        "eye_R": (0.19, -0.415, 1.39),
        "brow_L": panda_brow_c["L"],
        "brow_R": panda_brow_c["R"],
        "mouth": (0, -0.478, 1.205),
    }
    return plush_parts, accs, spec


def build_penguin():
    mat_body = make_plush_mat("peng_fur", use_vcol=True, roughness=0.78, sheen=0.80, sheen_tint_hex="#dceeff")
    mat_orange = make_glossy_mat("peng_orange", "#ff9824", roughness=0.22, coat=0.65)
    mat_beanie = make_plush_mat("peng_beanie", "#ff8eb3", roughness=0.84, sheen=0.88, sheen_tint_hex="#ffdbe8")
    mat_cuff = make_plush_mat("peng_cuff", "#fff5f8", roughness=0.86, sheen=0.92)
    mat_scarf = make_plush_mat("peng_scarf", "#64d2ff", roughness=0.76, sheen=0.8)

    torso = make_smooth_pear_torso("peng_torso", (0, 0.02, 0.62), 0.48, 0.44, 0.56, mat_body, subsurf=1)
    head = make_smooth_mochi_head("peng_head", (0, 0.0, 1.30), 0.47, 0.44, 0.42, mat_body, subsurf=2)

    plush_parts = [(torso, "torso"), (head, "head")]
    arm_pts = {}
    for side, sgn in [("L", -1.0), ("R", 1.0)]:
        # Deep-socket smooth flippers buried inside upper torso at |x|=0.25!
        ap = [(sgn * 0.25, -0.01, 0.92), (sgn * 0.56, -0.04, 0.84), (sgn * 0.74, -0.05, 0.67)]
        arm_pts[side] = ap
        plush_parts.append((make_rounded_capsule_tube(f"peng_flip_{side}", ap, [(0.145, 0.088), (0.140, 0.078), (0.088, 0.050)], mat_body, segs=22), f"arm_{side}"))

    c_blue = hex_to_rgba("#526b8c")
    c_blue_hi = hex_to_rgba("#6c88ad")
    c_white = hex_to_rgba("#f8fbff")
    c_blush = hex_to_rgba("#ff99b8")

    def peng_color(v, n, ptag):
        col = mix_rgba(c_blue, c_blue_hi, smoothstep(0.25, 1.7, v.z))
        if ptag == "torso" and v.y < -0.08:
            bd = math.sqrt((v.x / 0.35) ** 2 + ((v.z - 0.56) / 0.44) ** 2)
            col = mix_rgba(col, c_white, 1.0 - smoothstep(0.88, 0.98, bd))
        elif ptag == "head" and v.y < -0.08:
            fl = math.sqrt(((v.x + 0.145) / 0.215) ** 2 + ((v.z - 1.29) / 0.215) ** 2)
            fr = math.sqrt(((v.x - 0.145) / 0.215) ** 2 + ((v.z - 1.29) / 0.215) ** 2)
            fm = math.sqrt((v.x / 0.28) ** 2 + ((v.z - 1.15) / 0.20) ** 2)
            w_mask = max(
                1.0 - smoothstep(0.88, 0.98, fl),
                1.0 - smoothstep(0.88, 0.98, fr),
                1.0 - smoothstep(0.88, 0.98, fm),
            )
            col = mix_rgba(col, c_white, w_mask)
            col = _cheek_blush_mix(col, v, (0, 0, 1.30), 0.27, -0.31, 1.20, 0.092, 0.064, c_blush, 0.65)
        return mul_rgb(col, 0.91 + 0.09 * smoothstep(0.0, 0.9, v.z))

    for obj, ptag in plush_parts:
        paint_vcol_surface(obj, lambda v, n, _t=ptag: peng_color(v, n, _t))

    accs = []
    for side, sgn in [("L", -1.0), ("R", 1.0)]:
        accs.append(make_uv_sphere(f"peng_foot_{side}", (sgn * 0.20, -0.14, 0.10),
                                   (0.165, 0.24, 0.11), mat_orange, segs=22, rings=16,
                                   rot=(0, 0, sgn * 0.18), bone_tag=f"leg_{side}"))
    scarf_pts = [(math.cos(a) * 0.39, math.sin(a) * 0.36 + 0.01, 1.02) for a in [2 * math.pi * i / 26 for i in range(27)]]
    accs.append(make_rounded_capsule_tube("peng_scarf", scarf_pts, [0.066] * 27, mat_scarf, segs=12, smooth_subdiv=1, cap_rings=0, closed=True, bone_tag="chest"))
    accs.append(make_rounded_capsule_tube("peng_scarf_tail", [(-0.20, -0.35, 0.99), (-0.25, -0.42, 0.82), (-0.28, -0.44, 0.69)],
                                          [0.062, 0.056, 0.050], mat_scarf, segs=12, smooth_subdiv=2, cap_rings=3, bone_tag="chest"))
    accs.extend(make_doll_eye("peng", "L", (-0.17, -0.405, 1.31), 0.095, "#1e4b94", "#f8fbff"))
    accs.extend(make_doll_eye("peng", "R", (0.17, -0.405, 1.31), 0.095, "#1e4b94", "#f8fbff"))
    peng_brows, peng_brow_c = make_eyebrows("peng", (-0.17, -0.405, 1.31), (0.17, -0.405, 1.31), 0.095, "#1a2840", 1.06)
    accs.extend(peng_brows)
    accs.append(make_uv_sphere("peng_beak_up", (0, -0.47, 1.225), (0.105, 0.11, 0.056), mat_orange, segs=20, rings=14,
                               sculpt_fn=lambda p: Vector((p.x * (1.0 - 0.38 * max(0, -p.y / 0.11)), p.y, p.z)),
                               bone_tag="head"))
    accs.append(make_uv_sphere("peng_beak_low", (0, -0.458, 1.18), (0.085, 0.092, 0.044), mat_orange, segs=18, rings=12,
                               bone_tag="jaw"))
    mat_beak_in = make_glossy_mat("peng_beak_in_m", "#9c2244", roughness=0.35, coat=0.25)
    accs.append(make_uv_sphere("peng_beak_mouth", (0, -0.448, 1.192), (0.072, 0.068, 0.052), mat_beak_in, segs=16, rings=10,
                               bone_tag="mouth_o"))
    beanie_tilt = (0.12, -0.14, 0.0)
    accs.append(make_uv_sphere("peng_beanie", (-0.04, 0.02, 1.62), (0.40, 0.38, 0.29), mat_beanie, segs=28, rings=18,
                               rot=beanie_tilt, bone_tag="prop_top"))
    rm = Euler(beanie_tilt, "XYZ").to_matrix()
    cuff_pts = [Vector((-0.04, 0.02, 1.56)) + rm @ Vector((math.cos(2 * math.pi * i / 24) * 0.39, math.sin(2 * math.pi * i / 24) * 0.37, -0.02)) for i in range(25)]
    accs.append(make_rounded_capsule_tube("peng_cuff", cuff_pts, [0.066] * 25, mat_cuff, segs=12, smooth_subdiv=1, cap_rings=0, closed=True, bone_tag="prop_top"))
    pom_pos = Vector((-0.04, 0.02, 1.62)) + rm @ Vector((-0.06, 0.02, 0.33))
    accs.append(make_uv_sphere("peng_pom", pom_pos, (0.135, 0.135, 0.13), mat_cuff, segs=20, rings=14, bone_tag="prop_top"))

    spec = {
        "kind": "biped",
        "hips": (0, 0.02, 0.34),
        "spine": (0, 0.02, 0.60),
        "chest": (0, 0.01, 0.90),
        "neck": (0, 0.01, 1.04),
        "head": (0, 0.0, 1.30),
        "head_top": (0, 0.0, 1.70),
        "arm_L": arm_pts["L"],
        "arm_R": arm_pts["R"],
        "leg_L": ((-0.20, -0.08, 0.24), (-0.20, -0.14, 0.02)),
        "leg_R": ((0.20, -0.08, 0.24), (0.20, -0.14, 0.02)),
        "jaw": ((0, -0.37, 1.20), (0, -0.49, 1.16)),
        "prop_top": ((-0.02, 0.01, 1.52), (-0.08, 0.02, 1.98)),
        "eye_L": (-0.17, -0.405, 1.31),
        "eye_R": (0.17, -0.405, 1.31),
        "brow_L": peng_brow_c["L"],
        "brow_R": peng_brow_c["R"],
        "mouth": (0, -0.45, 1.18),
    }
    return plush_parts, accs, spec


def build_snake():
    mat_body = make_plush_mat("snake_jade", use_vcol=True, roughness=0.46, sheen=0.45, sheen_tint_hex="#d4ffe8", coat=0.35)
    mat_pink = make_plush_mat("snake_pink", "#ff8eb4", roughness=0.45, sheen=0.55)
    mat_tongue = make_glossy_mat("snake_tongue", "#ff4f7f", roughness=0.22, coat=0.75)
    mat_gold = make_metal_mat("snake_gold", "#ffd24d")
    mat_pearl = make_glossy_mat("snake_pearl", "#fffef2", roughness=0.1, coat=1.0)
    mat_dark = make_glossy_mat("snake_dark", "#1f3324", roughness=0.26, coat=0.4)

    n_pts = 48
    pts, rads = [], []
    for i in range(n_pts):
        t = i / (n_pts - 1)
        if t < 0.72:
            u = t / 0.72
            ang = u * math.pi * 3.1 + 0.55
            rad = 0.54 * (1.0 - u * 0.68)
            pts.append((math.cos(ang) * rad, math.sin(ang) * rad + 0.04, 0.14 + u * 0.72))
            rads.append(0.115 + 0.09 * math.sin(u * math.pi * 0.85))
        else:
            u = (t - 0.72) / 0.28
            x0 = math.cos(math.pi * 3.1 + 0.55) * (0.54 * 0.32)
            y0 = math.sin(math.pi * 3.1 + 0.55) * (0.54 * 0.32) + 0.04
            pts.append((x0 * (1.0 - u) + math.sin(u * math.pi) * 0.05, y0 * (1.0 - u) + math.sin(u * math.pi) * 0.07, 0.86 + u * 0.44))
            rads.append(0.185 - u * 0.01)

    coil = make_rounded_capsule_tube("snake_coil", pts, rads, mat_body, segs=24, smooth_subdiv=1, cap_rings=5)
    head = make_smooth_mochi_head("snake_head", (0, -0.02, 1.38), 0.51, 0.44, 0.41, mat_body, subsurf=1)
    plush_parts = [(coil, "snake"), (head, "head")]

    c_jade = hex_to_rgba("#38a875")
    c_jade_hi = hex_to_rgba("#6ce0a4")
    c_belly = hex_to_rgba("#f5fae3")
    c_blush = hex_to_rgba("#ff8fb4")

    def snake_color(v, n, ptag):
        col = mix_rgba(c_jade, c_jade_hi, smoothstep(0.08, 1.55, v.z))
        if ptag == "snake" and v.y < -0.14 and v.z > 0.44 and v.z < 1.24 and abs(v.x) < 0.175:
            front = 1.0 - smoothstep(0.11, 0.17, abs(v.x))
            fade_z = smoothstep(0.44, 0.54, v.z)
            rib = 0.80 + 0.20 * math.sin(v.z * 52.0)
            col = mix_rgba(col, mul_rgb(c_belly, rib), front * fade_z * 0.94)
        if ptag == "head":
            if v.y < -0.10 and v.z > 1.08 and v.z < 1.25 and abs(v.x) < 0.32:
                cd = math.sqrt((v.x / 0.28) ** 2 + ((v.z - 1.16) / 0.09) ** 2)
                col = mix_rgba(col, c_belly, (1.0 - smoothstep(0.55, 1.0, cd)) * 0.78)
            col = _cheek_blush_mix(col, v, (0, -0.02, 1.38), 0.30, -0.32, 1.26, 0.10, 0.07, c_blush, 0.65)
        return mul_rgb(col, 0.91 + 0.09 * smoothstep(0.0, 0.8, v.z))

    for obj, ptag in plush_parts:
        paint_vcol_surface(obj, lambda v, n, _t=ptag: snake_color(v, n, _t))

    accs = []
    accs.extend(make_doll_eye("snake", "L", (-0.195, -0.38, 1.40), 0.116, "#2f6e3d", "#6ce0a4"))
    accs.extend(make_doll_eye("snake", "R", (0.195, -0.38, 1.40), 0.116, "#2f6e3d", "#6ce0a4"))
    snake_brows, snake_brow_c = make_eyebrows("snake", (-0.195, -0.38, 1.40), (0.195, -0.38, 1.40), 0.116, "#1d3826", 1.22)
    accs.extend(snake_brows)
    for sgn in [-1, 1]:
        accs.append(make_uv_sphere(f"snake_nostril_{sgn}", (sgn * 0.045, -0.455, 1.29), (0.015, 0.014, 0.014), mat_dark, segs=8, rings=6, bone_tag="head"))
    accs.extend(make_cheerful_mouth("snake", (0, -0.458, 1.21), 0.102))

    # Tongue seated cleanly inside the lower open mouth opening (z=1.185, well below nostrils z=1.29!)
    accs.append(make_rounded_capsule_tube("snake_tongue_stem", [(0, -0.43, 1.185), (0, -0.54, 1.170), (0, -0.63, 1.155)],
                                          [0.024, 0.021, 0.017], mat_tongue, segs=10, smooth_subdiv=2, cap_rings=3, bone_tag="tongue"))
    accs.append(make_rounded_capsule_tube("snake_tongue_fl", [(0, -0.61, 1.158), (-0.056, -0.71, 1.138)],
                                          [0.017, 0.010], mat_tongue, segs=10, smooth_subdiv=2, cap_rings=3, bone_tag="tongue"))
    accs.append(make_rounded_capsule_tube("snake_tongue_fr", [(0, -0.61, 1.158), (0.056, -0.71, 1.138)],
                                          [0.017, 0.010], mat_tongue, segs=10, smooth_subdiv=2, cap_rings=3, bone_tag="tongue"))

    flower_c = Vector((-0.14, -0.17, 1.77))
    for i in range(5):
        ang = 2.0 * math.pi * i / 5.0
        accs.append(make_uv_sphere(f"snake_petal_{i}",
                                   (flower_c.x + math.cos(ang) * 0.088, flower_c.y - 0.02, flower_c.z + math.sin(ang) * 0.088),
                                   (0.070, 0.032, 0.054), mat_pink, segs=12, rings=8, rot=(0.35, -ang, 0), bone_tag="prop_top"))
    accs.append(make_uv_sphere("snake_fctr", flower_c + Vector((0, -0.04, 0)), (0.046, 0.032, 0.046), mat_gold, segs=12, rings=8, bone_tag="prop_top"))
    crown_c = Vector((0.20, -0.04, 1.77))
    crown_rm = Euler((0.12, 0.25, 0), "XYZ").to_matrix()
    base_pts = [crown_c + crown_rm @ Vector((math.cos(a) * 0.14, math.sin(a) * 0.14, 0)) for a in [2 * math.pi * i / 18 for i in range(19)]]
    accs.append(make_rounded_capsule_tube("snake_crown_band", base_pts, [0.035] * 19, mat_gold, segs=10, smooth_subdiv=1, cap_rings=0, closed=True, bone_tag="prop_top"))
    for i in range(5):
        a = 2.0 * math.pi * i / 5.0
        sp_b = crown_c + crown_rm @ Vector((math.cos(a) * 0.13, math.sin(a) * 0.13, 0.02))
        sp_t = crown_c + crown_rm @ Vector((math.cos(a) * 0.15, math.sin(a) * 0.15, 0.175))
        accs.append(make_rounded_capsule_tube(f"snake_sp_{i}", [sp_b, sp_t], [0.033, 0.015], mat_gold, segs=8, smooth_subdiv=2, cap_rings=2, bone_tag="prop_top"))
        accs.append(make_uv_sphere(f"snake_ball_{i}", sp_t, (0.025, 0.025, 0.025), mat_pearl, segs=10, rings=8, bone_tag="prop_top"))

    spec = {
        "kind": "snake",
        "coil_1": (0, 0.02, 0.20),
        "coil_2": (0, 0.02, 0.44),
        "coil_3": (0, 0.02, 0.68),
        "coil_4": (0, 0.01, 0.90),
        "neck": (0, 0.0, 1.12),
        "head": (0, -0.02, 1.38),
        "head_top": (0, -0.02, 1.80),
        "prop_top": ((0.06, -0.08, 1.72), (0.06, -0.08, 1.98)),
        "tongue": ((0, -0.43, 1.185), (0, -0.71, 1.138)),
        "eye_L": (-0.195, -0.38, 1.40),
        "eye_R": (0.195, -0.38, 1.40),
        "brow_L": snake_brow_c["L"],
        "brow_R": snake_brow_c["R"],
        "mouth": (0, -0.458, 1.21),
    }
    return plush_parts, accs, spec


def build_capybara():
    mat_body = make_plush_mat("capy_fur", use_vcol=True, roughness=0.84, sheen=0.86, sheen_tint_hex="#f7dfc4")
    mat_nose = make_glossy_mat("capy_nose", "#3d261c", roughness=0.34, coat=0.35)
    mat_yuzu = make_glossy_mat("capy_yuzu", "#ffbb24", roughness=0.22, coat=0.72)
    mat_leaf = make_plush_mat("capy_leaf", "#45c46a", roughness=0.46, sheen=0.4, coat=0.2)
    mat_pad = make_plush_mat("capy_pad_m", "#d89c8a", roughness=0.60, sheen=0.38)

    torso = make_smooth_pear_torso("capy_torso", (0, 0.02, 0.58), 0.48, 0.43, 0.47, mat_body, subsurf=1)
    head = make_smooth_mochi_head("capy_head", (0, -0.02, 1.36), 0.53, 0.50, 0.43, mat_body, subsurf=1)

    plush_parts = [(torso, "torso"), (head, "head")]
    arm_pts, ear_pts = {}, {}
    for side, sgn in [("L", -1.0), ("R", 1.0)]:
        ap = [(sgn * 0.25, -0.01, 0.80), (sgn * 0.50, -0.06, 0.69), (sgn * 0.64, -0.10, 0.54)]
        arm_pts[side] = ap
        plush_parts.append((make_rounded_capsule_tube(f"capy_arm_{side}", ap, [0.150, 0.132, 0.122], mat_body, segs=22), f"arm_{side}"))
        plush_parts.append((make_rounded_capsule_tube(f"capy_leg_{side}",
                                                      [(sgn * 0.22, -0.01, 0.34), (sgn * 0.23, -0.05, 0.13)],
                                                      [0.156, 0.144], mat_body, segs=20), f"leg_{side}"))
        plush_parts.append((make_uv_sphere(f"capy_foot_{side}", (sgn * 0.23, -0.11, 0.11), (0.152, 0.20, 0.112), mat_body, segs=20, rings=14), f"leg_{side}"))
        ep = [(sgn * 0.34, 0.06, 1.62), (sgn * 0.42, 0.06, 1.72), (sgn * 0.46, 0.06, 1.78)]
        ear_pts[side] = ep
        plush_parts.append((make_uv_sphere(f"capy_ear_{side}", (sgn * 0.40, 0.06, 1.70), (0.115, 0.088, 0.118), mat_body, segs=18, rings=14), f"ear_{side}"))

    c_cocoa = hex_to_rgba("#9c6844")
    c_cocoa_hi = hex_to_rgba("#c28c62")
    c_belly = hex_to_rgba("#ebd4b8")
    c_snout = hex_to_rgba("#7a4e32")
    c_blush = hex_to_rgba("#ff96a8")

    def capy_color(v, n):
        col = mix_rgba(c_cocoa, c_cocoa_hi, smoothstep(0.25, 1.75, v.z))
        if v.y < -0.10 and v.z > 0.18 and v.z < 0.94:
            bd = math.sqrt((v.x / 0.30) ** 2 + ((v.z - 0.54) / 0.34) ** 2)
            col = mix_rgba(col, c_belly, 1.0 - smoothstep(0.75, 1.08, bd))
        if v.y < -0.34 and v.z > 1.15 and v.z < 1.38:
            sd = math.sqrt((v.x / 0.28) ** 2 + ((v.z - 1.25) / 0.12) ** 2)
            col = mix_rgba(col, c_snout, (1.0 - smoothstep(0.65, 1.05, sd)) * 0.68)
        col = _cheek_blush_mix(col, v, (0, -0.02, 1.36), 0.33, -0.38, 1.27, 0.11, 0.074, c_blush, 0.60)
        return mul_rgb(col, 0.90 + 0.10 * smoothstep(0.0, 0.9, v.z))

    for obj, _ in plush_parts:
        paint_vcol_surface(obj, capy_color)

    accs = []
    for side, sgn in [("L", -1.0), ("R", 1.0)]:
        accs.extend(make_paw_pads(f"capy_fpad_{side}", (sgn * 0.23, -0.275, 0.085), "#d89c8a", f"leg_{side}"))
    accs.append(make_uv_sphere("capy_pad_l", (-0.66, -0.215, 0.54), (0.048, 0.022, 0.042), mat_pad, segs=12, rings=8, bone_tag="arm_L_low"))
    accs.append(make_uv_sphere("capy_pad_r", (0.66, -0.215, 0.54), (0.048, 0.022, 0.042), mat_pad, segs=12, rings=8, bone_tag="arm_R_low"))
    accs.extend(make_doll_eye("capy", "L", (-0.21, -0.435, 1.39), 0.098, "#3e2214", "#b8825a"))
    accs.extend(make_doll_eye("capy", "R", (0.21, -0.435, 1.39), 0.098, "#3e2214", "#b8825a"))
    capy_brows, capy_brow_c = make_eyebrows("capy", (-0.21, -0.435, 1.39), (0.21, -0.435, 1.39), 0.098, "#381e12", 1.24)
    accs.extend(capy_brows)
    accs.append(make_uv_sphere("capy_nose", (0, -0.535, 1.295), (0.095, 0.056, 0.052), mat_nose, segs=18, rings=12, bone_tag="head"))
    accs.extend(make_cheerful_mouth("capy", (0, -0.525, 1.21), 0.096))
    # Signature golden yuzu orange + tiny leaf on top of head!
    accs.append(make_uv_sphere("capy_yuzu", (0, -0.02, 1.88), (0.175, 0.175, 0.155), mat_yuzu, segs=22, rings=16, bone_tag="prop_top"))
    accs.append(make_uv_sphere("capy_yuzu_leaf", (0.12, -0.04, 2.02), (0.11, 0.036, 0.052), mat_leaf, segs=14, rings=10, rot=(0.15, -0.42, 0.25), bone_tag="prop_top"))

    spec = {
        "kind": "biped",
        "hips": (0, 0.02, 0.35),
        "spine": (0, 0.02, 0.58),
        "chest": (0, 0.01, 0.84),
        "neck": (0, 0.0, 0.99),
        "head": (0, -0.02, 1.36),
        "head_top": (0, -0.02, 1.79),
        "hat_socket": (0, -0.02, 1.75),
        "glasses_socket": (0, -0.52, 1.39),
        "arm_L": arm_pts["L"],
        "arm_R": arm_pts["R"],
        "leg_L": ((-0.22, -0.02, 0.30), (-0.23, -0.05, 0.02)),
        "leg_R": ((0.22, -0.02, 0.30), (0.23, -0.05, 0.02)),
        "ear_L": ear_pts["L"],
        "ear_R": ear_pts["R"],
        "prop_top": ((0, -0.02, 1.76), (0, -0.02, 2.06)),
        "eye_L": (-0.21, -0.435, 1.39),
        "eye_R": (0.21, -0.435, 1.39),
        "brow_L": capy_brow_c["L"],
        "brow_R": capy_brow_c["R"],
        "mouth": (0, -0.525, 1.21),
    }
    return plush_parts, accs, spec


def build_fox():
    mat_body = make_plush_mat("fox_fur", use_vcol=True, roughness=0.79, sheen=0.88, sheen_tint_hex="#ffe6d1")
    mat_ribbon = make_plush_mat("fox_ribbon", "#e63946", roughness=0.42, sheen=0.55, coat=0.28)
    mat_gold = make_metal_mat("fox_gold", "#ffd252")
    mat_dark = make_glossy_mat("fox_dark", "#241410", roughness=0.14, coat=0.9)
    mat_pad = make_plush_mat("fox_pad_m", "#ff9cb4", roughness=0.56, sheen=0.4)

    torso = make_smooth_pear_torso("fox_torso", (0, 0.02, 0.60), 0.40, 0.36, 0.47, mat_body, subsurf=1)
    head = make_smooth_mochi_head("fox_head", (0, 0.0, 1.38), 0.52, 0.46, 0.44, mat_body, subsurf=1)

    plush_parts = [(torso, "torso"), (head, "head")]
    arm_pts, ear_pts = {}, {}
    for side, sgn in [("L", -1.0), ("R", 1.0)]:
        ap = [(sgn * 0.21, -0.01, 0.83), (sgn * 0.46, -0.06, 0.71), (sgn * 0.61, -0.10, 0.54)]
        arm_pts[side] = ap
        plush_parts.append((make_rounded_capsule_tube(f"fox_arm_{side}", ap, [0.142, 0.124, 0.114], mat_body, segs=22), f"arm_{side}"))
        plush_parts.append((make_rounded_capsule_tube(f"fox_leg_{side}",
                                                      [(sgn * 0.19, -0.01, 0.34), (sgn * 0.20, -0.05, 0.13)],
                                                      [0.144, 0.134], mat_body, segs=20), f"leg_{side}"))
        plush_parts.append((make_uv_sphere(f"fox_foot_{side}", (sgn * 0.20, -0.11, 0.11), (0.138, 0.19, 0.108), mat_body, segs=20, rings=14), f"leg_{side}"))
        # Tall expressive shrine fox ears!
        ep = [(sgn * 0.26, 0.02, 1.62), (sgn * 0.38, 0.01, 1.92), (sgn * 0.48, 0.0, 2.16)]
        ear_pts[side] = ep
        plush_parts.append((make_rounded_capsule_tube(f"fox_ear_{side}", ep, [(0.168, 0.105), (0.118, 0.072), (0.036, 0.028)], mat_body, segs=20), f"ear_{side}"))

    # Big fluffy curved fox tail with bright cream tip!
    t_pts = [(0.06, 0.24, 0.34), (0.34, 0.48, 0.48), (0.58, 0.52, 0.78), (0.50, 0.44, 1.12), (0.34, 0.38, 1.32)]
    plush_parts.append((make_rounded_capsule_tube("fox_tail", t_pts, [0.145, 0.195, 0.225, 0.185, 0.105], mat_body, segs=22), "tail"))

    c_orange = hex_to_rgba("#ec682a")
    c_orange_hi = hex_to_rgba("#ff964c")
    c_cream = hex_to_rgba("#fff6ea")
    c_espresso = hex_to_rgba("#38201a")
    c_blush = hex_to_rgba("#ff8ca8")

    def fox_color(v, n, ptag):
        col = mix_rgba(c_orange, c_orange_hi, smoothstep(0.3, 1.85, v.z))
        if ptag == "torso" and v.y < -0.10 and v.z > 0.18 and v.z < 0.96:
            bd = math.sqrt((v.x / 0.26) ** 2 + ((v.z - 0.55) / 0.35) ** 2)
            col = mix_rgba(col, c_cream, 1.0 - smoothstep(0.75, 1.08, bd))
        if ptag == "head" and v.y < -0.12 and v.z > 1.06 and v.z < 1.35:
            md = math.sqrt((v.x / 0.46) ** 2 + ((v.z - 1.20) / 0.16) ** 2)
            col = mix_rgba(col, c_cream, 1.0 - smoothstep(0.68, 1.05, md))
        if ptag in ("leg_L", "leg_R") and v.z < 0.21:
            col = mix_rgba(col, c_espresso, 1.0 - smoothstep(0.14, 0.21, v.z))
        if ptag in ("arm_L", "arm_R") and abs(v.x) > 0.52 and v.z < 0.68:
            col = mix_rgba(col, c_espresso, smoothstep(0.52, 0.59, abs(v.x)))
        if ptag in ("ear_L", "ear_R"):
            if v.z > 1.98:
                col = mix_rgba(col, c_espresso, smoothstep(1.98, 2.08, v.z))
            elif v.y < -0.02 and v.z > 1.72:
                ed = math.sqrt(((abs(v.x) - 0.37) / 0.085) ** 2 + ((v.z - 1.88) / 0.14) ** 2)
                col = mix_rgba(col, c_cream, (1.0 - smoothstep(0.45, 0.95, ed)) * (1.0 - smoothstep(-0.2, 0.15, n.y)))
        if ptag == "tail" and v.z > 1.02:
            col = mix_rgba(col, c_cream, smoothstep(1.02, 1.16, v.z))
        if ptag == "head":
            col = _cheek_blush_mix(col, v, (0, 0, 1.38), 0.31, -0.35, 1.25, 0.105, 0.072, c_blush, 0.62)
        return mul_rgb(col, 0.90 + 0.10 * smoothstep(0.0, 0.9, v.z))

    for obj, ptag in plush_parts:
        paint_vcol_surface(obj, lambda v, n, _t=ptag: fox_color(v, n, _t))

    accs = []
    collar_pts = [(math.cos(a) * 0.31, math.sin(a) * 0.28 + 0.01, 0.99) for a in [2 * math.pi * i / 26 for i in range(27)]]
    accs.append(make_rounded_capsule_tube("fox_collar", collar_pts, [0.056] * 27, mat_ribbon, segs=12, smooth_subdiv=1, cap_rings=0, closed=True, bone_tag="chest"))
    accs.append(make_uv_sphere("fox_bell", (0, -0.315, 0.93), (0.082, 0.082, 0.082), mat_gold, segs=18, rings=14, bone_tag="chest"))
    for side, sgn in [("L", -1.0), ("R", 1.0)]:
        accs.extend(make_paw_pads(f"fox_fpad_{side}", (sgn * 0.20, -0.27, 0.085), "#ff9cb4", f"leg_{side}"))
    accs.append(make_uv_sphere("fox_pad_l", (-0.63, -0.21, 0.54), (0.048, 0.022, 0.042), mat_pad, segs=12, rings=8, bone_tag="arm_L_low"))
    accs.append(make_uv_sphere("fox_pad_r", (0.63, -0.21, 0.54), (0.048, 0.022, 0.042), mat_pad, segs=12, rings=8, bone_tag="arm_R_low"))
    accs.extend(make_doll_eye("fox", "L", (-0.195, -0.408, 1.385), 0.110, "#b86416", "#f28138"))
    accs.extend(make_doll_eye("fox", "R", (0.195, -0.408, 1.385), 0.110, "#b86416", "#f28138"))
    fox_brows, fox_brow_c = make_eyebrows("fox", (-0.195, -0.408, 1.385), (0.195, -0.408, 1.385), 0.110, "#381c14", 1.24)
    accs.extend(fox_brows)
    accs.append(make_uv_sphere("fox_nose", (0, -0.49, 1.29), (0.056, 0.042, 0.040), mat_dark, segs=14, rings=10, bone_tag="head"))
    accs.extend(make_cheerful_mouth("fox", (0, -0.484, 1.208), 0.094))

    spec = {
        "kind": "biped",
        "hips": (0, 0.02, 0.36),
        "spine": (0, 0.02, 0.60),
        "chest": (0, 0.01, 0.86),
        "neck": (0, 0.01, 1.00),
        "head": (0, 0.0, 1.38),
        "head_top": (0, 0.0, 1.82),
        "hat_socket": (0, 0.0, 1.79),
        "glasses_socket": (0, -0.50, 1.385),
        "arm_L": arm_pts["L"],
        "arm_R": arm_pts["R"],
        "leg_L": ((-0.19, -0.02, 0.30), (-0.20, -0.05, 0.02)),
        "leg_R": ((0.19, -0.02, 0.30), (0.20, -0.05, 0.02)),
        "ear_L": ear_pts["L"],
        "ear_R": ear_pts["R"],
        "tail": t_pts,
        "eye_L": (-0.195, -0.408, 1.385),
        "eye_R": (0.195, -0.408, 1.385),
        "brow_L": fox_brow_c["L"],
        "brow_R": fox_brow_c["R"],
        "mouth": (0, -0.484, 1.208),
    }
    return plush_parts, accs, spec


def build_owl():
    mat_body = make_plush_mat("owl_fur", use_vcol=True, roughness=0.82, sheen=0.88, sheen_tint_hex="#f3e8ff")
    mat_beak = make_glossy_mat("owl_beak", "#ffb028", roughness=0.22, coat=0.65)
    mat_gold = make_metal_mat("owl_gold", "#ffe066")
    mat_beak_in = make_glossy_mat("owl_beak_in_m", "#9c2244", roughness=0.35, coat=0.25)

    torso = make_smooth_pear_torso("owl_torso", (0, 0.02, 0.62), 0.49, 0.44, 0.54, mat_body, subsurf=1)
    head = make_smooth_mochi_head("owl_head", (0, 0.0, 1.32), 0.50, 0.45, 0.43, mat_body, subsurf=2)

    plush_parts = [(torso, "torso"), (head, "head")]
    arm_pts, ear_pts = {}, {}
    for side, sgn in [("L", -1.0), ("R", 1.0)]:
        ap = [(sgn * 0.27, -0.01, 0.90), (sgn * 0.58, -0.04, 0.80), (sgn * 0.74, -0.05, 0.60)]
        arm_pts[side] = ap
        plush_parts.append((make_rounded_capsule_tube(f"owl_wing_{side}", ap, [(0.155, 0.092), (0.148, 0.082), (0.092, 0.052)], mat_body, segs=22), f"arm_{side}"))
        ep = [(sgn * 0.27, 0.02, 1.56), (sgn * 0.40, 0.01, 1.76), (sgn * 0.47, 0.0, 1.92)]
        ear_pts[side] = ep
        plush_parts.append((make_rounded_capsule_tube(f"owl_tuft_{side}", ep, [(0.132, 0.09), (0.096, 0.068), (0.036, 0.028)], mat_body, segs=18), f"ear_{side}"))

    c_lav = hex_to_rgba("#7d689e")
    c_lav_hi = hex_to_rgba("#a892c9")
    c_cream = hex_to_rgba("#fcf4ff")
    c_speck = hex_to_rgba("#6a5687")
    c_blush = hex_to_rgba("#ffa0c2")

    def owl_color(v, n, ptag):
        col = mix_rgba(c_lav, c_lav_hi, smoothstep(0.2, 1.75, v.z))
        if ptag == "torso" and v.y < -0.08:
            bd = math.sqrt((v.x / 0.35) ** 2 + ((v.z - 0.56) / 0.42) ** 2)
            col = mix_rgba(col, c_cream, 1.0 - smoothstep(0.84, 0.98, bd))
            if bd < 0.72 and v.z > 0.30 and v.z < 0.80:
                sp = math.sin(v.x * 26.0) * math.cos(v.z * 28.0)
                col = mix_rgba(col, c_speck, smoothstep(0.62, 0.88, sp) * 0.55)
        elif ptag == "head" and v.y < -0.08:
            fl = math.sqrt(((v.x + 0.16) / 0.23) ** 2 + ((v.z - 1.32) / 0.22) ** 2)
            fr = math.sqrt(((v.x - 0.16) / 0.23) ** 2 + ((v.z - 1.32) / 0.22) ** 2)
            fm = math.sqrt((v.x / 0.28) ** 2 + ((v.z - 1.18) / 0.20) ** 2)
            w_mask = max(
                1.0 - smoothstep(0.88, 0.98, fl),
                1.0 - smoothstep(0.88, 0.98, fr),
                1.0 - smoothstep(0.88, 0.98, fm),
            )
            col = mix_rgba(col, c_cream, w_mask)
            col = _cheek_blush_mix(col, v, (0, 0, 1.32), 0.29, -0.33, 1.21, 0.092, 0.064, c_blush, 0.65)
        return mul_rgb(col, 0.91 + 0.09 * smoothstep(0.0, 0.9, v.z))

    for obj, ptag in plush_parts:
        paint_vcol_surface(obj, lambda v, n, _t=ptag: owl_color(v, n, _t))

    accs = []
    for side, sgn in [("L", -1.0), ("R", 1.0)]:
        accs.append(make_uv_sphere(f"owl_foot_{side}", (sgn * 0.19, -0.14, 0.10),
                                   (0.145, 0.21, 0.105), mat_beak, segs=20, rings=14,
                                   rot=(0, 0, sgn * 0.15), bone_tag=f"leg_{side}"))
    accs.extend(make_doll_eye("owl", "L", (-0.185, -0.41, 1.33), 0.112, "#d98b16", "#fcf4ff"))
    accs.extend(make_doll_eye("owl", "R", (0.185, -0.41, 1.33), 0.112, "#d98b16", "#fcf4ff"))
    owl_brows, owl_brow_c = make_eyebrows("owl", (-0.185, -0.41, 1.33), (0.185, -0.41, 1.33), 0.112, "#463563", 1.12)
    accs.extend(owl_brows)
    accs.append(make_uv_sphere("owl_beak_up", (0, -0.478, 1.235), (0.088, 0.102, 0.058), mat_beak, segs=18, rings=12,
                               sculpt_fn=lambda p: Vector((p.x * (1.0 - 0.45 * max(0, -p.y / 0.102)), p.y, p.z - 0.025 * max(0, -p.y / 0.102))),
                               bone_tag="head"))
    accs.append(make_uv_sphere("owl_beak_low", (0, -0.464, 1.19), (0.072, 0.082, 0.042), mat_beak, segs=16, rings=10,
                               bone_tag="jaw"))
    accs.append(make_uv_sphere("owl_beak_mouth", (0, -0.454, 1.202), (0.064, 0.060, 0.048), mat_beak_in, segs=14, rings=10,
                               bone_tag="mouth_o"))
    # Cute tiny golden star crest on prop_top
    accs.append(make_star_clip("owl_crest", (0, -0.06, 1.82), (0.12, 0, 0), mat_gold, "prop_top"))

    spec = {
        "kind": "biped",
        "hips": (0, 0.02, 0.34),
        "spine": (0, 0.02, 0.60),
        "chest": (0, 0.01, 0.90),
        "neck": (0, 0.01, 1.04),
        "head": (0, 0.0, 1.32),
        "head_top": (0, 0.0, 1.74),
        "hat_socket": (0, 0.0, 1.72),
        "glasses_socket": (0, -0.49, 1.33),
        "arm_L": arm_pts["L"],
        "arm_R": arm_pts["R"],
        "leg_L": ((-0.19, -0.08, 0.24), (-0.19, -0.14, 0.02)),
        "leg_R": ((0.19, -0.08, 0.24), (0.19, -0.14, 0.02)),
        "ear_L": ear_pts["L"],
        "ear_R": ear_pts["R"],
        "jaw": ((0, -0.38, 1.21), (0, -0.49, 1.17)),
        "prop_top": ((0, -0.04, 1.72), (0, -0.06, 1.94)),
        "eye_L": (-0.185, -0.41, 1.33),
        "eye_R": (0.185, -0.41, 1.33),
        "brow_L": owl_brow_c["L"],
        "brow_R": owl_brow_c["R"],
        "mouth": (0, -0.458, 1.19),
    }
    return plush_parts, accs, spec


BUILDERS = {
    "cat": build_cat,
    "dog": build_dog,
    "bunny": build_bunny,
    "panda": build_panda,
    "penguin": build_penguin,
    "snake": build_snake,
    "capybara": build_capybara,
    "fox": build_fox,
    "owl": build_owl,
}


# ---------------------------------------------------------------------------
# Articulated Armature + Exact Smooth Per-Limb Chain Skinning
# ---------------------------------------------------------------------------

def add_bone(eb, name, head, tail, parent=None, use_deform=True):
    b = eb.new(name)
    b.head = Vector(head)
    b.tail = Vector(tail)
    if (b.tail - b.head).length < 0.02:
        b.tail = b.head + Vector((0, 0, 0.08))
    if parent is not None:
        b.parent = parent
    b.use_connect = False
    b.use_deform = use_deform
    b.align_roll(Vector((0, -1, 0)))
    return b


def build_armature(animal_id, spec):
    arm_data = bpy.data.armatures.new(f"{animal_id}_arm")
    arm_obj = bpy.data.objects.new(f"{animal_id}_rig", arm_data)
    bpy.context.scene.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    root = add_bone(eb, "root", (0, 0, 0), (0, 0, 0.16), None, use_deform=False)

    if spec["kind"] == "biped":
        hips = add_bone(eb, "hips", spec["hips"], (spec["hips"][0], spec["hips"][1], spec["hips"][2] + 0.18), root)
        spine = add_bone(eb, "spine", spec["spine"], (spec["spine"][0], spec["spine"][1], spec["spine"][2] + 0.20), hips)
        chest = add_bone(eb, "chest", spec["chest"], (spec["chest"][0], spec["chest"][1], spec["chest"][2] + 0.14), spine)
        neck = add_bone(eb, "neck", spec["neck"], spec["head"], chest)
        head = add_bone(eb, "head", spec["head"], spec["head_top"], neck)

        for side in ["L", "R"]:
            p0, p1, p2 = spec[f"arm_{side}"]
            up = add_bone(eb, f"arm_{side}_up", p0, p1, chest)
            add_bone(eb, f"arm_{side}_low", p1, p2, up)
            add_bone(eb, f"leg_{side}", spec[f"leg_{side}"][0], spec[f"leg_{side}"][1], hips)
            if f"ear_{side}" in spec:
                e0, e1, e2 = spec[f"ear_{side}"]
                eb1 = add_bone(eb, f"ear_{side}_1", e0, e1, head)
                add_bone(eb, f"ear_{side}_2", e1, e2, eb1)

        if "jaw" in spec:
            jb = add_bone(eb, "jaw", spec["jaw"][0], spec["jaw"][1], head)
            # Align local +Z = world UP so -rx opens lower jaw/beak straight DOWN!
            jb.align_roll(Vector((0, 0, 1)))
        if "prop_top" in spec:
            add_bone(eb, "prop_top", spec["prop_top"][0], spec["prop_top"][1], head)
        if "tail" in spec:
            tpts = spec["tail"]
            prev = hips
            for idx in range(len(tpts) - 1):
                prev = add_bone(eb, f"tail_{idx+1}", tpts[idx], tpts[idx + 1], prev)
    else:
        c1 = add_bone(eb, "coil_1", spec["coil_1"], spec["coil_2"], root)
        c2 = add_bone(eb, "coil_2", spec["coil_2"], spec["coil_3"], c1)
        c3 = add_bone(eb, "coil_3", spec["coil_3"], spec["coil_4"], c2)
        c4 = add_bone(eb, "coil_4", spec["coil_4"], spec["neck"], c3)
        neck = add_bone(eb, "neck", spec["neck"], spec["head"], c4)
        head = add_bone(eb, "head", spec["head"], spec["head_top"], neck)
        add_bone(eb, "prop_top", spec["prop_top"][0], spec["prop_top"][1], head)
        tb = add_bone(eb, "tongue", spec["tongue"][0], spec["tongue"][1], head)
        # Align local +Z = world UP (+Z) so local +Y pushes straight OUT of mouth & rz wiggles left-right!
        tb.align_roll(Vector((0, 0, 1)))

    for side in ["L", "R"]:
        ec = Vector(spec[f"eye_{side}"])
        add_bone(eb, f"eye_{side}", ec, ec + Vector((0, 0, 0.10)), head)
        add_bone(eb, f"lid_{side}", ec, ec + Vector((0, 0, 0.10)), head)
        add_bone(eb, f"happy_{side}", ec, ec + Vector((0, 0, 0.10)), head)
        bc = Vector(spec[f"brow_{side}"])
        add_bone(eb, f"brow_{side}", bc, bc + Vector((0, 0, 0.08)), head)

    mc = Vector(spec["mouth"])
    add_bone(eb, "smile_closed", mc, mc + Vector((0, 0, 0.08)), head)
    add_bone(eb, "mouth_open", mc, mc + Vector((0, 0, 0.08)), head)
    add_bone(eb, "mouth_o", mc, mc + Vector((0, 0, 0.08)), head)

    # Universal wearable accessory sockets (parented to head -> auto-follow every animation!)
    ht = Vector(spec.get("hat_socket", (spec["head_top"][0], spec["head_top"][1], spec["head_top"][2] - 0.04)))
    add_bone(eb, "hat_socket", ht, ht + Vector((0, 0, 0.10)), head, use_deform=False)
    el = Vector(spec["eye_L"])
    er = Vector(spec["eye_R"])
    gs = Vector(spec.get("glasses_socket", (0, min(el.y, er.y) - 0.085, (el.z + er.z) * 0.5)))
    add_bone(eb, "glasses_socket", gs, gs + Vector((0, 0, 0.08)), head, use_deform=False)

    bpy.ops.object.mode_set(mode="OBJECT")
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"
    return arm_obj


def _project_polyline_param(p, pts):
    """Return normalized arc-length parameter s in [0..1] along polyline pts."""
    segs = [pts[i + 1] - pts[i] for i in range(len(pts) - 1)]
    lens = [s.length for s in segs]
    total = sum(lens)
    if total < 1e-6:
        return 0.0
    best_d = 1e9
    best_s = 0.0
    acc = 0.0
    for i, sv in enumerate(segs):
        l2 = sv.length_squared
        t = clamp01((p - pts[i]).dot(sv) / l2) if l2 > 1e-8 else 0.0
        proj = pts[i] + sv * t
        d = (p - proj).length
        if d < best_d:
            best_d = d
            best_s = (acc + lens[i] * t) / total
        acc += lens[i]
    return best_s


def skin_ball_socket_parts(animal_id, plush_parts, accs, arm_obj, spec):
    """Assign exact silky-smooth per-limb chain weights (ZERO bat-wing torso stretching!)."""
    all_bnames = [b.name for b in arm_obj.data.bones]

    def attach(obj):
        obj.parent = arm_obj
        mod = obj.modifiers.new("Armature", "ARMATURE")
        mod.object = arm_obj
        return {bn: obj.vertex_groups.new(name=bn) for bn in all_bnames}

    for obj, ptag in plush_parts:
        vgs = attach(obj)
        mw = obj.matrix_world
        me = obj.data

        if ptag == "torso":
            z_h = spec["hips"][2]
            z_s = spec["spine"][2]
            z_c = spec["chest"][2]
            z_n = spec["neck"][2]
            for v in me.vertices:
                z = (mw @ v.co).z
                if z <= z_h:
                    vgs["hips"].add([v.index], 1.0, "REPLACE")
                elif z < z_s:
                    w = smoothstep(z_h, z_s, z)
                    vgs["hips"].add([v.index], 1.0 - w, "REPLACE")
                    vgs["spine"].add([v.index], w, "REPLACE")
                elif z < z_c:
                    w = smoothstep(z_s, z_c, z)
                    vgs["spine"].add([v.index], 1.0 - w, "REPLACE")
                    vgs["chest"].add([v.index], w, "REPLACE")
                elif z < z_n:
                    w = smoothstep(z_c, z_n, z)
                    vgs["chest"].add([v.index], 1.0 - w, "REPLACE")
                    vgs["neck"].add([v.index], w, "REPLACE")
                else:
                    vgs["neck"].add([v.index], 1.0, "REPLACE")

        elif ptag == "head":
            vgs["head"].add(list(range(len(me.vertices))), 1.0, "REPLACE")

        elif ptag in ("arm_L", "arm_R"):
            side = ptag[-1]
            pts = [Vector(p) for p in spec[ptag]]
            for v in me.vertices:
                s = _project_polyline_param(mw @ v.co, pts)
                w = smoothstep(0.24, 0.72, s)
                if w <= 0.001:
                    vgs[f"arm_{side}_up"].add([v.index], 1.0, "REPLACE")
                elif w >= 0.999:
                    vgs[f"arm_{side}_low"].add([v.index], 1.0, "REPLACE")
                else:
                    vgs[f"arm_{side}_up"].add([v.index], 1.0 - w, "REPLACE")
                    vgs[f"arm_{side}_low"].add([v.index], w, "REPLACE")

        elif ptag in ("ear_L", "ear_R"):
            side = ptag[-1]
            pts = [Vector(p) for p in spec[ptag]]
            for v in me.vertices:
                s = _project_polyline_param(mw @ v.co, pts)
                w = smoothstep(0.24, 0.72, s)
                if w <= 0.001:
                    vgs[f"ear_{side}_1"].add([v.index], 1.0, "REPLACE")
                elif w >= 0.999:
                    vgs[f"ear_{side}_2"].add([v.index], 1.0, "REPLACE")
                else:
                    vgs[f"ear_{side}_1"].add([v.index], 1.0 - w, "REPLACE")
                    vgs[f"ear_{side}_2"].add([v.index], w, "REPLACE")

        elif ptag in ("leg_L", "leg_R"):
            vgs[ptag].add(list(range(len(me.vertices))), 1.0, "REPLACE")

        elif ptag == "tail":
            tpts = [Vector(p) for p in spec["tail"]]
            nb = len(tpts) - 1
            if nb == 1:
                vgs["tail_1"].add(list(range(len(me.vertices))), 1.0, "REPLACE")
            else:
                for v in me.vertices:
                    s = _project_polyline_param(mw @ v.co, tpts) * nb
                    idx = min(nb - 1, max(0, int(s)))
                    frac = s - idx
                    if idx + 1 < nb:
                        w = smoothstep(0.3, 0.85, frac)
                        vgs[f"tail_{idx+1}"].add([v.index], 1.0 - w, "REPLACE")
                        vgs[f"tail_{idx+2}"].add([v.index], w, "REPLACE")
                    else:
                        vgs[f"tail_{idx+1}"].add([v.index], 1.0, "REPLACE")

        elif ptag == "snake":
            z1, z2, z3, z4, zn = spec["coil_1"][2], spec["coil_2"][2], spec["coil_3"][2], spec["coil_4"][2], spec["neck"][2]
            stops = [(z1, "coil_1"), (z2, "coil_2"), (z3, "coil_3"), (z4, "coil_4"), (zn, "neck")]
            for v in me.vertices:
                z = (mw @ v.co).z
                if z <= stops[0][0]:
                    vgs[stops[0][1]].add([v.index], 1.0, "REPLACE")
                elif z >= stops[-1][0]:
                    vgs[stops[-1][1]].add([v.index], 1.0, "REPLACE")
                else:
                    for i in range(len(stops) - 1):
                        za, ba = stops[i]
                        zb, bb = stops[i + 1]
                        if za <= z <= zb:
                            w = smoothstep(za, zb, z)
                            vgs[ba].add([v.index], 1.0 - w, "REPLACE")
                            vgs[bb].add([v.index], w, "REPLACE")
                            break

    for obj in accs:
        tag = obj.get("bone_tag", "head")
        if tag not in all_bnames:
            tag = "head"
        vgs = attach(obj)
        vgs[tag].add(list(range(len(obj.data.vertices))), 1.0, "REPLACE")


# ---------------------------------------------------------------------------
# 11 Fluid, Joyful, Overlapping 30fps Animations
# ---------------------------------------------------------------------------

def reset_pose(arm_obj):
    for pb in arm_obj.pose.bones:
        pb.location = (0, 0, 0)
        pb.rotation_euler = (0, 0, 0)
        pb.scale = (1, 1, 1)


def set_key(pb, frame, loc=None, rot=None, scale=None):
    if loc is not None:
        pb.location = loc
        pb.keyframe_insert("location", frame=frame)
    if rot is not None:
        pb.rotation_euler = rot
        pb.keyframe_insert("rotation_euler", frame=frame)
    if scale is not None:
        pb.scale = scale
        pb.keyframe_insert("scale", frame=frame)


def build_animations(animal_id, arm_obj, spec):
    bpy.context.scene.render.fps = 30
    arm_obj.animation_data_create()
    pbs = arm_obj.pose.bones
    is_snake = spec["kind"] == "snake"
    is_penguin = animal_id in ("penguin", "owl")
    is_bunny = animal_id == "bunny"
    is_panda = animal_id == "panda"
    is_dog = animal_id == "dog"

    def set_face(f, left_happy=False, right_happy=False, mouth_mode="closed",
                 blink_l=0.0, blink_r=0.0, brow_mode="none",
                 happy=None, open_mouth=None, blink=None):
        if happy is not None:
            left_happy = happy
            right_happy = happy
        if open_mouth is not None:
            mouth_mode = "open" if open_mouth else "closed"
        if blink is not None:
            blink_l = blink
            blink_r = blink

        for s, hp, blk in [("L", left_happy, blink_l), ("R", right_happy, blink_r)]:
            eye_sc = (0.001, 0.001, 0.001) if hp else (1.0, 1.0, 1.0)
            lid_sc = (0.001, 0.001, 0.001) if hp else (1.0, 1.0, 1.0)
            happy_sc = (1.0, 1.0, 1.0) if hp else (0.001, 0.001, 0.001)
            lid_ang = 0.0 if hp else blk * 1.95
            set_key(pbs[f"eye_{s}"], f, scale=eye_sc)
            set_key(pbs[f"lid_{s}"], f, rot=(lid_ang, 0, 0), scale=lid_sc)
            set_key(pbs[f"happy_{s}"], f, scale=happy_sc)

        if "smile_closed" in pbs:
            set_key(pbs["smile_closed"], f, scale=(1.0, 1.0, 1.0) if mouth_mode == "closed" else (0.001, 0.001, 0.001))
        if "mouth_open" in pbs:
            set_key(pbs["mouth_open"], f, scale=(1.0, 1.0, 1.0) if mouth_mode == "open" else (0.001, 0.001, 0.001))
        if "mouth_o" in pbs:
            set_key(pbs["mouth_o"], f, scale=(1.0, 1.0, 1.0) if mouth_mode == "o" else (0.001, 0.001, 0.001))
        if is_dog and "jaw" in pbs:
            set_key(pbs["jaw"], f, scale=(0.001, 0.001, 0.001) if mouth_mode == "o" else (1.0, 1.0, 1.0))

        if "brow_L" in pbs and "brow_R" in pbs:
            if brow_mode == "determined":
                set_key(pbs["brow_L"], f, loc=(0, -0.015, 0), rot=(0, 0, -0.32), scale=(1.0, 1.0, 1.0))
                set_key(pbs["brow_R"], f, loc=(0, -0.015, 0), rot=(0, 0, 0.32), scale=(1.0, 1.0, 1.0))
            elif brow_mode == "worried":
                set_key(pbs["brow_L"], f, loc=(0, 0.012, 0), rot=(0, 0, 0.34), scale=(1.0, 1.0, 1.0))
                set_key(pbs["brow_R"], f, loc=(0, 0.012, 0), rot=(0, 0, -0.34), scale=(1.0, 1.0, 1.0))
            elif brow_mode == "curious":
                set_key(pbs["brow_L"], f, loc=(0, 0.042, 0), rot=(0, 0, 0.24), scale=(1.15, 1.15, 1.15))
                set_key(pbs["brow_R"], f, loc=(0, -0.024, 0), rot=(0, 0, -0.26), scale=(1.15, 1.15, 1.15))
            else:
                set_key(pbs["brow_L"], f, loc=(0, 0, 0), rot=(0, 0, 0), scale=(0.001, 0.001, 0.001))
                set_key(pbs["brow_R"], f, loc=(0, 0, 0), rot=(0, 0, 0), scale=(0.001, 0.001, 0.001))

    def set_tongue(f, visible=False, ext=0.0, wag=0.0):
        if "tongue" not in pbs:
            return
        if visible:
            sc("tongue", f, 1.0, 1.0, 1.0)
            # Local +Y is straight forward out of the mouth (-Y world); ZERO local Z lift!
            loc("tongue", f, 0.0, -0.05 + ext * 0.10, 0.0)
            r("tongue", f, 0.0, 0.0, wag)
        else:
            sc("tongue", f, 0.001, 0.001, 0.001)
            loc("tongue", f, 0.0, 0.0, 0.0)
            r("tongue", f, 0.0, 0.0, 0.0)

    def make_clip(name, n_frames, pose_fn, step=2):
        reset_pose(arm_obj)
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        arm_obj.animation_data.action = act

        frames = list(range(1, n_frames + 1, step))
        if frames[-1] != n_frames:
            frames.append(n_frames)
        for f in frames:
            u = (f - 1) / max(1, n_frames - 1)
            pose_fn(f, u)

        track = arm_obj.animation_data.nla_tracks.new()
        track.name = name
        track.mute = False
        strip = track.strips.new(name, 1, act)
        strip.name = name
        arm_obj.animation_data.action = None

    def r(name, f, rx=0.0, ry=0.0, rz=0.0):
        if name in pbs:
            set_key(pbs[name], f, rot=(rx, ry, rz))

    def loc(name, f, lx=0.0, ly=0.0, lz=0.0):
        if name in pbs:
            set_key(pbs[name], f, loc=(lx, ly, lz))

    def sc(name, f, sx=1.0, sy=1.0, sz=1.0):
        if name in pbs:
            set_key(pbs[name], f, scale=(sx, sy, sz))

    # 1. IDLE (90f = 3.0s loop)
    def anim_idle(f, u):
        t = u * 2.0 * math.pi
        br = math.sin(t)
        sw = math.sin(t)
        if not is_snake:
            loc("hips", f, sw * 0.015, 0, 0)
            r("hips", f, 0, 0, -sw * 0.03)
            r("spine", f, br * 0.025, 0, sw * 0.04)
            sc("spine", f, 1.0 - br * 0.016, 1.0 + br * 0.024, 1.0 - br * 0.016)
            r("chest", f, -br * 0.02, sw * 0.03, sw * 0.02)
            r("head", f, math.sin(t - 0.5) * 0.035, math.sin(t - 0.4) * 0.06, math.sin(t - 0.6) * 0.035)
            r("arm_L_up", f, 0, 0, 0.06 + br * 0.05)
            r("arm_L_low", f, 0, 0, -0.08 + math.sin(t - 0.6) * 0.06)
            r("arm_R_up", f, 0, 0, -0.06 - br * 0.05)
            r("arm_R_low", f, 0, 0, 0.08 - math.sin(t - 0.6) * 0.06)
            r("ear_L_1", f, br * 0.04, 0, math.sin(t - 0.4) * 0.05)
            r("ear_L_2", f, math.sin(t - 0.9) * 0.04, 0, math.sin(t - 1.0) * 0.07)
            r("ear_R_1", f, br * 0.04, 0, -math.sin(t - 0.4) * 0.05)
            r("ear_R_2", f, math.sin(t - 0.9) * 0.04, 0, -math.sin(t - 1.0) * 0.07)
            r("prop_top", f, 0, 0, math.sin(t - 0.5) * 0.08)
            for ti in range(1, 4):
                r(f"tail_{ti}", f, 0, math.sin(t * 2.0 - ti * 0.7) * 0.16, math.sin(t * 2.0 - ti * 0.5) * 0.08)
        else:
            for ci in range(1, 5):
                r(f"coil_{ci}", f, math.sin(t - ci * 0.5) * 0.04, math.sin(t - ci * 0.6) * 0.08, math.cos(t - ci * 0.5) * 0.05)
            r("head", f, math.sin(t - 0.8) * 0.05, math.sin(t - 0.8) * 0.12, math.cos(t - 0.8) * 0.06)
            r("prop_top", f, 0, 0, math.sin(t - 0.6) * 0.08)
            set_tongue(f, visible=False)
        set_face(f, happy=False, open_mouth=False, blink=0.0)

    # 2. WAVE (66f = 2.2s loop) — deep-socket rounded shoulder lift + bent elbow wave!
    def anim_wave(f, u):
        t = u * 2.0 * math.pi
        env = math.sin(u * math.pi)
        w = math.sin(t * 3.0)
        w_lag = math.sin(t * 3.0 - 0.55)
        if not is_snake:
            loc("hips", f, -0.02 * env, 0, 0)
            r("spine", f, -0.03 * env, 0.05 * env, -0.06 * env)
            sc("spine", f, 1.0 - env * 0.015, 1.0 + env * 0.025, 1.0 - env * 0.015)
            r("head", f, -0.06 * env, math.sin(t) * 0.10, 0.13 * env + w * 0.05)
            if is_penguin:
                r("arm_L_up", f, -0.08 * env, 0, -0.82 * env + w * 0.20)
                r("arm_L_low", f, 0, 0, -0.30 * env + w_lag * 0.24)
                r("arm_R_up", f, -0.08 * env, 0, 0.82 * env - w * 0.20)
                r("arm_R_low", f, 0, 0, 0.30 * env - w_lag * 0.24)
                r("jaw", f, -abs(w) * 0.34 * env, 0, 0)
            elif is_panda:
                r("arm_L_up", f, -0.10 * env, 0, -0.92 * env + w * 0.12)
                r("arm_L_low", f, 0, 0, -0.42 * env + w_lag * 0.42)
                r("arm_R_up", f, 0, 0, -0.08 * env)
                r("arm_R_low", f, 0, 0, 0.14 * env)
            else:
                # Cat, Dog & Bunny gracefully raise right arm with bent elbow waving!
                r("arm_R_up", f, -0.12 * env, 0, 0.92 * env + w * 0.10)
                r("arm_R_low", f, 0, 0, 0.40 * env + w_lag * 0.44)
                r("arm_L_up", f, 0, 0, 0.08 * env)
                r("arm_L_low", f, 0, 0, -0.14 * env)
                if is_dog:
                    r("jaw", f, -(0.18 + abs(w) * 0.22 * env), 0, 0)
            if is_bunny:
                r("ear_L_1", f, 0, 0, -0.16 * env - w * 0.10)
                r("ear_L_2", f, 0, 0, -0.12 * env - w_lag * 0.16)
                r("ear_R_1", f, 0, 0, 0.16 * env + w * 0.10)
                r("ear_R_2", f, 0, 0, 0.12 * env + w_lag * 0.16)
            else:
                r("ear_L_1", f, 0, 0, w * 0.08)
                r("ear_L_2", f, 0, 0, w_lag * 0.10)
                r("ear_R_1", f, 0, 0, -w * 0.08)
                r("ear_R_2", f, 0, 0, -w_lag * 0.10)
            r("prop_top", f, 0, 0, w_lag * 0.18)
            for ti in range(1, 4):
                r(f"tail_{ti}", f, 0, math.sin(t * 4.0 - ti * 0.6) * 0.30, 0)
        else:
            for ci in range(1, 5):
                r(f"coil_{ci}", f, math.sin(t - ci * 0.4) * 0.08, math.sin(t - ci * 0.6) * 0.22 * env, math.cos(t - ci * 0.5) * 0.14 * env)
            r("head", f, -0.08 * env, math.sin(t * 2.0) * 0.26, 0.20 * env + math.cos(t) * 0.12)
            r("prop_top", f, 0, 0, w_lag * 0.22)
            flick = (0.45 + 0.55 * abs(math.sin(u * math.pi * 4.0))) * env
            set_tongue(f, visible=(env > 0.18), ext=flick, wag=math.sin(t * 6.0) * 0.16)
        joy = 0.14 < u < 0.86
        set_face(f, happy=joy, open_mouth=joy, blink=0.0)

    # 3. LOOK (78f = 2.6s loop)
    def anim_look(f, u):
        t = u * 2.0 * math.pi
        g = math.sin(t)
        g_lag = math.sin(t - 0.55)
        if not is_snake:
            loc("hips", f, g * 0.02, 0, 0)
            r("chest", f, 0, g * 0.14, g * 0.04)
            r("head", f, 0.04 * math.cos(t), g * 0.34, g * 0.11)
            r("ear_L_1", f, 0.08 * g, 0, g * 0.11)
            r("ear_L_2", f, 0.08 * g_lag, 0, g_lag * 0.12)
            r("ear_R_1", f, -0.08 * g, 0, g * 0.11)
            r("ear_R_2", f, -0.08 * g_lag, 0, g_lag * 0.12)
            r("arm_L_low", f, 0, 0, -0.10 + g_lag * 0.08)
            r("arm_R_low", f, 0, 0, 0.10 + g_lag * 0.08)
            r("prop_top", f, 0, 0, g_lag * 0.16)
        else:
            for ci in range(1, 5):
                r(f"coil_{ci}", f, 0, g * 0.10, 0)
            r("head", f, 0, g * 0.36, g * 0.12)
            set_tongue(f, visible=False)
        set_face(f, happy=False, open_mouth=False, blink=0.0)

    # 4. HAPPY (48f = 1.6s loop)
    def anim_happy(f, u):
        t = u * 2.0 * math.pi
        hop = abs(math.sin(t * 2.0))
        sq = math.cos(t * 4.0) * 0.048
        w = math.sin(t * 4.0)
        w_lag = math.sin(t * 4.0 - 0.5)
        loc("hips", f, 0, hop * 0.10, 0)
        if not is_snake:
            sc("spine", f, 1.0 - sq, 1.0 + sq, 1.0 - sq)
            r("head", f, -0.06 + math.sin(t * 2.0) * 0.07, math.sin(t) * 0.12, math.sin(t * 2.0) * 0.10)
            r("arm_L_up", f, 0, 0, -0.48 + w * 0.20)
            r("arm_L_low", f, 0, 0, -0.24 + w_lag * 0.22)
            r("arm_R_up", f, 0, 0, 0.48 - w * 0.20)
            r("arm_R_low", f, 0, 0, 0.24 - w_lag * 0.22)
            r("ear_L_1", f, 0, 0, -hop * 0.16)
            r("ear_L_2", f, 0, 0, -w_lag * 0.16)
            r("ear_R_1", f, 0, 0, hop * 0.16)
            r("ear_R_2", f, 0, 0, w_lag * 0.16)
            r("prop_top", f, 0, 0, w_lag * 0.20)
            r("jaw", f, -(0.24 + abs(w) * 0.16), 0, 0)
            for ti in range(1, 4):
                r(f"tail_{ti}", f, 0, math.sin(t * 5.0 - ti * 0.5) * 0.30, 0)
        else:
            for ci in range(1, 5):
                r(f"coil_{ci}", f, -0.03, math.sin(t * 2.0 - ci * 0.4) * 0.18, math.cos(t * 2.0 - ci * 0.4) * 0.10)
            r("head", f, -0.08 + math.sin(t * 2.0) * 0.08, math.sin(t * 2.0) * 0.18, math.cos(t * 2.0) * 0.12)
            set_tongue(f, visible=True, ext=abs(w), wag=math.sin(t * 6.0) * 0.16)
            r("prop_top", f, 0, 0, w_lag * 0.24)
        set_face(f, happy=True, open_mouth=True, blink=0.0)

    # 5. CHEER (48f = 1.6s loop)
    def anim_cheer(f, u):
        t = u * 2.0 * math.pi
        hop = abs(math.sin(t * 2.0))
        sq = math.cos(t * 4.0) * 0.07
        w = math.sin(t * 4.0)
        w_lag = math.sin(t * 4.0 - 0.5)
        loc("hips", f, 0, hop * 0.22, 0)
        if not is_snake:
            sc("spine", f, 1.0 - sq, 1.0 + sq, 1.0 - sq)
            r("head", f, -0.08, math.sin(t) * 0.16, math.sin(t * 2.0) * 0.13)
            r("arm_L_up", f, -0.10, 0, -0.88 + w * 0.16)
            r("arm_L_low", f, 0, 0, -0.32 + w_lag * 0.26)
            r("arm_R_up", f, -0.10, 0, 0.88 - w * 0.16)
            r("arm_R_low", f, 0, 0, 0.32 - w_lag * 0.26)
            r("ear_L_1", f, 0, 0, -hop * 0.22)
            r("ear_L_2", f, 0, 0, -w_lag * 0.20)
            r("ear_R_1", f, 0, 0, hop * 0.22)
            r("ear_R_2", f, 0, 0, w_lag * 0.20)
            r("prop_top", f, 0, 0, w_lag * 0.26)
            r("jaw", f, -(0.34 + abs(w) * 0.14), 0, 0)
            for ti in range(1, 4):
                r(f"tail_{ti}", f, 0, math.sin(t * 6.0 - ti * 0.5) * 0.36, 0)
        else:
            for ci in range(1, 5):
                r(f"coil_{ci}", f, -0.04, math.sin(t * 2.0 - ci * 0.4) * 0.24, math.cos(t * 2.0 - ci * 0.4) * 0.14)
            r("head", f, -0.12, math.sin(t * 2.0) * 0.22, math.cos(t * 2.0) * 0.16)
            set_tongue(f, visible=True, ext=0.6 + abs(w) * 0.6, wag=math.sin(t * 6.0) * 0.18)
            r("prop_top", f, 0, 0, w_lag * 0.28)
        set_face(f, happy=True, open_mouth=True, blink=0.0)

    # 6. SHOOT (20f = 0.67s one-shot)
    def anim_shoot(f, u):
        if u < 0.25:
            p = -math.sin((u / 0.25) * math.pi * 0.5) * 0.45
        else:
            p = math.sin(((u - 0.25) / 0.75) * math.pi)
        loc("hips", f, 0, p * 0.10, 0)
        if not is_snake:
            sc("spine", f, 1.0 - p * 0.05, 1.0 + p * 0.07, 1.0 - p * 0.05)
            r("head", f, 0.14 * p, 0, math.sin(u * math.pi * 2.0) * 0.08)
            r("arm_R_up", f, -0.16 * p, 0, 0.76 * p)
            r("arm_R_low", f, 0, 0, 0.32 * p)
            r("arm_L_up", f, -0.10 * p, 0, -0.48 * p)
            r("arm_L_low", f, 0, 0, -0.22 * p)
            r("jaw", f, -max(0, p) * 0.30, 0, 0)
            for ti in range(1, 4):
                r(f"tail_{ti}", f, 0, math.sin(u * math.pi * 3.0) * 0.26, 0)
        else:
            r("coil_4", f, 0.14 * p, 0, 0)
            r("head", f, 0.16 * p, 0, 0)
            set_tongue(f, visible=(p > 0.15), ext=max(0.0, p) * 1.1)
        set_face(f, happy=(0.30 < u < 0.75), open_mouth=(0.25 < u < 0.80), blink=0.0)

    # 7. SWAP (20f = 0.67s one-shot)
    def anim_swap(f, u):
        p = math.sin(u * math.pi)
        if not is_snake:
            loc("hips", f, 0.025 * p, 0, 0)
            r("head", f, -0.05 * p, 0.14 * math.sin(u * math.pi * 2.0), 0.18 * p)
            r("ear_L_1", f, 0, 0, -0.15 * p)
            r("ear_L_2", f, 0, 0, -0.12 * p)
            r("ear_R_1", f, 0, 0, 0.15 * p)
            r("ear_R_2", f, 0, 0, 0.12 * p)
            r("arm_R_up", f, 0, 0, 0.68 * p)
            r("arm_R_low", f, 0, 0, 0.32 * p)
            r("prop_top", f, 0, 0, 0.22 * p)
        else:
            r("head", f, -0.05 * p, 0.22 * math.sin(u * math.pi * 2.0), 0.20 * p)
            r("prop_top", f, 0, 0, 0.24 * p)
            set_tongue(f, visible=False)
        set_face(f, happy=False, open_mouth=False, blink=(p if u < 0.3 else 0.0))

    # 8. WARN — Dedicated "震啊震啊" ceiling warning! (36f = 1.2s loop)
    def anim_warn(f, u):
        t = u * 2.0 * math.pi
        sh = math.sin(t * 6.0)
        loc("hips", f, sh * 0.022, -0.02, 0)
        if not is_snake:
            r("chest", f, -0.08, math.sin(t) * 0.08, 0)
            r("head", f, -0.44, math.sin(t * 2.0) * 0.16, sh * 0.04)
            r("arm_L_up", f, -0.22, 0, -0.68 + sh * 0.09)
            r("arm_L_low", f, 0, 0, -0.46 + sh * 0.12)
            r("arm_R_up", f, -0.22, 0, 0.68 - sh * 0.09)
            r("arm_R_low", f, 0, 0, 0.46 - sh * 0.12)
            r("ear_L_1", f, -0.10, 0, sh * 0.12)
            r("ear_L_2", f, -0.08, 0, -sh * 0.14)
            r("ear_R_1", f, -0.10, 0, -sh * 0.12)
            r("ear_R_2", f, -0.08, 0, sh * 0.14)
            if is_penguin:
                r("jaw", f, -0.36, 0, 0)
                loc("jaw", f, 0, 0, -0.03)
            else:
                r("jaw", f, -0.24, 0, 0)
            r("prop_top", f, 0, 0, sh * 0.18)
        else:
            for ci in range(1, 5):
                r(f"coil_{ci}", f, -0.04, sh * 0.05, 0)
            r("head", f, -0.44, math.sin(t * 2.0) * 0.18, sh * 0.06)
            r("prop_top", f, 0, 0, sh * 0.20)
            set_tongue(f, visible=False)
        set_face(f, left_happy=False, right_happy=False, mouth_mode="o", blink_l=0.0, blink_r=0.0, brow_mode="worried")

    # 9. PANIC (24f = 0.8s loop)
    def anim_panic(f, u):
        t = u * 2.0 * math.pi
        sh = math.sin(t * 6.0)
        loc("hips", f, sh * 0.034, abs(sh) * 0.02, 0)
        if not is_snake:
            r("head", f, -0.16, math.sin(t * 2.0) * 0.20, sh * 0.07)
            r("arm_L_up", f, -0.22, 0, -0.82 + sh * 0.16)
            r("arm_L_low", f, 0, 0, -0.40 + sh * 0.20)
            r("arm_R_up", f, -0.22, 0, 0.82 - sh * 0.16)
            r("arm_R_low", f, 0, 0, 0.40 - sh * 0.20)
            r("ear_L_1", f, 0, 0, -0.15 + sh * 0.12)
            r("ear_R_1", f, 0, 0, 0.15 - sh * 0.12)
            if is_penguin:
                r("jaw", f, -0.48, 0, 0)
                loc("jaw", f, 0, 0, -0.04)
            else:
                r("jaw", f, -0.34, 0, 0)
            r("prop_top", f, 0, 0, sh * 0.22)
        else:
            for ci in range(1, 5):
                r(f"coil_{ci}", f, 0, sh * 0.12, 0)
            r("head", f, -0.18, sh * 0.18, sh * 0.10)
            set_tongue(f, visible=False)
        set_face(f, left_happy=False, right_happy=False, mouth_mode="o", blink_l=0.0, blink_r=0.0, brow_mode="worried")

    # 10. CAST (42f = 1.4s loop)
    def anim_cast(f, u):
        t = u * 2.0 * math.pi
        pulse = math.sin(t * 2.0)
        loc("hips", f, 0, 0.14 + pulse * 0.05, 0)
        if not is_snake:
            r("chest", f, -0.10, 0, 0)
            r("head", f, -0.22 + pulse * 0.05, 0, math.sin(t) * 0.08)
            r("arm_L_up", f, -0.24, 0, -0.95 + pulse * 0.10)
            r("arm_L_low", f, 0, 0, -0.28 + pulse * 0.12)
            r("arm_R_up", f, -0.24, 0, 0.95 - pulse * 0.10)
            r("arm_R_low", f, 0, 0, 0.28 - pulse * 0.12)
            r("jaw", f, -0.28, 0, 0)
            r("prop_top", f, 0, 0, pulse * 0.22)
            for ti in range(1, 4):
                r(f"tail_{ti}", f, 0, math.sin(t * 4.0) * 0.28, 0)
        else:
            for ci in range(1, 5):
                r(f"coil_{ci}", f, -0.05, math.sin(t - ci * 0.5) * 0.16, 0)
            r("head", f, -0.26, 0, math.sin(t) * 0.10)
            set_tongue(f, visible=True, ext=0.6 + abs(pulse) * 0.5, wag=math.sin(t * 4.0) * 0.15)
        set_face(f, left_happy=False, right_happy=False, mouth_mode="open", blink_l=0.0, blink_r=0.0, brow_mode="determined")

    # 11. SAD (72f = 2.4s loop)
    def anim_sad(f, u):
        t = u * 2.0 * math.pi
        sigh = math.sin(t) * 0.5 + 0.5
        if not is_snake:
            sc("spine", f, 1.0 + sigh * 0.02, 0.96 - sigh * 0.02, 1.0)
            r("chest", f, 0.12, 0, 0)
            r("head", f, 0.24 + sigh * 0.08, 0, 0.12)
            r("arm_L_up", f, 0.10, 0, 0.18)
            r("arm_L_low", f, 0, 0, 0.10)
            r("arm_R_up", f, 0.10, 0, -0.18)
            r("arm_R_low", f, 0, 0, -0.10)
            r("ear_L_1", f, 0.14, 0, 0.18)
            r("ear_L_2", f, 0.10, 0, 0.14)
            r("ear_R_1", f, 0.14, 0, -0.18)
            r("ear_R_2", f, 0.10, 0, -0.14)
            r("prop_top", f, 0.12, 0, 0.18)
        else:
            r("coil_4", f, 0.16, 0, 0)
            r("head", f, 0.26 + sigh * 0.08, 0, 0.14)
            set_tongue(f, visible=False)
        set_face(f, left_happy=False, right_happy=False, mouth_mode="closed", blink_l=0.40, blink_r=0.40, brow_mode="worried")

    # 12. WINK (42f = 1.4s cheeky single-eye wink!)
    def anim_wink(f, u):
        t = u * 2.0 * math.pi
        env = math.sin(u * math.pi)
        if not is_snake:
            loc("hips", f, 0.04 * env, env * 0.05, 0)
            r("hips", f, 0, 0, -0.08 * env)
            r("spine", f, -0.04 * env, 0.06 * env, 0.08 * env)
            r("head", f, -0.04 * env, -0.12 * env, 0.18 * env)
            r("arm_R_up", f, -0.14 * env, 0, 0.82 * env)
            r("arm_R_low", f, 0, 0, 0.44 * env + math.sin(t * 2.0) * 0.10 * env)
            r("arm_L_up", f, 0.06 * env, 0, -0.18 * env)
            r("arm_L_low", f, 0, 0, -0.14 * env)
            r("ear_L_1", f, 0, 0, -0.10 * env)
            r("ear_R_1", f, 0, 0, 0.18 * env)
            r("ear_R_2", f, 0, 0, 0.14 * env)
            r("prop_top", f, 0, 0, 0.20 * env)
            if is_dog:
                r("jaw", f, -0.22 * env, 0, 0)
            for ti in range(1, 4):
                r(f"tail_{ti}", f, 0, math.sin(t * 3.0 - ti * 0.5) * 0.28 * env, 0)
        else:
            for ci in range(1, 5):
                r(f"coil_{ci}", f, 0, math.sin(t - ci * 0.4) * 0.16 * env, 0.08 * env)
            r("head", f, -0.05 * env, -0.16 * env, 0.20 * env)
            r("prop_top", f, 0, 0, 0.20 * env)
            set_tongue(f, visible=(0.20 < u < 0.82), ext=0.75 * env, wag=math.sin(t * 4.0) * 0.16)
        wink_peak = 0.18 < u < 0.84
        set_face(f, left_happy=False, right_happy=wink_peak, mouth_mode=("open" if wink_peak else "closed"),
                 blink_l=0.0, blink_r=0.0, brow_mode="none")

    # 13. THINK (66f = 2.2s curious head tilt & thoughtful pose!)
    def anim_think(f, u):
        t = u * 2.0 * math.pi
        env = math.sin(u * math.pi)
        sw = math.sin(t)
        if not is_snake:
            loc("hips", f, -0.02 * env, 0, 0)
            r("spine", f, 0.03 * env, -0.06 * env, sw * 0.04)
            r("head", f, 0.05 * env, -0.10 * env, 0.24 * env + sw * 0.03)
            # Bend right paw clearly inward & up near cheek/chin for unmistakable "thinking" pose!
            r("arm_R_up", f, -0.35 * env, 0, 1.18 * env)
            r("arm_R_low", f, -0.22 * env, 0, 1.48 * env)
            r("arm_L_up", f, 0, 0, -0.10 * env)
            r("arm_L_low", f, 0, 0, -0.18 * env)
            r("ear_L_1", f, -0.08 * env, 0, 0.12 * env)
            r("ear_L_2", f, 0, 0, 0.08 * env)
            r("ear_R_1", f, 0.10 * env, 0, -0.16 * env)
            r("ear_R_2", f, 0, 0, -0.12 * env)
            r("prop_top", f, 0, 0, 0.18 * env + sw * 0.05)
            for ti in range(1, 4):
                r(f"tail_{ti}", f, 0, math.sin(t * 1.5 - ti * 0.6) * 0.12, 0)
        else:
            for ci in range(1, 5):
                r(f"coil_{ci}", f, 0, sw * 0.08, -0.05 * env)
            r("head", f, 0.04 * env, -0.12 * env, 0.26 * env + sw * 0.04)
            r("prop_top", f, 0, 0, 0.20 * env)
            set_tongue(f, visible=False)
        set_face(f, left_happy=False, right_happy=False, mouth_mode="closed",
                 blink_l=0.0, blink_r=0.0, brow_mode=("curious" if 0.12 < u < 0.88 else "none"))

    # 14. YAWN (78f = 2.6s sleepy overhead stretch & round 'O' yawn!)
    def anim_yawn(f, u):
        env = math.sin(u * math.pi)
        peak = math.sin(max(0.0, min(1.0, (u - 0.12) / 0.76)) * math.pi) if 0.12 < u < 0.88 else 0.0
        yawn_open = 0.22 < u < 0.76
        if not is_snake:
            sc("spine", f, 1.0 - peak * 0.045, 1.0 + peak * 0.065, 1.0 - peak * 0.045)
            r("chest", f, -0.14 * peak, 0, 0)
            r("head", f, -0.22 * peak, 0, 0.06 * math.sin(u * math.pi * 2.0))
            r("arm_L_up", f, -0.24 * peak, 0, -1.85 * peak)
            r("arm_L_low", f, 0, 0, -0.22 * peak)
            r("arm_R_up", f, -0.24 * peak, 0, 1.85 * peak)
            r("arm_R_low", f, 0, 0, 0.22 * peak)
            r("ear_L_1", f, -0.10 * peak, 0, -0.14 * peak)
            r("ear_R_1", f, -0.10 * peak, 0, 0.14 * peak)
            if is_penguin:
                r("jaw", f, -0.58 * env, 0, 0)
                loc("jaw", f, 0, 0, -0.045 * env)
            r("prop_top", f, -0.10 * peak, 0, 0)
        else:
            for ci in range(1, 5):
                r(f"coil_{ci}", f, -0.06 * peak, 0, 0)
            r("head", f, -0.26 * peak, 0, 0)
            set_tongue(f, visible=False)
        awake_blink = 0.85 < u < 0.94
        blk = 1.0 if awake_blink else 0.56 * env
        set_face(f, left_happy=False, right_happy=False, mouth_mode=("o" if yawn_open else "closed"),
                 blink_l=blk, blink_r=blk, brow_mode="none")

    # 15. DANCE (54f = 1.8s joyful 360° celebratory spin!)
    def anim_dance(f, u):
        t = u * 2.0 * math.pi
        hop = abs(math.sin(t * 2.0))
        pump = math.sin(t * 2.0)
        spin_y = u * 2.0 * math.pi
        if not is_snake:
            loc("hips", f, 0, hop * 0.16, 0)
            r("hips", f, 0, spin_y, 0)
            sc("spine", f, 1.0 - hop * 0.04, 1.0 + hop * 0.06, 1.0 - hop * 0.04)
            r("head", f, -0.06, 0, pump * 0.12)
            r("arm_L_up", f, -0.14, 0, -0.78 + pump * 0.28)
            r("arm_L_low", f, 0, 0, -0.32 + pump * 0.22)
            r("arm_R_up", f, -0.14, 0, 0.78 + pump * 0.28)
            r("arm_R_low", f, 0, 0, 0.32 + pump * 0.22)
            r("ear_L_1", f, 0, 0, -hop * 0.18)
            r("ear_R_1", f, 0, 0, hop * 0.18)
            r("prop_top", f, 0, 0, pump * 0.22)
            r("jaw", f, -0.28, 0, 0)
            for ti in range(1, 4):
                r(f"tail_{ti}", f, 0, math.sin(t * 4.0 - ti * 0.5) * 0.32, 0)
        else:
            loc("coil_1", f, 0, hop * 0.16, 0)
            r("coil_1", f, 0, spin_y, 0)
            for ci in range(2, 5):
                r(f"coil_{ci}", f, -0.03, 0, pump * 0.08)
            r("head", f, -0.10, 0, pump * 0.14)
            r("prop_top", f, 0, 0, pump * 0.24)
            set_tongue(f, visible=True, ext=0.6 + hop * 0.4, wag=math.sin(t * 6.0) * 0.18)
        set_face(f, left_happy=True, right_happy=True, mouth_mode="open", blink_l=0.0, blink_r=0.0, brow_mode="none")

    # 16. FOCUS (48f = 1.6s determined V-brow aiming stance!)
    def anim_focus(f, u):
        t = u * 2.0 * math.pi
        br = math.sin(t)
        if not is_snake:
            loc("hips", f, 0, -0.06 + br * 0.015, 0)
            r("spine", f, 0.18 + br * 0.02, 0, 0)
            r("chest", f, 0.14, 0, 0)
            r("head", f, -0.24, 0, 0)
            r("arm_L_up", f, -0.55, 0, -0.35 + br * 0.04)
            r("arm_L_low", f, -0.45, 0, -0.85)
            r("arm_R_up", f, -0.55, 0, 0.35 - br * 0.04)
            r("arm_R_low", f, -0.45, 0, 0.85)
            r("ear_L_1", f, 0.14, 0, -0.06)
            r("ear_R_1", f, 0.14, 0, 0.06)
        else:
            r("coil_2", f, 0.08, 0, 0)
            r("coil_4", f, 0.10, 0, 0)
            r("head", f, -0.08, 0, 0)
            set_tongue(f, visible=False)
        set_face(f, left_happy=False, right_happy=False, mouth_mode="closed",
                 blink_l=0.0, blink_r=0.0, brow_mode="determined")

    # 17. SHOCK (26f = 0.87s startled jump-back on ceiling drop!)
    def anim_shock(f, u):
        env = math.sin(u * math.pi)
        sh = math.sin(u * math.pi * 5.0) * env
        loc("hips", f, sh * 0.025, env * 0.18, 0)
        if not is_snake:
            r("chest", f, -0.16 * env, 0, 0)
            r("head", f, -0.22 * env, 0, sh * 0.07)
            r("arm_L_up", f, -0.20 * env, 0, -1.02 * env)
            r("arm_L_low", f, 0, 0, -0.25 * env)
            r("arm_R_up", f, -0.20 * env, 0, 1.02 * env)
            r("arm_R_low", f, 0, 0, 0.25 * env)
            r("ear_L_1", f, -0.18 * env, 0, -0.22 * env)
            r("ear_R_1", f, -0.18 * env, 0, 0.22 * env)
            if is_penguin:
                r("jaw", f, -0.68 * env, 0, 0)
                loc("jaw", f, 0, 0, -0.055 * env)
            r("prop_top", f, -0.15 * env, 0, sh * 0.20)
        else:
            loc("coil_1", f, 0, env * 0.15, 0)
            for ci in range(2, 5):
                r(f"coil_{ci}", f, -0.10 * env, sh * 0.08, 0)
            r("head", f, -0.24 * env, 0, sh * 0.09)
            r("prop_top", f, -0.12 * env, 0, sh * 0.22)
            set_tongue(f, visible=False)
        set_face(f, left_happy=False, right_happy=False, mouth_mode="o",
                 blink_l=0.0, blink_r=0.0, brow_mode="worried")

    make_clip("idle", 90, anim_idle, step=3)
    make_clip("wave", 66, anim_wave, step=2)
    make_clip("look", 78, anim_look, step=3)
    make_clip("happy", 48, anim_happy, step=2)
    make_clip("cheer", 48, anim_cheer, step=2)
    make_clip("shoot", 20, anim_shoot, step=2)
    make_clip("swap", 20, anim_swap, step=2)
    make_clip("warn", 36, anim_warn, step=2)
    make_clip("panic", 24, anim_panic, step=2)
    make_clip("cast", 42, anim_cast, step=2)
    make_clip("sad", 72, anim_sad, step=3)
    make_clip("wink", 42, anim_wink, step=2)
    make_clip("think", 66, anim_think, step=3)
    make_clip("yawn", 78, anim_yawn, step=3)
    make_clip("dance", 54, anim_dance, step=2)
    make_clip("focus", 48, anim_focus, step=2)
    make_clip("shock", 26, anim_shock, step=2)
    reset_pose(arm_obj)


def verify_glb_clips(filepath):
    with open(filepath, "rb") as f:
        f.read(12)
        chunk_len, _ = struct.unpack("<II", f.read(8))
        gltf = json.loads(f.read(chunk_len).decode("utf-8"))
    anim_names = [a.get("name", "") for a in gltf.get("animations", [])]
    size_kb = os.path.getsize(filepath) / 1024.0
    missing = [c for c in EXPECTED_CLIPS if c not in anim_names]
    print(f"GLB VERIFY {os.path.basename(filepath)}: {size_kb:.1f} KB | {len(anim_names)} clips" + (f" | MISSING: {missing}" if missing else " | ALL OK"))
    return missing


# ---------------------------------------------------------------------------
# Export + Dual Studio Contact Sheet Renders (Idle + Mid-Wave Pose!)
# ---------------------------------------------------------------------------

def build_and_export_all():
    all_missing = {}
    for aid in ANIMALS:
        clear_scene()
        plush_parts, accs, spec = BUILDERS[aid]()
        arm_obj = build_armature(aid, spec)
        skin_ball_socket_parts(aid, plush_parts, accs, arm_obj, spec)
        build_animations(aid, arm_obj, spec)

        out_path = os.path.join(MODELS_DIR, f"animal-{aid}.glb")
        bpy.ops.object.select_all(action="DESELECT")
        arm_obj.select_set(True)
        for o, _ in plush_parts:
            o.select_set(True)
        for o in accs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = arm_obj

        bpy.ops.export_scene.gltf(
            filepath=out_path,
            export_format="GLB",
            use_selection=True,
            export_yup=True,
            export_apply=False,
            export_skins=True,
            export_animations=True,
            export_animation_mode="NLA_TRACKS",
            export_nla_strips=True,
            export_morph=False,
        )
        miss = verify_glb_clips(out_path)
        if miss:
            all_missing[aid] = miss

    return all_missing


def render_contact_sheet(output_path, clip_name="idle", frame_num=1):
    clear_scene()
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.fps = 30
    scene.render.resolution_x = 1800
    scene.render.resolution_y = 760
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = output_path
    scene.view_settings.view_transform = "AgX"

    world = bpy.data.worlds.new("Studio")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = hex_to_rgba("#eee6f5")
    bg.inputs["Strength"].default_value = 0.85

    mat_floor = make_plush_mat("floor", "#dfd4e8", roughness=0.55, sheen=0.2)
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=30.0)
    floor = create_mesh_obj("studio_floor", bm, mat_floor)
    floor.location = (0, 0, 0)

    spacing = 2.18
    start_x = -spacing * (len(ANIMALS) - 1) * 0.5
    for idx, aid in enumerate(ANIMALS):
        bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS_DIR, f"animal-{aid}.glb"))
        x_pos = start_x + idx * spacing
        imported = list(bpy.context.selected_objects)
        for o in imported:
            if o.parent is None:
                o.location = (x_pos, 0, 0)
                o.rotation_euler = (0, 0, -0.18 if idx < 3 else 0.18)
            if o.type == "ARMATURE" and o.animation_data:
                for tr in o.animation_data.nla_tracks:
                    tr.mute = (tr.name != clip_name)
                o.animation_data.action = None

    scene.frame_set(frame_num)

    def add_area(name, loc, rot, energy, size, color_hex):
        ld = bpy.data.lights.new(name, "AREA")
        ld.energy = energy
        ld.size = size
        ld.color = hex_to_rgba(color_hex)[:3]
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = rot

    add_area("Key", (4.5, -8.5, 6.8), (math.radians(52), 0, math.radians(28)), 480, 7.0, "#fff8f0")
    add_area("Fill", (-6.0, -6.5, 4.2), (math.radians(62), 0, math.radians(-42)), 260, 7.0, "#dce8ff")
    add_area("Rim", (0.0, 6.5, 5.5), (math.radians(58), 0, math.radians(180)), 280, 9.0, "#ffe4f0")

    cam_d = bpy.data.cameras.new("Cam")
    cam_d.lens = 38
    cam = bpy.data.objects.new("Cam", cam_d)
    scene.collection.objects.link(cam)
    cam.location = (0, -17.6, 2.35)
    cam.rotation_euler = (math.radians(84.2), 0, 0)
    scene.camera = cam

    bpy.ops.render.render(write_still=True)
    print(f"PREVIEW RENDERED ({clip_name} f={frame_num}): {output_path}")


def render_expression_showcase(output_path):
    """Render all 6 animals simultaneously, each showcasing a different new expression."""
    poses = {
        "cat": ("wink", 21),
        "dog": ("think", 33),
        "bunny": ("yawn", 38),
        "panda": ("focus", 24),
        "penguin": ("shock", 13),
        "snake": ("happy", 12),
    }
    clear_scene()
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.fps = 30
    scene.render.resolution_x = 1800
    scene.render.resolution_y = 760
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = output_path
    scene.view_settings.view_transform = "AgX"

    world = bpy.data.worlds.new("StudioExpr")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = hex_to_rgba("#eee6f5")
    bg.inputs["Strength"].default_value = 0.85

    mat_floor = make_plush_mat("floor_expr", "#dfd4e8", roughness=0.55, sheen=0.2)
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=30.0)
    floor = create_mesh_obj("studio_floor_expr", bm, mat_floor)
    floor.location = (0, 0, 0)

    spacing = 2.18
    start_x = -spacing * (len(ANIMALS) - 1) * 0.5
    for idx, aid in enumerate(ANIMALS):
        bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS_DIR, f"animal-{aid}.glb"))
        x_pos = start_x + idx * spacing
        clip_name, fnum = poses[aid]
        imported = list(bpy.context.selected_objects)
        for o in imported:
            if o.parent is None:
                o.location = (x_pos, 0, 0)
                o.rotation_euler = (0, 0, -0.16 if idx < 3 else 0.16)
            if o.type == "ARMATURE" and o.animation_data:
                for tr in o.animation_data.nla_tracks:
                    tr.mute = (tr.name != clip_name)
                    if tr.name == clip_name:
                        for st in tr.strips:
                            # Shift strip so scene frame 1 evaluates the desired peak frame!
                            st.frame_start = 1 - (fnum - 1)
                o.animation_data.action = None

    scene.frame_set(1)

    def add_area(name, loc, rot, energy, size, color_hex):
        ld = bpy.data.lights.new(name, "AREA")
        ld.energy = energy
        ld.size = size
        ld.color = hex_to_rgba(color_hex)[:3]
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = rot

    add_area("Key", (4.5, -8.5, 6.8), (math.radians(52), 0, math.radians(28)), 480, 7.0, "#fff8f0")
    add_area("Fill", (-6.0, -6.5, 4.2), (math.radians(62), 0, math.radians(-42)), 260, 7.0, "#dce8ff")
    add_area("Rim", (0.0, 6.5, 5.5), (math.radians(58), 0, math.radians(180)), 280, 9.0, "#ffe4f0")

    cam_d = bpy.data.cameras.new("CamExpr")
    cam_d.lens = 38
    cam = bpy.data.objects.new("CamExpr", cam_d)
    scene.collection.objects.link(cam)
    cam.location = (0, -17.6, 2.35)
    cam.rotation_euler = (math.radians(84.2), 0, 0)
    scene.camera = cam

    bpy.ops.render.render(write_still=True)
    print(f"EXPRESSION SHOWCASE RENDERED: {output_path}")


def render_new_animals_showcase(output_path):
    """Render the 3 new animals (capybara, fox, owl) across idle, wave & focus/wink."""
    targets = [
        ("capybara", "idle", 1),
        ("capybara", "wave", 28),
        ("fox", "idle", 1),
        ("fox", "wink", 21),
        ("owl", "idle", 1),
        ("owl", "shock", 13),
    ]
    clear_scene()
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.fps = 30
    scene.render.resolution_x = 1800
    scene.render.resolution_y = 760
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = output_path
    scene.view_settings.view_transform = "AgX"

    world = bpy.data.worlds.new("StudioNew")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = hex_to_rgba("#eee6f5")
    bg.inputs["Strength"].default_value = 0.85

    mat_floor = make_plush_mat("floor_new", "#dfd4e8", roughness=0.55, sheen=0.2)
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=30.0)
    floor = create_mesh_obj("studio_floor_new", bm, mat_floor)
    floor.location = (0, 0, 0)

    spacing = 2.18
    start_x = -spacing * (len(targets) - 1) * 0.5
    for idx, (aid, clip_name, fnum) in enumerate(targets):
        bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS_DIR, f"animal-{aid}.glb"))
        x_pos = start_x + idx * spacing
        imported = list(bpy.context.selected_objects)
        for o in imported:
            if o.parent is None:
                o.location = (x_pos, 0, 0)
                o.rotation_euler = (0, 0, -0.16 if idx < 3 else 0.16)
            if o.type == "ARMATURE" and o.animation_data:
                for tr in o.animation_data.nla_tracks:
                    tr.mute = (tr.name != clip_name)
                    if tr.name == clip_name:
                        for st in tr.strips:
                            st.frame_start = 1 - (fnum - 1)
                o.animation_data.action = None

    scene.frame_set(1)

    def add_area(name, loc, rot, energy, size, color_hex):
        ld = bpy.data.lights.new(name, "AREA")
        ld.energy = energy
        ld.size = size
        ld.color = hex_to_rgba(color_hex)[:3]
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = rot

    add_area("Key", (4.5, -8.5, 6.8), (math.radians(52), 0, math.radians(28)), 480, 7.0, "#fff8f0")
    add_area("Fill", (-6.0, -6.5, 4.2), (math.radians(62), 0, math.radians(-42)), 260, 7.0, "#dce8ff")
    add_area("Rim", (0.0, 6.5, 5.5), (math.radians(58), 0, math.radians(180)), 280, 9.0, "#ffe4f0")

    cam_d = bpy.data.cameras.new("CamNew")
    cam_d.lens = 38
    cam = bpy.data.objects.new("CamNew", cam_d)
    scene.collection.objects.link(cam)
    cam.location = (0, -17.6, 2.35)
    cam.rotation_euler = (math.radians(84.2), 0, 0)
    scene.camera = cam

    bpy.ops.render.render(write_still=True)
    print(f"NEW ANIMALS SHOWCASE RENDERED: {output_path}")


if __name__ == "__main__":
    missing = build_and_export_all()
    render_new_animals_showcase(PREVIEW_NEW_ANIMALS_PATH)
    if missing:
        print(f"ERROR: Missing clips: {missing}")
        sys.exit(1)
    print("DONE: All 9 GLBs (17 clips + hat/glasses sockets) exported + new animals preview rendered.")
