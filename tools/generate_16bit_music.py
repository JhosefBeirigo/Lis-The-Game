#!/usr/bin/env python3
"""
16-bit SNES / GBA Instrumental Retro Soundtrack Converter for Lis The Game.

Creates clean, warm, distortion-free, VOCAL-REMOVED 16-bit console instrumental versions
of every MP3 in Musicas/ into Musicas/16bit/<slug>_16bit.mp3 and regenerates src/soundtrack.js.

Pipeline per track:
1. Measure mid/high (220-6000 Hz) original vs. side-channel (L - R) RMS.
2. Two-band crossover at 220 Hz:
   - Low band (90-220 Hz): preserves warm, punchy stereo bass & kick intact (vocals live above ~220 Hz).
   - Mid/High band (220-6000 Hz): cancels center-panned lead vocals via clean L-R side extraction,
     auto-balances gain to match the bass band, and routes to in-phase stereo (mono-compatible,
     zero phase cancellation on speakers, zero hollow headphone artifact).
   - Graceful mono fallback: if a track lacks stereo side content, applies a gentle vocal-band
     attenuation notch (300-3000 Hz) instead of cancelling to silence.
3. Warm 16-bit SNES / GBA console mastering (NO bitcrusher crackle, NO muddy echo):
   - Gentle console glue compression
   - Warm cabinet low-mid (+1.2 dB @ 280 Hz) & melodic instrument presence (+1.8 dB @ 1.8 kHz)
   - Smooth 6 kHz SNES SPC700 Gaussian DAC lowpass roll-off
   - Two-pass transparent EBU R128 loudness normalization (-16 LUFS, -1.5 dBTP ceiling, zero clipping)
   - High-quality soxr resample to authentic 32 kHz SNES DAC sample rate, 128 kbps stereo MP3.
"""

import json
import re
import subprocess
import unicodedata
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
MUSIC_DIR = ROOT / "Musicas"
SIXTEEN_BIT_DIR = MUSIC_DIR / "16bit"
OUT_JS = ROOT / "src" / "soundtrack.js"

TARGET_I = -16.0
TARGET_TP = -1.5
TARGET_LRA = 11.0

SNES_MASTER_CHAIN = (
    "acompressor=threshold=-18dB:ratio=2.2:attack=12:release=110:makeup=1,"
    "equalizer=f=280:t=q:w=0.9:g=1.2,"
    "equalizer=f=1800:t=q:w=1.1:g=1.8,"
    "lowpass=f=6000:poles=2"
)


def clean_title(filename: str) -> str:
    stem = Path(filename).stem
    stem = re.sub(r"_spotdown\.org$", "", stem, flags=re.IGNORECASE)
    return stem.strip()


def slugify(text: str) -> str:
    norm = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-zA-Z0-9]+", "_", norm).strip("_").lower()
    return slug or "track"


def measure_mean_volume(src: Path, af: str) -> float:
    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-nostats",
        "-i",
        str(src),
        "-vn",
        "-af",
        f"{af},volumedetect",
        "-f",
        "null",
        "-",
    ]
    res = subprocess.run(cmd, check=True, capture_output=True, text=True)
    match = re.search(r"mean_volume:\s*([-\d.]+)\s*dB", res.stderr)
    if not match:
        return -91.0
    return float(match.group(1))


def build_instrumental_graph(src: Path) -> tuple[str, str]:
    """Build a 2-band vocal-cancelled + 16-bit SNES mastering filter_complex graph."""
    orig_hi_rms = measure_mean_volume(src, "highpass=f=220:poles=2,lowpass=f=6000:poles=2")
    side_hi_rms = measure_mean_volume(
        src, "highpass=f=220:poles=2,lowpass=f=6000:poles=2,pan=mono|c0=0.5*c0-0.5*c1"
    )
    diff_db = orig_hi_rms - side_hi_rms

    # Graceful fallback for mono or near-mono tracks
    if side_hi_rms < -48.0 or diff_db > 20.0:
        graph = (
            "[0:a]highpass=f=90:poles=2,lowpass=f=6000:poles=2,"
            "equalizer=f=1200:t=q:w=0.6:g=-8,"
            f"{SNES_MASTER_CHAIN}[toned]"
        )
        return graph, f"mono-fallback (side={side_hi_rms:.1f}dB)"

    # Auto-balance vocal-cancelled mid/high band so it sits naturally with the preserved bass
    side_gain_db = max(0.0, min(12.0, diff_db - 1.5))
    graph = (
        "[0:a]asplit=2[lo][hi];"
        "[lo]highpass=f=90:poles=2,lowpass=f=220:poles=2[bass];"
        f"[hi]highpass=f=220:poles=2,lowpass=f=6000:poles=2,"
        f"pan=mono|c0=0.5*c0-0.5*c1,volume={side_gain_db:.2f}dB,"
        "pan=stereo|c0=c0|c1=c0[inst];"
        f"[bass][inst]amix=inputs=2:duration=first:normalize=0,{SNES_MASTER_CHAIN}[toned]"
    )
    return graph, f"2-band vocal-cancel (sideGain=+{side_gain_db:.1f}dB)"


