#!/usr/bin/env python3
"""Generate the PWA PNG icons deterministically (stdlib only, P6-W03).

Writes ``public/icon-192.png`` (192x192), ``public/icon-512.png``
(512x512) and ``public/icon-maskable-512.png`` (512x512, glyph inside
the maskable safe zone). Design: solid deep blue #2A2A7A background
(the app primary color) with a white paper-plane outline — the same
glyph as ``public/icon.svg`` and the HomeScreen ``plane`` icon
(24x24 path ``m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13``, stroke 1.7,
round caps/joins). The outline is drawn pixel-wise by distance to
the five stroke segments (no text rendering, no anti-aliasing). The
PNG encoder is a minimal stdlib writer (IHDR/IDAT/IEND, filter 0,
fixed zlib level, no timestamp chunks), so rerunning this script
produces byte-identical files.
"""

import struct
import zlib
from pathlib import Path

BLUE = (0x2A, 0x2A, 0x7A)
WHITE = (0xFF, 0xFF, 0xFF)

# Plane outline in the 24x24 glyph space (mirrors public/icon.svg):
# (22,2) -> (15,22) -> (11,13) -> (2,9) -> back to (22,2), plus the
# inner fold (22,2) -> (11,13).
SEGMENTS = (
    ((22.0, 2.0), (15.0, 22.0)),
    ((15.0, 22.0), (11.0, 13.0)),
    ((11.0, 13.0), (2.0, 9.0)),
    ((2.0, 9.0), (22.0, 2.0)),
    ((22.0, 2.0), (11.0, 13.0)),
)
STROKE_WIDTH = 1.7  # in 24-unit glyph space, like the HomeScreen icon


def render_glyph(size, inset_fraction):
    """Pixel grid (rows of RGB tuples) with a white plane outline.

    The glyph occupies the central ``1 - 2*inset`` fraction of the
    canvas; maskable icons use a larger inset so the glyph stays
    inside the circular safe zone. A pixel is white when its center,
    mapped into 24x24 glyph space, lies within half the stroke width
    of any outline segment (round caps/joins fall out naturally).
    """
    inner = 1.0 - 2.0 * inset_fraction
    box = inner * size
    limit = STROKE_WIDTH / 2.0
    # Precompute squared segment data for speed.
    segs = []
    for (ax, ay), (bx, by) in SEGMENTS:
        dx = bx - ax
        dy = by - ay
        segs.append((ax, ay, dx, dy, dx * dx + dy * dy))
    rows = []
    for y in range(size):
        gy = ((y + 0.5) - inset_fraction * size) / box * 24.0
        row = []
        for x in range(size):
            gx = ((x + 0.5) - inset_fraction * size) / box * 24.0
            on_stroke = False
            for ax, ay, dx, dy, len_sq in segs:
                t = ((gx - ax) * dx + (gy - ay) * dy) / len_sq
                t = max(0.0, min(1.0, t))
                ex = gx - (ax + t * dx)
                ey = gy - (ay + t * dy)
                if ex * ex + ey * ey <= limit * limit:
                    on_stroke = True
                    break
            row.append(WHITE if on_stroke else BLUE)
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
        # Maskable: glyph shrunk toward the center, well inside the
        # circular safe zone.
        ("icon-maskable-512.png", 512, 0.30),
    ]
    for name, size, inset in targets:
        path = public_dir / name
        path.write_bytes(encode_png(render_glyph(size, inset)))
        print(f"wrote {path} ({size}x{size})")


if __name__ == "__main__":
    main()
