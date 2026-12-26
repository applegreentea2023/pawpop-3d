"""
PawPop 3D — Wearable 3D Accessories Builder (Blender 5.3.1)

Exports 4 cute LDR-safe GLBs centered on (0,0,0) facing -Y (Three.js +Z forward, +Y up):
  - acc-santa_hat.glb
  - acc-sunglasses.glb
  - acc-wizard_hat.glb
  - acc-ribbon.glb
And renders a fitting QA preview (tmp_previews/accessories_preview.png) on real animal rigs!
"""

import os
import sys
import math
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(SCRIPT_DIR)
MODELS_DIR = os.path.join(PROJECT_DIR, "public", "assets", "models")
PREVIEW_PATH = os.path.join(PROJECT_DIR, "tmp_previews", "accessories_preview.png")

os.makedirs(MODELS_DIR, exist_ok=True)
os.makedirs(os.path.dirname(PREVIEW_PATH), exist_ok=True)

sys.path.insert(0, SCRIPT_DIR)
from build_animals import (
    clear_scene,
    hex_to_rgba,
    make_plush_mat,
    make_glossy_mat,
    make_metal_mat,
    make_uv_sphere,
    make_rounded_capsule_tube,
    make_bow,
    make_star_clip,
    create_mesh_obj,
)


def build_santa_hat():
    mat_red = make_plush_mat("acc_santa_red", "#e02848", roughness=0.72, sheen=0.86, sheen_tint_hex="#ffd6de")
    mat_white = make_plush_mat("acc_santa_white", "#fbf7f4", roughness=0.88, sheen=0.92, sheen_tint_hex="#ffffff")
    objs = []
    # Compact raised white brim sits cleanly BETWEEN cat/fox/dog ears!
    bz = 0.135
    brim_pts = [(math.cos(a) * 0.20, math.sin(a) * 0.20, bz) for a in [2 * math.pi * i / 28 for i in range(29)]]
    objs.append(make_rounded_capsule_tube("santa_brim", brim_pts, [0.068] * 29, mat_white, segs=14, smooth_subdiv=1, cap_rings=0, closed=True))
    cone_pts = [
        (0.0, 0.0, bz + 0.03),
        (0.04, -0.04, bz + 0.24),
        (0.18, -0.10, bz + 0.44),
        (0.36, -0.16, bz + 0.42),
        (0.46, -0.22, bz + 0.26),
    ]
    objs.append(make_rounded_capsule_tube("santa_cone", cone_pts, [0.195, 0.16, 0.12, 0.082, 0.052], mat_red, segs=24, smooth_subdiv=4, cap_rings=5))
    objs.append(make_uv_sphere("santa_pom", (0.48, -0.24, bz + 0.18), (0.145, 0.145, 0.145), mat_white, segs=18, rings=14))
    return objs


def build_sunglasses():
    mat_gold = make_metal_mat("acc_sun_gold", "#f5c445", roughness=0.20, metallic=0.90)
    mat_lens = make_glossy_mat("acc_sun_lens", "#140e24", roughness=0.07, metallic=0.18, coat=1.0)
    mat_gleam = make_glossy_mat("acc_sun_gleam", "#f2ebff", roughness=0.08, emit_hex="#f2ebff", emit_str=0.20)
    objs = []
    # Positioned generously forward (-0.17 in Blender -Y -> +Z in Three.js) so opaque lenses clear ALL eyeballs!
    fy = -0.17
    fz = 0.045
    for side, sgn in [("L", -1.0), ("R", 1.0)]:
        cx = sgn * 0.205
        ring_pts = [(cx + math.cos(a) * 0.152, fy, fz + math.sin(a) * 0.122) for a in [2 * math.pi * i / 24 for i in range(25)]]
        objs.append(make_rounded_capsule_tube(f"sun_frame_{side}", ring_pts, [0.025] * 25, mat_gold, segs=10, smooth_subdiv=1, cap_rings=0, closed=True))
        objs.append(make_uv_sphere(f"sun_lens_{side}", (cx, fy + 0.002, fz), (0.148, 0.042, 0.118), mat_lens, segs=22, rings=14))
        gleam_pts = [(cx - 0.072, fy - 0.042, fz + 0.045), (cx - 0.015, fy - 0.042, fz - 0.045)]
        objs.append(make_rounded_capsule_tube(f"sun_gleam_{side}", gleam_pts, [0.012, 0.009], mat_gleam, segs=8, smooth_subdiv=1, cap_rings=2))
        objs.append(make_rounded_capsule_tube(f"sun_arm_{side}", [(cx + sgn * 0.150, fy + 0.02, fz + 0.02), (cx + sgn * 0.26, fy + 0.44, fz + 0.02)],
                                              [0.014, 0.012], mat_gold, segs=8, smooth_subdiv=1, cap_rings=2))
    objs.append(make_rounded_capsule_tube("sun_bridge", [(-0.055, fy - 0.010, fz + 0.032), (0.0, fy - 0.028, fz + 0.050), (0.055, fy - 0.010, fz + 0.032)],
                                          [0.019, 0.020, 0.019], mat_gold, segs=8, smooth_subdiv=2, cap_rings=2))
    return objs


