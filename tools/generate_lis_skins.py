#!/usr/bin/env python3
"""
Generates two hair-color skin sprite sheets for Lis from assets/lis.png:
  - assets/lis_purple.png  (Cabelo Roxo: vibrant amethyst curls)
  - assets/lis_gold.png    (Mechas Douradas: natural dark curls with sunlit golden streaks)

Uses crown-seeded connected-component masking + face/arm/shirt exclusion so ONLY
Lis's dark curly hair is tinted across all 7 frames (zero bleed onto hands, arms,
eyes, face, or clothing).
"""

from collections import deque
from pathlib import Path
import numpy as np
from PIL import Image


ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
SRC_LIS = ASSETS / "lis.png"
CELL = 64


def dilate4(mask: np.ndarray) -> np.ndarray:
    p = np.pad(mask, 1, mode="constant", constant_values=False)
    return mask | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]


def dilate8(mask: np.ndarray) -> np.ndarray:
    p = np.pad(mask, 1, mode="constant", constant_values=False)
    return (
        mask
        | p[:-2, 1:-1]
        | p[2:, 1:-1]
        | p[1:-1, :-2]
        | p[1:-1, 2:]
        | p[:-2, :-2]
        | p[:-2, 2:]
        | p[2:, :-2]
        | p[2:, 2:]
    )


