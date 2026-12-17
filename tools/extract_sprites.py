#!/usr/bin/env python3
"""
Extracts transparent 8-frame sprite sheets (512x64, 8 cells of 64x64)
for Jho, Lis (Original), and Lis's 3 skins (Com Óculos, Cabelo Roxo, Mechas Douradas)
from 'novos spristes e melhorados.jpeg' into assets/.

Frames per character (left to right):
  0: idle
  1: walk_1
  2: walk_2
  3: run
  4: dash
  5: wall_cling (wall slide / climbing wall)
  6: wall_kick (wall jump push-off)
  7: jump / celebrate
"""

from collections import deque
from pathlib import Path
import numpy as np
from PIL import Image


ROOT = Path(__file__).resolve().parent.parent
SRC_PATH = ROOT / "novos spristes e melhorados.jpeg"
ASSETS_DIR = ROOT / "assets"

CELL_W = 64
CELL_H = 64
TARGET_SPRITE_H = 52  # Crisp pixel detail in 640x360 canvas (tile=32)


def remove_background_floodfill(crop_rgb: np.ndarray) -> np.ndarray:
    """
    Flood-fills from cell borders through purple background/grid pixels,
    stopping at the dark pixel outline of the character.
    Also clears enclosed interior holes matching the background purple,
    and keeps only the largest connected foreground component (removing
    stray speed lines on dash or label text fragments).
    """
    h, w, _ = crop_rgb.shape
    r = crop_rgb[:, :, 0].astype(np.int16)
    g = crop_rgb[:, :, 1].astype(np.int16)
    b = crop_rgb[:, :, 2].astype(np.int16)

    rg = r - g
    br = b - r

    # Purple background (~53,38,73) + lighter purple grid lines (~78,65,102)
    bg_cand = (
        (r >= 32)
        & (r <= 112)
        & (g >= 20)
        & (g <= 98)
        & (b >= 48)
        & (b <= 136)
        & (br >= 8)
        & (rg >= 2)
        & (rg <= 28)
    )

    visited = np.zeros((h, w), dtype=bool)
    q = deque()

    for x in range(w):
        for y in (0, h - 1):
            if bg_cand[y, x] and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if bg_cand[y, x] and not visited[y, x]:
                visited[y, x] = True
                q.append((y, x))

    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and bg_cand[ny, nx]:
                visited[ny, nx] = True
                q.append((ny, nx))

    # Clear enclosed interior purple background holes (e.g. between arm and torso),
    # using a tight match around the exact background purple [53, 38, 73]
    # so we never touch jeans, Lis's purple shirt, or purple hair.
    strict_bg = (
        (np.abs(r - 53) <= 18)
        & (np.abs(g - 38) <= 16)
        & (np.abs(b - 73) <= 20)
        & (br >= 14)
        & (rg >= 8)
        & (rg <= 22)
    )
    unvisited_strict = strict_bg & (~visited)
    ys, xs = np.where(unvisited_strict)
    seen_hole = np.zeros((h, w), dtype=bool)
    for sy, sx in zip(ys, xs):
        if seen_hole[sy, sx]:
            continue
        comp = []
        hq = deque([(sy, sx)])
        seen_hole[sy, sx] = True
        while hq:
            cy, cx = hq.popleft()
            comp.append((cy, cx))
            for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                if 0 <= ny < h and 0 <= nx < w and not seen_hole[ny, nx] and bg_cand[ny, nx] and not visited[ny, nx]:
                    seen_hole[ny, nx] = True
                    hq.append((ny, nx))
        if len(comp) >= 12:
            c_arr = np.array([crop_rgb[py, px] for py, px in comp], dtype=np.float32)
            mean_rgb = c_arr.mean(axis=0)
            if abs(mean_rgb[0] - 55) < 16 and abs(mean_rgb[1] - 41) < 15 and abs(mean_rgb[2] - 76) < 18:
                for py, px in comp:
                    visited[py, px] = True

    # Soft defringe: 1px purple JPEG fringe bordering removed background
    padded = np.pad(visited, 1, mode="constant", constant_values=True)
    touches_bg = (
        padded[:-2, 1:-1] | padded[2:, 1:-1] | padded[1:-1, :-2] | padded[1:-1, 2:]
    )
    fringe = (~visited) & touches_bg & (br >= 10) & (rg >= 2) & (rg <= 26) & (r >= 28) & (r <= 115) & (b >= 45)
    alpha = np.where(visited | fringe, 0, 255).astype(np.uint8)

    # Keep the largest connected foreground component PLUS any nearby body part
    # (e.g. a sneaker separated by a 1px purple cuff fringe), while discarding
    # stray horizontal dash speed-lines and distant label specks.
    fg = alpha > 0
    comps = []
    seen_fg = np.zeros((h, w), dtype=bool)
    fys, fxs = np.where(fg)
    for sy, sx in zip(fys, fxs):
        if seen_fg[sy, sx]:
            continue
        comp = []
        fq = deque([(sy, sx)])
        seen_fg[sy, sx] = True
        while fq:
            cy, cx = fq.popleft()
            comp.append((cy, cx))
            for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
                if 0 <= ny < h and 0 <= nx < w and not seen_fg[ny, nx] and fg[ny, nx]:
                    seen_fg[ny, nx] = True
                    fq.append((ny, nx))
        comps.append(comp)

    comps.sort(key=len, reverse=True)
    clean_alpha = np.zeros((h, w), dtype=np.uint8)
    if comps:
        main_mask = np.zeros((h, w), dtype=bool)
        for py, px in comps[0]:
            main_mask[py, px] = True
            clean_alpha[py, px] = 255

        # Dilate main body mask by 6px so sneakers/hands close to the body are kept
        near_main = main_mask.copy()
        for _ in range(6):
            p = np.pad(near_main, 1, mode="constant", constant_values=False)
            near_main = near_main | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]

        for comp in comps[1:]:
            if len(comp) < 18:
                continue
            ys_c = [p[0] for p in comp]
            xs_c = [p[1] for p in comp]
            ch = max(ys_c) - min(ys_c) + 1
            cw = max(xs_c) - min(xs_c) + 1
            # Reject thin horizontal dash speed-lines
            if ch <= 9 and cw >= ch * 3:
                continue
            if any(near_main[py, px] for py, px in comp):
                for py, px in comp:
                    clean_alpha[py, px] = 255

    return np.dstack([crop_rgb, clean_alpha])


