"""
PawPop 3D — Tripo 3D Ginger Cat Optimizer, Plush Calibrator, Auto-Rigger & 17-Clip Animator

Processes the user's raw Tripo 3D GLB (`C:\\Users\\info\\Downloads\\cute ginger cat 3d model.glb`,
24.3 MB / 501K tris / 4K PBR) into a sleek, web-ready, soft-plush rigged GLB with all 17
PawPop animation clips + identity-oriented `hat_socket` & `glasses_socket` bones:

  - public/assets/models/animal-cat.glb
  - tmp_previews/tripo_cat_rig_qa.png (top row: 4-view 360°, bottom row: 4 posed clips)

Run with:
  blender.exe --background --python scripts/rig_tripo_cat.py
"""

import math
import os
import bpy
import numpy as np
from mathutils import Vector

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
    """Crisp anti-aliased box-average downsample from 4096x4096 (or any size) into a fresh target_size image."""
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
        # Fallback nearest-strided resize
        yi = np.linspace(0, h - 1, target_size).astype(np.int32)
        xi = np.linspace(0, w - 1, target_size).astype(np.int32)
        px = px[np.ix_(yi, xi)]

    if is_normal:
        # Renormalize tangent-space normal vectors after box averaging
        n = px[..., :3] * 2.0 - 1.0
        lens = np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-6)
        px = px.copy()
        px[..., :3] = (n / lens) * 0.5 + 0.5
        px[..., 3] = 1.0

    return px.astype(np.float32)


def make_packed_image(name, arr, colorspace="sRGB"):
    """Save raw pixels cleanly to a temp PNG and pack back into Blender so glTF ALWAYS embeds real color data."""
    import tempfile
    tmp_dir = os.path.join(PROJECT_DIR, "tmp_previews", "tex_cache")
    os.makedirs(tmp_dir, exist_ok=True)
    tmp_path = os.path.join(tmp_dir, f"{name}.png")
    h, w, _ = arr.shape
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=False, float_buffer=False)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(np.clip(arr, 0.0, 1.0).astype(np.float32).ravel())
    img.filepath_raw = tmp_path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)
    reloaded = bpy.data.images.load(tmp_path, check_existing=False)
    reloaded.colorspace_settings.name = colorspace
    reloaded.pack()
    return reloaded