def build_wizard_hat():
    mat_hat = make_plush_mat("acc_wiz_hat", "#35267a", roughness=0.68, sheen=0.78, sheen_tint_hex="#b5a8ff")
    mat_band = make_plush_mat("acc_wiz_band", "#ff4f9e", roughness=0.45, sheen=0.6)
    mat_gold = make_metal_mat("acc_wiz_gold", "#ffd24d")
    objs = []
    # Raised +0.065 so wide brim cleanly clears Capybara/Cat/Dog round ears!
    bz = 0.075
    brim_pts = [(math.cos(a) * 0.48, math.sin(a) * 0.44, bz + math.cos(a * 2.0) * 0.022) for a in [2 * math.pi * i / 32 for i in range(33)]]
    objs.append(make_rounded_capsule_tube("wiz_brim", brim_pts, [0.052] * 33, mat_hat, segs=12, smooth_subdiv=1, cap_rings=0, closed=True))
    objs.append(make_uv_sphere("wiz_brim_disc", (0, 0, bz - 0.005), (0.48, 0.44, 0.034), mat_hat, segs=32, rings=10))
    cone_pts = [
        (0.0, 0.0, bz + 0.03),
        (-0.02, 0.02, bz + 0.27),
        (-0.08, 0.06, bz + 0.52),
        (-0.18, 0.12, bz + 0.76),
        (-0.30, 0.18, bz + 0.88),
    ]
    objs.append(make_rounded_capsule_tube("wiz_cone", cone_pts, [0.33, 0.25, 0.17, 0.095, 0.028], mat_hat, segs=24, smooth_subdiv=4, cap_rings=4))
    band_pts = [(math.cos(a) * 0.335, math.sin(a) * 0.325, bz + 0.105) for a in [2 * math.pi * i / 28 for i in range(29)]]
    objs.append(make_rounded_capsule_tube("wiz_band", band_pts, [0.044] * 29, mat_band, segs=10, smooth_subdiv=1, cap_rings=0, closed=True))
    objs.append(make_uv_sphere("wiz_buckle", (0, -0.365, bz + 0.105), (0.072, 0.026, 0.062), mat_gold, segs=12, rings=8))
    objs.append(make_star_clip("wiz_star1", (0.12, -0.25, bz + 0.33), (0.28, 0.2, 0.3), mat_gold, "none"))
    objs.append(make_star_clip("wiz_star2", (-0.18, -0.17, bz + 0.55), (0.32, -0.22, -0.25), mat_gold, "none"))
    objs.append(make_star_clip("wiz_star3", (-0.02, -0.20, bz + 0.47), (0.25, 0.1, 0.05), mat_gold, "none"))
    return objs


def build_ribbon():
    mat_rib = make_plush_mat("acc_rib_pink", "#ff6ea8", roughness=0.36, sheen=0.62, coat=0.38)
    mat_pearl = make_glossy_mat("acc_rib_pearl", "#fff8fc", roughness=0.08, coat=1.0)
    # Big satin double-loop bow perched prominently forward-high!
    objs = make_bow("acc_ribbon", (0.0, -0.22, 0.22), (0.12, 0.0, -0.06), mat_rib, mat_pearl, "none")
    center = Vector((0.0, -0.22, 0.22))
    scale_f = 1.65
    for o in objs:
        offset = Vector(o.location) - center
        o.location = center + offset * scale_f
        o.scale = (scale_f, scale_f, scale_f)
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return objs