def extract_row(
    arr: np.ndarray,
    y0: int,
    y1: int,
    segments: list[tuple[int, int]],
    out_path: Path,
    duplicate_walk: bool = False,
) -> None:
    """
    Extracts frames from a row and packs them into an 8-frame 512x64 RGBA sheet.
    When duplicate_walk=True (7-frame skin rows with a single WALK frame),
    the WALK frame is placed in both slot 1 (walk_1) and slot 2 (walk_2) so all
    sheets share the exact same 8-frame index contract.
    """
    raw_frames = []

    for sx0, sx1 in segments:
        pad = 16
        x0 = max(0, sx0 - pad)
        x1 = min(arr.shape[1], sx1 + pad)
        crop = arr[y0:y1, x0:x1]
        rgba = remove_background_floodfill(crop)

        ys, xs = np.where(rgba[:, :, 3] > 0)
        by0, by1 = int(ys.min()), int(ys.max()) + 1
        bx0, bx1 = int(xs.min()), int(xs.max()) + 1
        raw_frames.append(rgba[by0:by1, bx0:bx1])

    if duplicate_walk:
        # [idle, walk, run, dash, wall_cling, wall_kick, jump]
        # -> [idle, walk, walk, run, dash, wall_cling, wall_kick, jump]
        frames_rgba = [raw_frames[0], raw_frames[1], raw_frames[1]] + raw_frames[2:]
    else:
        frames_rgba = raw_frames

    assert len(frames_rgba) == 8, f"Expected 8 frames for {out_path.name}, got {len(frames_rgba)}"

    # Use idle frame height (frame 0) as consistent scale reference
    ref_h = frames_rgba[0].shape[0]
    scale = TARGET_SPRITE_H / ref_h

    sheet = Image.new("RGBA", (CELL_W * 8, CELL_H), (0, 0, 0, 0))

    for idx, trimmed in enumerate(frames_rgba):
        th, tw, _ = trimmed.shape
        nw = max(1, int(round(tw * scale)))
        nh = max(1, int(round(th * scale)))
        if nw > CELL_W - 2:
            ratio = (CELL_W - 2) / nw
            nw = CELL_W - 2
            nh = max(1, int(round(nh * ratio)))
        if nh > CELL_H - 2:
            ratio = (CELL_H - 2) / nh
            nh = CELL_H - 2
            nw = max(1, int(round(nw * ratio)))

        pil_frame = Image.fromarray(trimmed, mode="RGBA")
        resized = pil_frame.resize((nw, nh), Image.Resampling.LANCZOS)
        r_arr = np.array(resized)
        r_arr[:, :, 3] = np.where(r_arr[:, :, 3] >= 128, 255, 0).astype(np.uint8)
        crisp = Image.fromarray(r_arr, mode="RGBA")

        ox = idx * CELL_W + (CELL_W - nw) // 2
        oy = CELL_H - nh - 1
        sheet.paste(crisp, (ox, oy), crisp)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path)
    print(f"Saved {out_path} ({sheet.size[0]}x{sheet.size[1]}), ref_h={ref_h}, scale={scale:.4f}")


