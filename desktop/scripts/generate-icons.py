#!/usr/bin/env python3
"""Generate native KASORA AI desktop icons from the official brand artwork.

Requires Pillow. Native desktop icons use a softly rounded, transparent-corner
silhouette; the original navy hub-and-nodes artwork remains unchanged.
"""
from pathlib import Path

try:
    from PIL import Image, ImageDraw
except ImportError as exc:
    raise SystemExit("Pillow is required to generate Kasora icons. Run: python -m pip install Pillow==12.3.0") from exc

DESKTOP = Path(__file__).resolve().parents[1]
REPO = DESKTOP.parent
SOURCE = REPO / "frontend" / "public" / "kasora-logo.png"
ASSETS = DESKTOP / "assets"
ICO = ASSETS / "kasora.ico"
ICNS = ASSETS / "kasora.icns"
CORNER_RADIUS_RATIO = 0.225
ANTIALIAS_SCALE = 4


def make_rounded_icon(source: Image.Image) -> Image.Image:
    """Keep the supplied image intact and soften only its outer square corners."""
    if source.width != source.height:
        raise SystemExit(f"Kasora logo must be square, got {source.size}")

    width, height = source.size
    large_size = (width * ANTIALIAS_SCALE, height * ANTIALIAS_SCALE)
    mask = Image.new("L", large_size, 0)
    draw = ImageDraw.Draw(mask)
    radius = round(min(large_size) * CORNER_RADIUS_RATIO)
    draw.rounded_rectangle(
        (0, 0, large_size[0] - 1, large_size[1] - 1),
        radius=radius,
        fill=255,
    )
    mask = mask.resize((width, height), Image.Resampling.LANCZOS)

    icon = source.convert("RGBA")
    icon.putalpha(mask)
    return icon


def verify_transparent_corners(image_path: Path, expected_size: tuple[int, int]) -> None:
    with Image.open(image_path) as generated:
        rgba = generated.convert("RGBA")
        if rgba.size != expected_size:
            raise SystemExit(
                f"{image_path.name} has size {rgba.size}; expected {expected_size}."
            )
        if rgba.getpixel((0, 0))[3] != 0 or rgba.getpixel((rgba.width - 1, rgba.height - 1))[3] != 0:
            raise SystemExit(f"{image_path.name} is missing its transparent rounded corners.")
        if rgba.getpixel((rgba.width // 2, rgba.height // 2))[3] != 255:
            raise SystemExit(f"{image_path.name} has unexpected transparency in its centre.")


def main() -> None:
    if not SOURCE.is_file():
        raise SystemExit(f"Official Kasora logo is missing: {SOURCE}")
    ASSETS.mkdir(parents=True, exist_ok=True)

    with Image.open(SOURCE) as source:
        icon = make_rounded_icon(source)
        # Keep full RGBA colour and alpha; do not quantize away the antialiased
        # edge transparency.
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

    verify_transparent_corners(ICO, (256, 256))
    verify_transparent_corners(ICNS, (1024, 1024))

    for path in (ICO, ICNS):
        if not path.is_file() or path.stat().st_size < 1024:
            raise SystemExit(f"Icon generation failed or produced an invalid file: {path}")
    print(f"Generated rounded Windows icon: {ICO} ({ICO.stat().st_size:,} bytes)")
    print(f"Generated rounded macOS icon: {ICNS} ({ICNS.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
