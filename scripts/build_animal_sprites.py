"""
PawPop 2.5D — Studio Dual Chroma-Key & Sprite Atlas Packer for All 9 Animals

Runs under Blender 5.3 bundled Python (uses `bpy.data.images` + `numpy`, zero extra deps):
  blender.exe --background --python scripts/build_animal_sprites.py -- \
    --animal dog \
    --sheet-a <path/to/sheet_a.png> \
    --sheet-b <path/to/sheet_b.png> \
    [--key auto|green|blue]

Zero-collision dual chroma-key system:
  - green (#00E040): cat, dog, bunny, penguin, fox, owl
  - blue  (#0022FF): panda (lime-green bamboo), snake (mint-jade + sakura pink), capybara (green yuzu leaf + coral blush)

Outputs:
  - public/assets/animals/<animal>-sprites.png (2048x1024 RGBA, 4 cols x 2 rows, 512x512 cells)
    Row 0 (top):    idle (0), blink (1), wave (2), happy (3)
    Row 1 (bottom): focus (4), shoot (5), panic (6), cast (7)
  - tmp_previews/<animal>_sprites_qa.png (visual QA sheet: dark checkerboard + stage backdrop + baseline line)
"""

import argparse
import os
import sys
from collections import deque
import bpy
import numpy as np

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(SCRIPT_DIR)

ANIMALS = ["cat", "dog", "bunny", "panda", "penguin", "snake", "capybara", "fox", "owl"]
BLUE_KEY_ANIMALS = {"panda", "snake", "capybara"}

CELL_SIZE = 512
COLS = 4
ROWS = 2
POSE_NAMES = ["idle", "blink", "wave", "happy", "focus", "shoot", "panic", "cast"]


def parse_args():
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser()
    parser.add_argument("--animal", required=True, choices=ANIMALS, help="Animal ID")
    parser.add_argument("--sheet-a", required=True, help="Path to Sheet A (idle, blink, wave, happy)")
    parser.add_argument("--sheet-b", required=True, help="Path to Sheet B (focus, shoot, panic, cast)")
    parser.add_argument("--key", default="auto", choices=["auto", "green", "blue"], help="Chroma key mode")
    return parser.parse_args(argv)


def resolve_key_mode(animal: str, key_arg: str) -> str:
    if key_arg == "auto":
        return "blue" if animal in BLUE_KEY_ANIMALS else "green"
    return key_arg


def load_rgba_topdown(path: str) -> np.ndarray:
    """Load an image into a (H, W, 4) float32 array [0..1] in top-to-bottom row order, exact sRGB values."""
    img = bpy.data.images.load(path, check_existing=False)
    img.colorspace_settings.name = "Non-Color"
    w, h = img.size[0], img.size[1]
    buf = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(buf)
    bpy.data.images.remove(img)
    arr = buf.reshape((h, w, 4))
    # Blender stores rows bottom-to-top -> flip so index 0 is top row
    return np.flipud(arr).copy()