ACCESSORIES = {
    "santa_hat": build_santa_hat,
    "sunglasses": build_sunglasses,
    "wizard_hat": build_wizard_hat,
    "ribbon": build_ribbon,
}


def export_all_accessories():
    for acc_id, builder in ACCESSORIES.items():
        clear_scene()
        objs = builder()
        # Bake EVERY object's location/rotation/scale into root-space vertices so
        # sibling meshes never collapse onto (0,0,0) when re-imported or mounted.
        bpy.ops.object.select_all(action="DESELECT")
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        out_path = os.path.join(MODELS_DIR, f"acc-{acc_id}.glb")
        bpy.ops.export_scene.gltf(
            filepath=out_path,
            export_format="GLB",
            use_selection=True,
            export_yup=True,
            export_apply=True,
            export_morph=False,
        )
        size_kb = os.path.getsize(out_path) / 1024.0
        print(f"ACC EXPORTED {os.path.basename(out_path)}: {size_kb:.1f} KB")


def render_accessories_preview():
    pairs = [
        ("cat", "santa_hat", "hat_socket", True),
        ("dog", "sunglasses", "glasses_socket", False),
        ("capybara", "wizard_hat", "hat_socket", True),
        ("owl", "ribbon", "hat_socket", False),
    ]
    clear_scene()
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.fps = 30
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 760
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = PREVIEW_PATH
    scene.view_settings.view_transform = "AgX"

    world = bpy.data.worlds.new("StudioAcc")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = hex_to_rgba("#eee6f5")
    bg.inputs["Strength"].default_value = 0.85

    mat_floor = make_plush_mat("floor_acc", "#dfd4e8", roughness=0.55, sheen=0.2)
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=30.0)
    create_mesh_obj("studio_floor_acc", bm, mat_floor)

    spacing = 2.6
    start_x = -spacing * (len(pairs) - 1) * 0.5
    for idx, (aid, acc_id, sock_name, hide_prop) in enumerate(pairs):
        bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS_DIR, f"animal-{aid}.glb"))
        x_pos = start_x + idx * spacing
        arm_obj = None
        for o in bpy.context.selected_objects:
            if o.parent is None:
                o.location = (x_pos, 0, 0)
                o.rotation_euler = (0, 0, -0.18 if idx < 2 else 0.18)
            if o.type == "ARMATURE":
                arm_obj = o
                if o.animation_data:
                    for tr in o.animation_data.nla_tracks:
                        tr.mute = (tr.name != "idle")
                    o.animation_data.action = None
        bpy.context.view_layer.update()
        scene.frame_set(1)
        if arm_obj and sock_name in arm_obj.pose.bones:
            if hide_prop and "prop_top" in arm_obj.pose.bones:
                arm_obj.pose.bones["prop_top"].scale = (0.001, 0.001, 0.001)
                bpy.context.view_layer.update()
            sock_world = arm_obj.matrix_world @ arm_obj.pose.bones[sock_name].head
            bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS_DIR, f"acc-{acc_id}.glb"))
            for ao in bpy.context.selected_objects:
                if ao.parent is None:
                    ao.location = sock_world
                    ao.rotation_euler = (0, 0, -0.18 if idx < 2 else 0.18)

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

    cam_d = bpy.data.cameras.new("CamAcc")
    cam_d.lens = 40
    cam = bpy.data.objects.new("CamAcc", cam_d)
    scene.collection.objects.link(cam)
    cam.location = (0, -14.8, 2.35)
    cam.rotation_euler = (math.radians(83.5), 0, 0)
    scene.camera = cam

    bpy.ops.render.render(write_still=True)
    print(f"ACCESSORIES PREVIEW RENDERED: {PREVIEW_PATH}")


if __name__ == "__main__":
    export_all_accessories()
    render_accessories_preview()
    print("DONE: All 4 accessories exported + preview rendered.")
