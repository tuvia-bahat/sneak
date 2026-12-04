"""Generates icons/icon-192.png and icon-512.png (the SNEAK thief). Standard library only."""
import pathlib
import struct
import zlib

OUT = pathlib.Path(__file__).resolve().parent.parent / "icons"
HAIR, MASK, WHITE = (74, 49, 72), (16, 19, 31), (255, 255, 255)
SHIRT, SKIN = (255, 138, 71), (248, 201, 160)


def circle(cx, cy, r):
    return lambda x, y: (x - cx) ** 2 + (y - cy) ** 2 <= r * r


def rounded(x0, y0, x1, y1, r):
    def inside(x, y):
        dx = max(x0 + r - x, 0, x - (x1 - r))
        dy = max(y0 + r - y, 0, y - (y1 - r))
        return x0 <= x <= x1 and y0 <= y <= y1 and dx * dx + dy * dy <= r * r

    return inside


def hair(x, y):
    return circle(50, 44, 24)(x, y) and y <= 36


# front view: shoulders and a head behind a burglar's mask. 100x100, inside the maskable safe zone.
SHAPES = [
    (rounded(24, 60, 76, 86, 20), SHIRT),
    (circle(50, 44, 24), SKIN),
    (hair, HAIR),
    (rounded(25, 36, 75, 53, 7), MASK),
    (circle(40, 45, 3.2), WHITE),
    (circle(60, 45, 3.2), WHITE),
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