def main() -> None:
    img = Image.open(SRC_PATH).convert("RGB")
    arr = np.array(img, dtype=np.uint8)

    # Row 1: Jho (8 frames: idle, walk1, walk2, run, dash, wall_cling, wall_kick, jump)
    jho_segments = [
        (124, 207), (379, 473), (629, 736), (882, 1029),
        (1132, 1312), (1440, 1565), (1686, 1853), (1966, 2117),
    ]
    # Row 2: Lis Base / Original (8 frames)
    lis_segments = [
        (109, 227), (365, 494), (609, 737), (885, 1036),
        (1126, 1312), (1430, 1565), (1686, 1854), (1966, 2116),
    ]
    # Rows 3..5: Lis Skins (7 frames: idle, walk, run, dash, wall_cling, wall_kick, jump)
    skin_segments = [
        (113, 220), (370, 476), (618, 758), (872, 1046),
        (1165, 1304), (1430, 1580), (1704, 1852),
    ]

    extract_row(arr, 80, 299, jho_segments, ASSETS_DIR / "jho.png", duplicate_walk=False)
    extract_row(arr, 400, 602, lis_segments, ASSETS_DIR / "lis.png", duplicate_walk=False)
    extract_row(arr, 696, 899, skin_segments, ASSETS_DIR / "lis_glasses.png", duplicate_walk=True)
    extract_row(arr, 992, 1194, skin_segments, ASSETS_DIR / "lis_purple.png", duplicate_walk=True)
    extract_row(arr, 1280, 1482, skin_segments, ASSETS_DIR / "lis_gold.png", duplicate_walk=True)

    extract_kiss_sheet()


def extract_kiss_sheet() -> None:
    """
    Extracts the 4 hugging/kissing couple sprites (1 per Lis skin: default, glasses, purple, gold)
    from 'prites beijo.jpeg' into a crisp high-res 512x128 sheet (4 cells of 128x128)
    so the victory zoom-in stays razor-sharp.
    """
    kiss_src = ROOT / "prites beijo.jpeg"
    if not kiss_src.exists():
        print("Skipping kiss sheet: prites beijo.jpeg not found")
        return

    img = Image.open(kiss_src).convert("RGB")
    arr = np.array(img, dtype=np.uint8)

    kiss_segments = [
        (161, 618),
        (818, 1264),
        (1454, 1909),
        (2110, 2559),
    ]
    cell_w, cell_h = 128, 128
    target_h = 116
    sheet = Image.new("RGBA", (cell_w * 4, cell_h), (0, 0, 0, 0))

    raw_frames = []
    for sx0, sx1 in kiss_segments:
        pad = 24
        x0 = max(0, sx0 - pad)
        x1 = min(arr.shape[1], sx1 + pad)
        crop = arr[435:1360, x0:x1]
        rgba = remove_background_floodfill(crop)

        ys, xs = np.where(rgba[:, :, 3] > 0)
        by0, by1 = int(ys.min()), int(ys.max()) + 1
        bx0, bx1 = int(xs.min()), int(xs.max()) + 1
        raw_frames.append(rgba[by0:by1, bx0:bx1])

    ref_h = raw_frames[0].shape[0]
    scale = target_h / ref_h

    for idx, trimmed in enumerate(raw_frames):
        th, tw, _ = trimmed.shape
        nw = max(1, int(round(tw * scale)))
        nh = max(1, int(round(th * scale)))
        if nw > cell_w - 4:
            ratio = (cell_w - 4) / nw
            nw = cell_w - 4
            nh = max(1, int(round(nh * ratio)))
        if nh > cell_h - 4:
            ratio = (cell_h - 4) / nh
            nh = cell_h - 4
            nw = max(1, int(round(nw * ratio)))

        pil_frame = Image.fromarray(trimmed, mode="RGBA")
        resized = pil_frame.resize((nw, nh), Image.Resampling.LANCZOS)
        r_arr = np.array(resized)
        r_arr[:, :, 3] = np.where(r_arr[:, :, 3] >= 128, 255, 0).astype(np.uint8)
        crisp = Image.fromarray(r_arr, mode="RGBA")

        ox = idx * cell_w + (cell_w - nw) // 2
        oy = cell_h - nh - 1
        sheet.paste(crisp, (ox, oy), crisp)

    out_path = ASSETS_DIR / "kiss.png"
    sheet.save(out_path)
    print(f"Saved {out_path} ({sheet.size[0]}x{sheet.size[1]}), ref_h={ref_h}, scale={scale:.4f}")


if __name__ == "__main__":
    main()
