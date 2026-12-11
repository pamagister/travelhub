#!/usr/bin/env python3
"""Generate the PWA PNG icons deterministically (stdlib only, P6-W03).

Writes ``public/icon-192.png`` (192x192), ``public/icon-512.png``
(512x512) and ``public/icon-maskable-512.png`` (512x512, glyph inside
the maskable safe zone). Design: solid teal #0f766e background (the
app theme color) with a simple white T-shaped glyph drawn pixel-wise
as rectangles — matching the ``T`` in ``public/icon.svg``, no text
rendering. The PNG encoder is a minimal stdlib writer (IHDR/IDAT/IEND,
filter 0, fixed zlib level, no timestamp chunks), so rerunning this
script produces byte-identical files.
"""

import struct
import zlib
from pathlib import Path

TEAL = (0x0F, 0x76, 0x6E)
WHITE = (0xFF, 0xFF, 0xFF)


def render_glyph(size, inset_fraction):
    """Pixel grid (rows of RGB tuples) with a white T glyph.

    The glyph occupies the central ``1 - 2*inset`` fraction of the
    canvas; maskable icons use a larger inset so the glyph stays
    inside the circular safe zone.
    """
    inner = 1.0 - 2.0 * inset_fraction
    left = inset_fraction * size
    right = (inset_fraction + inner) * size
    top = inset_fraction * size
    bottom = (inset_fraction + inner) * size
    bar_bottom = top + 0.28 * (bottom - top)
    stem_left = left + 0.38 * (right - left)
    stem_right = right - 0.38 * (right - left)

    rows = []
    for y in range(size):
        row = []
        for x in range(size):
            in_bar = left <= x < right and top <= y < bar_bottom
            in_stem = stem_left <= x < stem_right and top <= y < bottom
            row.append(WHITE if (in_bar or in_stem) else TEAL)
        rows.append(row)
    return rows


def encode_png(rows):
    """Encode RGB rows as a PNG (8-bit, color type 2, filter 0)."""
    height = len(rows)
    width = len(rows[0])
    raw = bytearray()
    for row in rows:
        raw.append(0)  # filter type None for every scanline
        for r, g, b in row:
            raw.extend((r, g, b))

    def chunk(tag, data):
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    idat = zlib.compress(bytes(raw), level=9)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


def main():
    public_dir = Path(__file__).resolve().parent.parent / "public"
    targets = [
        ("icon-192.png", 192, 0.14),
        ("icon-512.png", 512, 0.14),
        # Maskable: glyph shrunk to the central safe zone (~60% of canvas).
        ("icon-maskable-512.png", 512, 0.30),
    ]
    for name, size, inset in targets:
        path = public_dir / name
        path.write_bytes(encode_png(render_glyph(size, inset)))
        print(f"wrote {path} ({size}x{size})")


if __name__ == "__main__":
    main()
