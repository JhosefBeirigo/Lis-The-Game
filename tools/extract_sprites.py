#!/usr/bin/env python3
"""
Extracts transparent 7-frame sprite sheets for Jho and Lis
from 'sprites de movimento.jpeg' into assets/jho.png and assets/lis.png.

Frames per character (left to right):
  0: idle
  1: walk_1
  2: walk_2
  3: walk_3
  4: run_1
  5: run_2
  6: jump / celebrate
"""

from collections import deque
from pathlib import Path
import numpy as np
from PIL import Image


ROOT = Path(__file__).resolve().parent.parent
SRC_PATH = ROOT / "sprites de movimento.jpeg"
ASSETS_DIR = ROOT / "assets"

CELL_W = 64
CELL_H = 64
TARGET_SPRITE_H = 52  # Tall enough for crisp pixel detail in 640x360 canvas (tile=32)


def remove_background_floodfill(crop_rgb: np.ndarray) -> np.ndarray:
    """
    Flood-fills from cell borders through background/grid/shadow pixels,
    stopping at the dark pixel outline of the character.
    Also clears enclosed interior holes matching pure purple background.
    """
    h, w, _ = crop_rgb.shape
    r = crop_rgb[:, :, 0].astype(np.int16)
    g = crop_rgb[:, :, 1].astype(np.int16)
    b = crop_rgb[:, :, 2].astype(np.int16)

    # Vectorized bg candidate mask
    rg = r - g
    br = b - r
    bg_cand = (
        ((br >= 8) & (rg >= 3) & (rg <= 24) & (r >= 30) & (r <= 125) & (g >= 22) & (g <= 112) & (b >= 45) & (b <= 155))
        | ((br >= 12) & (rg >= 0) & (rg <= 26) & (r >= 38) & (r <= 130) & (g >= 28) & (g <= 118) & (b >= 52) & (b <= 160))
    )

    # Also treat the floor shadow ellipse as removable ONLY when connected to outside bg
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

    # Clear enclosed interior purple grid holes (e.g. between arm and torso),
    # using a stricter match around the exact background purple [63, 51, 87]
    # so we never touch jeans or Lis's purple shirt.
    strict_bg = (
        (np.abs(r - 63) <= 22)
        & (np.abs(g - 51) <= 20)
        & (np.abs(b - 87) <= 24)
        & (br >= 15)
        & (rg >= 6)
        & (rg <= 20)
    )
    # Find connected components of strict_bg not yet visited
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
        # Only remove clearly background-sized holes (>= 12 px) whose mean color is close to bg
        if len(comp) >= 12:
            c_arr = np.array([crop_rgb[py, px] for py, px in comp], dtype=np.float32)
            mean_rgb = c_arr.mean(axis=0)
            if abs(mean_rgb[0] - 66) < 18 and abs(mean_rgb[1] - 54) < 16 and abs(mean_rgb[2] - 90) < 20:
                for py, px in comp:
                    visited[py, px] = True

    # Soft defringe: 1px purple JPEG fringe immediately bordering removed background
    # where pixel is still noticeably purple-ish and not part of dark outline
    fringe = np.zeros((h, w), dtype=bool)
    padded = np.pad(visited, 1, mode="constant", constant_values=True)
    touches_bg = (
        padded[:-2, 1:-1] | padded[2:, 1:-1] | padded[1:-1, :-2] | padded[1:-1, 2:]
    )
    fringe = (~visited) & touches_bg & (br >= 10) & (rg >= 2) & (rg <= 24) & (r >= 30) & (b >= 45)
    alpha = np.where(visited | fringe, 0, 255).astype(np.uint8)

    # Keep only the largest connected foreground component (eliminates any stray shadow specks)
    fg = alpha > 0
    best_comp = []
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
        if len(comp) > len(best_comp):
            best_comp = comp

    clean_alpha = np.zeros((h, w), dtype=np.uint8)
    for py, px in best_comp:
        clean_alpha[py, px] = 255

    rgba = np.dstack([crop_rgb, clean_alpha])
    return rgba


def extract_row(arr: np.ndarray, y0: int, y1: int, segments: list[tuple[int, int]], out_path: Path) -> None:
    frames_rgba = []

    for sx0, sx1 in segments:
        pad = 24
        x0 = max(0, sx0 - pad)
        x1 = min(arr.shape[1], sx1 + pad)
        crop = arr[y0:y1, x0:x1]
        rgba = remove_background_floodfill(crop)

        # Trim tight bounding box of opaque pixels
        ys, xs = np.where(rgba[:, :, 3] > 0)
        by0, by1 = int(ys.min()), int(ys.max()) + 1
        bx0, bx1 = int(xs.min()), int(xs.max()) + 1
        trimmed = rgba[by0:by1, bx0:bx1]
        frames_rgba.append(trimmed)

    # Use idle frame height (frame 0) as consistent scale reference for all 7 frames
    ref_h = frames_rgba[0].shape[0]
    scale = TARGET_SPRITE_H / ref_h

    sheet = Image.new("RGBA", (CELL_W * len(frames_rgba), CELL_H), (0, 0, 0, 0))

    for idx, trimmed in enumerate(frames_rgba):
        th, tw, _ = trimmed.shape
        nw = max(1, int(round(tw * scale)))
        nh = max(1, int(round(th * scale)))
        # Ensure it fits within CELL_W x CELL_H
        if nw > CELL_W - 2:
            ratio = (CELL_W - 2) / nw
            nw = CELL_W - 2
            nh = max(1, int(round(nh * ratio)))
        if nh > CELL_H - 2:
            ratio = (CELL_H - 2) / nh
            nh = CELL_H - 2
            nw = max(1, int(round(nw * ratio)))

        pil_frame = Image.fromarray(trimmed, mode="RGBA")
        # Downscale cleanly; alpha threshold keeps crisp pixel edges
        resized = pil_frame.resize((nw, nh), Image.Resampling.LANCZOS)
        r_arr = np.array(resized)
        r_arr[:, :, 3] = np.where(r_arr[:, :, 3] >= 128, 255, 0).astype(np.uint8)
        crisp = Image.fromarray(r_arr, mode="RGBA")

        # Anchor horizontally centered, feet aligned flush to bottom (y = CELL_H - 1)
        ox = idx * CELL_W + (CELL_W - nw) // 2
        oy = CELL_H - nh - 1
        sheet.paste(crisp, (ox, oy), crisp)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path)
    print(f"Saved {out_path} ({sheet.size[0]}x{sheet.size[1]}), ref_h={ref_h}, scale={scale:.4f}")


def main() -> None:
    img = Image.open(SRC_PATH).convert("RGB")
    arr = np.array(img, dtype=np.uint8)

    jho_segments = [
        (175, 347), (485, 657), (781, 998), (1097, 1328),
        (1409, 1754), (1826, 2177), (2232, 2571),
    ]
    lis_segments = [
        (155, 366), (469, 683), (779, 1002), (1097, 1329),
        (1426, 1748), (1829, 2161), (2240, 2571),
    ]

    extract_row(arr, 170, 750, jho_segments, ASSETS_DIR / "jho.png")
    extract_row(arr, 910, 1480, lis_segments, ASSETS_DIR / "lis.png")


if __name__ == "__main__":
    main()
