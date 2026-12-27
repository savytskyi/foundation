#!/usr/bin/env python3
"""Render the Foundation README demoscene using the Python standard library."""

import argparse
import math
from pathlib import Path
import random
import struct
import zlib
from dataclasses import dataclass, replace
from functools import lru_cache

WIDTH, HEIGHT, SCALE = 320, 140, 2
FPS, FRAME_COUNT = 25, 240
DURATION = FRAME_COUNT / FPS
PALETTE = tuple(
    bytes.fromhex(color) for color in (
        "040310", "0a0a23", "11143a", "191c54", "252b75", "3544ad", "5571f1",
        "9db2ff", "200d39", "38155f", "5c258a", "9446d4", "d181ff", "053844",
        "09748a", "14c4d6", "72f6ff", "f0f7ff", "4f5b8f", "090721",
    )
)
FONT = {
    "A": (14,17,17,31,17,17,17), "B": (30,17,17,30,17,17,30),
    "C": (15,16,16,16,16,16,15), "D": (30,17,17,17,17,17,30),
    "E": (31,16,16,30,16,16,31), "F": (31,16,16,30,16,16,16),
    "G": (15,16,16,19,17,17,15), "H": (17,17,17,31,17,17,17),
    "I": (14,4,4,4,4,4,14), "J": (7,2,2,2,2,18,12),
    "K": (17,18,20,24,20,18,17), "L": (16,16,16,16,16,16,31),
    "M": (17,27,21,21,17,17,17), "N": (17,25,21,19,17,17,17),
    "O": (14,17,17,17,17,17,14), "P": (30,17,17,30,16,16,16),
    "Q": (14,17,17,17,21,18,13), "R": (30,17,17,30,20,18,17),
    "S": (15,16,16,14,1,1,30), "T": (31,4,4,4,4,4,4),
    "U": (17,17,17,17,17,17,14), "V": (17,17,17,17,17,10,4),
    "W": (17,17,17,21,21,27,17), "X": (17,17,10,4,10,17,17),
    "Y": (17,17,10,4,4,4,4), "Z": (31,1,2,4,8,16,31),
    " ": (0,0,0,0,0,0,0), "'": (4,4,8,0,0,0,0),
    ".": (0,0,0,0,0,12,12), ">": (16,8,4,2,4,8,16),
    "/": (1,1,2,4,8,16,16),
}

Point = tuple[float, float, float]
Pixel = tuple[int, int]


def line_pixels(a: Pixel, b: Pixel):
    x, y = a
    target_x, target_y = b
    dx, dy = abs(target_x - x), -abs(target_y - y)
    sx, sy = (1 if x < target_x else -1), (1 if y < target_y else -1)
    error = dx + dy
    while True:
        yield x, y
        if (x, y) == b:
            break
        doubled = 2 * error
        if doubled >= dy:
            error += dy
            x += sx
        if doubled <= dx:
            error += dx
            y += sy


class Raster:
    def __init__(self, background=None):
        self.pixels = bytearray(WIDTH * HEIGHT if background is None else background)

    def put(self, x, y, color):
        if 0 <= x < WIDTH and 0 <= y < HEIGHT:
            self.pixels[y * WIDTH + x] = color

    def rect(self, x, y, w, h, color):
        left, right = max(x, 0), min(x + w, WIDTH)
        if left < right:
            for row in range(max(y, 0), min(y + h, HEIGHT)):
                start = row * WIDTH
                self.pixels[start + left:start + right] = bytes([color]) * (right - left)

    def line(self, a, b, color, dotted=False):
        for step, (x, y) in enumerate(line_pixels(a, b)):
            if not dotted or step % 3 == 0:
                self.put(x, y, color)

    def polygon(self, points, color):
        edges = tuple(zip(points, points[1:] + points[:1]))
        for y in range(min(p[1] for p in points), max(p[1] for p in points)):
            intersections = sorted(
                ax + (y + 0.5 - ay) * (bx - ax) / (by - ay)
                for (ax, ay), (bx, by) in edges
                if min(ay, by) <= y + 0.5 < max(ay, by)
            )
            for left, right in zip(intersections[::2], intersections[1::2]):
                x = math.ceil(left - 0.5)
                self.rect(x, y, math.ceil(right - 0.5) - x, 1, color)

    def text(self, x, y, message, color, scale_x=1, scale_y=1):
        for char in message:
            for row, bits in enumerate(FONT[char]):
                for column in range(5):
                    if bits & (16 >> column):
                        self.rect(x + column * scale_x, y + row * scale_y,
                                  scale_x, scale_y, color)
            x += 6 * scale_x

    def png(self, path):
        def chunk(name, data):
            return (struct.pack(">I", len(data)) + name + data
                    + struct.pack(">I", zlib.crc32(name + data)))

        rows = bytearray()
        for start in range(0, len(self.pixels), WIDTH):
            row = self.pixels[start:start + WIDTH]
            doubled = bytes(value for value in row for _ in range(SCALE))
            rows.extend((b"\x00" + doubled) * SCALE)
        header = struct.pack(">IIBBBBB", WIDTH * SCALE, HEIGHT * SCALE, 8, 3, 0, 0, 0)
        path.write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header)
                         + chunk(b"PLTE", b"".join(PALETTE))
                         + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))


