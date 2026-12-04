"""Generates icons/icon-192.png and icon-512.png (the SNEAK thief). Standard library only."""
import pathlib
import struct
import zlib

OUT = pathlib.Path(__file__).resolve().parent.parent / "icons"
MINT, MINT_DARK, HIGHLIGHT = (29, 37, 64), (13, 18, 36), (255, 138, 71)
SHIRT, SKIN, SHOE = (255, 138, 71), (248, 201, 160), (20, 26, 46)


def circle(cx, cy, r):
    return lambda x, y: (x - cx) ** 2 + (y - cy) ** 2 <= r * r


def rounded(x0, y0, x1, y1, r):
    def inside(x, y):
        dx = max(x0 + r - x, 0, x - (x1 - r))
        dy = max(y0 + r - y, 0, y - (y1 - r))
        return x0 <= x <= x1 and y0 <= y <= y1 and dx * dx + dy * dy <= r * r

    return inside


def brim(x, y):
    return ((x - 50) / 16) ** 2 + ((y - 36) / 18) ** 2 <= 1 and y <= 44


# top-down: shoulders, hands, peaked cap. 100x100 design space, inside the maskable safe zone.
SHAPES = [
    (circle(26, 52, 6), SKIN),
    (circle(74, 52, 6), SKIN),
    (rounded(22, 50, 78, 74, 12), SHIRT),
    (brim, MINT_DARK),
    (circle(50, 55, 21), MINT),
    (circle(50, 55, 4), HIGHLIGHT),
]


def background(y):
    top, bottom = (40, 70, 130), (18, 32, 66)
    return tuple(round(a + (b - a) * y / 100) for a, b in zip(top, bottom))


def render(size):
    samples = (0.25, 0.75)  # 2x2 supersampling
    rows = bytearray()
    for py in range(size):
        rows.append(0)
        for px in range(size):
            total = [0, 0, 0]
            for sy in samples:
                for sx in samples:
                    x, y = (px + sx) * 100 / size, (py + sy) * 100 / size
                    color = background(y)
                    for inside, paint in SHAPES:
                        if inside(x, y):
                            color = paint
                    total = [t + c for t, c in zip(total, color)]
            rows.extend(t // 4 for t in total)
    return bytes(rows)


def png(size):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

    header = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(render(size), 9)) + chunk(b"IEND", b"")


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    for size in (192, 512):
        (OUT / f"icon-{size}.png").write_bytes(png(size))
        print("wrote", OUT / f"icon-{size}.png")
