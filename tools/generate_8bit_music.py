#!/usr/bin/env python3
"""
Converts every .mp3 in Musicas/ into an authentic 8-bit retro chiptune version
saved in Musicas/8bit/<slug>_8bit.mp3, and generates src/soundtrack.js.

Re-run anytime you add or remove songs in Musicas/:
    python3 tools/generate_8bit_music.py
"""

import json
import re
import subprocess
import unicodedata
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
MUSIC_DIR = ROOT / "Musicas"
EIGHT_BIT_DIR = MUSIC_DIR / "8bit"
OUT_JS = ROOT / "src" / "soundtrack.js"

# Clean, musical NES/Game Boy 8-bit chiptune filter chain:
# - Mono mix
# - Band-limit to retro midrange so melodies stay clear
# - Gentle compression + 7-bit log bitcrush + sample-and-hold stepping
# - 11025Hz retro resampling sparkle + slight midrange lift
EIGHT_BIT_FILTER = (
    "pan=mono|c0=0.5*c0+0.5*c1,"
    "highpass=f=220,lowpass=f=3600,"
    "acompressor=threshold=-18dB:ratio=4:attack=5:release=60,"
    "acrusher=bits=7:mode=lin:aa=0:samples=5:mix=0.65,"
    "aresample=11025,aresample=44100,"
    "equalizer=f=1500:width_type=q:width=1.4:g=4,"
    "alimiter=limit=0.92,volume=-2dB"
)


def clean_title(filename: str) -> str:
    stem = Path(filename).stem
    stem = re.sub(r"_spotdown\.org$", "", stem, flags=re.IGNORECASE)
    return stem.strip()


def slugify(text: str) -> str:
    norm = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-zA-Z0-9]+", "_", norm).strip("_").lower()
    return slug or "track"


def convert_to_8bit(src: Path, dst: Path) -> None:
    cmd = [
        "ffmpeg",
        "-y",
        "-loglevel",
        "error",
        "-i",
        str(src),
        "-vn",
        "-af",
        EIGHT_BIT_FILTER,
        "-ac",
        "1",
        "-ar",
        "44100",
        "-b:a",
        "64k",
        str(dst),
    ]
    subprocess.run(cmd, check=True)


def main() -> None:
    EIGHT_BIT_DIR.mkdir(parents=True, exist_ok=True)
    mp3s = sorted(
        [p for p in MUSIC_DIR.iterdir() if p.is_file() and p.suffix.lower() == ".mp3"],
        key=lambda p: (0 if clean_title(p.name).lower() == "lisboa" else 1, clean_title(p.name).lower()),
    )

    if not mp3s:
        raise SystemExit("Nenhum arquivo .mp3 encontrado em Musicas/")

    tracks = []
    for src in mp3s:
        title = clean_title(src.name)
        slug = slugify(title)
        dst = EIGHT_BIT_DIR / f"{slug}_8bit.mp3"
        print(f"Converting -> {dst.name} ({title})...")
        convert_to_8bit(src, dst)
        tracks.append(
            {
                "id": slug,
                "title": title,
                "full": f"Musicas/{src.name}",
                "menu8bit": f"Musicas/8bit/{dst.name}",
            }
        )

    js_content = (
        "(function (G) {\n"
        "  'use strict';\n\n"
        "  // Gerado automaticamente por tools/generate_8bit_music.py\n"
        f"  G.SOUNDTRACK = {json.dumps(tracks, ensure_ascii=False, indent=2)};\n"
        "})(typeof window !== 'undefined' ? (window.LisGame = window.LisGame || {}) : (globalThis.LisGame = globalThis.LisGame || {}));\n"
    )
    OUT_JS.write_text(js_content, encoding="utf-8")
    print(f"Done! Generated {len(tracks)} 8-bit tracks and {OUT_JS}")


if __name__ == "__main__":
    main()
