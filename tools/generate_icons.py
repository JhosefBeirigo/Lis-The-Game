#!/usr/bin/env python3
"""
Generates crisp pixel-art PWA / Android launcher icons (192x192, 512x512, 180x180)
featuring Jho and Lis with a glowing pixel heart from assets/jho.png and assets/lis.png.
"""

from pathlib import Path
from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"

HEART_GRID = [
    ".XX.XX.",
    "XXXXXXX",
    "XXXXXXX",
    ".XXXXX.",
    "..XXX..",
    "...X...",
]


def draw_pixel_heart(img: Image.Image, cx: int, cy: int, scale: int) -> None:
    draw = ImageDraw.Draw(img)
    w = len(HEART_GRID[0]) * scale
    h = len(HEART_GRID) * scale
    ox = cx - w // 2
    oy = cy - h // 2

    # Dark outline
    pad = max(2, scale // 4)
    for r, row in enumerate(HEART_GRID):
        for c, ch in enumerate(row):
            if ch == "X":
                draw.rectangle(
                    [ox + c * scale - pad, oy + r * scale - pad, ox + (c + 1) * scale + pad, oy + (r + 1) * scale + pad],
                    fill=(42, 12, 38, 255),
                )
    # Vibrant pink fill
    for r, row in enumerate(HEART_GRID):
        for c, ch in enumerate(row):
            if ch == "X":
                draw.rectangle(
                    [ox + c * scale, oy + r * scale, ox + (c + 1) * scale, oy + (r + 1) * scale],
                    fill=(255, 68, 138, 255),
                )
    # Specular highlight pixel
    draw.rectangle(
        [ox + scale, oy + scale, ox + 2 * scale, oy + 2 * scale],
        fill=(255, 224, 238, 255),
    )


def build_base_icon(size: int = 512) -> Image.Image:
    icon = Image.new("RGBA", (size, size), (20, 13, 42, 255))
    draw = ImageDraw.Draw(icon)

    # Twilight vertical gradient background
    top = (36, 24, 78)
    mid = (92, 46, 122)
    bot = (218, 92, 128)
    for y in range(size):
        t = y / max(1, size - 1)
        if t < 0.6:
            k = t / 0.6
            rgb = tuple(int(top[i] + (mid[i] - top[i]) * k) for i in range(3))
        else:
            k = (t - 0.6) / 0.4
            rgb = tuple(int(mid[i] + (bot[i] - mid[i]) * k) for i in range(3))
        draw.line([(0, y), (size, y)], fill=rgb + (255,))

    # Pixel ground strip at bottom
    ground_y = int(size * 0.78)
    draw.rectangle([0, ground_y, size, size], fill=(64, 41, 76, 255))
    draw.rectangle([0, ground_y, size, ground_y + int(size * 0.045)], fill=(255, 112, 166, 255))
    draw.rectangle([0, ground_y, size, ground_y + int(size * 0.016)], fill=(255, 184, 212, 255))

    # Load idle frames (index 0) for Jho and Lis facing each other
    jho_sheet = Image.open(ASSETS / "jho.png").convert("RGBA")
    lis_sheet = Image.open(ASSETS / "lis.png").convert("RGBA")

    jho_idle = jho_sheet.crop((0, 0, 64, 64))
    lis_idle = lis_sheet.crop((0, 0, 64, 64)).transpose(Image.Transpose.FLIP_LEFT_RIGHT)

    sprite_size = int(size * 0.56)
    jho_big = jho_idle.resize((sprite_size, sprite_size), Image.Resampling.NEAREST)
    lis_big = lis_idle.resize((sprite_size, sprite_size), Image.Resampling.NEAREST)

    foot_y = ground_y + int(size * 0.01)
    icon.alpha_composite(jho_big, (int(size * 0.04), foot_y - sprite_size))
    icon.alpha_composite(lis_big, (size - sprite_size - int(size * 0.04), foot_y - sprite_size))

    # Glowing pixel heart centered above Jho & Lis
    draw_pixel_heart(icon, size // 2, int(size * 0.25), max(4, size // 28))

    # Subtle arcade frame border
    b = max(4, size // 42)
    draw.rectangle([b, b, size - b, size - b], outline=(255, 166, 201, 180), width=max(3, size // 64))

    return icon


def main() -> None:
    base = build_base_icon(512)
    base.save(ASSETS / "icon-512.png")
    base.resize((192, 192), Image.Resampling.LANCZOS).save(ASSETS / "icon-192.png")
    base.resize((180, 180), Image.Resampling.LANCZOS).save(ASSETS / "apple-touch-icon.png")
    print("Generated icon-512.png, icon-192.png, apple-touch-icon.png")


if __name__ == "__main__":
    main()
