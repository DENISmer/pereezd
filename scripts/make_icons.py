#!/usr/bin/env python3
"""Рисует иконки расширения (16/48/128) без сторонних библиотек.

Запуск из корня репозитория:  python3 scripts/make_icons.py
"""
import os
import struct
import zlib

VK = (39, 135, 245)
SP = (30, 215, 96)
SS = 4  # суперсэмплинг для сглаживания


def in_round_rect(x, y, r):
    # квадрат 0..1 со скруглением r
    cx = min(max(x, r), 1 - r)
    cy = min(max(y, r), 1 - r)
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r


def in_tri(px, py, a, b, c):
    def s(p1, p2, p3):
        return (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1])

    d1, d2, d3 = s((px, py), a, b), s((px, py), b, c), s((px, py), c, a)
    neg = d1 < 0 or d2 < 0 or d3 < 0
    pos = d1 > 0 or d2 > 0 or d3 > 0
    return not (neg and pos)


def in_arrow(x, y):
    shaft = 0.24 <= x <= 0.60 and 0.435 <= y <= 0.565
    head = in_tri(x, y, (0.53, 0.27), (0.78, 0.5), (0.53, 0.73))
    return shaft or head


def render(size):
    n = size * SS
    out = bytearray()
    for py in range(size):
        out.append(0)  # PNG filter: none
        for px in range(size):
            acc = [0.0, 0.0, 0.0, 0.0]
            for sy in range(SS):
                for sx in range(SS):
                    x = (px * SS + sx + 0.5) / n
                    y = (py * SS + sy + 0.5) / n
                    if not in_round_rect(x, y, 0.23):
                        continue
                    if in_arrow(x, y):
                        col = (255, 255, 255)
                    else:
                        t = (x + y) / 2
                        col = tuple(VK[i] + (SP[i] - VK[i]) * t for i in range(3))
                    acc[0] += col[0]
                    acc[1] += col[1]
                    acc[2] += col[2]
                    acc[3] += 1
            cov = acc[3]
            if cov:
                out += bytes([round(acc[0] / cov), round(acc[1] / cov), round(acc[2] / cov),
                              round(255 * cov / (SS * SS))])
            else:
                out += b"\x00\x00\x00\x00"
    return bytes(out)


def write_png(path, size, raw):
    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


if __name__ == "__main__":
    root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "icons")
    os.makedirs(root, exist_ok=True)
    for s in (16, 48, 128):
        write_png(os.path.join(root, f"icon{s}.png"), s, render(s))
        print("icon", s)