def save_rgba_topdown(arr: np.ndarray, path: str) -> None:
    """Save a (H, W, 4) float32 top-to-bottom sRGB array cleanly as PNG without color management distortion."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    h, w, _ = arr.shape
    flipped = np.flipud(np.clip(arr, 0.0, 1.0)).astype(np.float32)
    out = bpy.data.images.new(name="sprite_out", width=w, height=h, alpha=True, float_buffer=False)
    out.colorspace_settings.name = "Non-Color"
    out.pixels.foreach_set(flipped.ravel())
    out.filepath_raw = path
    out.file_format = "PNG"
    out.save()
    bpy.data.images.remove(out)


def key_channels(key_mode: str):
    if key_mode == "blue":
        return 2, 0, 1  # key=B, others=R,G
    return 1, 0, 2  # key=G, others=R,B


def key_excess(rgb: np.ndarray, key_mode: str) -> np.ndarray:
    k_idx, o1_idx, o2_idx = key_channels(key_mode)
    return rgb[..., k_idx] - np.maximum(rgb[..., o1_idx], rgb[..., o2_idx])


def find_split_index(mask_fg: np.ndarray, axis: int) -> int:
    """Find the lowest foreground density row/col within the central 42%..58% band."""
    length = mask_fg.shape[axis]
    lo = int(length * 0.42)
    hi = int(length * 0.58)
    density = mask_fg.sum(axis=1 - axis)
    band = density[lo:hi]
    best_val = band.min()
    candidates = np.where(band <= best_val + 1)[0]
    return lo + int(np.median(candidates))


def split_2x2(arr: np.ndarray, key_mode: str):
    rgb = arr[..., :3]
    ex = key_excess(rgb, key_mode)
    fg_rough = ex < 0.14
    mid_y = find_split_index(fg_rough, axis=0)
    mid_x = find_split_index(fg_rough, axis=1)
    return [
        arr[0:mid_y, 0:mid_x].copy(),          # Top-Left
        arr[0:mid_y, mid_x:].copy(),           # Top-Right
        arr[mid_y:, 0:mid_x].copy(),           # Bottom-Left
        arr[mid_y:, mid_x:].copy(),            # Bottom-Right
    ], (mid_x, mid_y)


def exterior_bg_floodfill(is_bg_candidate: np.ndarray) -> np.ndarray:
    """4-connected exterior flood fill from image perimeter so interior pixels stay protected."""
    h, w = is_bg_candidate.shape
    visited = np.zeros((h, w), dtype=bool)
    q = deque()
    for x in range(w):
        if is_bg_candidate[0, x] and not visited[0, x]:
            visited[0, x] = True
            q.append((0, x))
        if is_bg_candidate[h - 1, x] and not visited[h - 1, x]:
            visited[h - 1, x] = True
            q.append((h - 1, x))
    for y in range(h):
        if is_bg_candidate[y, 0] and not visited[y, 0]:
            visited[y, 0] = True
            q.append((y, 0))
        if is_bg_candidate[y, w - 1] and not visited[y, w - 1]:
            visited[y, w - 1] = True
            q.append((y, w - 1))

    while q:
        cy, cx = q.popleft()
        if cy > 0 and is_bg_candidate[cy - 1, cx] and not visited[cy - 1, cx]:
            visited[cy - 1, cx] = True
            q.append((cy - 1, cx))
        if cy + 1 < h and is_bg_candidate[cy + 1, cx] and not visited[cy + 1, cx]:
            visited[cy + 1, cx] = True
            q.append((cy + 1, cx))
        if cx > 0 and is_bg_candidate[cy, cx - 1] and not visited[cy, cx - 1]:
            visited[cy, cx - 1] = True
            q.append((cy, cx - 1))
        if cx + 1 < w and is_bg_candidate[cy, cx + 1] and not visited[cy, cx + 1]:
            visited[cy, cx + 1] = True
            q.append((cy, cx + 1))
    return visited


def dilate_mask(mask: np.ndarray, radius: int) -> np.ndarray:
    out = mask.copy()
    for _ in range(radius):
        cur = out.copy()
        out[1:, :] |= cur[:-1, :]
        out[:-1, :] |= cur[1:, :]
        out[:, 1:] |= cur[:, :-1]
        out[:, :-1] |= cur[:, 1:]
    return out


def remove_small_specks(fg_mask: np.ndarray, min_area: int = 90) -> np.ndarray:
    """Keep only connected foreground components with area >= min_area."""
    h, w = fg_mask.shape
    visited = np.zeros((h, w), dtype=bool)
    keep = np.zeros((h, w), dtype=bool)
    ys, xs = np.where(fg_mask)
    for sy, sx in zip(ys, xs):
        if visited[sy, sx]:
            continue
        comp = []
        q = deque([(sy, sx)])
        visited[sy, sx] = True
        while q:
            cy, cx = q.popleft()
            comp.append((cy, cx))
            if cy > 0 and fg_mask[cy - 1, cx] and not visited[cy - 1, cx]:
                visited[cy - 1, cx] = True
                q.append((cy - 1, cx))
            if cy + 1 < h and fg_mask[cy + 1, cx] and not visited[cy + 1, cx]:
                visited[cy + 1, cx] = True
                q.append((cy + 1, cx))
            if cx > 0 and fg_mask[cy, cx - 1] and not visited[cy, cx - 1]:
                visited[cy, cx - 1] = True
                q.append((cy, cx - 1))
            if cx + 1 < w and fg_mask[cy, cx + 1] and not visited[cy, cx + 1]:
                visited[cy, cx + 1] = True
                q.append((cy, cx + 1))
        if len(comp) >= min_area:
            for cy, cx in comp:
                keep[cy, cx] = True
    return keep


def key_and_despill(quad: np.ndarray, key_mode: str) -> np.ndarray:
    """Dual chroma-key (green or blue) with exterior flood-fill, soft AA ramp, speck removal & despill."""
    rgb = quad[..., :3].copy()
    k_idx, o1_idx, o2_idx = key_channels(key_mode)
    ex = key_excess(rgb, key_mode)

    # Estimate backdrop color strictly from quadrant perimeter median
    border = np.concatenate([rgb[0, :], rgb[-1, :], rgb[:, 0], rgb[:, -1]], axis=0)
    bg_color = np.median(border, axis=0)
    bg_dist = np.linalg.norm(rgb - bg_color[None, None, :], axis=-1)

    # Generous exterior candidate: clear key excess OR very close to sampled chroma backdrop
    is_bg_cand = (ex > 0.045) | (bg_dist < 0.24)
    ext_bg = exterior_bg_floodfill(is_bg_cand)

    # Enclosed/shadowed chroma crevices (armpit, wrist/cheek, tail loop, scarf gap, leaf loop)
    strong_hole = (
        (ex > 0.080)
        & (rgb[..., k_idx] > rgb[..., o1_idx] + 0.055)
        & (rgb[..., k_idx] > rgb[..., o2_idx] + 0.055)
    )
    bg_region = ext_bg | strong_hole

    # Smooth edge feather band strictly around background border
    edge_zone = dilate_mask(bg_region, 5) & (~dilate_mask(~bg_region, 5))
    alpha = np.where(bg_region, 0.0, 1.0).astype(np.float32)

    # Anti-aliased soft alpha ramp across the outer 5px boundary transition
    ramp = np.clip(1.0 - (ex - 0.020) / 0.18, 0.0, 1.0)
    dist_ramp = np.clip((bg_dist - 0.14) / 0.20, 0.0, 1.0)
    soft_a = np.minimum(ramp, np.maximum(dist_ramp, (ex < 0.020).astype(np.float32)))
    alpha = np.where(edge_zone, np.minimum(alpha, soft_a), alpha)
    alpha = np.where(alpha < 0.05, 0.0, alpha)

    # Remove tiny stray isolated speckles outside the character
    fg_keep = remove_small_specks(alpha > 0.18, min_area=90)
    fg_keep_dilated = dilate_mask(fg_keep, 3)
    alpha = np.where(fg_keep_dilated, alpha, 0.0)

    # Spill decontamination on edge band + gentle interior residual clamp
    spill_zone = dilate_mask(alpha < 0.99, 6) & (alpha > 0.0)
    max_other = np.maximum(rgb[..., o1_idx], rgb[..., o2_idx])
    rgb_clean = rgb.copy()
    despilled = np.minimum(rgb_clean[..., k_idx], max_other * 0.92)
    rgb_clean[..., k_idx] = np.where(spill_zone & (ex > -0.01), despilled, rgb_clean[..., k_idx])

    # Interior residual spill clamp:
    # - green mode: clamp G <= max(R,B)*0.95 where g_ex > 0.020
    # - blue mode:  clamp B <= max(R,G)*0.96 where b_ex > 0.045 (protects cool neutral studio shading on panda fur)
    if key_mode == "blue":
        rgb_clean[..., k_idx] = np.where(
            ex > 0.045, np.minimum(rgb_clean[..., k_idx], max_other * 0.96), rgb_clean[..., k_idx]
        )
    else:
        rgb_clean[..., k_idx] = np.where(
            ex > 0.020, np.minimum(rgb_clean[..., k_idx], max_other * 0.95), rgb_clean[..., k_idx]
        )

    # Pull pure-fringe RGB toward nearest opaque neighbor (3-pass fast dilation)
    opaque = alpha > 0.92
    fringe_fill = rgb_clean.copy()
    filled = opaque.copy()
    for _ in range(3):
        unfilled = (~filled) & (alpha > 0.0)
        if not np.any(unfilled):
            break
        acc = np.zeros_like(fringe_fill)
        cnt = np.zeros(alpha.shape, dtype=np.float32)
        for dy, dx in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
            sy = slice(max(0, -dy), alpha.shape[0] - max(0, dy))
            sx = slice(max(0, -dx), alpha.shape[1] - max(0, dx))
            ty = slice(max(0, dy), alpha.shape[0] - max(0, -dy))
            tx = slice(max(0, dx), alpha.shape[1] - max(0, -dx))
            m = filled[sy, sx].astype(np.float32)
            acc[ty, tx] += fringe_fill[sy, sx] * m[..., None]
            cnt[ty, tx] += m
        can_fill = unfilled & (cnt > 0)
        fringe_fill[can_fill] = acc[can_fill] / cnt[can_fill, None]
        filled[can_fill] = True

    blend_w = np.clip((0.78 - alpha) / 0.78, 0.0, 0.85)[..., None]
    rgb_final = np.where(
        (alpha[..., None] > 0.0) & (alpha[..., None] < 0.90),
        rgb_clean * (1.0 - blend_w) + fringe_fill * blend_w,
        rgb_clean,
    )

    # Zero out RGB strictly where alpha == 0 for crisp premult-safe compression
    rgb_final = np.where(alpha[..., None] > 0.0, rgb_final, 0.0)
    return np.concatenate([rgb_final, alpha[..., None]], axis=-1).astype(np.float32)


def resize_bilinear_rgba(img: np.ndarray, new_w: int, new_h: int) -> np.ndarray:
    """Crisp premultiplied bilinear resize (prevents dark/chroma halos while shrinking/growing)."""
    src_h, src_w, _ = img.shape
    a = img[..., 3:4]
    pm = np.concatenate([img[..., :3] * a, a], axis=-1)

    ys = (np.arange(new_h, dtype=np.float32) + 0.5) * (src_h / new_h) - 0.5
    xs = (np.arange(new_w, dtype=np.float32) + 0.5) * (src_w / new_w) - 0.5
    ys = np.clip(ys, 0.0, src_h - 1.001)
    xs = np.clip(xs, 0.0, src_w - 1.001)

    y0 = np.floor(ys).astype(np.int32)
    x0 = np.floor(xs).astype(np.int32)
    wy = (ys - y0)[:, None, None]
    wx = (xs - x0)[None, :, None]

    top = pm[y0][:, x0] * (1.0 - wx) + pm[y0][:, x0 + 1] * wx
    bot = pm[y0 + 1][:, x0] * (1.0 - wx) + pm[y0 + 1][:, x0 + 1] * wx
    res = top * (1.0 - wy) + bot * wy

    out_a = res[..., 3:4]
    out_rgb = np.where(out_a > 1e-4, res[..., :3] / np.maximum(out_a, 1e-4), 0.0)
    return np.clip(np.concatenate([out_rgb, out_a], axis=-1), 0.0, 1.0).astype(np.float32)


def normalize_pose(rgba: np.ndarray, pose_name: str, baseline_y: int = 486, target_h: int = 440) -> np.ndarray:
    """Crop tightly, normalize standing height/scale, align feet to baseline, center horizontally on torso."""
    ys, xs = np.where(rgba[..., 3] > 0.22)
    if len(ys) == 0:
        raise RuntimeError(f"Pose '{pose_name}' became completely empty after chroma-keying!")
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    crop = rgba[y0:y1, x0:x1]
    ch, cw, _ = crop.shape

    scale = target_h / float(ch)
    max_w = CELL_SIZE - 44
    if cw * scale > max_w:
        scale = max_w / float(cw)
    if ch * scale > (baseline_y - 24):
        scale = (baseline_y - 24) / float(ch)

    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))
    resized = resize_bilinear_rgba(crop, nw, nh)

    # Horizontal centering using lower-torso center-of-mass (vertical slice 50%..88% of figure height)
    sl_y0 = int(nh * 0.50)
    sl_y1 = int(nh * 0.88)
    torso_alpha = (resized[sl_y0:sl_y1, :, 3] > 0.45).astype(np.float32)
    col_weights = torso_alpha.sum(axis=0)
    if col_weights.sum() > 0:
        torso_cx = float((np.arange(nw) * col_weights).sum() / col_weights.sum())
    else:
        torso_cx = nw * 0.5

    cell = np.zeros((CELL_SIZE, CELL_SIZE, 4), dtype=np.float32)
    lift = 10 if pose_name == "happy" else 0
    paste_y = baseline_y - lift - nh
    paste_x = int(round(CELL_SIZE * 0.5 - torso_cx))

    paste_x = max(8, min(CELL_SIZE - nw - 8, paste_x))
    paste_y = max(12, min(CELL_SIZE - nh - 8, paste_y))

    cell[paste_y : paste_y + nh, paste_x : paste_x + nw] = resized
    return cell


def composite_over(bg_rgb: np.ndarray, fg_rgba: np.ndarray) -> np.ndarray:
    a = fg_rgba[..., 3:4]
    out = fg_rgba[..., :3] * a + bg_rgb * (1.0 - a)
    return np.concatenate([out, np.ones((*bg_rgb.shape[:2], 1), dtype=np.float32)], axis=-1)


def make_checker(w: int, h: int, tile: int = 24) -> np.ndarray:
    yy, xx = np.indices((h, w))
    c = ((yy // tile) + (xx // tile)) % 2
    col_a = np.array([0.16, 0.12, 0.22], dtype=np.float32)
    col_b = np.array([0.28, 0.22, 0.34], dtype=np.float32)
    return np.where(c[..., None] == 0, col_a, col_b)


def build_qa_sheet(cells, animal: str, qa_out: str, bg_path: str):
    """Render side-by-side QA contact sheet: Top = dark checkerboard, Bottom = real stage backdrop."""
    thumb = 320
    pad = 12
    cols_qa = 4
    w = cols_qa * thumb + (cols_qa + 1) * pad
    h = 4 * thumb + 5 * pad + 26
    canvas = np.full((h, w, 4), [0.10, 0.08, 0.13, 1.0], dtype=np.float32)

    if os.path.exists(bg_path):
        bg_img = load_rgba_topdown(bg_path)[..., :3]
        bh, bw, _ = bg_img.shape
        side = min(bh, bw)
        sy0 = (bh - side) // 2
        sx0 = (bw - side) // 2
        bg_crop = resize_bilinear_rgba(
            np.concatenate(
                [bg_img[sy0 : sy0 + side, sx0 : sx0 + side], np.ones((side, side, 1), dtype=np.float32)],
                axis=-1,
            ),
            thumb,
            thumb,
        )[..., :3]
    else:
        bg_crop = np.full((thumb, thumb, 3), [0.22, 0.18, 0.28], dtype=np.float32)

    checker = make_checker(thumb, thumb, tile=20)

    for idx, cell in enumerate(cells):
        r = idx // 4
        c = idx % 4
        sm = resize_bilinear_rgba(cell, thumb, thumb)

        y_top = pad + r * (thumb + pad)
        x_pos = pad + c * (thumb + pad)
        canvas[y_top : y_top + thumb, x_pos : x_pos + thumb] = composite_over(checker, sm)

        bl_y = y_top + int(round(thumb * (486.0 / CELL_SIZE)))
        canvas[bl_y : bl_y + 1, x_pos : x_pos + thumb, :3] = [1.0, 0.35, 0.65]

        y_bot = pad * 3 + 26 + 2 * thumb + r * (thumb + pad)
        canvas[y_bot : y_bot + thumb, x_pos : x_pos + thumb] = composite_over(bg_crop, sm)
        bl_y2 = y_bot + int(round(thumb * (486.0 / CELL_SIZE)))
        canvas[bl_y2 : bl_y2 + 1, x_pos : x_pos + thumb, :3] = [1.0, 0.35, 0.65]

    save_rgba_topdown(canvas, qa_out)
    print(f"QA SHEET SAVED ({animal}): {qa_out} ({w}x{h})")


def main():
    args = parse_args()
    animal = args.animal
    key_mode = resolve_key_mode(animal, args.key)

    atlas_out = os.path.join(PROJECT_DIR, "public", "assets", "animals", f"{animal}-sprites.png")
    qa_out = os.path.join(PROJECT_DIR, "tmp_previews", f"{animal}_sprites_qa.png")
    bg_path = os.path.join(PROJECT_DIR, "public", "assets", "bg", f"bg-{animal}.jpg")

    print(f"Animal={animal}, key_mode={key_mode}")
    print(f"Loading Sheet A: {args.sheet_a}")
    sheet_a = load_rgba_topdown(args.sheet_a)
    print(f"  shape={sheet_a.shape}")
    quads_a, split_a = split_2x2(sheet_a, key_mode)
    print(f"  split_a={split_a}")

    print(f"Loading Sheet B: {args.sheet_b}")
    sheet_b = load_rgba_topdown(args.sheet_b)
    print(f"  shape={sheet_b.shape}")
    quads_b, split_b = split_2x2(sheet_b, key_mode)
    print(f"  split_b={split_b}")

    all_quads = quads_a + quads_b
    cells = []
    for name, q in zip(POSE_NAMES, all_quads):
        keyed = key_and_despill(q, key_mode)
        norm = normalize_pose(keyed, name)
        fg_frac = float((norm[..., 3] > 0.5).mean())
        print(f"  Pose {name:6s}: fg={fg_frac*100:.1f}%")
        cells.append(norm)

    atlas = np.zeros((ROWS * CELL_SIZE, COLS * CELL_SIZE, 4), dtype=np.float32)
    for idx, cell in enumerate(cells):
        r = idx // COLS
        c = idx % COLS
        atlas[r * CELL_SIZE : (r + 1) * CELL_SIZE, c * CELL_SIZE : (c + 1) * CELL_SIZE] = cell

    save_rgba_topdown(atlas, atlas_out)
    size_kb = os.path.getsize(atlas_out) / 1024.0
    print(f"ATLAS SAVED: {atlas_out} ({COLS*CELL_SIZE}x{ROWS*CELL_SIZE}, {size_kb:.1f} KB)")

    build_qa_sheet(cells, animal, qa_out, bg_path)


if __name__ == "__main__":
    main()
