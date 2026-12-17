#!/usr/bin/env python3
"""Generate native KASORA AI desktop icons from the official brand artwork.

Requires Pillow. The source image is the same logo shipped in the Next.js public
assets folder so desktop icons and in-app branding cannot drift apart.
"""
from pathlib import Path
import sys

try:
    from PIL import Image
except ImportError as exc:
    raise SystemExit("Pillow is required to generate Kasora icons. Run: python -m pip install Pillow==12.3.0") from exc

DESKTOP = Path(__file__).resolve().parents[1]
REPO = DESKTOP.parent
SOURCE = REPO / "frontend" / "public" / "kasora-logo.webp"
ASSETS = DESKTOP / "assets"
ICO = ASSETS / "kasora.ico"
ICNS = ASSETS / "kasora.icns"

def main() -> None:
    if not SOURCE.is_file():
        raise SystemExit(f"Official Kasora logo is missing: {SOURCE}")
    ASSETS.mkdir(parents=True, exist_ok=True)

    # The source artwork is opaque and square. Preserve the original background,
    # crop and proportions exactly; use a palette to keep icon files compact.
    with Image.open(SOURCE) as source:
        if source.size[0] != source.size[1]:
            raise SystemExit(f"Kasora logo must be square, got {source.size}")
        rgb = source.convert("RGB")
        icon = rgb.quantize(
            colors=192,
            method=Image.Quantize.MEDIANCUT,
            dither=Image.Dither.FLOYDSTEINBERG,
        )

        icon.save(
            ICO,
            format="ICO",
            sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
        )
        icon.save(
            ICNS,
            format="ICNS",
            sizes=[(16, 16), (32, 32), (64, 64), (128, 128), (256, 256), (512, 512), (1024, 1024)],
        )

    with Image.open(ICNS) as generated_icns:\n        if generated_icns.size != (1024, 1024):\n            raise SystemExit(f"macOS icon is missing its 1024-pixel representation: {generated_icns.size}")\n    with Image.open(ICO) as generated_ico:\n        if generated_ico.size != (256, 256):\n            raise SystemExit(f"Windows icon is missing its 256-pixel representation: {generated_ico.size}")\n\n    for path in (ICO, ICNS):
        if not path.is_file() or path.stat().st_size < 1024:
            raise SystemExit(f"Icon generation failed or produced an invalid file: {path}")
    print(f"Generated Windows icon: {ICO} ({ICO.stat().st_size:,} bytes)")
    print(f"Generated macOS icon: {ICNS} ({ICNS.stat().st_size:,} bytes)")

if __name__ == "__main__":
    main()