def calibrate_textures_and_material(obj):
    """Rebuild a spotless glTF-native Principled BSDF with crisp 1K Base Color + calibrated plush Roughness/Metallic."""
    old_mat = obj.data.materials[0]
    old_nt = old_mat.node_tree

    base_img = None
    rm_img = None
    for n in old_nt.nodes:
        if n.type == "TEX_IMAGE" and n.image is not None:
            lname = n.image.name.lower()
            if "normal" in lname or "_norm" in lname:
                continue
            elif "basecolor" in lname or "albedo" in lname or "color" in lname:
                base_img = n.image
            elif "_rm" in lname or "rough" in lname or "metal" in lname:
                rm_img = n.image

    if base_img is None or rm_img is None:
        raise RuntimeError(f"Expected basecolor and _rm images, found: {[n.image.name for n in old_nt.nodes if n.type == 'TEX_IMAGE' and n.image]}")

    b_px = downsample_4k_to_1k(base_img, TEX_SIZE, is_normal=False)
    rm_px = downsample_4k_to_1k(rm_img, TEX_SIZE, is_normal=False)

    # Luminance of sRGB basecolor detects dark glossy pupils/eyes
    lum = 0.2126 * b_px[..., 0] + 0.7152 * b_px[..., 1] + 0.0722 * b_px[..., 2]
    g_rough = rm_px[..., 1]
    b_metal = rm_px[..., 2]

    is_metal = b_metal > 0.28
    is_dark_eye = (lum < 0.14) & (~is_metal)
    is_eye_spec = (lum > 0.90) & (np.abs(b_px[..., 0] - b_px[..., 2]) < 0.06) & (~is_metal)

    # Remap fur/scarf/belly/ears to soft flocked-velvet matte [0.84 .. 0.96]
    plush_rough = np.clip(0.84 + 0.12 * g_rough, 0.84, 0.96)
    new_rough = np.where(is_metal, np.minimum(g_rough, 0.26), plush_rough)
    # Keep glossy dark pupils and bright white eye sparkles crisp and shiny!
    new_rough = np.where(is_dark_eye, np.minimum(g_rough, 0.18), new_rough)
    new_rough = np.where(is_eye_spec, np.minimum(g_rough, 0.22), new_rough)

    rm_out = np.empty_like(rm_px)
    rm_out[..., 0] = 1.0  # AO = 1.0 (clean unoccluded)
    rm_out[..., 1] = new_rough
    rm_out[..., 2] = np.where(is_metal, b_metal, 0.0)
    rm_out[..., 3] = 1.0

    packed_base = make_packed_image("cat_tripo_basecolor", b_px, colorspace="sRGB")
    packed_rm = make_packed_image("cat_tripo_rm", rm_out, colorspace="Non-Color")

    # Build a clean glTF-native shader graph (no broken seam normal map, no duplicate samplers!)
    mat = bpy.data.materials.new("cat_tripo_plush")
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (520, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (180, 0)

    tex_base = nt.nodes.new("ShaderNodeTexImage")
    tex_base.image = packed_base
    tex_base.location = (-360, 180)
    nt.links.new(tex_base.outputs["Color"], bsdf.inputs["Base Color"])

    tex_rm = nt.nodes.new("ShaderNodeTexImage")
    tex_rm.image = packed_rm
    tex_rm.location = (-360, -140)
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    sep.location = (-80, -140)
    nt.links.new(tex_rm.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.24
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.72
    if "Sheen Roughness" in bsdf.inputs:
        bsdf.inputs["Sheen Roughness"].default_value = 0.65
    if "Sheen Tint" in bsdf.inputs:
        bsdf.inputs["Sheen Tint"].default_value = (1.0, 0.91, 0.80, 1.0)

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    obj.data.materials[0] = mat

    print(
        f"CALIBRATED 1K RM: metal_px={int(is_metal.sum())} eye_dark_px={int(is_dark_eye.sum())} "
        f"rough_before={float(g_rough.mean()):.3f} rough_after={float(new_rough.mean()):.3f}"
    )


def measure_mesh_landmarks(obj):
    verts = [obj.matrix_world @ v.co for v in obj.data.vertices]
    # Crown top near center between ears (|x| < 0.22, y near center)
    crown_vs = [v.z for v in verts if abs(v.x) < 0.18 and -0.25 < v.y < 0.20]
    crown_z = max(crown_vs) if crown_vs else 1.77
    # Eye surface front (-Y) at eye band z in [1.28 .. 1.44]
    eye_vs = [v.y for v in verts if abs(v.x) < 0.34 and 1.28 <= v.z <= 1.44]
    eye_front_y = min(eye_vs) if eye_vs else -0.46
    # Bottom feet centroid
    foot_vs = [v for v in verts if v.z < 0.12]
    fx = sum(v.x for v in foot_vs) / len(foot_vs) if foot_vs else 0.0
    fy = sum(v.y for v in foot_vs) / len(foot_vs) if foot_vs else 0.0
    print(f"LANDMARKS: crown_z={crown_z:.3f} eye_front_y={eye_front_y:.3f} foot_center=({fx:.3f},{fy:.3f})")
    return crown_z, eye_front_y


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
        # Match build_animals.py: local +Y = bone length (UP), local +Z = camera-forward (-Y world), local +X = right!
        b.align_roll(Vector((0, -1, 0)))
    else:
        b.roll = 0.0
    return b


def build_cat_armature(crown_z, eye_front_y):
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

    # Ears (slight natural ~5° tilt matching Tripo mesh)
    add_bone(eb, "ear_L", (-0.34, 0.0, 1.62), (-0.52, 0.0, 1.86), parent=head)
    add_bone(eb, "ear_R", (0.30, 0.0, 1.66), (0.48, 0.0, 1.96), parent=head)

    # Arms: viewer-LEFT (arm_L) relaxed down, viewer-RIGHT (arm_R) raised waving!
    add_bone(eb, "arm_L", (-0.32, -0.02, 0.86), (-0.62, -0.04, 0.52), parent=chest)
    add_bone(eb, "arm_R", (0.30, -0.02, 0.88), (0.62, -0.04, 1.18), parent=chest)

    # Short stubby legs
    add_bone(eb, "leg_L", (-0.20, 0.0, 0.30), (-0.20, -0.04, 0.04), parent=hips)
    add_bone(eb, "leg_R", (0.20, 0.0, 0.30), (0.20, -0.04, 0.04), parent=hips)

    # Curled tail on viewer-right rear hip
    t1 = add_bone(eb, "tail_1", (0.22, 0.24, 0.36), (0.44, 0.34, 0.56), parent=hips)
    add_bone(eb, "tail_2", (0.44, 0.34, 0.56), (0.56, 0.30, 0.76), parent=t1)

    # Identity-oriented wearable sockets (roll=0 -> quat [0,0,0,1] in Three.js)
    add_bone(eb, "hat_socket", (0.0, -0.02, crown_z - 0.02), (0.0, -0.02, crown_z + 0.18), parent=head, use_deform=False, align_fwd=False)
    add_bone(eb, "glasses_socket", (0.0, eye_front_y - 0.03, 1.37), (0.0, eye_front_y - 0.03, 1.57), parent=head, use_deform=False, align_fwd=False)

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm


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


def skin_and_protect_face(mesh_obj, arm):
    """Mathematically tear-proof continuous analytical weights (welded mesh + smoothstep field + top-4 normalized!)."""
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type="ARMATURE")

    # Ensure vertex groups exist & clear any stale groups
    mesh_obj.vertex_groups.clear()
    deform_bones = [b for b in arm.data.bones if b.use_deform]
    vgs = {b.name: mesh_obj.vertex_groups.new(name=b.name) for b in deform_bones}

    arm_l_a, arm_l_b = Vector((-0.36, -0.02, 0.84)), Vector((-0.62, -0.04, 0.50))
    arm_r_a, arm_r_b = Vector((0.36, -0.02, 0.88)), Vector((0.62, -0.04, 1.18))
    tail_1_a, tail_1_b = Vector((0.26, 0.24, 0.36)), Vector((0.46, 0.34, 0.56))
    tail_2_a, tail_2_b = Vector((0.46, 0.34, 0.56)), Vector((0.58, 0.30, 0.78))

    for v in mesh_obj.data.vertices:
        p = mesh_obj.matrix_world @ v.co
        x, y, z = p.x, p.y, p.z

        # Core smooth vertical spine gradient (EVERY face/cheek/forehead vertex moves rigidly with head!)
        w_head = smoothstep(0.99, 1.11, z)
        w_chest = smoothstep(0.76, 0.90, z) * (1.0 - smoothstep(1.00, 1.12, z))
        w_spine = smoothstep(0.42, 0.56, z) * (1.0 - smoothstep(0.76, 0.92, z))
        w_hips = (1.0 - smoothstep(0.42, 0.58, z)) * smoothstep(0.18, 0.30, z)

        # Short legs below hips (widened up to z=0.36 so kicks/taps move whole stubby legs cleanly!)
        leg_mask = 1.0 - smoothstep(0.22, 0.36, z)
        w_leg_l = leg_mask * (1.0 - smoothstep(-0.04, 0.04, x))
        w_leg_r = leg_mask * smoothstep(-0.04, 0.04, x)

        # Smooth symmetric ear-tip sway (starts softly at z=1.58..1.74 so ZERO crumpled kink!)
        ear_l_mask = smoothstep(1.58, 1.74, z) * smoothstep(-0.22, -0.34, x)
        ear_r_mask = smoothstep(1.60, 1.76, z) * smoothstep(0.18, 0.30, x)
        w_ear_l = ear_l_mask * 0.65
        w_ear_r = ear_r_mask * 0.65
        w_head = max(0.0, w_head * (1.0 - max(w_ear_l, w_ear_r)))

        # Tail cleanly separated on viewer-right rear hip
        in_tail_zone = smoothstep(0.22, 0.34, x) * smoothstep(0.10, 0.22, y) * (1.0 - smoothstep(0.84, 0.94, z))
        d_t1 = point_seg_dist(p, tail_1_a, tail_1_b)
        d_t2 = point_seg_dist(p, tail_2_a, tail_2_b)
        t_mask = in_tail_zone * (1.0 - smoothstep(0.16, 0.26, min(d_t1, d_t2)))
        t_hi = smoothstep(0.50, 0.66, z)
        w_tail_1 = t_mask * (1.0 - t_hi)
        w_tail_2 = t_mask * t_hi

        # Left arm (viewer-left, relaxed down): starts smoothly from shoulder |x|>0.26
        d_al = point_seg_dist(p, arm_l_a, arm_l_b)
        al_mask = smoothstep(-0.26, -0.38, x) * (1.0 - smoothstep(0.92, 1.04, z)) * (1.0 - smoothstep(0.15, 0.26, d_al))
        w_arm_l = al_mask * (1.0 - t_mask)

        # Right arm (viewer-right, raised waving): protect merged paw-to-cheek bridge!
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

        # Attenuate core weights smoothly where appendages take over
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

        # Keep top 4 weights strictly normalized to 1.0 (zero glTF truncation warning!)
        top4 = sorted(((k, val) for k, val in raw.items() if val > 1e-4), key=lambda kv: -kv[1])[:4]
        if not top4:
            top4 = [("hips", 1.0)]
        s = sum(val for _, val in top4)
        for k, val in top4:
            vgs[k].add([v.index], val / s, "REPLACE")

    print(f"SKINNED (continuous analytical, welded, top-4 normalized): total_verts={len(mesh_obj.data.vertices)}")


def build_17_animations(arm):
    """Bake 17 lively, expressive PawPop NLA clips on verified local axes (loc: X=side, Y=hop, Z=fwd; rot: X=pitch, Y=yaw, Z=tilt; scale.Y=height!)."""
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

    def anim_idle(f, u):
        t = u * 2.0 * math.pi
        br = math.sin(t)
        sw = math.sin(t)
        sw2 = math.sin(t * 2.0)
        k("hips", f, loc=(sw * 0.035, abs(br) * 0.03, 0), rot=(0, sw * 0.06, -sw * 0.06))
        k("spine", f, rot=(br * 0.05, 0, sw * 0.06), scale=(1.0 - br * 0.03, 1.0 + br * 0.045, 1.0 - br * 0.03))
        k("chest", f, rot=(-br * 0.04, sw * 0.07, sw * 0.04))
        k("head", f, rot=(math.sin(t - 0.5) * 0.07, math.sin(t - 0.3) * 0.16, math.sin(t - 0.6) * 0.10))
        k("arm_L", f, rot=(math.sin(t - 0.3) * 0.08, 0, -0.10 - br * 0.14))
        k("arm_R", f, rot=(math.sin(t * 2.0) * 0.10, 0, sw2 * 0.22))
        k("leg_L", f, rot=(sw * 0.08, 0, -abs(sw) * 0.04))
        k("leg_R", f, rot=(-sw * 0.08, 0, abs(sw) * 0.04))
        k("ear_L", f, rot=(br * 0.06, 0, 0.12 * math.sin(t - 0.4)))
        k("ear_R", f, rot=(br * 0.06, 0, -0.12 * math.sin(t - 0.4)))
        k("tail_1", f, rot=(0, sw2 * 0.32, sw * 0.18))
        k("tail_2", f, rot=(0, math.sin(t * 2.0 - 0.6) * 0.36, math.sin(t - 0.5) * 0.20))

    def anim_wave(f, u):
        t = u * 2.0 * math.pi
        env = math.sin(u * math.pi)
        w = math.sin(t * 3.0)
        wl = math.sin(t * 3.0 - 0.5)
        k("hips", f, loc=(-0.04 * env + w * 0.02, abs(w) * 0.04 * env, 0), rot=(0, 0, -0.05 * env))
        k("spine", f, rot=(-0.04 * env, 0.08 * env, -0.08 * env), scale=(1.0 - env * 0.02, 1.0 + env * 0.04, 1.0 - env * 0.02))
        k("head", f, rot=(-0.06 * env, w * 0.16, 0.20 * env + w * 0.06))
        k("arm_R", f, rot=(w * 0.08, 0, 0.20 * w))
        k("arm_L", f, rot=(0, 0, -0.18 * env - wl * 0.10))
        k("leg_L", f, rot=(wl * 0.08 * env, 0, 0))
        k("leg_R", f, rot=(-wl * 0.08 * env, 0, 0))
        k("ear_L", f, rot=(0, 0, wl * 0.14))
        k("ear_R", f, rot=(0, 0, -wl * 0.14))
        k("tail_1", f, rot=(0, w * 0.38, w * 0.18))
        k("tail_2", f, rot=(0, wl * 0.40, 0))

    def anim_look(f, u):
        t = u * 2.0 * math.pi
        g = math.sin(t)
        gl = math.sin(t - 0.5)
        k("hips", f, loc=(g * 0.04, abs(g) * 0.02, 0))
        k("chest", f, rot=(0, g * 0.14, g * 0.05))
        k("head", f, rot=(0.06 * math.cos(t), g * 0.36, g * 0.15))
        k("arm_L", f, rot=(0, 0, -0.12 - gl * 0.12))
        k("arm_R", f, rot=(0, 0, gl * 0.18))
        k("leg_L", f, rot=(g * 0.06, 0, 0))
        k("leg_R", f, rot=(-g * 0.06, 0, 0))
        k("ear_L", f, rot=(0.10 * g, 0, gl * 0.16))
        k("ear_R", f, rot=(-0.10 * g, 0, gl * 0.16))
        k("tail_1", f, rot=(0, -gl * 0.30, 0))

    def anim_happy(f, u):
        t = u * 2.0 * math.pi
        hop = abs(math.sin(t * 2.0))
        sq = math.cos(t * 4.0) * 0.09
        w = math.sin(t * 4.0)
        wl = math.sin(t * 4.0 - 0.5)
        k("hips", f, loc=(w * 0.04, hop * 0.26, 0), rot=(0, 0, w * 0.06), scale=(1.0 + sq * 0.7, 1.0 - sq, 1.0 + sq * 0.7))
        k("spine", f, rot=(-0.06 * hop, 0, w * 0.06))
        k("head", f, rot=(-0.08 + w * 0.08, math.sin(t) * 0.18, w * 0.14))
        k("arm_L", f, rot=(-0.12, 0, -0.78 * hop - 0.14))
        k("arm_R", f, rot=(w * 0.14, 0, 0.36 * w + 0.10))
        k("leg_L", f, rot=(0.34 * hop * (1 if w >= 0 else -1), 0, -0.18 * hop))
        k("leg_R", f, rot=(-0.34 * hop * (1 if w >= 0 else -1), 0, 0.18 * hop))
        k("ear_L", f, rot=(0, 0, -hop * 0.20))
        k("ear_R", f, rot=(0, 0, hop * 0.20))
        k("tail_1", f, rot=(0, w * 0.42, 0))
        k("tail_2", f, rot=(0, wl * 0.44, 0))

    def anim_cheer(f, u):
        t = u * 2.0 * math.pi
        hop = abs(math.sin(t * 2.0))
        sq = math.cos(t * 4.0) * 0.11
        w = math.sin(t * 4.0)
        wl = math.sin(t * 4.0 - 0.5)
        k("hips", f, loc=(w * 0.05, hop * 0.36, 0), scale=(1.0 + sq * 0.8, 1.0 - sq, 1.0 + sq * 0.8))
        k("chest", f, rot=(-0.08 * hop, w * 0.12, w * 0.08))
        k("head", f, rot=(-0.12 * hop, math.sin(t) * 0.20, w * 0.16))
        k("arm_L", f, rot=(-0.16, 0, -0.92 * hop - 0.20))
        k("arm_R", f, rot=(w * 0.16, 0, 0.38 * w + 0.16))
        k("leg_L", f, rot=(0.40 * hop, 0, -0.22 * hop))
        k("leg_R", f, rot=(-0.40 * hop, 0, 0.22 * hop))
        k("ear_L", f, rot=(0, 0, -hop * 0.24))
        k("ear_R", f, rot=(0, 0, hop * 0.24))
        k("tail_1", f, rot=(0, w * 0.46, 0))
        k("tail_2", f, rot=(0, wl * 0.46, 0))

    def anim_shoot(f, u):
        if u < 0.25:
            p = -math.sin((u / 0.25) * math.pi * 0.5) * 0.55
        else:
            p = math.sin(((u - 0.25) / 0.75) * math.pi)
        hop = max(0.0, p)
        k("hips", f, loc=(0, p * 0.22, hop * 0.10), scale=(1.0 - p * 0.08, 1.0 + p * 0.12, 1.0 - p * 0.08))
        k("spine", f, rot=(0.14 * p, 0, 0))
        k("head", f, rot=(0.12 * p, math.sin(u * math.pi * 2.0) * 0.14, 0.08 * p))
        k("arm_L", f, rot=(-0.18 * hop, 0, -0.68 * hop))
        k("arm_R", f, rot=(0.18 * hop, 0, 0.38 * p))
        k("leg_L", f, rot=(-0.22 * hop, 0, 0))
        k("leg_R", f, rot=(0.26 * hop, 0, 0))
        k("tail_1", f, rot=(0, math.sin(u * math.pi * 3.0) * 0.38, 0))

    def anim_swap(f, u):
        p = math.sin(u * math.pi)
        s = math.sin(u * math.pi * 2.0)
        k("hips", f, loc=(0.05 * s, 0.12 * p, 0), rot=(0, 0.18 * s, 0))
        k("chest", f, rot=(0, -0.18 * s, 0.10 * s))
        k("head", f, rot=(-0.06 * p, 0.22 * s, 0.24 * s))
        k("arm_R", f, rot=(0, 0, 0.36 * s))
        k("arm_L", f, rot=(0, 0, -0.42 * p))
        k("leg_L", f, rot=(0.18 * s, 0, 0))
        k("leg_R", f, rot=(-0.18 * s, 0, 0))

    def anim_warn(f, u):
        t = u * 2.0 * math.pi
        sh = math.sin(t * 6.0)
        k("hips", f, loc=(sh * 0.045, abs(sh) * 0.04, 0))
        k("spine", f, rot=(0.06, 0, sh * 0.06))
        k("head", f, rot=(0.08, sh * 0.12, sh * 0.10))
        k("arm_L", f, rot=(0, 0, -0.52 + sh * 0.16))
        k("arm_R", f, rot=(0, 0, 0.26 * sh))
        k("leg_L", f, rot=(sh * 0.14, 0, 0))
        k("leg_R", f, rot=(-sh * 0.14, 0, 0))
        k("ear_L", f, rot=(-0.10, 0, 0.18))
        k("ear_R", f, rot=(-0.10, 0, -0.18))
        k("tail_1", f, rot=(0, sh * 0.36, 0))

    def anim_panic(f, u):
        t = u * 2.0 * math.pi
        sh = math.sin(t * 7.0)
        hop = abs(math.sin(t * 3.0))
        k("hips", f, loc=(sh * 0.07, hop * 0.14, 0), rot=(0, 0, sh * 0.09))
        k("spine", f, rot=(-0.06 + sh * 0.06, 0, sh * 0.07))
        k("head", f, rot=(-0.10, sh * 0.18, sh * 0.14))
        k("arm_L", f, rot=(sh * 0.18, 0, -0.78 + sh * 0.24))
        k("arm_R", f, rot=(-sh * 0.08, 0, 0.18 * sh))
        k("leg_L", f, rot=(sh * 0.28, 0, -0.14 * hop))
        k("leg_R", f, rot=(-sh * 0.28, 0, 0.14 * hop))
        k("ear_L", f, rot=(-0.10, 0, 0.20))
        k("ear_R", f, rot=(-0.10, 0, -0.20))
        k("tail_1", f, rot=(0, sh * 0.44, 0))

    def anim_cast(f, u):
        t = u * 2.0 * math.pi
        env = math.sin(u * math.pi)
        sw = math.sin(t * 2.0)
        k("hips", f, loc=(sw * 0.04, env * 0.28, 0))
        k("chest", f, rot=(-0.08 * env, sw * 0.14, sw * 0.06))
        k("head", f, rot=(-0.12 * env, -sw * 0.18, sw * 0.12))
        k("arm_L", f, rot=(-0.14 * env, 0, -0.82 * env))
        k("arm_R", f, rot=(0.14 * env, 0, 0.30 * env + sw * 0.16))
        k("leg_L", f, rot=(0.24 * env, 0, -0.10 * env))
        k("leg_R", f, rot=(0.24 * env, 0, 0.10 * env))
        k("tail_1", f, rot=(0, sw * 0.36, 0))

    def anim_sad(f, u):
        t = u * 2.0 * math.pi
        p = 0.5 - 0.5 * math.cos(t)
        k("hips", f, loc=(0, -0.05 * p, 0), scale=(1.0 + 0.04 * p, 1.0 - 0.06 * p, 1.0 + 0.04 * p))
        k("spine", f, rot=(0.14 * p, 0, 0))
        k("head", f, rot=(0.22 * p, math.sin(t) * 0.08, -0.12 * p))
        k("arm_R", f, rot=(0, 0, -0.26 * p))
        k("arm_L", f, rot=(0, 0, 0.06 * p))
        k("ear_L", f, rot=(-0.18 * p, 0, 0.28 * p))
        k("ear_R", f, rot=(-0.18 * p, 0, -0.28 * p))
        k("tail_1", f, rot=(0, math.sin(t) * 0.10, -0.18 * p))

    def anim_wink(f, u):
        env = math.sin(u * math.pi)
        w = math.sin(u * math.pi * 2.0)
        k("hips", f, loc=(0.03 * env, 0.06 * env, 0))
        k("chest", f, rot=(0, 0.12 * env, 0.06 * env))
        k("head", f, rot=(0.06 * env, 0.18 * env, 0.26 * env))
        k("arm_R", f, rot=(0.10 * env, 0, 0.34 * env + w * 0.14))
        k("arm_L", f, rot=(0, 0, -0.22 * env))
        k("leg_R", f, rot=(0.18 * env, 0, 0))
        k("tail_1", f, rot=(0, 0.36 * w, 0))

    def anim_think(f, u):
        env = math.sin(u * math.pi)
        sw = math.sin(u * math.pi * 2.0)
        k("chest", f, rot=(0.04 * env, -0.10 * env, -0.06 * env))
        k("head", f, rot=(0.10 * env, -0.22 * env, -0.24 * env))
        k("arm_R", f, rot=(0, 0, -0.18 * env))
        k("arm_L", f, rot=(0, 0, -0.32 * env))
        k("ear_L", f, rot=(0, 0, 0.18 * env))
        k("tail_1", f, rot=(0, sw * 0.26, 0))

    def anim_yawn(f, u):
        env = math.sin(u * math.pi)
        k("hips", f, loc=(0, 0.06 * env, 0), scale=(1.0 - 0.05 * env, 1.0 + 0.08 * env, 1.0 - 0.05 * env))
        k("spine", f, rot=(-0.18 * env, 0, 0))
        k("head", f, rot=(-0.22 * env, 0, 0.10 * env))
        k("arm_L", f, rot=(-0.16 * env, 0, -0.64 * env))
        k("arm_R", f, rot=(0.16 * env, 0, 0.28 * env))
        k("ear_L", f, rot=(-0.12 * env, 0, 0.16 * env))
        k("ear_R", f, rot=(-0.12 * env, 0, -0.16 * env))

    def anim_dance(f, u):
        t = u * 2.0 * math.pi
        sw = math.sin(t * 2.0)
        hop = abs(math.sin(t * 2.0))
        sq = math.cos(t * 4.0) * 0.09
        k("hips", f, loc=(sw * 0.10, hop * 0.24, 0), rot=(0, sw * 0.16, -sw * 0.10), scale=(1.0 + sq * 0.65, 1.0 - sq, 1.0 + sq * 0.65))
        k("chest", f, rot=(0, -sw * 0.16, sw * 0.14))
        k("head", f, rot=(-0.08 * hop, sw * 0.22, -sw * 0.18))
        k("arm_L", f, rot=(sw * 0.18, 0, -0.58 - max(0.0, sw) * 0.34))
        k("arm_R", f, rot=(-sw * 0.18, 0, 0.34 * sw + 0.10))
        k("leg_L", f, rot=(sw * 0.38, 0, -0.16 * hop))
        k("leg_R", f, rot=(-sw * 0.38, 0, 0.16 * hop))
        k("ear_L", f, rot=(0, 0, sw * 0.20))
        k("ear_R", f, rot=(0, 0, sw * 0.20))
        k("tail_1", f, rot=(0, sw * 0.44, 0))
        k("tail_2", f, rot=(0, math.sin(t * 2.0 - 0.5) * 0.44, 0))

    def anim_focus(f, u):
        t = u * 2.0 * math.pi
        p = 0.5 - 0.5 * math.cos(t)
        k("hips", f, loc=(0, -0.025 * p, 0.03 * p))
        k("spine", f, rot=(0.09 * p, 0, 0))
        k("head", f, rot=(0.06 * p, math.sin(t) * 0.12, 0.08 * p))
        k("arm_L", f, rot=(0, 0, -0.18 * p))
        k("arm_R", f, rot=(0, 0, -0.10 * p + 0.08 * math.sin(t)))
        k("tail_1", f, rot=(0, math.sin(t) * 0.22, 0))

    def anim_shock(f, u):
        hop = math.sin(min(1.0, u * 1.6) * math.pi)
        sh = math.sin(u * math.pi * 6.0)
        k("hips", f, loc=(sh * 0.04, hop * 0.32, -0.06 * hop), scale=(1.0 - 0.08 * hop, 1.0 + 0.12 * hop, 1.0 - 0.08 * hop))
        k("spine", f, rot=(-0.14 * hop, 0, 0))
        k("head", f, rot=(-0.16 * hop, sh * 0.14, sh * 0.12))
        k("arm_L", f, rot=(-0.10 * hop, 0, -0.78 * hop))
        k("arm_R", f, rot=(0.08 * hop, 0, 0.18 * hop))
        k("leg_L", f, rot=(0.30 * hop, 0, -0.16 * hop))
        k("leg_R", f, rot=(-0.30 * hop, 0, 0.16 * hop))
        k("ear_L", f, rot=(-0.10 * hop, 0, 0.20 * hop))
        k("ear_R", f, rot=(-0.10 * hop, 0, -0.20 * hop))

    anims = {
        "idle": (72, anim_idle),
        "wave": (60, anim_wave),
        "look": (78, anim_look),
        "happy": (48, anim_happy),
        "cheer": (48, anim_cheer),
        "shoot": (24, anim_shoot),
        "swap": (22, anim_swap),
        "warn": (36, anim_warn),
        "panic": (32, anim_panic),
        "cast": (54, anim_cast),
        "sad": (48, anim_sad),
        "wink": (44, anim_wink),
        "think": (60, anim_think),
        "yawn": (60, anim_yawn),
        "dance": (48, anim_dance),
        "focus": (48, anim_focus),
        "shock": (30, anim_shock),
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
    mesh = next((o for o in bpy.data.objects if o.type == "MESH"), None)
    polys = len(mesh.data.polygons) if mesh else 0
    hat_ok = "hat_socket" in arm.data.bones if arm else False
    gls_ok = "glasses_socket" in arm.data.bones if arm else False
    status = "ALL OK" if not missing and hat_ok and gls_ok else f"MISSING={missing} hat={hat_ok} gls={gls_ok}"
    print(f"GLB VERIFY {os.path.basename(path)}: {size_kb:.1f} KB | {polys} polys | {len(clips)} clips | {status}")


def render_qa_sheet(glb_path):
    """Render 2x4 QA sheet: Top = 360° turnaround (0/90/180/270), Bottom = idle/wave/happy/panic poses."""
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

    def spawn_cat(x, y, z_rot_deg=0, clip="idle", frame=1):
        bpy.ops.import_scene.gltf(filepath=glb_path)
        arm = None
        roots = [o for o in bpy.context.selected_objects if o.parent is None]
        for o in roots:
            o.rotation_mode = "XYZ"
            o.location = (x, y, 0.0)
            o.rotation_euler = (0.0, 0.0, math.radians(z_rot_deg))
            if o.type == "ARMATURE":
                arm = o
        if arm and arm.animation_data:
            for tr in arm.animation_data.nla_tracks:
                tr.mute = (tr.name != clip)
            arm.animation_data.action = None
        # Shift strip start to show desired frame simultaneously on frame 1 via strip frame offset
        if arm and arm.animation_data:
            for tr in arm.animation_data.nla_tracks:
                if tr.name == clip and tr.strips:
                    tr.strips[0].frame_start = 1 - (frame - 1)

    xs = [-3.45, -1.15, 1.15, 3.45]
    # Top row (slightly elevated behind): 0°, 90°, 180°, 270°
    for xp, ang in zip(xs, [0, 90, 180, 270]):
        spawn_cat(xp, 2.2, z_rot_deg=ang, clip="idle", frame=1)
        # lift top row platform look cleanly
        for o in bpy.context.selected_objects:
            if o.parent is None:
                o.location.z = 2.65

    # Bottom row: 4 PEAK-ACTION frames (f7=jump apex for happy/dance!) verifying unmistakable motion & zero tearing!
    for xp, (cname, fr) in zip(xs, [("wave", 15), ("happy", 7), ("dance", 7), ("panic", 8)]):
        spawn_cat(xp, 0.0, z_rot_deg=6 if cname != "wave" else 0, clip=cname, frame=fr)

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

    add_area("Key", (5.0, -9.0, 8.0), (math.radians(52), 0, math.radians(28)), 520, 8.0, (1.0, 0.96, 0.92))
    add_area("Fill", (-6.0, -7.0, 5.0), (math.radians(60), 0, math.radians(-40)), 300, 8.0, (0.88, 0.92, 1.0))
    add_area("Rim", (0.0, 7.0, 6.0), (math.radians(55), 0, math.radians(180)), 260, 10.0, (1.0, 0.90, 0.95))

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

    # Apply any import transform, scale uniformly to TARGET_HEIGHT (feet at Z=0), center feet X/Y
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    obj.scale = (TARGET_HEIGHT, TARGET_HEIGHT, TARGET_HEIGHT)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bpy.context.view_layer.update()

    # Keep feet cleanly grounded at Z=0 and centered
    verts = [obj.matrix_world @ v.co for v in obj.data.vertices]
    min_z = min(v.z for v in verts)
    foot_vs = [v for v in verts if v.z < min_z + 0.14]
    cx = sum(v.x for v in foot_vs) / len(foot_vs)
    cy = sum(v.y for v in foot_vs) / len(foot_vs)
    obj.location = (-cx, -cy, -min_z)
    bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)

    # Weld coincident glTF UV-seam vertices FIRST so UV seams NEVER rip during animation!
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    removed = bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    print(f"WELDED SEAM VERTS: remaining={len(obj.data.vertices)}")

    # Decimate 501K -> ~22.5K web-ready tris + clear broken split normals!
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

    # Calibrate 1K textures + velvety plush roughness
    calibrate_textures_and_material(obj)

    # Measure exact socket coordinates from decimated scaled mesh
    crown_z, eye_front_y = measure_mesh_landmarks(obj)

    # Build armature, skin smoothly, and bake 17 animations
    arm = build_cat_armature(crown_z, eye_front_y)
    skin_and_protect_face(obj, arm)
    build_17_animations(arm)

    # Export sleek game-ready GLB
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
        export_image_format="JPEG",
        export_image_quality=88,
    )

    verify_glb(OUT_GLB)
    render_qa_sheet(OUT_GLB)
    print("DONE: Tripo cat rigged, animated & QA rendered.")


if __name__ == "__main__":
    main()
