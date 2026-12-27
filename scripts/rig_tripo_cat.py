"""
PawPop 3D — Tripo 3D Ginger Cat Optimizer, Plush Calibrator, Conformal Face Rig & 17-Clip Animator

Upgrades the user's raw Tripo 3D GLB (`C:\\Users\\info\\Downloads\\cute ginger cat 3d model.glb`,
24.3 MB / 501K tris / 4K PBR) into a sleek, lively, expressive web-ready rigged GLB:
  - 1.2–1.4 MB / ~22.5K welded tris / 1K matte flocked-velvet PBR (keeps gleaming gold fish & starry eyes)
  - Conformal facial expression rig matched to exact 3D eye surfaces & surrounding fur:
      * `lid_L` / `lid_R`   — soft ginger plush blinking eyelids with curved `◡` lashes
      * `happy_L` / `happy_R` — joyful `^ ^` smiling / winking eye covers
      * `brow_L` / `brow_R` — expressive worried / determined / curious cinnamon plush brows
  - 17 high-energy, tear-free PawPop NLA animation clips on verified local axes
  - Identity-oriented `hat_socket` & `glasses_socket` bones for all 4 wearable 3D accessories

Outputs:
  - public/assets/models/animal-cat.glb
  - tmp_previews/tripo_cat_rig_qa.png (top row: 4 expression closeups, bottom row: 4 dramatic action poses)
"""

import math
import os
import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(SCRIPT_DIR)
INPUT_GLB = r"C:\Users\info\Downloads\cute ginger cat 3d model.glb"
OUT_GLB = os.path.join(PROJECT_DIR, "public", "assets", "models", "animal-cat.glb")
QA_OUT = os.path.join(PROJECT_DIR, "tmp_previews", "tripo_cat_rig_qa.png")

TARGET_HEIGHT = 1.98
DECIMATE_RATIO = 0.045  # ~501K -> ~22.5K web-ready tris
TEX_SIZE = 1024