def detect_hair_mask(frame_rgba: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """
    Returns (hair_mask, interior_hair_mask) for a single 64x64 frame of Lis.
    """
    h, w, _ = frame_rgba.shape
    r = frame_rgba[:, :, 0].astype(np.int16)
    g = frame_rgba[:, :, 1].astype(np.int16)
    b = frame_rgba[:, :, 2].astype(np.int16)
    a = frame_rgba[:, :, 3]

    opaque = a > 128
    ys = np.where(opaque)[0]
    if len(ys) == 0:
        empty = np.zeros((h, w), dtype=bool)
        return empty, empty

    top_y = int(ys.min())
    hair_bottom_y = min(h, top_y + 21)

    yy, xx = np.mgrid[0:h, 0:w]
    in_head_band = (yy >= top_y) & (yy < hair_bottom_y)

    # Estimate head horizontal center from top 7 rows of hair
    head_xs = np.where(opaque[top_y : min(h, top_y + 7)])[1]
    head_cx = int(np.median(head_xs)) if len(head_xs) else w // 2
    in_face_col = np.abs(xx - head_cx) <= 10
    # Hair curls can flow backward during running (up to ~19px behind head center)
    in_hair_x = (xx >= head_cx - 21) & (xx <= head_cx + 15)

    lum = 0.299 * r + 0.587 * g + 0.114 * b
    is_dark_brown = (
        opaque
        & in_head_band
        & in_hair_x
        & (lum < 95)
        & (r < 120)
        & (g < 95)
        & (b < 85)
        & ((b - r) < 12)
    )

    is_skin = opaque & in_head_band & (r >= 130) & (g >= 75) & (r - b >= 35)
    face_skin = is_skin & in_face_col
    arm_hand_skin = is_skin & (~in_face_col)
    is_shirt = opaque & (b > r + 8) & (r > 60)

    # Protect eyes/brows/mouth surrounded by face skin
    skin_pad = np.pad(face_skin, 1, mode="constant", constant_values=False)
    skin_neighbors = (
        skin_pad[:-2, 1:-1].astype(np.int8)
        + skin_pad[2:, 1:-1].astype(np.int8)
        + skin_pad[1:-1, :-2].astype(np.int8)
        + skin_pad[1:-1, 2:].astype(np.int8)
        + skin_pad[:-2, :-2].astype(np.int8)
        + skin_pad[:-2, 2:].astype(np.int8)
        + skin_pad[2:, :-2].astype(np.int8)
        + skin_pad[2:, 2:].astype(np.int8)
    )
    is_face_feature = skin_neighbors >= 4

    # Exclude outlines of raised hands/arms & purple shirt collar/sleeves
    near_arm = dilate8(arm_hand_skin)
    near_shirt = dilate4(is_shirt)

    candidate = is_dark_brown & (~is_face_feature) & (~near_arm) & (~near_shirt)

    # Protect horizontal span inside the face (eyes/nose/mouth)
    for y in range(top_y + 6, min(hair_bottom_y, top_y + 19)):
        skin_xs = np.where(face_skin[y])[0]
        if len(skin_xs) >= 5:
            sx0, sx1 = int(skin_xs.min()), int(skin_xs.max())
            if sx1 - sx0 >= 4:
                candidate[y, sx0 + 1 : sx1] = False

    # Keep ONLY the 8-connected component seeded from the hair crown (top_y .. top_y + 6)
    hair_mask = np.zeros((h, w), dtype=bool)
    q = deque()
    crown_y1 = min(h, top_y + 7)
    for sy in range(top_y, crown_y1):
        for sx in range(max(0, head_cx - 12), min(w, head_cx + 13)):
            if candidate[sy, sx] and not hair_mask[sy, sx]:
                hair_mask[sy, sx] = True
                q.append((sy, sx))

    while q:
        cy, cx = q.popleft()
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dy == 0 and dx == 0:
                    continue
                ny, nx = cy + dy, cx + dx
                if 0 <= ny < h and 0 <= nx < w and candidate[ny, nx] and not hair_mask[ny, nx]:
                    hair_mask[ny, nx] = True
                    q.append((ny, nx))

    # Interior hair mask: excludes hair pixels directly touching non-hair opaque pixels (skin/shirt)
    non_hair_opaque = opaque & (~hair_mask)
    interior_hair = hair_mask & (~dilate4(non_hair_opaque))

    return hair_mask, interior_hair


def make_purple_hair(sheet_rgba: np.ndarray) -> np.ndarray:
    out = sheet_rgba.copy()
    num_frames = sheet_rgba.shape[1] // CELL

    for idx in range(num_frames):
        x0 = idx * CELL
        frame = out[:, x0 : x0 + CELL].copy()
        mask, _ = detect_hair_mask(frame)

        r = frame[:, :, 0].astype(np.float32)
        g = frame[:, :, 1].astype(np.float32)
        b = frame[:, :, 2].astype(np.float32)
        lum = np.clip((0.299 * r + 0.587 * g + 0.114 * b) / 95.0, 0.0, 1.0)

        new_r = np.clip(38 + lum * 175, 28, 228).astype(np.uint8)
        new_g = np.clip(14 + lum * 92, 10, 130).astype(np.uint8)
        new_b = np.clip(62 + lum * 190, 48, 250).astype(np.uint8)

        very_dark = mask & (lum < 0.22)
        new_r[very_dark] = 36
        new_g[very_dark] = 14
        new_b[very_dark] = 56

        frame[:, :, 0] = np.where(mask, new_r, frame[:, :, 0])
        frame[:, :, 1] = np.where(mask, new_g, frame[:, :, 1])
        frame[:, :, 2] = np.where(mask, new_b, frame[:, :, 2])
        out[:, x0 : x0 + CELL] = frame

    return out


def make_gold_streaks_hair(sheet_rgba: np.ndarray) -> np.ndarray:
    out = sheet_rgba.copy()
    num_frames = sheet_rgba.shape[1] // CELL

    for idx in range(num_frames):
        x0 = idx * CELL
        frame = out[:, x0 : x0 + CELL].copy()
        _, interior_mask = detect_hair_mask(frame)

        r = frame[:, :, 0].astype(np.float32)
        g = frame[:, :, 1].astype(np.float32)
        b = frame[:, :, 2].astype(np.float32)
        lum = np.clip((0.299 * r + 0.587 * g + 0.114 * b) / 95.0, 0.0, 1.0)

        yy, xx = np.mgrid[0:CELL, 0:CELL]
        wave = np.sin((xx * 0.65) + np.sin(yy * 0.45) * 1.4)
        # Keep golden streaks strictly inside interior curls (no collar/skin edge bleed)
        streak_mask = interior_mask & (lum >= 0.28) & (wave > 0.32)

        gold_r = np.clip(175 + lum * 80, 165, 255).astype(np.uint8)
        gold_g = np.clip(132 + lum * 86, 122, 224).astype(np.uint8)
        gold_b = np.clip(38 + lum * 68, 32, 118).astype(np.uint8)

        frame[:, :, 0] = np.where(streak_mask, gold_r, frame[:, :, 0])
        frame[:, :, 1] = np.where(streak_mask, gold_g, frame[:, :, 1])
        frame[:, :, 2] = np.where(streak_mask, gold_b, frame[:, :, 2])
        out[:, x0 : x0 + CELL] = frame

    return out


def main() -> None:
    img = Image.open(SRC_LIS).convert("RGBA")
    arr = np.array(img, dtype=np.uint8)

    purple = make_purple_hair(arr)
    gold = make_gold_streaks_hair(arr)

    Image.fromarray(purple, mode="RGBA").save(ASSETS / "lis_purple.png")
    Image.fromarray(gold, mode="RGBA").save(ASSETS / "lis_gold.png")
    print("Saved assets/lis_purple.png and assets/lis_gold.png (no glasses)")


if __name__ == "__main__":
    main()