def measure_loudnorm(src: Path, base_graph: str) -> dict:
    """Pass 1: measure loudness stats after vocal cancellation & SNES tone shaping."""
    fc = (
        f"{base_graph};"
        f"[toned]loudnorm=I={TARGET_I}:TP={TARGET_TP}:LRA={TARGET_LRA}:print_format=json[out]"
    )
    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-nostats",
        "-i",
        str(src),
        "-vn",
        "-filter_complex",
        fc,
        "-map",
        "[out]",
        "-f",
        "null",
        "-",
    ]
    res = subprocess.run(cmd, check=True, capture_output=True, text=True)
    match = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", res.stderr, flags=re.DOTALL)
    if not match:
        raise RuntimeError(f"Failed to parse loudnorm stats for {src.name}")
    return json.loads(match.group(0))


def convert_to_16bit(src: Path, dst: Path) -> str:
    """Pass 2: apply vocal cancellation, warm 16-bit EQ, linear loudnorm, and encode 32kHz 128k MP3."""
    base_graph, mode_desc = build_instrumental_graph(src)
    stats = measure_loudnorm(src, base_graph)
    loudnorm_pass2 = (
        f"loudnorm=I={TARGET_I}:TP={TARGET_TP}:LRA={TARGET_LRA}:"
        f"measured_I={stats['input_i']}:"
        f"measured_TP={stats['input_tp']}:"
        f"measured_LRA={stats['input_lra']}:"
        f"measured_thresh={stats['input_thresh']}:"
        f"offset={stats['target_offset']}:"
        f"linear=true"
    )
    fc = f"{base_graph};[toned]{loudnorm_pass2},aresample=32000:resampler=soxr[out]"
    cmd = [
        "ffmpeg",
        "-y",
        "-loglevel",
        "error",
        "-i",
        str(src),
        "-vn",
        "-filter_complex",
        fc,
        "-map",
        "[out]",
        "-ar",
        "32000",
        "-ac",
        "2",
        "-c:a",
        "libmp3lame",
        "-b:a",
        "128k",
        str(dst),
    ]
    subprocess.run(cmd, check=True)
    return mode_desc


def main() -> None:
    SIXTEEN_BIT_DIR.mkdir(parents=True, exist_ok=True)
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
        dst = SIXTEEN_BIT_DIR / f"{slug}_16bit.mp3"
        mode_desc = convert_to_16bit(src, dst)
        print(f"Converted 16-bit instrumental -> {dst.name} ({title}) [{mode_desc}]")
        tracks.append(
            {
                "id": slug,
                "title": title,
                "full": f"Musicas/{src.name}",
                "menuRetro": f"Musicas/16bit/{dst.name}",
            }
        )

    js_content = (
        "(function (G) {\n"
        "  'use strict';\n\n"
        "  // Gerado automaticamente por tools/generate_16bit_music.py\n"
        f"  G.SOUNDTRACK = {json.dumps(tracks, ensure_ascii=False, indent=2)};\n"
        "})(typeof window !== 'undefined' ? (window.LisGame = window.LisGame || {}) : (globalThis.LisGame = globalThis.LisGame || {}));\n"
    )
    OUT_JS.write_text(js_content, encoding="utf-8")
    print(f"Done! Generated {len(tracks)} 16-bit instrumental SNES tracks and {OUT_JS}")


if __name__ == "__main__":
    main()