CLIP_NAMES = [
    "idle", "wave", "look", "happy", "cheer", "shoot", "swap", "warn",
    "panic", "cast", "sad", "wink", "think", "yawn", "dance", "focus", "shock",
]


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def smoothstep(edge0, edge1, x):
    t = max(0.0, min(1.0, (x - edge0) / max(1e-6, edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def point_seg_dist(p, a, b):
    ab = b - a
    ab_len_sq = ab.dot(ab)
    if ab_len_sq < 1e-8:
        return (p - a).length
    t = max(0.0, min(1.0, (p - a).dot(ab) / ab_len_sq))
    return (p - (a + ab * t)).length


def srgb_to_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def rgb_to_lin_rgba(rgb):
    return (srgb_to_lin(rgb[0]), srgb_to_lin(rgb[1]), srgb_to_lin(rgb[2]), 1.0)


def set_key(arm, bname, frame, rot=(0.0, 0.0, 0.0), loc=(0.0, 0.0, 0.0), scale=(1.0, 1.0, 1.0)):
    pb = arm.pose.bones.get(bname)
    if pb is None:
        return
    pb.rotation_mode = "XYZ"
    pb.rotation_euler = rot
    pb.location = loc
    pb.scale = scale
    pb.keyframe_insert(data_path="rotation_euler", frame=frame)
    pb.keyframe_insert(data_path="location", frame=frame)
    pb.keyframe_insert(data_path="scale", frame=frame)


def reset_pose(arm):
    for pb in arm.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = (0.0, 0.0, 0.0)
        pb.location = (0.0, 0.0, 0.0)
        pb.scale = (1.0, 1.0, 1.0)


def downsample_4k_to_1k(src_img, target_size=1024, is_normal=False):
    old_cs = src_img.colorspace_settings.name
    src_img.colorspace_settings.name = "Non-Color"
    w, h = src_img.size[0], src_img.size[1]
    buf = np.empty(w * h * 4, dtype=np.float32)
    src_img.pixels.foreach_get(buf)
    src_img.colorspace_settings.name = old_cs
    px = buf.reshape((h, w, 4))

    if w == h and w % target_size == 0 and w > target_size:
        f = w // target_size
        px = px.reshape((target_size, f, target_size, f, 4)).mean(axis=(1, 3))
    elif w != target_size or h != target_size:
        yi = np.linspace(0, h - 1, target_size).astype(np.int32)
        xi = np.linspace(0, w - 1, target_size).astype(np.int32)
        px = px[np.ix_(yi, xi)]

    if is_normal:
        n = px[..., :3] * 2.0 - 1.0
        lens = np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
        px = px.copy()
        px[..., :3] = (n / lens) * 0.5 + 0.5
        px[..., 3] = 1.0
    return px.astype(np.float32)


def make_packed_image(name, arr, colorspace="sRGB", fmt="JPEG"):
    tmp_dir = os.path.join(PROJECT_DIR, "tmp_previews", "tex_cache")
    os.makedirs(tmp_dir, exist_ok=True)
    ext = "png" if fmt == "PNG" else "jpg"
    tmp_path = os.path.join(tmp_dir, f"{name}.{ext}")
    h, w, _ = arr.shape
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=False, float_buffer=False)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(np.clip(arr, 0.0, 1.0).astype(np.float32).ravel())
    img.filepath_raw = tmp_path
    img.file_format = fmt
    img.save()
    bpy.data.images.remove(img)
    reloaded = bpy.data.images.load(tmp_path, check_existing=False)
    reloaded.colorspace_settings.name = colorspace
    reloaded.pack()
    return reloaded


def calibrate_textures_and_material(obj):
    old_mat = obj.data.materials[0]
    old_nt = old_mat.node_tree

    base_img = None
    rm_img = None
    norm_img = None
    for n in old_nt.nodes:
        if n.type == "TEX_IMAGE" and n.image is not None:
            lname = n.image.name.lower()
            if "normal" in lname or "_norm" in lname:
                norm_img = n.image
            elif "basecolor" in lname or "albedo" in lname or "color" in lname:
                base_img = n.image
            elif "_rm" in lname or "rough" in lname or "metal" in lname:
                rm_img = n.image

    if base_img is None or rm_img is None:
        raise RuntimeError(f"Expected basecolor and _rm images in {old_mat.name}")

    b_px = downsample_4k_to_1k(base_img, TEX_SIZE, is_normal=False)
    rm_px = downsample_4k_to_1k(rm_img, TEX_SIZE, is_normal=False)

    lum = 0.2126 * b_px[..., 0] + 0.7152 * b_px[..., 1] + 0.0722 * b_px[..., 2]
    ao_raw = np.clip(rm_px[..., 0], 0.0, 1.0)
    g_rough = rm_px[..., 1]
    b_metal = rm_px[..., 2]

    is_metal = b_metal > 0.28
    is_dark_eye = (lum < 0.14) & (~is_metal)
    is_eye_spec = (lum > 0.90) & (np.abs(b_px[..., 0] - b_px[..., 2]) < 0.06) & (~is_metal)

    # Preserve Tripo AO + softly deepen warm crevice shading for crisp 3D chin/scarf/ear-bowl relief!
    ao_sculpt = np.clip(0.76 + 0.24 * ao_raw, 0.76, 1.0)
    b_out = b_px.copy()
    # Multiply slightly darker & warmer inside occluded creases (R slightly higher than G/B)
    crevice = 1.0 - ao_sculpt
    b_out[..., 0] = np.clip(b_out[..., 0] * (1.0 - crevice * 0.45), 0.0, 1.0)
    b_out[..., 1] = np.clip(b_out[..., 1] * (1.0 - crevice * 0.62), 0.0, 1.0)
    b_out[..., 2] = np.clip(b_out[..., 2] * (1.0 - crevice * 0.78), 0.0, 1.0)

    # Balanced velvety plush roughness [0.68..0.78] so cheeks & belly show smooth 3D curvature!
    plush_rough = np.clip(0.68 + 0.10 * g_rough, 0.68, 0.78)
    new_rough = np.where(is_metal, np.minimum(g_rough, 0.24), plush_rough)
    new_rough = np.where(is_dark_eye, np.minimum(g_rough, 0.16), new_rough)
    new_rough = np.where(is_eye_spec, np.minimum(g_rough, 0.20), new_rough)

    rm_out = np.empty_like(rm_px)
    rm_out[..., 0] = np.clip(ao_raw, 0.65, 1.0)
    rm_out[..., 1] = new_rough
    rm_out[..., 2] = np.where(is_metal, b_metal, 0.0)
    rm_out[..., 3] = 1.0

    packed_base = make_packed_image("cat_tripo_basecolor", b_out, colorspace="sRGB", fmt="JPEG")
    packed_rm = make_packed_image("cat_tripo_rm", rm_out, colorspace="Non-Color", fmt="JPEG")

    mat = bpy.data.materials.new("cat_tripo_plush")
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (560, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (200, 0)

    tex_base = nt.nodes.new("ShaderNodeTexImage")
    tex_base.image = packed_base
    tex_base.location = (-400, 220)
    nt.links.new(tex_base.outputs["Color"], bsdf.inputs["Base Color"])

    tex_rm = nt.nodes.new("ShaderNodeTexImage")
    tex_rm.image = packed_rm
    tex_rm.location = (-400, -80)
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    sep.location = (-100, -80)
    nt.links.new(tex_rm.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

    if norm_img is not None:
        n_px = downsample_4k_to_1k(norm_img, TEX_SIZE, is_normal=True)
        packed_norm = make_packed_image("cat_tripo_normal", n_px, colorspace="Non-Color", fmt="PNG")
        tex_norm = nt.nodes.new("ShaderNodeTexImage")
        tex_norm.image = packed_norm
        tex_norm.location = (-400, -380)
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = 0.65
        nmap.location = (-100, -380)
        nt.links.new(tex_norm.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.36
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.18
    if "Sheen Roughness" in bsdf.inputs:
        bsdf.inputs["Sheen Roughness"].default_value = 0.55
    if "Sheen Tint" in bsdf.inputs:
        bsdf.inputs["Sheen Tint"].default_value = (1.0, 0.92, 0.84, 1.0)

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    obj.data.materials[0] = mat
    print(f"CALIBRATED 1K VOLUMETRIC PBR: metal={int(is_metal.sum())} rough={float(new_rough.mean()):.3f} norm={norm_img is not None} ao_min={float(ao_raw.min()):.3f}")
    return b_out


def measure_landmarks_and_eyes(obj, base_px):
    """Measure crown, glasses front, exact 3D eye centers/normals/radii & surrounding ginger fur color."""
    me = obj.data
    verts = [obj.matrix_world @ v.co for v in me.vertices]
    crown_vs = [v.z for v in verts if abs(v.x) < 0.18 and -0.25 < v.y < 0.20]
    crown_z = max(crown_vs) if crown_vs else 1.86
    eye_band_ys = [v.y for v in verts if abs(v.x) < 0.34 and 1.28 <= v.z <= 1.44]
    eye_front_y = min(eye_band_ys) if eye_band_ys else -0.455

    uv_layer = me.uv_layers.active.data
    h, w, _ = base_px.shape
    eye_pts = {"L": [], "R": []}
    eye_norms = {"L": [], "R": []}
    fur_samples = {"L": [], "R": []}
    seen = {"L": set(), "R": set()}

    for poly in me.polygons:
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index
            co = verts[vi]
            if co.y > -0.22 or co.z < 1.20 or co.z > 1.62 or abs(co.x) > 0.44:
                continue
            uv = uv_layer[li].uv
            ix = int(np.clip(uv.x * (w - 1), 0, w - 1))
            iy = int(np.clip(uv.y * (h - 1), 0, h - 1))
            r, g, b, _ = base_px[iy, ix]
            lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
            side = "L" if co.x < -0.04 else ("R" if co.x > 0.04 else None)
            if side is None:
                continue
            if 1.19 <= co.z <= 1.51 and lum < 0.30 and vi not in seen[side]:
                seen[side].add(vi)
                eye_pts[side].append(co.copy())
                eye_norms[side].append(me.vertices[vi].normal.copy())
            elif 1.46 <= co.z <= 1.57 and lum > 0.42:
                fur_samples[side].append((r, g, b))

    eyes = {}
    for side in ("L", "R"):
        pts = eye_pts[side]
        nrms = eye_norms[side]
        center = sum(pts, Vector((0, 0, 0))) / len(pts)
        n_avg = sum(nrms, Vector((0, 0, 0))).normalized()
        # Keep facing outward toward viewer (-Y)
        if n_avg.y > 0:
            n_avg = -n_avg
        # Local tangent frame: right axis orthogonal to world Z and n_avg
        up_ref = Vector((0, 0, 1))
        right = n_avg.cross(up_ref)
        if right.length < 1e-4:
            right = Vector((1, 0, 0))
        right.normalize()
        # Flip so right points toward +X
        if right.x < 0:
            right = -right
        up = right.cross(n_avg).normalized()
        if up.z < 0:
            up = -up

        # Project eye points onto (right, up, n_avg) for exact tight conformal ellipsoid!
        us = [(p - center).dot(right) for p in pts]
        vs = [(p - center).dot(up) for p in pts]
        ns = [(p - center).dot(n_avg) for p in pts]
        rx = max(abs(min(us)), abs(max(us))) * 1.26 + 0.022
        rz = max(abs(min(vs)), abs(max(vs))) * 1.32 + 0.024
        # Slight downward shift so lower dark sclera/lash rim is 100% covered from front & 3/4!
        center = center - up * 0.018
        front_n = max(ns) if ns else 0.035

        fs = fur_samples[side]
        if fs:
            fc = tuple(float(np.median([c[i] for c in fs])) for i in range(3))
        else:
            fc = (0.815, 0.521, 0.264)

        eyes[side] = {
            "center": center,
            "normal": n_avg,
            "right": right,
            "up": up,
            "rx": rx,
            "rz": rz,
            "front_n": front_n,
            "fur_srgb": fc,
        }
        print(
            f"EYE_{side}: c=({center.x:.3f},{center.y:.3f},{center.z:.3f}) "
            f"n=({n_avg.x:.2f},{n_avg.y:.2f},{n_avg.z:.2f}) rx={rx:.3f} rz={rz:.3f} front={front_n:.3f} "
            f"fur_rgb=({fc[0]:.2f},{fc[1]:.2f},{fc[2]:.2f})"
        )

    return crown_z, eye_front_y, eyes


def make_plush_expr_mat(name, srgb_rgb, roughness=0.72, sheen=0.18, spec=0.36):
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = rgb_to_lin_rgba(srgb_rgb)
    bsdf.inputs["Roughness"].default_value = roughness
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = spec
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = sheen
    if "Sheen Roughness" in bsdf.inputs:
        bsdf.inputs["Sheen Roughness"].default_value = 0.55
    return mat


def make_capsule_tube(name, pts, rads, mat):
    bm = bmesh.new()
    segs = 10
    rings = []
    for i, (p, r) in enumerate(zip(pts, rads)):
        if i == 0:
            tang = (pts[1] - pts[0]).normalized()
        elif i == len(pts) - 1:
            tang = (pts[-1] - pts[-2]).normalized()
        else:
            tang = (pts[i + 1] - pts[i - 1]).normalized()
        ref = Vector((0, 0, 1)) if abs(tang.z) < 0.9 else Vector((1, 0, 0))
        u = tang.cross(ref).normalized()
        v = tang.cross(u).normalized()
        ring = []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            co = p + (u * math.cos(a) + v * math.sin(a)) * r
            ring.append(bm.verts.new(co))
        rings.append(ring)
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
    # Round end caps
    for end_ring, p_end, rev in [(rings[0], pts[0], True), (rings[-1], pts[-1], False)]:
        cv = bm.verts.new(p_end)
        for s in range(segs):
            sn = (s + 1) % segs
            bm.faces.new((cv, end_ring[sn], end_ring[s]) if rev else (cv, end_ring[s], end_ring[sn]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(mat)
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def build_conformal_eye_cover(name, eye, mode, mat_fur, mat_line):
    """Build a full-coverage convex plush dome + crisp dark curved `◡` (blink) or `^` (happy/wink) arc."""
    c = eye["center"]
    n = eye["normal"]
    right = eye["right"]
    up = eye["up"]
    rx = eye["rx"]
    rz = eye["rz"]
    # Deep convex dome strictly proud of protruding Tripo eyeballs from front & 3/4 views!
    front = max(0.038, eye["front_n"] * 0.96)

    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=22, v_segments=14, radius=1.0)
    for v in bm.verts:
        lx = v.co.x * rx
        lz = v.co.z * rz
        ly = (front + 0.018) * max(0.0, -v.co.y) - 0.035 * max(0.0, v.co.y)
        edge_t = (v.co.x ** 2 + v.co.z ** 2)
        ly -= 0.010 * edge_t
        v.co = c + right * lx + up * lz + n * ly
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(f"{name}_shell")
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(mat_fur)
    shell = bpy.data.objects.new(f"{name}_shell", me)
    bpy.context.scene.collection.objects.link(shell)

    # Bold crisp dark-espresso curved lash/smile arc centered squarely on the clean plush dome!
    pts, rads = [], []
    n_seg = 13
    for i in range(n_seg):
        t = (i / (n_seg - 1)) * 2.0 - 1.0  # -1..+1
        lx = t * rx * 0.62
        if mode == "blink":
            lz = -rz * 0.06 + (t * t - 0.50) * rz * 0.34
        else:
            lz = rz * 0.08 + (0.52 - t * t) * rz * 0.42
        edge_t = (lx / rx) ** 2 + (lz / rz) ** 2
        ly = (front + 0.025) * math.sqrt(max(0.10, 1.0 - edge_t * 0.68)) - 0.006 * edge_t
        pts.append(c + right * lx + up * lz + n * ly)
        rads.append(0.0155 * (1.0 - 0.34 * t * t))
    arc = make_capsule_tube(f"{name}_arc", pts, rads, mat_line)
    return [shell, arc]


def build_conformal_brow(name, eye, mat_brow):
    c = eye["center"]
    n = eye["normal"]
    right = eye["right"]
    up = eye["up"]
    rx = eye["rx"]
    rz = eye["rz"]
    brow_c = c + up * (rz + 0.016) + n * (max(0.032, eye["front_n"] * 0.85) - 0.010)
    pts, rads = [], []
    for i in range(7):
        t = (i / 6.0) * 2.0 - 1.0
        lx = t * rx * 0.56
        lz = (1.0 - t * t) * 0.018
        ly = -0.014 * (t * t)
        pts.append(brow_c + right * lx + up * lz + n * ly)
        rads.append(0.020 * (1.0 - 0.24 * t * t))
    return make_capsule_tube(name, pts, rads, mat_brow)


def add_bone(edit_bones, name, head, tail, parent=None, use_deform=True, align_fwd=True):
    b = edit_bones.new(name)
    b.head = Vector(head)
    b.tail = Vector(tail)
    if (b.tail - b.head).length < 0.02:
        b.tail = b.head + Vector((0, 0, 0.08))
    b.use_connect = False
    b.use_deform = use_deform
    if parent is not None:
        b.parent = parent
    if align_fwd:
        b.align_roll(Vector((0, -1, 0)))
    else:
        b.roll = 0.0
    return b


def build_cat_armature(crown_z, eye_front_y, eyes):
    arm_data = bpy.data.armatures.new("cat_armature_data")
    arm = bpy.data.objects.new("cat_armature", arm_data)
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    root = add_bone(eb, "root", (0, 0, 0.0), (0, 0, 0.25), use_deform=False)
    hips = add_bone(eb, "hips", (0, 0.0, 0.32), (0, 0.0, 0.56), parent=root)
    spine = add_bone(eb, "spine", (0, 0.0, 0.56), (0, 0.0, 0.80), parent=hips)
    chest = add_bone(eb, "chest", (0, 0.0, 0.80), (0, 0.0, 0.99), parent=spine)
    neck = add_bone(eb, "neck", (0, 0.0, 0.99), (0, 0.0, 1.10), parent=chest)
    head = add_bone(eb, "head", (0, 0.0, 1.10), (0, 0.0, 1.76), parent=neck)

    add_bone(eb, "ear_L", (-0.34, 0.0, 1.62), (-0.52, 0.0, 1.86), parent=head)
    add_bone(eb, "ear_R", (0.30, 0.0, 1.66), (0.48, 0.0, 1.96), parent=head)
    add_bone(eb, "arm_L", (-0.32, -0.02, 0.86), (-0.62, -0.04, 0.52), parent=chest)
    add_bone(eb, "arm_R", (0.30, -0.02, 0.88), (0.62, -0.04, 1.18), parent=chest)
    add_bone(eb, "leg_L", (-0.20, 0.0, 0.30), (-0.20, -0.04, 0.04), parent=hips)
    add_bone(eb, "leg_R", (0.20, 0.0, 0.30), (0.20, -0.04, 0.04), parent=hips)
    t1 = add_bone(eb, "tail_1", (0.22, 0.27, 0.36), (0.44, 0.39, 0.56), parent=hips)
    add_bone(eb, "tail_2", (0.44, 0.39, 0.56), (0.56, 0.34, 0.76), parent=t1)

    # Conformal facial expression bones (scale 0.001 = hidden, 1.0 = visible!)
    for side in ("L", "R"):
        ec = eyes[side]["center"]
        add_bone(eb, f"lid_{side}", ec, ec + Vector((0, 0, 0.08)), parent=head)
        add_bone(eb, f"happy_{side}", ec, ec + Vector((0, 0, 0.08)), parent=head)
        bc = ec + eyes[side]["up"] * (eyes[side]["rz"] + 0.016)
        add_bone(eb, f"brow_{side}", bc, bc + Vector((0, 0, 0.08)), parent=head)

    # Identity-oriented wearable sockets (roll=0 -> quat [0,0,0,1] in Three.js)
    add_bone(eb, "hat_socket", (0.0, -0.02, crown_z - 0.02), (0.0, -0.02, crown_z + 0.18), parent=head, use_deform=False, align_fwd=False)
    add_bone(eb, "glasses_socket", (0.0, eye_front_y - 0.03, 1.37), (0.0, eye_front_y - 0.03, 1.57), parent=head, use_deform=False, align_fwd=False)

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm


def attach_rigid_expr_meshes(arm, obj_to_bone):
    """Skin tiny rigid expression meshes 100% to their single facial bone under cat_armature."""
    for obj, bname in obj_to_bone:
        obj.parent = arm
        mod = obj.modifiers.new("Armature", "ARMATURE")
        mod.object = arm
        vg = obj.vertex_groups.new(name=bname)
        vg.add(list(range(len(obj.data.vertices))), 1.0, "REPLACE")


def skin_body_analytical(mesh_obj, arm):
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type="ARMATURE")

    mesh_obj.vertex_groups.clear()
    body_bone_names = ["head", "neck", "chest", "spine", "hips", "leg_L", "leg_R", "ear_L", "ear_R", "arm_L", "arm_R", "tail_1", "tail_2"]
    vgs = {bn: mesh_obj.vertex_groups.new(name=bn) for bn in body_bone_names}

    arm_l_a, arm_l_b = Vector((-0.36, -0.02, 0.84)), Vector((-0.62, -0.04, 0.50))
    arm_r_a, arm_r_b = Vector((0.36, -0.02, 0.88)), Vector((0.62, -0.04, 1.18))
    tail_1_a, tail_1_b = Vector((0.26, 0.27, 0.36)), Vector((0.46, 0.39, 0.56))
    tail_2_a, tail_2_b = Vector((0.46, 0.39, 0.56)), Vector((0.58, 0.34, 0.78))

    for v in mesh_obj.data.vertices:
        p = mesh_obj.matrix_world @ v.co
        x, y, z = p.x, p.y, p.z

        w_head = smoothstep(0.99, 1.11, z)
        w_chest = smoothstep(0.76, 0.90, z) * (1.0 - smoothstep(1.00, 1.12, z))
        w_spine = smoothstep(0.42, 0.56, z) * (1.0 - smoothstep(0.76, 0.92, z))
        w_hips = (1.0 - smoothstep(0.42, 0.58, z)) * smoothstep(0.18, 0.30, z)

        leg_mask = 1.0 - smoothstep(0.22, 0.36, z)
        w_leg_l = leg_mask * (1.0 - smoothstep(-0.04, 0.04, x))
        w_leg_r = leg_mask * smoothstep(-0.04, 0.04, x)

        ear_l_mask = smoothstep(1.58, 1.74, z) * smoothstep(-0.22, -0.34, x)
        ear_r_mask = smoothstep(1.60, 1.76, z) * smoothstep(0.18, 0.30, x)
        w_ear_l = ear_l_mask * 0.65
        w_ear_r = ear_r_mask * 0.65
        w_head = max(0.0, w_head * (1.0 - max(w_ear_l, w_ear_r)))

        in_tail_zone = smoothstep(0.22, 0.34, x) * smoothstep(0.10, 0.22, y) * (1.0 - smoothstep(0.84, 0.94, z))
        d_t1 = point_seg_dist(p, tail_1_a, tail_1_b)
        d_t2 = point_seg_dist(p, tail_2_a, tail_2_b)
        t_mask = in_tail_zone * (1.0 - smoothstep(0.16, 0.26, min(d_t1, d_t2)))
        t_hi = smoothstep(0.50, 0.66, z)
        w_tail_1 = t_mask * (1.0 - t_hi)
        w_tail_2 = t_mask * t_hi

        d_al = point_seg_dist(p, arm_l_a, arm_l_b)
        al_mask = smoothstep(-0.26, -0.38, x) * (1.0 - smoothstep(0.92, 1.04, z)) * (1.0 - smoothstep(0.15, 0.26, d_al))
        w_arm_l = al_mask * (1.0 - t_mask)

        # Protect merged paw-to-cheek bridge!
        d_ar = point_seg_dist(p, arm_r_a, arm_r_b)
        protect_cheek = smoothstep(1.06, 1.15, z)
        ar_mask = (
            smoothstep(0.32, 0.44, x)
            * smoothstep(0.68, 0.80, z)
            * (1.0 - smoothstep(1.10, 1.18, z))
            * (1.0 - smoothstep(0.16, 0.28, d_ar))
            * (1.0 - smoothstep(0.10, 0.20, y))
            * (1.0 - protect_cheek)
        )
        w_arm_r = ar_mask * (1.0 - t_mask)

        append_sum = min(1.0, w_arm_l + w_arm_r + w_tail_1 + w_tail_2)
        core_scale = 1.0 - append_sum
        raw = {
            "head": w_head * core_scale,
            "neck": 0.0,
            "chest": w_chest * core_scale,
            "spine": w_spine * core_scale,
            "hips": w_hips * core_scale,
            "leg_L": w_leg_l * core_scale,
            "leg_R": w_leg_r * core_scale,
            "ear_L": w_ear_l * (1.0 - append_sum),
            "ear_R": w_ear_r * (1.0 - append_sum),
            "arm_L": w_arm_l,
            "arm_R": w_arm_r,
            "tail_1": w_tail_1,
            "tail_2": w_tail_2,
        }
        top4 = sorted(((k, val) for k, val in raw.items() if val > 1e-4), key=lambda kv: -kv[1])[:4]
        if not top4:
            top4 = [("hips", 1.0)]
        s = sum(val for _, val in top4)
        for k, val in top4:
            vgs[k].add([v.index], val / s, "REPLACE")
    print(f"SKINNED BODY: total_verts={len(mesh_obj.data.vertices)}")


def build_17_animations(arm):
    arm.animation_data_create()

    def make_clip(name, n_frames, pose_fn, step=2):
        reset_pose(arm)
        action = bpy.data.actions.new(name=name)
        action.use_fake_user = True
        arm.animation_data.action = action
        frames = list(range(1, n_frames + 1, step))
        if frames[-1] != n_frames:
            frames.append(n_frames)
        for f in frames:
            u = (f - 1) / max(1, n_frames - 1)
            pose_fn(f, u)
        track = arm.animation_data.nla_tracks.new()
        track.name = name
        track.mute = False
        strip = track.strips.new(name=name, start=1, action=action)
        strip.name = name
        arm.animation_data.action = None

    def k(b, f, rot=(0, 0, 0), loc=(0, 0, 0), scale=(1, 1, 1)):
        set_key(arm, b, f, rot=rot, loc=loc, scale=scale)

    HIDE = (0.001, 0.001, 0.001)
    SHOW = (1.0, 1.0, 1.0)

    def face(f, lid_l=False, lid_r=False, happy_l=False, happy_r=False, brow="none"):
        k("lid_L", f, scale=SHOW if lid_l else HIDE)
        k("lid_R", f, scale=SHOW if lid_r else HIDE)
        k("happy_L", f, scale=SHOW if happy_l else HIDE)
        k("happy_R", f, scale=SHOW if happy_r else HIDE)
        if brow == "worried":
            k("brow_L", f, loc=(0, 0.015, 0), rot=(0, 0, 0.30), scale=SHOW)
            k("brow_R", f, loc=(0, 0.015, 0), rot=(0, 0, -0.30), scale=SHOW)
        elif brow == "determined":
            k("brow_L", f, loc=(0, -0.012, 0), rot=(0, 0, -0.22), scale=SHOW)
            k("brow_R", f, loc=(0, -0.012, 0), rot=(0, 0, 0.22), scale=SHOW)
        elif brow == "curious":
            k("brow_L", f, loc=(0, 0.028, 0), rot=(0, 0, 0.16), scale=SHOW)
            k("brow_R", f, loc=(0, -0.010, 0), rot=(0, 0, -0.14), scale=SHOW)
        else:
            k("brow_L", f, scale=HIDE)
            k("brow_R", f, scale=HIDE)

    # 1. IDLE (66f): lively sway, deeper breath, expressive head look, dynamic blinking handled live in Three.js!
    def anim_idle(f, u):
        t = u * 2.0 * math.pi
        br, sw, sw2 = math.sin(t), math.sin(t), math.sin(t * 2.0)
        k("hips", f, loc=(sw * 0.06, abs(br) * 0.05, 0), rot=(0, sw * 0.08, -sw * 0.10))
        k("spine", f, rot=(br * 0.06, 0, sw * 0.08), scale=(1.0 - br * 0.035, 1.0 + br * 0.055, 1.0 - br * 0.035))
        k("chest", f, rot=(-br * 0.05, sw * 0.09, sw * 0.05))
        k("head", f, rot=(math.sin(t - 0.5) * 0.09, math.sin(t - 0.3) * 0.24, math.sin(t - 0.6) * 0.14))
        k("arm_L", f, rot=(math.sin(t - 0.3) * 0.10, 0, -0.19 - br * 0.15))
        k("arm_R", f, rot=(sw2 * 0.06, 0, sw2 * 0.16))
        k("leg_L", f, rot=(sw * 0.12, 0, -abs(sw) * 0.06))
        k("leg_R", f, rot=(-sw * 0.12, 0, abs(sw) * 0.06))
        k("ear_L", f, rot=(br * 0.07, 0, 0.16 * math.sin(t - 0.4)))
        k("ear_R", f, rot=(br * 0.07, 0, -0.16 * math.sin(t - 0.4)))
        k("tail_1", f, rot=(0, sw2 * 0.40, sw * 0.22))
        k("tail_2", f, rot=(0, math.sin(t * 2.0 - 0.6) * 0.44, math.sin(t - 0.5) * 0.24))
        face(f)

    # 2. WAVE (56f): big warm lean + smiling `^ ^` eyes during wave peak!
    def anim_wave(f, u):
        t = u * 2.0 * math.pi
        env = math.sin(u * math.pi)
        w, wl = math.sin(t * 3.0), math.sin(t * 3.0 - 0.5)
        k("hips", f, loc=(-0.08 * env + w * 0.03, abs(w) * 0.10 * env, 0), rot=(0, 0, -0.07 * env))
        k("spine", f, rot=(-0.06 * env, 0.12 * env, -0.10 * env), scale=(1.0 - env * 0.025, 1.0 + env * 0.05, 1.0 - env * 0.025))
        k("head", f, rot=(-0.07 * env, w * 0.20, 0.24 * env + w * 0.06))
        k("arm_R", f, rot=(w * 0.08, 0, 0.20 * w))
        k("arm_L", f, rot=(0, 0, -0.55 * env - wl * 0.12))
        k("leg_L", f, rot=(wl * 0.14 * env, 0, 0))
        k("leg_R", f, rot=(-wl * 0.14 * env, 0, 0))
        k("ear_L", f, rot=(0, 0, wl * 0.16))
        k("ear_R", f, rot=(0, 0, -wl * 0.16))
        k("tail_1", f, rot=(0, w * 0.44, w * 0.22))
        k("tail_2", f, rot=(0, wl * 0.46, 0))
        joy = 0.20 < u < 0.80
        face(f, happy_l=joy, happy_r=joy)

    # 3. LOOK (72f): big curious glance left & right + curious brows
    def anim_look(f, u):
        t = u * 2.0 * math.pi
        g, gl = math.sin(t), math.sin(t - 0.5)
        k("hips", f, loc=(g * 0.07, abs(g) * 0.04, 0))
        k("chest", f, rot=(0, g * 0.20, g * 0.08))
        k("head", f, rot=(0.08 * math.cos(t), g * 0.40, g * 0.18))
        k("arm_L", f, rot=(0, 0, -0.22 - gl * 0.16))
        k("arm_R", f, rot=(0, 0, gl * 0.16))
        k("leg_L", f, rot=(g * 0.10, 0, 0))
        k("leg_R", f, rot=(-g * 0.10, 0, 0))
        k("ear_L", f, rot=(0.12 * g, 0, gl * 0.18))
        k("ear_R", f, rot=(-0.12 * g, 0, gl * 0.18))
        k("tail_1", f, rot=(0, -gl * 0.36, 0))
        face(f, brow="curious" if abs(g) > 0.35 else "none")

    # 4. HAPPY (44f): BIG joyful double-hops + squash-stretch + `^ ^` smiling eyes!
    def anim_happy(f, u):
        t = u * 2.0 * math.pi
        hop = abs(math.sin(t * 2.0))
        sq = math.cos(t * 4.0) * 0.055
        w, wl = math.sin(t * 4.0), math.sin(t * 4.0 - 0.5)
        k("hips", f, loc=(w * 0.07, hop * 0.38, 0), rot=(0, w * 0.10, w * 0.08), scale=(1.0 + sq * 0.6, 1.0 - sq, 1.0 + sq * 0.6))
        k("spine", f, rot=(-0.08 * hop, 0, w * 0.09))
        k("head", f, rot=(-0.10 + w * 0.10, math.sin(t) * 0.24, w * 0.18))
        k("arm_L", f, rot=(-0.14, 0, -0.82 * hop - 0.16))
        k("arm_R", f, rot=(w * 0.08, 0, 0.20 * w))
        k("leg_L", f, rot=(0.44 * hop * (1 if w >= 0 else -1), 0, -0.22 * hop))
        k("leg_R", f, rot=(-0.44 * hop * (1 if w >= 0 else -1), 0, 0.22 * hop))
        k("ear_L", f, rot=(0, 0, -hop * 0.20))
        k("ear_R", f, rot=(0, 0, hop * 0.20))
        k("tail_1", f, rot=(0, w * 0.46, 0))
        k("tail_2", f, rot=(0, wl * 0.48, 0))
        face(f, happy_l=True, happy_r=True)

    # 5. CHEER (44f): giant sky-high celebration leaps + `^ ^` eyes!
    def anim_cheer(f, u):
        t = u * 2.0 * math.pi
        hop = abs(math.sin(t * 2.0))
        sq = math.cos(t * 4.0) * 0.06
        w, wl = math.sin(t * 4.0), math.sin(t * 4.0 - 0.5)
        k("hips", f, loc=(w * 0.08, hop * 0.46, 0), rot=(0, math.sin(t) * 0.18, w * 0.10), scale=(1.0 + sq * 0.6, 1.0 - sq, 1.0 + sq * 0.6))
        k("chest", f, rot=(-0.10 * hop, w * 0.16, w * 0.12))
        k("head", f, rot=(-0.14 * hop, math.sin(t) * 0.26, w * 0.20))
        k("arm_L", f, rot=(-0.16, 0, -0.88 * hop - 0.22))
        k("arm_R", f, rot=(w * 0.08, 0, 0.20 * w + 0.06))
        k("leg_L", f, rot=(0.46 * hop, 0, -0.24 * hop))
        k("leg_R", f, rot=(-0.46 * hop, 0, 0.24 * hop))
        k("ear_L", f, rot=(0, 0, -hop * 0.22))
        k("ear_R", f, rot=(0, 0, hop * 0.22))
        k("tail_1", f, rot=(0, w * 0.48, 0))
        k("tail_2", f, rot=(0, wl * 0.48, 0))
        face(f, happy_l=True, happy_r=True)

    # 6. SHOOT (22f): deep squash crouch anticipation -> explosive cheer jump!
    def anim_shoot(f, u):
        if u < 0.25:
            p = -math.sin((u / 0.25) * math.pi * 0.5) * 0.75
        else:
            p = math.sin(((u - 0.25) / 0.75) * math.pi)
        hop = max(0.0, p)
        k("hips", f, loc=(0, (p * 0.32 if p > 0 else p * 0.10), hop * 0.12), scale=(1.0 - p * 0.055, 1.0 + p * 0.075, 1.0 - p * 0.055))
        k("spine", f, rot=(0.16 * p, 0, 0))
        k("head", f, rot=(0.14 * p, math.sin(u * math.pi * 2.0) * 0.18, 0.12 * p))
        k("arm_L", f, rot=(-0.20 * hop, 0, -0.78 * hop))
        k("arm_R", f, rot=(0.10 * hop, 0, 0.20 * p))
        k("leg_L", f, rot=(-0.30 * hop, 0, 0))
        k("leg_R", f, rot=(0.34 * hop, 0, 0))
        k("tail_1", f, rot=(0, math.sin(u * math.pi * 3.0) * 0.42, 0))
        flash = 0.35 < u < 0.78
        face(f, happy_l=flash, happy_r=flash, brow="determined" if not flash and u < 0.3 else "none")

    # 7. SWAP (22f): snappy hip twist + playful single-eye wink!
    def anim_swap(f, u):
        p = math.sin(u * math.pi)
        s = math.sin(u * math.pi * 2.0)
        k("hips", f, loc=(0.08 * s, 0.20 * p, 0), rot=(0, 0.28 * s, 0))
        k("chest", f, rot=(0, -0.24 * s, 0.14 * s))
        k("head", f, rot=(-0.08 * p, 0.28 * s, 0.28 * s))
        k("arm_R", f, rot=(0, 0, 0.18 * s))
        k("arm_L", f, rot=(0, 0, -0.58 * p))
        k("leg_L", f, rot=(0.24 * s, 0, 0))
        k("leg_R", f, rot=(-0.24 * s, 0, 0))
        face(f, happy_l=(0.18 < u < 0.82))

    # 8. WARN (32f): tense crouch-shiver + worried brows + airplane ears!
    def anim_warn(f, u):
        t = u * 2.0 * math.pi
        sh = math.sin(t * 6.0)
        k("hips", f, loc=(sh * 0.08, -0.06 + abs(sh) * 0.06, 0))
        k("spine", f, rot=(0.10, 0, sh * 0.08), scale=(1.04, 0.94, 1.04))
        k("head", f, rot=(0.10, sh * 0.16, sh * 0.14))
        k("arm_L", f, rot=(0, 0, -0.62 + sh * 0.18))
        k("arm_R", f, rot=(0, 0, 0.18 * sh))
        k("leg_L", f, rot=(sh * 0.20, 0, 0))
        k("leg_R", f, rot=(-sh * 0.20, 0, 0))
        k("ear_L", f, rot=(-0.10, 0, 0.20))
        k("ear_R", f, rot=(-0.10, 0, -0.20))
        k("tail_1", f, rot=(0, sh * 0.42, 0))
        face(f, brow="worried")

    # 9. PANIC (28f): dramatic crouched shiver + frantic leg/arm flail + worried brows + airplane ears!
    def anim_panic(f, u):
        t = u * 2.0 * math.pi
        sh = math.sin(t * 7.0)
        hop = abs(math.sin(t * 3.0))
        k("hips", f, loc=(sh * 0.10, -0.10 + hop * 0.14, 0), rot=(0, sh * 0.14, sh * 0.12), scale=(1.06, 0.92, 1.06))
        k("spine", f, rot=(-0.08 + sh * 0.08, 0, sh * 0.10))
        k("head", f, rot=(-0.12, sh * 0.22, sh * 0.18))
        k("arm_L", f, rot=(sh * 0.20, 0, -0.82 + sh * 0.24))
        k("arm_R", f, rot=(-sh * 0.08, 0, 0.18 * sh))
        k("leg_L", f, rot=(sh * 0.34, 0, -0.16 * hop))
        k("leg_R", f, rot=(-sh * 0.34, 0, 0.16 * hop))
        k("ear_L", f, rot=(-0.10, 0, 0.20))
        k("ear_R", f, rot=(-0.10, 0, -0.20))
        k("tail_1", f, rot=(0, sh * 0.48, 0))
        face(f, brow="worried")

    # 10. CAST (50f): high magical levitation + determined brows + graceful sway!
    def anim_cast(f, u):
        t = u * 2.0 * math.pi
        env = math.sin(u * math.pi)
        sw = math.sin(t * 2.0)
        k("hips", f, loc=(sw * 0.07, env * 0.40, 0), rot=(0, sw * 0.18, sw * 0.08))
        k("chest", f, rot=(-0.10 * env, sw * 0.20, sw * 0.10))
        k("head", f, rot=(-0.14 * env, -sw * 0.22, sw * 0.14))
        k("arm_L", f, rot=(-0.18 * env, 0, -0.86 * env))
        k("arm_R", f, rot=(0.08 * env, 0, 0.18 * env))
        k("leg_L", f, rot=(0.30 * env, 0, -0.14 * env))
        k("leg_R", f, rot=(0.30 * env, 0, 0.14 * env))
        k("tail_1", f, rot=(0, sw * 0.42, 0))
        face(f, brow="determined" if env > 0.25 else "none")

    # 11. SAD (48f): droopy slouch + closed `◡ ◡` plush eyelids + worried brows!
    def anim_sad(f, u):
        t = u * 2.0 * math.pi
        p = 0.5 - 0.5 * math.cos(t)
        k("hips", f, loc=(0, -0.09 * p, 0), scale=(1.0 + 0.07 * p, 1.0 - 0.10 * p, 1.0 + 0.07 * p))
        k("spine", f, rot=(0.18 * p, 0, 0))
        k("head", f, rot=(0.26 * p, math.sin(t) * 0.12, -0.16 * p))
        k("arm_R", f, rot=(0, 0, -0.18 * p))
        k("arm_L", f, rot=(0, 0, 0.08 * p))
        k("ear_L", f, rot=(-0.14 * p, 0, 0.20 * p))
        k("ear_R", f, rot=(-0.14 * p, 0, -0.20 * p))
        k("tail_1", f, rot=(0, math.sin(t) * 0.12, -0.22 * p))
        face(f, lid_l=(p > 0.25), lid_r=(p > 0.25), brow="worried")

    # 12. WINK (46f): adorable big head tilt + single-eye `^` wink + hip pop!
    def anim_wink(f, u):
        env = math.sin(u * math.pi)
        w = math.sin(u * math.pi * 2.0)
        k("hips", f, loc=(0.06 * env, 0.14 * env, 0), rot=(0, 0.14 * env, 0.06 * env))
        k("chest", f, rot=(0, 0.18 * env, 0.10 * env))
        k("head", f, rot=(0.08 * env, 0.22 * env, 0.30 * env))
        k("arm_R", f, rot=(0.08 * env, 0, 0.18 * env))
        k("arm_L", f, rot=(0, 0, -0.44 * env))
        k("leg_R", f, rot=(0.28 * env, 0, 0))
        k("tail_1", f, rot=(0, 0.42 * w, 0))
        face(f, happy_l=(0.20 < u < 0.80))

    # 13. THINK (56f): curious big tilt + asymmetric brows!
    def anim_think(f, u):
        env = math.sin(u * math.pi)
        sw = math.sin(u * math.pi * 2.0)
        k("chest", f, rot=(0.06 * env, -0.16 * env, -0.10 * env))
        k("head", f, rot=(0.12 * env, -0.28 * env, -0.28 * env))
        k("arm_R", f, rot=(0, 0, -0.14 * env))
        k("arm_L", f, rot=(0, 0, -0.46 * env))
        k("ear_L", f, rot=(0, 0, 0.20 * env))
        k("tail_1", f, rot=(0, sw * 0.32, 0))
        face(f, brow="curious" if env > 0.25 else "none")

    # 14. YAWN (58f): big stretch back + peaceful closed `◡ ◡` plush eyelids!
    def anim_yawn(f, u):
        env = math.sin(u * math.pi)
        k("hips", f, loc=(0, 0.12 * env, 0), scale=(1.0 - 0.08 * env, 1.0 + 0.12 * env, 1.0 - 0.08 * env))
        k("spine", f, rot=(-0.22 * env, 0, 0))
        k("head", f, rot=(-0.26 * env, 0, 0.12 * env))
        k("arm_L", f, rot=(-0.18 * env, 0, -0.76 * env))
        k("arm_R", f, rot=(0.10 * env, 0, 0.18 * env))
        k("ear_L", f, rot=(-0.10 * env, 0, 0.18 * env))
        k("ear_R", f, rot=(-0.10 * env, 0, -0.18 * env))
        face(f, lid_l=(env > 0.22), lid_r=(env > 0.22))

    # 15. DANCE (44f): high-energy disco hip sway, 3/4 twist, contrapposto tilt, kicks & `^ ^` eyes!
    def anim_dance(f, u):
        t = u * 2.0 * math.pi
        sw = math.sin(t * 2.0)
        hop = abs(math.sin(t * 2.0))
        sq = math.cos(t * 4.0) * 0.055
        k("hips", f, loc=(sw * 0.15, hop * 0.32, 0), rot=(0, sw * 0.35, -sw * 0.14), scale=(1.0 + sq * 0.6, 1.0 - sq, 1.0 + sq * 0.6))
        k("chest", f, rot=(0, -sw * 0.24, sw * 0.18))
        k("head", f, rot=(-0.10 * hop, sw * 0.28, -sw * 0.26))
        k("arm_L", f, rot=(sw * 0.18, 0, -0.58 - max(0.0, sw) * 0.30))
        k("arm_R", f, rot=(-sw * 0.08, 0, 0.18 * sw))
        k("leg_L", f, rot=(sw * 0.45, 0, -0.20 * hop))
        k("leg_R", f, rot=(-sw * 0.45, 0, 0.20 * hop))
        k("ear_L", f, rot=(0, 0, sw * 0.20))
        k("ear_R", f, rot=(0, 0, sw * 0.20))
        k("tail_1", f, rot=(0, sw * 0.48, 0))
        k("tail_2", f, rot=(0, math.sin(t * 2.0 - 0.5) * 0.48, 0))
        face(f, happy_l=True, happy_r=True)

    # 16. FOCUS (48f): leaning determined aim stance + cute `\ /` brows!
    def anim_focus(f, u):
        t = u * 2.0 * math.pi
        p = 0.5 - 0.5 * math.cos(t)
        k("hips", f, loc=(0, -0.05 * p, 0.06 * p))
        k("spine", f, rot=(0.12 * p, 0, 0))
        k("head", f, rot=(0.08 * p, math.sin(t) * 0.16, 0.10 * p))
        k("arm_L", f, rot=(0, 0, -0.28 * p))
        k("arm_R", f, rot=(0, 0, -0.08 * p + 0.08 * math.sin(t)))
        k("tail_1", f, rot=(0, math.sin(t) * 0.28, 0))
        face(f, brow="determined" if p > 0.25 else "none")

    # 17. SHOCK (28f): sky-high startled jump + worried brows + airplane ears!
    def anim_shock(f, u):
        hop = math.sin(min(1.0, u * 1.5) * math.pi)
        sh = math.sin(u * math.pi * 6.0)
        k("hips", f, loc=(sh * 0.06, hop * 0.42, -0.08 * hop), scale=(1.0 - 0.10 * hop, 1.0 + 0.15 * hop, 1.0 - 0.10 * hop))
        k("spine", f, rot=(-0.16 * hop, 0, 0))
        k("head", f, rot=(-0.18 * hop, sh * 0.18, sh * 0.16))
        k("arm_L", f, rot=(-0.12 * hop, 0, -0.84 * hop))
        k("arm_R", f, rot=(0.08 * hop, 0, 0.18 * hop))
        k("leg_L", f, rot=(0.36 * hop, 0, -0.18 * hop))
        k("leg_R", f, rot=(-0.36 * hop, 0, 0.18 * hop))
        k("ear_L", f, rot=(-0.10 * hop, 0, 0.20 * hop))
        k("ear_R", f, rot=(-0.10 * hop, 0, -0.20 * hop))
        face(f, brow="worried" if hop > 0.15 else "none")

    anims = {
        "idle": (66, anim_idle),
        "wave": (56, anim_wave),
        "look": (72, anim_look),
        "happy": (44, anim_happy),
        "cheer": (44, anim_cheer),
        "shoot": (22, anim_shoot),
        "swap": (22, anim_swap),
        "warn": (32, anim_warn),
        "panic": (28, anim_panic),
        "cast": (50, anim_cast),
        "sad": (48, anim_sad),
        "wink": (46, anim_wink),
        "think": (56, anim_think),
        "yawn": (58, anim_yawn),
        "dance": (44, anim_dance),
        "focus": (48, anim_focus),
        "shock": (28, anim_shock),
    }
    for name in CLIP_NAMES:
        dur, fn = anims[name]
        make_clip(name, dur, fn, step=2)


def verify_glb(path):
    size_kb = os.path.getsize(path) / 1024.0
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=path)
    arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    clips = [t.name for t in arm.animation_data.nla_tracks] if arm and arm.animation_data else []
    missing = [c for c in CLIP_NAMES if c not in clips]
    req_bones = ["hat_socket", "glasses_socket", "lid_L", "lid_R", "happy_L", "happy_R", "brow_L", "brow_R"]
    missing_bones = [bn for bn in req_bones if not arm or bn not in arm.data.bones]
    total_polys = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH")
    status = "ALL OK" if not missing and not missing_bones else f"MISSING_CLIPS={missing} MISSING_BONES={missing_bones}"
    print(f"GLB VERIFY {os.path.basename(path)}: {size_kb:.1f} KB | {total_polys} polys | {len(clips)} clips | {status}")


def render_qa_sheet(glb_path):
    """Top row: 4 expression closeups (`idle`, `yawn`, `wink`, `panic`). Bottom row: 4 dramatic action poses (`happy`, `dance`, `shoot`, `cast`)."""
    os.makedirs(os.path.dirname(QA_OUT), exist_ok=True)
    clear_scene()
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1800
    scene.render.resolution_y = 980
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = QA_OUT
    scene.view_settings.view_transform = "AgX"

    world = bpy.data.worlds.new("StudioCat")
    scene.world = world
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.90, 0.86, 0.94, 1.0)
    bg.inputs["Strength"].default_value = 0.85

    def spawn_cat(x, y, z, clip, frame, z_rot_deg=0):
        bpy.ops.import_scene.gltf(filepath=glb_path)
        arm = None
        roots = [o for o in bpy.context.selected_objects if o.parent is None]
        for o in roots:
            o.rotation_mode = "XYZ"
            o.location = (x, y, z)
            o.rotation_euler = (0.0, 0.0, math.radians(z_rot_deg))
            if o.type == "ARMATURE":
                arm = o
        if arm and arm.animation_data:
            for tr in arm.animation_data.nla_tracks:
                tr.mute = (tr.name != clip)
                if tr.name == clip and tr.strips:
                    tr.strips[0].frame_start = 1 - (frame - 1)
            arm.animation_data.action = None

    xs = [-3.45, -1.15, 1.15, 3.45]
    # Top row: idle front, idle 3/4 (depth & normal-seam check!), yawn, wink
    for xp, (cname, fr, rot_d) in zip(xs, [("idle", 1, 0), ("idle", 1, 38), ("yawn", 29, 0), ("wink", 23, 0)]):
        spawn_cat(xp, 1.8, 2.55, clip=cname, frame=fr, z_rot_deg=rot_d)

    # Bottom row: panic, happy, dance, cast
    for xp, (cname, fr) in zip(xs, [("panic", 8), ("happy", 7), ("dance", 7), ("cast", 25)]):
        spawn_cat(xp, 0.0, 0.0, clip=cname, frame=fr, z_rot_deg=10 if cname != "happy" else 0)

    scene.frame_set(1)

    def add_area(name, loc, rot, energy, size, color):
        ld = bpy.data.lights.new(name, "AREA")
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = rot

    add_area("Key", (6.5, -7.2, 8.8), (math.radians(48), 0, math.radians(42)), 580, 5.5, (1.0, 0.96, 0.92))
    add_area("Fill", (-6.5, -6.5, 4.2), (math.radians(65), 0, math.radians(-42)), 140, 8.0, (0.86, 0.90, 1.0))
    add_area("Rim", (-4.0, 6.8, 6.2), (math.radians(58), 0, math.radians(-150)), 420, 7.0, (1.0, 0.88, 0.95))

    cam_d = bpy.data.cameras.new("CamQA")
    cam_d.lens = 42
    cam = bpy.data.objects.new("CamQA", cam_d)
    scene.collection.objects.link(cam)
    cam.location = (0, -13.2, 2.35)
    cam.rotation_euler = (math.radians(90), 0, 0)
    scene.camera = cam

    bpy.ops.render.render(write_still=True)
    print(f"QA SHEET RENDERED: {QA_OUT}")


def main():
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=INPUT_GLB)
    obj = next(o for o in bpy.data.objects if o.type == "MESH")
    obj.name = "cat_tripo_body"
    obj.rotation_mode = "XYZ"

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # +14% front-to-back plumpness boost (head depth/width: 0.71 -> ~0.81 round figurine!)
    obj.scale = (TARGET_HEIGHT, TARGET_HEIGHT * 1.14, TARGET_HEIGHT)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bpy.context.view_layer.update()

    verts = [obj.matrix_world @ v.co for v in obj.data.vertices]
    min_z = min(v.z for v in verts)
    foot_vs = [v for v in verts if v.z < min_z + 0.14]
    obj.location = (-(sum(v.x for v in foot_vs) / len(foot_vs)), -(sum(v.y for v in foot_vs) / len(foot_vs)), -min_z)
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)

    # Weld UV seams so skinning never rips!
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    print(f"WELDED: verts={len(obj.data.vertices)}")

    if obj.data.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    mod = obj.modifiers.new("WebDecimate", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = DECIMATE_RATIO
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=mod.name)
    if obj.data.has_custom_normals:
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    bpy.ops.object.shade_smooth()
    print(f"DECIMATED: verts={len(obj.data.vertices)} polys={len(obj.data.polygons)}")

    base_px = calibrate_textures_and_material(obj)
    crown_z, eye_front_y, eyes = measure_landmarks_and_eyes(obj, base_px)

    # Build conformal plush facial expression meshes matched to exact eye surfaces & ginger fur color!
    avg_fur = tuple((eyes["L"]["fur_srgb"][i] + eyes["R"]["fur_srgb"][i]) * 0.5 for i in range(3))
    mat_fur = make_plush_expr_mat("cat_expr_fur", avg_fur, roughness=0.72, sheen=0.18, spec=0.36)
    mat_line = make_plush_expr_mat("cat_expr_line", (0.16, 0.08, 0.06), roughness=0.30, sheen=0.05, spec=0.45)
    mat_brow = make_plush_expr_mat("cat_expr_brow", (0.55, 0.31, 0.14), roughness=0.70, sheen=0.16, spec=0.32)

    expr_meshes = []
    for side in ("L", "R"):
        for o in build_conformal_eye_cover(f"cat_lid_{side}", eyes[side], "blink", mat_fur, mat_line):
            expr_meshes.append((o, f"lid_{side}"))
        for o in build_conformal_eye_cover(f"cat_happy_{side}", eyes[side], "happy", mat_fur, mat_line):
            expr_meshes.append((o, f"happy_{side}"))
        expr_meshes.append((build_conformal_brow(f"cat_brow_{side}", eyes[side], mat_brow), f"brow_{side}"))

    arm = build_cat_armature(crown_z, eye_front_y, eyes)
    skin_body_analytical(obj, arm)
    attach_rigid_expr_meshes(arm, expr_meshes)
    build_17_animations(arm)

    os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_animations=True,
        export_nla_strips=True,
        export_skins=True,
        export_morph=False,
        export_image_format="AUTO",
    )

    verify_glb(OUT_GLB)
    render_qa_sheet(OUT_GLB)
    print("DONE: Tripo cat upgraded with conformal face rig + big 17-clip motion!")


if __name__ == "__main__":
    main()