def gif_lzw(pixels, minimum_size):
    clear = 1 << minimum_size
    end = clear + 1
    width = minimum_size + 1
    next_code = end + 1
    codes = {}
    data = bytearray()
    bits = pending = 0

    def emit(code):
        nonlocal bits, pending
        pending |= code << bits
        bits += width
        while bits >= 8:
            data.append(pending & 255)
            pending >>= 8
            bits -= 8

    emit(clear)
    colors = iter(pixels)
    prefix = next(colors)
    for color in colors:
        key = (prefix << 8) | color
        code = codes.get(key)
        if code is not None:
            prefix = code
            continue
        emit(prefix)
        if next_code == 4096:
            emit(clear)
            codes.clear()
            next_code = end + 1
            width = minimum_size + 1
        else:
            if next_code == 1 << width:
                width += 1
            codes[key] = next_code
            next_code += 1
        prefix = color
    emit(prefix)
    if next_code == 1 << width and width < 12:
        width += 1
    emit(end)
    if bits:
        data.append(pending)
    return data


def gif_frame(stream, frame, previous, delay):
    transparent = len(PALETTE)
    if previous is None:
        x, y, right, bottom = 0, 0, WIDTH, HEIGHT
        delta = frame
    else:
        x, y, right, bottom = WIDTH, HEIGHT, 0, 0
        delta = bytearray([transparent]) * len(frame)
        for row in range(HEIGHT):
            start = row * WIDTH
            current, old = frame[start:start + WIDTH], previous[start:start + WIDTH]
            if current == old:
                continue
            for column, (color, before) in enumerate(zip(current, old)):
                if color != before:
                    delta[start + column] = color
                    x = min(x, column)
                    right = max(right, column + 1)
            y = min(y, row)
            bottom = row + 1

    stream.write(struct.pack("<BBBBHBB", 0x21, 0xF9, 4, 5, delay, transparent, 0))
    stream.write(struct.pack("<BHHHHB", 0x2C, x * SCALE, y * SCALE,
                             (right - x) * SCALE, (bottom - y) * SCALE, 0))
    rows = bytearray()
    for row in range(y, bottom):
        colors = delta[row * WIDTH + x:row * WIDTH + right]
        doubled = bytes(color for color in colors for _ in range(SCALE))
        rows.extend(doubled * SCALE)
    minimum_size = len(PALETTE).bit_length()
    data = gif_lzw(rows, minimum_size)
    stream.write(bytes([minimum_size]))
    for start in range(0, len(data), 255):
        block = data[start:start + 255]
        stream.write(bytes([len(block)]))
        stream.write(block)
    stream.write(b"\x00")


