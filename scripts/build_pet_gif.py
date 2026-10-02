import argparse
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter


SIZE = 256
SCALE = 2
FRAMES = 96
TAU = math.tau
COLORS = ((88, 211, 247), (104, 159, 249), (81, 235, 218))


def orbit(angle, index, phase):
    tilt = 0.92 + index * 0.19 + math.sin(phase + index)*0.14
    radius = 90 + index * 5
    x = radius * math.cos(angle)
    y = radius * math.sin(angle) * math.cos(tilt)
    z = radius * math.sin(angle) * math.sin(tilt)
    turn = phase * (-1 if index == 1 else 1) + index * TAU / 3
    return (128 + x * math.cos(turn) - y * math.sin(turn),
            128 + x * math.sin(turn) + y * math.cos(turn), z)


def ellipse(draw, x, y, radius, color):
    draw.ellipse(tuple(round(v * SCALE) for v in
                       (x-radius, y-radius, x+radius, y+radius)), fill=color)


def sphere(draw, x, y, radius, color):
    ellipse(draw, x, y, radius + 0.8, (17, 43, 66, 255))
    for step in range(20):
        ratio = step / 20
        shade = 0.52 + ratio * 0.48
        ellipse(draw, x-radius*ratio*0.23, y-radius*ratio*0.25,
                radius*(1-ratio*0.92), tuple(round(c*shade) for c in color)+(255,))
    ellipse(draw, x-radius*0.28, y-radius*0.3, radius*0.16, (230, 249, 255, 255))


def render_frame(index):
    phase = index / FRAMES * TAU
    base = Image.new("RGBA", (SIZE*SCALE, SIZE*SCALE))
    halo = Image.new("RGBA", base.size)
    hd = ImageDraw.Draw(halo)
    ellipse(hd, 128, 128, 24, (60, 165, 223, 110))
    base = Image.alpha_composite(base, halo.filter(ImageFilter.GaussianBlur(12*SCALE)))
    draw = ImageDraw.Draw(base)
    layers = []
    for track, color in enumerate(COLORS):
        points = [orbit(i / 160 * TAU, track, phase) for i in range(161)]
        draw.line([(round(p[0]*SCALE), round(p[1]*SCALE)) for p in points],
                  fill=(20, 52, 72, 235), width=3*SCALE)
        for a, b in zip(points, points[1:]):
            layers.append(((a[2]+b[2])/2, "line", (a, b, color)))
        for electron in range(2):
            cycle = (index / FRAMES * 2 + track / 3 + electron * 0.5) % 1
            visibility = min(1, cycle/0.16, (0.81-cycle)/0.16)
            if visibility <= 0:
                continue
            angle = phase * (3 if track != 1 else -2) + track*1.9 + electron*math.pi
            position = orbit(angle, track, phase)
            layers.append((position[2]+0.2, "electron", (position, color, visibility)))
            for trail in range(1, 13):
                a = orbit(angle-trail*0.025, track, phase)
                b = orbit(angle-(trail-1)*0.025, track, phase)
                strength = visibility*(1-trail/13)
                trail_color = tuple(round(c*(0.4+strength*0.6)) for c in color)
                layers.append(((a[2]+b[2])/2+0.1, "trail", (a, b, trail_color)))
    layers.append((0, "nucleus", None))
    for depth, kind, values in sorted(layers, key=lambda entry: entry[0]):
        if kind == "nucleus":
            for x, y, radius, color in (
                (122, 119, 7, (70, 156, 207)), (135, 119, 7, (245, 184, 104)),
                (116, 131, 7, (246, 177, 96)), (139, 131, 7, (79, 184, 217)),
                (128, 139, 7, (65, 156, 216)), (128, 128, 8, (253, 199, 122))):
                sphere(draw, x, y, radius, color)
        elif kind in ("line", "trail"):
            a, b, color = values
            coords = [(round(p[0]*SCALE), round(p[1]*SCALE)) for p in (a, b)]
            if kind == "line":
                strength = 0.52 + (depth+100)/200*0.48
                draw.line(coords, fill=tuple(round(c*strength) for c in color)+(255,), width=3)
            else:
                draw.line(coords, fill=color+(255,), width=2*SCALE)
        else:
            (x, y, _), color, visibility = values
            ellipse(draw, x, y, 6*visibility, tuple(round(c*0.55) for c in color)+(255,))
            ellipse(draw, x, y, 3.6*visibility, color+(255,))
            ellipse(draw, x-0.5, y-0.5, 1.9*visibility, (237, 254, 255, 255))
    return base.resize((SIZE, SIZE), Image.Resampling.LANCZOS)


def save_animation(target, preview):
    frames = [render_frame(i) for i in range(FRAMES)]
    atlas = Image.new("RGB", (SIZE*8, SIZE*12), (12, 30, 47))
    for i, frame in enumerate(frames):
        atlas.paste(frame, ((i%8)*SIZE, (i//8)*SIZE), frame)
    palette = atlas.quantize(colors=255, method=Image.Quantize.MEDIANCUT)
    colors = palette.getpalette()[:765] + [0, 0, 0]
    palette.putpalette(colors)
    encoded = []
    for frame in frames:
        indexed = frame.convert("RGB").quantize(palette=palette, dither=Image.Dither.NONE)
        indexed.paste(255, mask=frame.getchannel("A").point(lambda a: 255 if a < 96 else 0))
        encoded.append(indexed)
    target.parent.mkdir(parents=True, exist_ok=True)
    encoded[0].save(target, save_all=True, append_images=encoded[1:],
                    duration=60, loop=0, disposal=2, transparency=255, optimize=False)
    frames[0].save(target.with_suffix(".png"))
    if preview:
        sheet = Image.new("RGB", (SIZE*4, SIZE*2))
        for row, background in enumerate(((245, 248, 250), (17, 30, 44))):
            for column, frame_index in enumerate((0, 12, 24, 36)):
                tile = Image.new("RGB", (SIZE, SIZE), background)
                tile.paste(frames[frame_index], (0, 0), frames[frame_index])
                sheet.paste(tile, (column*SIZE, row*SIZE))
        sheet.save(preview)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("target", type=Path)
    parser.add_argument("--preview", type=Path)
    args = parser.parse_args()
    save_animation(args.target, args.preview)