def write_gif(path, frames):
    palette_bits = len(PALETTE).bit_length()
    palette = b"".join(PALETTE).ljust(3 << palette_bits, b"\x00")
    with path.open("wb") as stream:
        stream.write(b"GIF89a")
        stream.write(struct.pack("<HHBBB", WIDTH * SCALE, HEIGHT * SCALE,
                                 0xF0 | (palette_bits - 1), 0, 0))
        stream.write(palette)
        stream.write(b"\x21\xFF\x0BNETSCAPE2.0\x03\x01\x00\x00\x00")
        pending, previous, repetitions = next(frames), None, 1
        for frame in frames:
            if frame == pending:
                repetitions += 1
                continue
            gif_frame(stream, pending, previous, repetitions * (100 // FPS))
            previous, pending, repetitions = pending, frame, 1
        gif_frame(stream, pending, previous, repetitions * (100 // FPS))
        stream.write(b";")


@dataclass(frozen=True)
class Camera:
    yaw: float
    tilt: float
    scale: float
    distance: float = 245

    def view(self, point: Point) -> Point:
        x, y, z = point
        cosine, sine = math.cos(self.yaw), math.sin(self.yaw)
        x, z = x * cosine - z * sine, x * sine + z * cosine
        cosine, sine = math.cos(self.tilt), math.sin(self.tilt)
        return x, y * cosine + z * sine, -y * sine + z * cosine

    def project(self, point: Point) -> Pixel:
        x, y, z = self.view(point)
        scale = self.scale / (1 + z / self.distance)
        return round(116 + x * scale), round(72 - y * scale)


@dataclass(frozen=True)
class Block:
    label: str
    center: Point
    size: Point
    material: str


FACES = (
    (0, 3, 2, 1), (4, 5, 6, 7), (0, 4, 7, 3),
    (1, 2, 6, 5), (0, 1, 5, 4), (3, 7, 6, 2),
)
MATERIALS = {
    "blue": (2, 3, 5, 7), "violet": (8, 9, 10, 12), "cyan": (1, 13, 14, 16),
}
BLOCKS = (
    Block("LANDING", (-62, 22, 1), (26, 13, 19), "violet"),
    Block("WEB", (-27, 24, 1), (29, 17, 22), "cyan"),
    Block("MOBILE", (15, 24, 1), (29, 19, 20), "blue"),
    Block("ADMIN", (55, 24, 1), (27, 15, 21), "violet"),
    Block("EXPRESS", (0, -2, 1), (65, 12, 31), "cyan"),
    Block("OPENAPI", (60, -8, 1), (30, 7, 22), "violet"),
    Block("POSTGRES", (-26, -27, 2), (36, 10, 27), "blue"),
    Block("REDIS", (27, -27, 2), (27, 10, 27), "violet"),
)

# The landing site hands visitors to web signup. OpenAPI describes the Express
# interface. Web, admin and both mobile implementations use that interface over HTTP.
TRACES = (
    (((-49, 23, 1), (-42, 23, 1)), 12, False),
    (((-27, 17, 1), (-27, 8, 1), (-20, 8, 1), (-20, 4, 1)), 16, False),
    (((15, 16, 1), (15, 4, 1)), 16, False),
    (((55, 16, 1), (55, 10, 1), (29, 10, 1), (29, 4, 1)), 16, False),
    (((32, -3, 1), (39, -3, 1), (39, -8, 1), (46, -8, 1)), 12, True),
    (((-16, -8, 1), (-16, -16, 1), (-26, -16, 1), (-26, -22, 1)), 7, False),
    (((17, -8, 1), (17, -15, 1), (27, -15, 1), (27, -22, 1)), 12, False),
)


def points_for(block, taper):
    cx, cy, cz = block.center
    hx, hy, hz = (length / 2 for length in block.size)
    return [
        (cx + sx * hx * (taper if sy > 0 else 1), cy + sy * hy,
         cz + sz * hz * (taper if sy > 0 else 1))
        for sz in (-1, 1)
        for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))
    ]


def facing(face, points):
    a, b, c = (points[index] for index in face[:3])
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0


def draw_block(canvas, camera, block, style, *, points=None, flash=False):
    if points is None:
        points = points_for(block, 0.62 if style == "copper" else 1)
    screen = [camera.project(point) for point in points]
    view = [camera.view(point) for point in points]
    dark, side, top, light = MATERIALS[block.material]
    visible = [face for face in FACES if facing(face, view)]
    if style == "wireframe":
        for face in FACES:
            for a, b in zip(face, face[1:] + face[:1]):
                canvas.line(screen[a], screen[b], side, dotted=True)

    for face in visible:
        screen_face = [screen[index] for index in face]
        if style != "wireframe":
            color = top if face == FACES[5] else side if face == FACES[0] else dark
            canvas.polygon(screen_face, color)
        for a, b in zip(face, face[1:] + face[:1]):
            edge = 17 if flash else light if face == FACES[5] else top
            canvas.line(screen[a], screen[b], edge)
        for index in (face if style == "wireframe" else ()):
            canvas.put(*screen[index], light)
        if style == "isometric" and face == FACES[0]:
            (x, y), _, _, (end_x, end_y) = screen_face
            canvas.line((x + 2, y - 2), (end_x - 2, end_y - 2), dark, dotted=True)


@lru_cache(maxsize=60)
def backdrop(style, phase=0):
    canvas = Raster()
    rng = random.Random(1993)
    for _ in range(91):
        x, y = rng.randrange(WIDTH), rng.randrange(25, 96)
        canvas.put(x, y, rng.choice((2, 3, 4, 18)))

    if style == "copper":
        ramps = (
            (8, 9, 10, 11, 12, 10, 9, 8),
            (1, 2, 3, 5, 6, 5, 3, 2),
            (1, 13, 14, 15, 16, 14, 13, 1),
        )
        for band, ramp in enumerate(ramps):
            for x in range(WIDTH):
                start = 38 + 17 * band + round(5 * math.sin(x * 0.035 + band + phase)
                                               + 3 * math.sin(x * 0.076 - band * 2 - phase))
                for row, color in enumerate(ramp):
                    plasma = (math.sin(x * 0.12 + row * 0.36 - phase)
                              + math.sin(x * 0.045 - row))
                    if plasma > -0.5 or row in (3, 4):
                        canvas.put(x, start + row, color)
        canvas.rect(0, 95, WIDTH, 1, 10)

    horizon = 83
    for y in range(88, 130):
        depth = 570 / (y - horizon)
        next_depth = 570 / (y + 1 - horizon)
        for x in range(WIDTH):
            u = (x - 116) * depth / 110
            v = (x + 1 - 116) * depth / 110
            tile = (math.floor(u / 16) + math.floor(depth / 16)) % 2
            color = (1, 8)[tile] if style == "copper" else (1, 2)[tile]
            if math.floor(u / 16) != math.floor(v / 16) or depth // 16 != next_depth // 16:
                color = 3 if y < 111 else 4
                if style == "copper":
                    color = 9 if y < 111 else 10
            canvas.put(x, y, color)
    return bytes(canvas.pixels)


def mark(canvas, x, y, message, color):
    width = len(message) * 6 - 1
    canvas.rect(x - width // 2 - 2, y - 1, width + 4, 9, 0)
    canvas.text(x - width // 2, y, message, color)


def traces(canvas, camera, style, time):
    for index, (points, color, dotted) in enumerate(TRACES):
        begin = 4.12 + index * 0.061
        coverage = progress(time, begin, begin + 0.49)
        coverage *= 1 - progress(time, 7.60, 7.92)
        if coverage <= 0:
            continue
        screen = [camera.project(point) for point in points]
        path = [screen[0]]
        for a, b in zip(screen, screen[1:]):
            path.extend(list(line_pixels(a, b))[1:])
        end = round(len(path) * coverage)
        for step, (x, y) in enumerate(path[:end]):
            if dotted and step % 3:
                continue
            if style == "copper":
                canvas.put(x, y + 1, 0)
            canvas.put(x, y, color)
        if 0 < coverage < 1 and end:
            canvas.put(*path[end - 1], 17)
        if not dotted and 4.98 <= time < 7.60:
            phase = ((time - 4.98) * (1.1 + (index % 3) * 0.24) + index * 0.17) % 1
            step = int(phase * len(path))
            for tail in path[max(0, step - 3):step]:
                canvas.put(*tail, 17)
            x, y = path[step]
            canvas.rect(x - 1, y - 1, 3, 3, color)
            canvas.put(x, y, 17)


def annotate(canvas, camera, block, time):
    x, y = camera.project(block.center)
    _, height, depth = block.size
    color = MATERIALS[block.material][3]
    if block.label in ("LANDING", "WEB", "MOBILE", "ADMIN"):
        mark(canvas, x, max(24, y - 10), block.label, color)
    elif block.label in ("POSTGRES", "REDIS"):
        bottom = camera.project((block.center[0], block.center[1] - height / 2,
                                 block.center[2] - depth / 2))[1]
        mark(canvas, x, min(122, bottom + 3), block.label, color)
    else:
        mark(canvas, x, y - 1, block.label, color)

    if block.label == "MOBILE":
        # Pair of independent mobile builds inside the client block.
        for offset, tint in ((-7, 16), (3, 12)):
            canvas.rect(x + offset, y - 3, 6, 9, 0)
            canvas.rect(x + offset + 1, y - 2, 4, 5, tint if time >= 5.20 else 4)
            canvas.put(x + offset + 3, y + 4, 17 if time >= 5.20 else 18)
    if block.label in ("WEB", "ADMIN"):
        canvas.rect(x - 6, y - 3, 12, 7, 0)
        canvas.line((x - 4, y - 1), (x + 3, y - 1), color if time >= 5.28 else 4)
        canvas.line((x - 4, y + 1), (x, y + 1), color if time >= 5.28 else 4)


def titles(canvas, style, time):
    accent = {"wireframe": 16, "isometric": 7, "copper": 12}[style]
    slogan = "SHIP IDEAS. SKIP BOILERPLATE." if style == "isometric" else "BUILD. DON'T REBUILD."
    canvas.rect(0, 0, WIDTH, 22, 0)
    canvas.text(10, 8, "FOUNDATION", 17, scale_x=2)
    canvas.text(318 - len(slogan) * 6, 8, slogan, accent)
    canvas.line((10, 20), (309, 20), 4)
    canvas.line((10, 20), (35, 20), accent)
    canvas.line((284, 20), (309, 20), accent)
    canvas.line((10, 129), (309, 129), 4)

    if not 5.15 <= time < 7.85:
        return
    canvas.rect(225, 49, 86, 47, 0)
    canvas.line((225, 49), (310, 49), 4)
    canvas.line((225, 95), (310, 95), 4)
    canvas.line((225, 49), (225, 95), 4)
    canvas.line((310, 49), (310, 95), 4)
    canvas.line((225, 49), (234, 49), accent)
    canvas.line((301, 95), (310, 95), accent)
    build = "BUILD COMPLETE"[:round(14 * progress(time, 5.43, 5.84))]
    ready = "SYSTEM READY"[:round(12 * progress(time, 5.91, 6.24))]
    canvas.text(229, 58, build, 17)
    canvas.text(232, 71, ready, accent)
    for index, color in enumerate((16, 7, 12)):
        canvas.rect(233 + 6 * index, 85, 3, 2, color if time >= 5.19 + index * 0.075 else 4)
    if int(time * 4) % 2:
        canvas.rect(297, 84, 6, 2, accent)


CAMERAS = {
    "wireframe": Camera(-0.25, 0.32, 1.24),
    "isometric": Camera(0.38, 0.49, 1.17, math.inf),
    "copper": Camera(-0.13, 0.43, 1.27),
}
LOCK_TIMES = (3.15, 3.29, 3.45, 3.62, 2.42, 2.79, 1.81, 1.98)
OCTANTS = (
    (-1, 1, 1), (-1, 1, -1), (1, 1, -1), (1, 1, 1),
    (-1, -1, 1), (1, -1, 1), (-1, -1, -1), (1, -1, -1),
)
CUBE_EDGE = 32


def progress(time, start, end):
    return max(0.0, min(1.0, (time - start) / (end - start)))


def ease(amount):
    return amount * amount * (3 - 2 * amount)


def lerp(start, end, amount):
    return start + (end - start) * amount


def mix_points(start, end, amount):
    return tuple(lerp(a, b, amount) for a, b in zip(start, end))


def cube_rotation(point, time):
    x, y, z = point
    phase = math.tau * time / DURATION
    yaw = 4 * phase + 0.55
    pitch = math.sin(2 * phase + 0.4) * 0.32
    roll = math.cos(2 * phase) * 0.17
    cos_yaw, sin_yaw = math.cos(yaw), math.sin(yaw)
    x, z = x * cos_yaw - z * sin_yaw, x * sin_yaw + z * cos_yaw
    cos_pitch, sin_pitch = math.cos(pitch), math.sin(pitch)
    y, z = y * cos_pitch - z * sin_pitch, y * sin_pitch + z * cos_pitch
    cos_roll, sin_roll = math.cos(roll), math.sin(roll)
    return x * cos_roll - y * sin_roll, x * sin_roll + y * cos_roll, z


def cube_lift(time):
    return 7 + 4 * math.sin(math.tau * time / DURATION * 3)


def draw_cube(canvas, camera, time):
    cube = Block("", (0, 0, 0), (CUBE_EDGE,) * 3, "cyan")
    points = []
    for point in points_for(cube, 1):
        x, y, z = cube_rotation(point, time)
        points.append((x, y + cube_lift(time), z))
    draw_block(canvas, camera, cube, "wireframe", points=points)


def block_pose(block, octant, time, spread, mounted):
    quarter = CUBE_EDGE / 4
    explode = quarter + 13 * spread
    x, y, z = cube_rotation(tuple(sign * explode for sign in octant), time)
    y *= 1 - 0.17 * spread
    center = mix_points((x, y + cube_lift(time), z), block.center, mounted)
    return replace(block, center=center, size=mix_points((quarter * 2,) * 3, block.size, mounted))


def corners_of_pose(pose, style, time, mounted):
    taper = lerp(1, 0.62, mounted) if style == "copper" else 1
    x, y, z = pose.center
    corners = []
    for px, py, pz in points_for(pose, taper):
        # Blend the local corners to the rotating lattice without an angle wrap
        # while pieces are between their cube and architecture orientations.
        local = (px - x, py - y, pz - z)
        rx, ry, rz = mix_points(cube_rotation(local, time), local, mounted)
        corners.append((x + rx, y + ry, z + rz))
    return corners


def architecture(canvas, camera, style, time):
    if time <= 1.24 or time >= 9.02:
        draw_cube(canvas, camera, time)
        return

    collapse = ease(progress(time, 7.92, 8.89))
    spread = ease(progress(time, 1.24, 1.88)) * (1 - ease(progress(time, 8.32, 9.02)))
    platform = ease(progress(time, 1.70, 2.14)) * (1 - collapse)
    if style == "isometric" and platform > 0.03:
        draw_block(canvas, camera, Block("", (0, -34, 3),
                                         (105 * platform, 4, 44 * platform), "blue"), style)

    traces(canvas, camera, style, time)
    moving = []
    for block, octant, lock in zip(BLOCKS, OCTANTS, LOCK_TIMES):
        travel = progress(time, lock, lock + 0.38)
        mount = ease(travel) * (1 - collapse)
        if 0.74 < travel < 1:
            mount += math.sin(progress(travel, 0.74, 1) * math.pi) * 0.055
        pose = block_pose(block, octant, time, spread, mount)
        moving.append((pose, mount, lock + 0.38 <= time < lock + 0.49))
    moving.sort(key=lambda item: camera.view(item[0].center)[2], reverse=True)

    for pose, mount, flash in moving:
        mode = style if spread > 0.38 else "wireframe"
        corners = corners_of_pose(pose, style, time, min(1, mount))
        draw_block(canvas, camera, pose, mode, points=corners, flash=flash)
    for pose, mount, _ in moving:
        if mount >= 0.99 and time < 8.06:
            annotate(canvas, camera, pose, time)


def render(style, frame):
    time = frame / FPS
    phase = math.tau * (frame // 6) / (FRAME_COUNT // 6) if style == "copper" else 0
    canvas = Raster(backdrop(style, phase))
    turn = progress(time, 6.28, 7.59)
    yaw = 0.29 * math.sin(turn * math.tau) * math.sin(turn * math.pi)
    camera = CAMERAS[style]
    camera = replace(camera, yaw=camera.yaw + yaw, tilt=camera.tilt + yaw * 0.2)
    architecture(canvas, camera, style, time)
    titles(canvas, style, time)
    return canvas


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="directory for the rendered files")
    parser.add_argument("--style", choices=CAMERAS, default="isometric",
                        help="visual style (default: isometric)")
    parser.add_argument("--still", type=float, metavar="SECONDS",
                        help="render a PNG at the given time")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    style = args.style
    if args.still is not None:
        frame = round(args.still * FPS) % FRAME_COUNT
        render(style, frame).png(args.output / f"foundation-{style}.png")
    else:
        frames = (render(style, frame).pixels for frame in range(FRAME_COUNT))
        write_gif(args.output / f"foundation-{style}.gif", frames)


if __name__ == "__main__":
    main()
