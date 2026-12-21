#!/usr/bin/env python3
"""Render the original mock photos used by the browser photo library.

Everything here is drawn procedurally with Pillow: nothing is downloaded and no
external picture or font is read. Portraits are deliberately stylised (soft
gradient backdrop, simple head-and-shoulders shapes) so that they read as mock
data rather than real people. Output is deterministic apart from the WebP
encoder version.

    python tools/generate-mock-photos.py            # writes public/media/mock/ and public/media/backgrounds/
    python tools/generate-mock-photos.py --out DIR  # somewhere else
    python tools/generate-mock-photos.py --only backgrounds  # (or: mock) only one of the two sets

The list of files, sizes and alt text is mirrored by `mockPhotos` and `backgroundPhotos` in
src/photo-library.js; keep the two in step when adding or removing a picture.
"""
import argparse
import math
import random
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps

SS = 3                      # supersampling factor for crisp edges
PORTRAIT = (480, 640)       # 3:4, like the camera viewfinder
LANDSCAPE = (640, 480)      # 4:3
QUALITY = 74


def rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def mix(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def shade(c, t):
    """t<0 darkens, t>0 lightens."""
    return mix(c, (0, 0, 0), -t) if t < 0 else mix(c, (255, 255, 255), t)


def ramp(stops, t):
    t = max(0.0, min(1.0, t))
    for (p0, c0), (p1, c1) in zip(stops, stops[1:]):
        if t <= p1:
            return mix(c0, c1, (t - p0) / (p1 - p0) if p1 > p0 else 0)
    return stops[-1][1]


def vgrad(size, stops):
    w, h = size
    img = Image.new('RGB', size)
    d = ImageDraw.Draw(img)
    for y in range(h):
        d.line([(0, y), (w, y)], fill=ramp(stops, y / max(1, h - 1)))
    return img


def layer(img, shape, fill, blur=0, alpha=1.0):
    """Composite `fill` through a mask drawn by shape(draw)."""
    mask = Image.new('L', img.size, 0)
    shape(ImageDraw.Draw(mask))
    if blur:
        mask = mask.filter(ImageFilter.GaussianBlur(blur))
    if alpha < 1:
        mask = mask.point(lambda v: int(v * alpha))
    img.paste(Image.new('RGB', img.size, fill), (0, 0), mask)


def glow(img, cx, cy, r, color, alpha=0.5):
    layer(img, lambda d: d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=255), color, blur=r * 0.45, alpha=alpha)


def finish(img, size, path):
    img = img.resize(size, Image.LANCZOS)
    img.save(path, 'WEBP', quality=QUALITY, method=6)
    return img.size


# --------------------------------------------------------------------------
# Portraits

PEOPLE = [
    # file, skin, hair colour, hair style, cloth, collar, backdrop top/bottom, extras
    dict(file='person-amara', skin='#7a4a2c', hair='#1b1210', style='afro', cloth='#f2b11c', collar='crew', bg=('#1f7a8c', '#bfe3e0')),
    dict(file='person-liam', skin='#f0c3a1', hair='#5b3a24', style='short', cloth='#2f5aa8', collar='v', bg=('#f4a261', '#fbe3c4'), glasses=True),
    dict(file='person-mei', skin='#e0ac7e', hair='#15121b', style='long', cloth='#9b2c3a', collar='crew', bg=('#8e7cc3', '#e6def5')),
    dict(file='person-omar', skin='#a8693f', hair='#17120f', style='short', cloth='#3d7a4a', collar='v', bg=('#c9a86a', '#f1e4c4'), beard=True),
    dict(file='person-sofia', skin='#f3d0b6', hair='#a34a22', style='bun', cloth='#f6f3ea', collar='crew', bg=('#56b4a0', '#d6f1e9')),
    dict(file='person-kenji', skin='#e9bd94', hair='#0e0e12', style='side', cloth='#3b3f4a', collar='hood', bg=('#4a90d9', '#cfe6fa')),
]


def portrait(p):
    W, H = PORTRAIT[0] * SS, PORTRAIT[1] * SS
    img = vgrad((W, H), [(0, rgb(p['bg'][0])), (1, rgb(p['bg'][1]))])
    skin, hair, cloth = rgb(p['skin']), rgb(p['hair']), rgb(p['cloth'])
    cx, cy = W / 2, H * 0.395
    rx, ry = W * 0.2, H * 0.215
    hair_top = cy - ry * 0.28           # where the hairline sits
    glow(img, cx, cy, W * 0.42, (255, 255, 255), 0.35)

    # back hair
    if p['style'] == 'afro':
        layer(img, lambda m: m.ellipse([cx - rx * 1.55, cy - ry * 1.5, cx + rx * 1.55, cy + ry * 0.7], fill=255), hair)
    elif p['style'] == 'long':
        layer(img, lambda m: m.rounded_rectangle([cx - rx * 1.22, cy - ry * 1.05, cx + rx * 1.22, H * 0.80], radius=rx * 0.7, fill=255), hair)
    elif p['style'] == 'bun':
        layer(img, lambda m: m.ellipse([cx - rx * 0.42, cy - ry * 1.55, cx + rx * 0.42, cy - ry * 0.75], fill=255), shade(hair, -0.1))

    # shoulders and clothing
    layer(img, lambda m: m.ellipse([cx - W * 0.50, H * 0.69, cx + W * 0.50, H * 1.30], fill=255), cloth)
    # neck
    neck = shade(skin, -0.12)
    layer(img, lambda m: m.rounded_rectangle([cx - W * 0.082, cy + ry * 0.55, cx + W * 0.082, H * 0.74], radius=W * 0.03, fill=255), neck)
    # neckline
    if p['collar'] == 'v':
        layer(img, lambda m: m.polygon([(cx - W * 0.13, H * 0.705), (cx + W * 0.13, H * 0.705), (cx, H * 0.80)], fill=255), neck)
        layer(img, lambda m: m.line([(cx - W * 0.13, H * 0.705), (cx, H * 0.80), (cx + W * 0.13, H * 0.705)], fill=255, width=int(W * 0.012)), shade(cloth, 0.25))
    elif p['collar'] == 'hood':
        layer(img, lambda m: m.ellipse([cx - W * 0.17, H * 0.665, cx + W * 0.17, H * 0.79], fill=255), shade(cloth, -0.25))
        layer(img, lambda m: m.ellipse([cx - W * 0.11, H * 0.69, cx + W * 0.11, H * 0.77], fill=255), neck)
        for sx in (-1, 1):
            layer(img, lambda m, sx=sx: m.line([(cx + sx * W * 0.06, H * 0.77), (cx + sx * W * 0.07, H * 0.87)], fill=255, width=int(W * 0.01)), shade(cloth, 0.55))
    else:
        layer(img, lambda m: m.ellipse([cx - W * 0.11, H * 0.69, cx + W * 0.11, H * 0.77], fill=255), neck)
    # soft shadow under the chin
    layer(img, lambda m: m.ellipse([cx - rx * 0.8, cy + ry * 0.7, cx + rx * 0.8, cy + ry * 1.15], fill=255), shade(skin, -0.35), blur=W * 0.015, alpha=0.4)

    # ears, head
    for sx in (-1, 1):
        ex = cx + sx * rx * 0.98
        layer(img, lambda m, ex=ex: m.ellipse([ex - rx * 0.13, cy - ry * 0.02, ex + rx * 0.13, cy + ry * 0.36], fill=255), shade(skin, -0.08))
    layer(img, lambda m: m.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=255), skin)
    layer(img, lambda m: m.ellipse([cx - rx * 0.25, cy - ry * 0.85, cx + rx * 1.1, cy + ry * 1.05], fill=255), shade(skin, 0.12), blur=rx * 0.25, alpha=0.45)

    # beard before features so the mouth sits on top of it
    if p.get('beard'):
        def beard(m):
            m.ellipse([cx - rx * 1.02, cy - ry * 0.05, cx + rx * 1.02, cy + ry * 1.04], fill=255)
            m.ellipse([cx - rx * 0.72, cy - ry * 0.42, cx + rx * 0.72, cy + ry * 0.58], fill=0)
        layer(img, beard, hair)

    # front hair
    def cap(top, spread, lift=0.0):
        def draw(m):
            m.ellipse([cx - rx * spread, cy - ry * top, cx + rx * spread, cy + ry * (0.9 - lift)], fill=255)
            m.rectangle([0, hair_top + ry * 0.32, W, H], fill=0)
        return draw

    if p['style'] == 'afro':
        layer(img, cap(1.45, 1.4), hair)
    elif p['style'] == 'short':
        layer(img, cap(1.12, 1.06), hair)
        layer(img, lambda m: m.ellipse([cx - rx * 1.04, cy - ry * 0.55, cx - rx * 0.78, cy + ry * 0.12], fill=255), hair)
        layer(img, lambda m: m.ellipse([cx + rx * 0.78, cy - ry * 0.55, cx + rx * 1.04, cy + ry * 0.12], fill=255), hair)
    elif p['style'] == 'long':
        def long_front(m):
            m.ellipse([cx - rx * 1.1, cy - ry * 1.12, cx + rx * 1.1, cy + ry * 0.9], fill=255)
            m.rectangle([0, hair_top + ry * 0.25, W, H], fill=0)
            m.polygon([(cx, cy - ry * 1.15), (cx - rx * 1.2, cy - ry * 0.05), (cx - rx * 1.2, cy + ry * 0.7), (cx - rx * 0.62, cy + ry * 0.06)], fill=255)
            m.polygon([(cx, cy - ry * 1.15), (cx + rx * 1.2, cy - ry * 0.05), (cx + rx * 1.2, cy + ry * 0.7), (cx + rx * 0.62, cy + ry * 0.06)], fill=255)
        layer(img, long_front, hair)
    elif p['style'] == 'bun':
        layer(img, cap(1.1, 1.05), hair)
    elif p['style'] == 'side':
        def side(m):
            m.ellipse([cx - rx * 1.08, cy - ry * 1.15, cx + rx * 1.08, cy + ry * 0.9], fill=255)
            m.rectangle([0, hair_top + ry * 0.12, W, H], fill=0)
            m.polygon([(cx - rx * 1.0, cy - ry * 0.75), (cx + rx * 1.0, cy - ry * 0.75), (cx + rx * 1.0, cy - ry * 0.12),
                       (cx + rx * 0.35, cy - ry * 0.34), (cx - rx * 0.35, cy - ry * 0.55), (cx - rx * 1.0, cy - ry * 0.42)], fill=255)
        layer(img, side, hair)

    # face
    eye_y, eye_dx = cy + ry * 0.06, rx * 0.42
    for sx in (-1, 1):
        ex = cx + sx * eye_dx
        layer(img, lambda m, ex=ex: m.ellipse([ex - rx * 0.11, eye_y - ry * 0.055, ex + rx * 0.11, eye_y + ry * 0.055], fill=255), (26, 20, 20))
        layer(img, lambda m, ex=ex: m.ellipse([ex - rx * 0.035, eye_y - ry * 0.04, ex + rx * 0.01, eye_y - ry * 0.005], fill=255), (255, 255, 255), alpha=0.85)
        layer(img, lambda m, ex=ex, sx=sx: m.line([(ex - rx * 0.17, eye_y - ry * 0.17 + sx * ry * 0.01), (ex + rx * 0.17, eye_y - ry * 0.2 - sx * ry * 0.01)], fill=255, width=int(W * 0.009)), hair if p['style'] != 'bun' else shade(hair, -0.1))
        layer(img, lambda m, ex=ex: m.ellipse([ex - rx * 0.2, eye_y + ry * 0.16, ex + rx * 0.2, eye_y + ry * 0.36], fill=255), mix(skin, (230, 80, 90), 0.55), blur=W * 0.01, alpha=0.32)
    layer(img, lambda m: m.line([(cx - rx * 0.04, eye_y + ry * 0.12), (cx - rx * 0.1, eye_y + ry * 0.4), (cx + rx * 0.06, eye_y + ry * 0.42)], fill=255, width=int(W * 0.007)), shade(skin, -0.28))
    mouth_y = cy + ry * 0.62
    layer(img, lambda m: m.arc([cx - rx * 0.32, mouth_y - ry * 0.16, cx + rx * 0.32, mouth_y + ry * 0.14], 15, 165, fill=255, width=int(W * 0.011)), (116, 48, 48))
    if p.get('glasses'):
        for sx in (-1, 1):
            ex = cx + sx * eye_dx
            layer(img, lambda m, ex=ex: m.rounded_rectangle([ex - rx * 0.27, eye_y - ry * 0.16, ex + rx * 0.27, eye_y + ry * 0.2], radius=rx * 0.12, outline=255, width=int(W * 0.008)), (40, 40, 46))
        layer(img, lambda m: m.line([(cx - eye_dx + rx * 0.27, eye_y - ry * 0.02), (cx + eye_dx - rx * 0.27, eye_y - ry * 0.02)], fill=255, width=int(W * 0.007)), (40, 40, 46))
    return img


# --------------------------------------------------------------------------
# Scenery helpers

def noise_line(rnd, n, octaves=4):
    """Smooth, repeatable 1-D noise in [0, 1] with n samples."""
    waves = [(rnd.uniform(0.6, 1.4) * (2 ** o), rnd.uniform(0, math.tau), 1 / (1.7 ** o)) for o in range(octaves)]
    total = sum(a for _, _, a in waves)
    out = []
    for i in range(n):
        x = i / (n - 1)
        out.append(sum(a * math.sin(f * math.tau * x * 0.5 + ph) for f, ph, a in waves) / total * 0.5 + 0.5)
    return out


def ridge(rnd, W, base, amp, n=120, sharp=0.0, octaves=5):
    ys = noise_line(rnd, n, octaves)
    pts = []
    for i, v in enumerate(ys):
        v = v if not sharp else (1 - abs(2 * v - 1)) * sharp + v * (1 - sharp)
        pts.append((i / (n - 1) * W, base - v * amp))
    return pts


def fill_ridge(img, pts, bottom, color, blur=0):
    layer(img, lambda m: m.polygon(pts + [(pts[-1][0], bottom), (pts[0][0], bottom)], fill=255), color, blur=blur)


def snow_caps(img, pts, color, depth):
    """White caps on the highest points of a ridge polyline."""
    top = min(y for _, y in pts)

    def caps(m):
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            if y0 < top + depth or y1 < top + depth:
                m.polygon([(x0, y0), (x1, y1), (x1, min(y1 + depth * 0.7, top + depth * 1.1)), (x0, min(y0 + depth * 0.7, top + depth * 1.1))], fill=255)
    cap = Image.new('L', img.size, 0)
    caps(ImageDraw.Draw(cap))
    body = Image.new('L', img.size, 0)
    ImageDraw.Draw(body).polygon(pts + [(pts[-1][0], img.size[1]), (pts[0][0], img.size[1])], fill=255)
    img.paste(Image.new('RGB', img.size, color), (0, 0), ImageChops.multiply(cap, body))


def pine(img, x, base, h, color, w=None):
    w = w or h * 0.42
    tiers = 4

    def draw(m):
        m.rectangle([x - h * 0.025, base - h * 0.08, x + h * 0.025, base], fill=255)
        for i in range(tiers):
            top = base - h + i * h * 0.17
            bottom = base - h * 0.08 - (tiers - 1 - i) * h * 0.14
            half = w * (0.35 + 0.65 * (i + 1) / tiers) / 2
            m.polygon([(x, top), (x - half, bottom), (x + half, bottom)], fill=255)
    layer(img, draw, color)


def stars(img, rnd, count, limit, color=(255, 255, 240)):
    d = ImageDraw.Draw(img)
    for _ in range(count):
        x, y, r = rnd.uniform(0, img.size[0]), rnd.uniform(0, limit), rnd.uniform(0.6, 1.8) * SS
        d.ellipse([x - r, y - r, x + r, y + r], fill=mix((0, 0, 0), color, rnd.uniform(0.5, 1)))


def mist(img, y, h, color, alpha):
    W = img.size[0]
    h = int(h)
    mask = vgrad((W, h * 2), [(0, (0, 0, 0)), (0.5, (255, 255, 255)), (1, (0, 0, 0))]).convert('L')
    full = Image.new('L', img.size, 0)
    full.paste(mask, (0, int(y - h)))
    full = full.point(lambda v: int(v * alpha))
    img.paste(Image.new('RGB', img.size, color), (0, 0), full)


# --------------------------------------------------------------------------
# Scenery

def canvas(size=LANDSCAPE):
    return size[0] * SS, size[1] * SS


def mountains():
    rnd = random.Random(11)
    W, H = canvas()
    img = vgrad((W, H), [(0, rgb('#35508f')), (0.45, rgb('#f2a69a')), (0.7, rgb('#fdd9a3'))])
    glow(img, W * 0.68, H * 0.47, H * 0.34, (255, 236, 190), 0.8)
    layer(img, lambda m: m.ellipse([W * 0.68 - H * 0.07, H * 0.47 - H * 0.07, W * 0.68 + H * 0.07, H * 0.47 + H * 0.07], fill=255), (255, 246, 214))
    far = ridge(rnd, W, H * 0.66, H * 0.46, sharp=1.0)
    fill_ridge(img, far, H, rgb('#8d8fb5'))
    snow_caps(img, far, rgb('#fff1ee'), H * 0.06)
    mist(img, H * 0.66, H * 0.1, (255, 226, 205), 0.6)
    mid = ridge(rnd, W, H * 0.78, H * 0.34, sharp=0.9)
    fill_ridge(img, mid, H, rgb('#5a5f8f'))
    snow_caps(img, mid, rgb('#e8e2ee'), H * 0.035)
    mist(img, H * 0.8, H * 0.09, (235, 205, 205), 0.55)
    near = ridge(rnd, W, H * 0.9, H * 0.14, sharp=0.3)
    fill_ridge(img, near, H, rgb('#2c3b4f'))
    for i in range(22):
        x = W * (i + rnd.uniform(0.1, 0.9)) / 22
        pine(img, x, H * rnd.uniform(0.96, 1.02), H * rnd.uniform(0.09, 0.16), rgb('#16222f'))
    return img


def lake():
    rnd = random.Random(23)
    W, H = canvas()
    horizon = H * 0.56
    sky = vgrad((W, int(horizon)), [(0, rgb('#1d2f5c')), (0.55, rgb('#7b5f9c')), (1, rgb('#f6b78f'))])
    img = Image.new('RGB', (W, H))
    img.paste(sky, (0, 0))
    glow(img, W * 0.3, horizon * 0.88, H * 0.3, (255, 214, 160), 0.7)
    stars(img, rnd, 40, horizon * 0.5)
    back = ridge(rnd, W, horizon, H * 0.3, sharp=0.85)
    fill_ridge(img, back, horizon, rgb('#3a3c70'))
    snow_caps(img, back, rgb('#cfc6e8'), H * 0.045)
    front = ridge(rnd, W, horizon + 4, H * 0.14, sharp=0.2)
    fill_ridge(img, front, horizon, rgb('#1d2140'))
    for i in range(26):
        x = W * (i + rnd.uniform(0.0, 0.9)) / 26
        y = min(front, key=lambda p: abs(p[0] - x))[1]
        pine(img, x, y + 6, H * rnd.uniform(0.05, 0.1), rgb('#14172e'))
    # reflection: mirror the upper half, blur it and tint it
    top = img.crop((0, 0, W, int(horizon)))
    refl = top.transpose(Image.FLIP_TOP_BOTTOM).resize((W, H - int(horizon)), Image.LANCZOS).filter(ImageFilter.GaussianBlur(SS * 3))
    refl = Image.blend(refl, Image.new('RGB', refl.size, rgb('#243a68')), 0.35)
    img.paste(refl, (0, int(horizon)))
    d = ImageDraw.Draw(img)
    for i in range(60):
        y = horizon + (H - horizon) * (i / 60) ** 1.6
        x = rnd.uniform(0, W)
        w = rnd.uniform(20, 90) * SS * (0.4 + i / 60)
        layer(img, lambda m, x=x, y=y, w=w: m.line([(x - w, y), (x + w, y)], fill=255, width=SS), (255, 226, 190), alpha=0.18 + 0.2 * (i / 60))
    return img


def skyline():
    rnd = random.Random(31)
    W, H = canvas()
    ground = H * 0.8
    img = vgrad((W, H), [(0, rgb('#161a45')), (0.4, rgb('#6a3d8f')), (0.62, rgb('#e2678c')), (0.78, rgb('#ffb066'))])
    stars(img, rnd, 70, H * 0.4)
    layer(img, lambda m: m.ellipse([W * 0.78 - H * 0.05, H * 0.16 - H * 0.05, W * 0.78 + H * 0.05, H * 0.16 + H * 0.05], fill=255), (255, 244, 214))
    glow(img, W * 0.78, H * 0.16, H * 0.14, (255, 233, 200), 0.35)

    def row(color, hmin, hmax, wmin, wmax, lit, window):
        x = -rnd.uniform(0, wmax * SS)
        shapes = []
        while x < W:
            bw, bh = rnd.uniform(wmin, wmax) * SS, rnd.uniform(hmin, hmax) * H
            shapes.append((x, ground - bh, x + bw, ground))
            x += bw + rnd.uniform(0, 4) * SS
        layer(img, lambda m: [m.rectangle(s, fill=255) for s in shapes], color)
        if lit:
            def windows(m):
                for x0, y0, x1, y1 in shapes:
                    step = window * SS
                    yy = y0 + step
                    while yy < y1 - step:
                        xx = x0 + step * 0.8
                        while xx < x1 - step:
                            if rnd.random() < lit:
                                m.rectangle([xx, yy, xx + step * 0.5, yy + step * 0.7], fill=255)
                            xx += step * 1.4
                        yy += step * 1.5
            layer(img, windows, (255, 213, 120))
        for x0, y0, x1, y1 in shapes[::4]:
            layer(img, lambda m, x0=x0, y0=y0, x1=x1: m.line([((x0 + x1) / 2, y0), ((x0 + x1) / 2, y0 - rnd.uniform(0.02, 0.06) * H)], fill=255, width=SS), color)

    row(rgb('#3d2b63'), 0.12, 0.38, 22, 48, 0.0, 6)
    mist(img, ground - H * 0.03, H * 0.08, (255, 160, 140), 0.35)
    row(rgb('#1b1530'), 0.08, 0.3, 26, 60, 0.38, 6)
    # river with the skyline mirrored in it
    top = img.crop((0, int(ground - H * 0.2), W, int(ground)))
    refl = top.transpose(Image.FLIP_TOP_BOTTOM).resize((W, int(H - ground)), Image.LANCZOS).filter(ImageFilter.GaussianBlur(SS * 2))
    refl = Image.blend(refl, Image.new('RGB', refl.size, rgb('#241a48')), 0.45)
    img.paste(refl, (0, int(ground)))
    for i in range(34):
        y = ground + (H - ground) * rnd.random()
        x = rnd.uniform(0, W)
        layer(img, lambda m, x=x, y=y: m.line([(x - 40 * SS, y), (x + 40 * SS, y)], fill=255, width=SS), (255, 178, 120), alpha=0.25)
    return img


def forest():
    rnd = random.Random(47)
    W, H = canvas()
    img = vgrad((W, H), [(0, rgb('#d9ead8')), (0.5, rgb('#b6d4b2')), (1, rgb('#5f8a5d'))])
    glow(img, W * 0.55, H * 0.25, H * 0.35, (255, 252, 220), 0.75)
    layers = [('#9dc19a', 0.62, 0.30, 70, 0.35), ('#7aa578', 0.72, 0.38, 60, 0.3), ('#4f7f55', 0.84, 0.44, 52, 0.22), ('#2e5a3c', 0.96, 0.52, 44, 0.0), ('#17372a', 1.06, 0.62, 36, 0.0)]
    for color, base, size, count, fog in layers:
        for i in range(count):
            x = W * (i + rnd.uniform(0.0, 1.0)) / count
            pine(img, x, H * base + rnd.uniform(-8, 8) * SS, H * size * rnd.uniform(0.6, 1.0), rgb(color))
        if fog:
            mist(img, H * base - H * 0.05, H * 0.14, (236, 245, 234), fog + 0.2)
    # light shafts
    for i in range(6):
        x = W * (0.3 + i * 0.09)
        layer(img, lambda m, x=x: m.polygon([(x, 0), (x + 30 * SS, 0), (x + 150 * SS, H), (x + 60 * SS, H)], fill=255), (255, 255, 220), blur=SS * 14, alpha=0.1)
    return img


def beach():
    rnd = random.Random(59)
    W, H = canvas()
    horizon = H * 0.5
    img = vgrad((W, H), [(0, rgb('#3b8fd6')), (0.3, rgb('#9fd2f0')), (0.5, rgb('#fde9c4'))])
    glow(img, W * 0.72, horizon - H * 0.04, H * 0.3, (255, 247, 205), 0.9)
    layer(img, lambda m: m.ellipse([W * 0.72 - H * 0.06, horizon - H * 0.1, W * 0.72 + H * 0.06, horizon + H * 0.02], fill=255), (255, 252, 230))
    for cx, cy, s in ((0.2, 0.16, 1.0), (0.45, 0.1, 0.7), (0.9, 0.2, 0.8)):
        layer(img, lambda m, cx=cx, cy=cy, s=s: [m.ellipse([W * cx + dx * s * SS, H * cy - 12 * SS * s, W * cx + dx * s * SS + 130 * SS * s, H * cy + 22 * SS * s], fill=255) for dx in (-50, 0, 40)], (255, 255, 255), blur=SS * 7, alpha=0.8)
    sea = vgrad((W, int(H * 0.28)), [(0, rgb('#1a7fa3')), (0.5, rgb('#25b2b8')), (1, rgb('#7fe0cf'))])
    img.paste(sea, (0, int(horizon)))
    for i in range(46):
        y = horizon + H * 0.28 * (i / 46) ** 1.4
        x = rnd.uniform(0, W)
        w = rnd.uniform(18, 70) * SS * (0.3 + i / 46)
        layer(img, lambda m, x=x, y=y, w=w: m.line([(x - w, y), (x + w, y)], fill=255, width=SS), (255, 255, 255), alpha=0.28)
    sand_top = horizon + H * 0.26
    shore = [(x, sand_top + math.sin(x / W * math.tau * 1.5) * H * 0.02 + H * 0.02) for x in range(0, W + 1, 8 * SS)]
    layer(img, lambda m: m.polygon(shore + [(W, H), (0, H)], fill=255), rgb('#f3dba5'))
    layer(img, lambda m: m.line([(x, y - 3 * SS) for x, y in shore], fill=255, width=int(7 * SS)), (255, 255, 255), blur=SS * 2, alpha=0.9)
    layer(img, lambda m: m.polygon([(x, y + 12 * SS) for x, y in shore] + [(W, H), (0, H)], fill=255), rgb('#e5c486'), blur=SS * 6, alpha=0.7)
    # sailboat
    bx, by = W * 0.36, horizon + H * 0.03
    layer(img, lambda m: (m.polygon([(bx, by - H * 0.1), (bx, by - H * 0.01), (bx + H * 0.06, by - H * 0.01)], fill=255), m.polygon([(bx - H * 0.01, by - H * 0.08), (bx - H * 0.01, by - H * 0.01), (bx - H * 0.05, by - H * 0.01)], fill=255)), (255, 255, 255))
    layer(img, lambda m: m.polygon([(bx - H * 0.06, by), (bx + H * 0.07, by), (bx + H * 0.05, by + H * 0.015), (bx - H * 0.04, by + H * 0.015)], fill=255), rgb('#b5483c'))
    # palm tree
    base = (W * 0.13, H * 1.02)
    top = (W * 0.2, H * 0.34)
    pts = [(base[0] + (top[0] - base[0]) * t + math.sin(t * math.pi) * -W * 0.05, base[1] + (top[1] - base[1]) * t) for t in [i / 30 for i in range(31)]]
    for (x0, y0), (x1, y1), w in zip(pts, pts[1:], [int(W * (0.026 - 0.012 * i / 30)) for i in range(30)]):
        layer(img, lambda m, a=(x0, y0), b=(x1, y1), w=w: m.line([a, b], fill=255, width=w), rgb('#6b4a2c'))
    for ang, ln in ((-160, 0.2), (-130, 0.23), (-95, 0.17), (-55, 0.23), (-20, 0.2), (10, 0.16), (170, 0.15)):
        a = math.radians(ang)
        tip = (top[0] + math.cos(a) * W * ln, top[1] + math.sin(a) * W * ln * 0.8 + W * 0.07 * abs(math.cos(a)))
        mid = (top[0] + math.cos(a) * W * ln * 0.5, top[1] + math.sin(a) * W * ln * 0.5 - W * 0.04)
        perp = (-math.sin(a) * W * 0.02, math.cos(a) * W * 0.02)
        layer(img, lambda m, tip=tip, mid=mid, perp=perp: m.polygon([top, (mid[0] + perp[0], mid[1] + perp[1]), tip, (mid[0] - perp[0], mid[1] - perp[1])], fill=255), rgb('#2c7a46'))
    return img


def meadow():
    rnd = random.Random(71)
    W, H = canvas()
    img = vgrad((W, H), [(0, rgb('#4d9be0')), (0.55, rgb('#bfe3f7')), (0.62, rgb('#f4f9fb'))])
    for cx, cy, s in ((0.18, 0.18, 1.2), (0.5, 0.1, 0.9), (0.78, 0.24, 1.1), (0.95, 0.12, 0.7)):
        layer(img, lambda m, cx=cx, cy=cy, s=s: [m.ellipse([W * cx + dx * s * SS, H * cy - 16 * SS * s, W * cx + dx * s * SS + 150 * SS * s, H * cy + 26 * SS * s], fill=255) for dx in (-70, -10, 50)], (255, 255, 255), blur=SS * 8, alpha=0.9)
    hills = [('#8fc27a', 0.55, 0.16), ('#6fae5c', 0.66, 0.17), ('#4f9a47', 0.78, 0.16), ('#357f3a', 0.92, 0.12)]
    for color, base, amp in hills:
        fill_ridge(img, ridge(rnd, W, H * base, H * amp, octaves=3), H, rgb(color))
    for i in range(7):
        x, y = W * rnd.uniform(0.05, 0.95), H * rnd.uniform(0.6, 0.72)
        layer(img, lambda m, x=x, y=y: m.rectangle([x - 2 * SS, y - 2 * SS, x + 2 * SS, y + 14 * SS], fill=255), rgb('#4a3a2a'))
        layer(img, lambda m, x=x, y=y: m.ellipse([x - 12 * SS, y - 26 * SS, x + 12 * SS, y - 4 * SS], fill=255), rgb('#2f6d36'))
    palette = ['#ffffff', '#ffd23f', '#f25c54', '#f7a1c4', '#ffffff']
    d = ImageDraw.Draw(img)
    for _ in range(220):
        x, y = rnd.uniform(0, W), H * (0.82 + 0.18 * rnd.random() ** 0.6)
        r = (1.5 + 3.5 * (y / H - 0.8) / 0.2) * SS
        d.ellipse([x - r, y - r, x + r, y + r], fill=rgb(rnd.choice(palette)))
    return img


SCENES = {
    'scene-mountains': mountains,
    'scene-lake': lake,
    'scene-skyline': skyline,
    'scene-forest': forest,
    'scene-beach': beach,
    'scene-meadow': meadow,
}


# --------------------------------------------------------------------------
# Start backgrounds: 480x800 portrait textures and abstracts for the Start background picker.
# Smooth value noise, soft gradients and simple vector shapes only. The WebP quality is lowered
# per picture until the file fits BG_LIMIT.

BACKGROUND = (480, 800)
BG_SS = 2                                   # supersampling factor for the vector shapes
BG_CANVAS = (BACKGROUND[0] * BG_SS, BACKGROUND[1] * BG_SS)
BG_LIMIT = 10 * 1024


def lut_color(gray, stops):
    """Map an 'L' image through a colour ramp."""
    table = [ramp(stops, i / 255) for i in range(256)]
    return Image.merge('RGB', [gray.point([c[k] for c in table]) for k in range(3)])


def value_noise(rnd, size, cells):
    """Smooth 'L' noise: a coarse random grid enlarged with bicubic interpolation."""
    gw, gh = cells
    return Image.frombytes('L', (gw, gh), rnd.randbytes(gw * gh)).resize(size, Image.BICUBIC)


def fbm(rnd, size, base=(3, 5), octaves=5, gain=0.5):
    """Layered value noise stretched to the full tonal range."""
    out = value_noise(rnd, size, base)
    alpha = gain
    for o in range(1, octaves):
        out = Image.blend(out, value_noise(rnd, size, (base[0] * 2 ** o, base[1] * 2 ** o)), alpha)
        alpha *= gain
    return ImageOps.autocontrast(out, cutoff=1)


def grain(img, rnd, amount):
    n = Image.frombytes('L', img.size, rnd.randbytes(img.size[0] * img.size[1])).point(lambda v: 128 + int((v - 128) * amount))
    return ImageChops.add(img, Image.merge('RGB', [n, n, n]), 1, -128)


def vignette(img, strength, color=(0, 0, 0)):
    mask = Image.radial_gradient('L').resize(img.size, Image.BICUBIC).point(lambda v: int(v * strength))
    return Image.composite(Image.new('RGB', img.size, color), img, mask)


def weave(img, period, amount):
    """Fine cross-hatch like woven cloth."""
    w, h = img.size
    cells = Image.new('L', (w // period, h // period))
    cells.putdata([255 if (x + y) % 2 else 196 for y in range(h // period) for x in range(w // period)])
    pattern = cells.resize(img.size, Image.NEAREST).filter(ImageFilter.GaussianBlur(period * 0.25))
    return Image.blend(img, ImageChops.multiply(img, Image.merge('RGB', [pattern] * 3)), amount)


def wander(rnd, W, H, steps, step, turn, start=None, heading=None):
    """A smooth random curve that stays on the canvas."""
    x, y = start or (rnd.uniform(0.1, 0.9) * W, rnd.uniform(0.1, 0.9) * H)
    a = heading if heading is not None else rnd.uniform(0, math.tau)
    pts = [(x, y)]
    for _ in range(steps):
        a += rnd.uniform(-turn, turn)
        x, y = x + math.cos(a) * step, y + math.sin(a) * step
        if not 0.02 * W < x < 0.98 * W or not 0.02 * H < y < 0.98 * H:
            a = math.atan2(H / 2 - y, W / 2 - x) + rnd.uniform(-0.5, 0.5)
            x, y = min(max(x, 0.02 * W), 0.98 * W), min(max(y, 0.02 * H), 0.98 * H)
        pts.append((x, y))
    for _ in range(3):                      # Chaikin corner cutting
        cut = [pts[0]]
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            cut += [(x0 * 0.75 + x1 * 0.25, y0 * 0.75 + y1 * 0.25), (x0 * 0.25 + x1 * 0.75, y0 * 0.25 + y1 * 0.75)]
        pts = cut + [pts[-1]]
    return pts


def sphere(img, cx, cy, r, dark, light, hl=(-0.32, -0.36), steps=36, specular=0.55):
    """A shaded ball: nested discs drifting toward the highlight."""
    d = ImageDraw.Draw(img)
    for i in range(steps):
        t = i / (steps - 1)
        rr = r * (1 - 0.82 * t)
        ox, oy = cx + hl[0] * r * t, cy + hl[1] * r * t
        d.ellipse([ox - rr, oy - rr, ox + rr, oy + rr], fill=mix(dark, light, t ** 1.4))
    sx, sy = cx + hl[0] * r * 0.85, cy + hl[1] * r * 0.85
    layer(img, lambda m: m.ellipse([sx - r * 0.2, sy - r * 0.14, sx + r * 0.2, sy + r * 0.14], fill=255), (255, 255, 255), blur=r * 0.05, alpha=specular)


def leaf_polygon(cx, cy, length, width, angle, bend=0.0, n=28):
    """Outline of a pointed leaf whose midrib runs from (cx, cy) along `angle`."""
    ca, sa = math.cos(angle), math.sin(angle)
    left, right = [], []
    for i in range(n + 1):
        t = i / n
        w = width * math.sin(math.pi * t ** 0.8) * (1 - 0.25 * t)
        u, v = t * length, bend * length * t * t
        for side, out in ((1, left), (-1, right)):
            vv = v + side * w
            out.append((cx + u * ca - vv * sa, cy + u * sa + vv * ca))
    return left + right[::-1]


def leaf(img, cx, cy, length, width, angle, dark, light, vein, bend=0.0, veins=7):
    poly = leaf_polygon(cx, cy, length, width, angle, bend)
    layer(img, lambda m: m.polygon(poly, fill=255), dark)
    ca, sa = math.cos(angle), math.sin(angle)
    inner = leaf_polygon(cx + length * 0.05 * ca - width * 0.18 * sa, cy + length * 0.05 * sa + width * 0.18 * ca, length * 0.88, width * 0.62, angle, bend)
    body = Image.new('L', img.size, 0)
    ImageDraw.Draw(body).polygon(poly, fill=255)
    hi = Image.new('L', img.size, 0)
    ImageDraw.Draw(hi).polygon(inner, fill=255)
    hi = ImageChops.multiply(hi.filter(ImageFilter.GaussianBlur(width * 0.22)), body)
    img.paste(Image.new('RGB', img.size, light), (0, 0), hi)
    def ribs(m):
        steps = 60
        def at(t, off=0.0):
            u, v = t * length, bend * length * t * t + off
            return (cx + u * ca - v * sa, cy + u * sa + v * ca)
        m.line([at(i / steps) for i in range(steps + 1)], fill=255, width=max(2, int(width * 0.05)))
        for k in range(1, veins + 1):
            t = k / (veins + 1) * 0.9
            reach = width * math.sin(math.pi * t ** 0.8) * 0.8
            for side in (1, -1):
                m.line([at(t), at(min(1, t + 0.12), side * reach)], fill=255, width=max(1, int(width * 0.025)))
    layer(img, ribs, vein, alpha=0.55)


# Each background below returns an RGB image of BG_CANVAS (or BACKGROUND) size.

def bg_concrete():
    rnd = random.Random(101)
    W, H = BG_CANVAS
    img = lut_color(fbm(rnd, (W, H), (4, 7), 6), [(0, rgb('#656b68')), (0.5, rgb('#868b88')), (1, rgb('#b0b5b0'))])
    tint = value_noise(rnd, (W, H), (2, 4)).point(lambda v: v // 3)
    img.paste(Image.new('RGB', (W, H), rgb('#7d826a')), (0, 0), tint)
    pits = [(rnd.uniform(0, W), rnd.uniform(0, H), rnd.choice((1.2, 1.5, 2, 2.6, 3.4, 4.5)) * BG_SS) for _ in range(260)]
    layer(img, lambda m: [m.ellipse([x - r, y - r * 0.8, x + r, y + r * 0.8], fill=255) for x, y, r in pits], rgb('#262a29'), blur=BG_SS * 0.5)
    layer(img, lambda m: [m.ellipse([x - r, y - r * 0.2, x + r, y + r * 1.5], fill=255) for x, y, r in pits[::2]], rgb('#c9cdc8'), blur=BG_SS * 0.7, alpha=0.35)
    # a long crack with two branches
    x, y, crack = W * 0.6, -10, []
    while y < H * 1.02:
        crack.append((x, y))
        x += rnd.uniform(-1, 1) * 22 * BG_SS + (W * 0.52 - x) * 0.02
        y += rnd.uniform(12, 30) * BG_SS
    branches = [wander(rnd, W, H, 5, 20 * BG_SS, 0.5, crack[len(crack) * k // 7], rnd.choice((0.3, math.pi - 0.3))) for k in (2, 4)]
    for path, width in [(crack, 5)] + [(b, 3) for b in branches]:
        layer(img, lambda m, p=path, w=width: m.line(p, fill=255, width=int(w * BG_SS)), rgb('#202523'), blur=BG_SS * 0.8, alpha=0.9)
        layer(img, lambda m, p=path, w=width: m.line([(px + 5 * BG_SS, py) for px, py in p], fill=255, width=int(w * BG_SS * 0.6)), rgb('#bcc1bb'), blur=BG_SS, alpha=0.45)
    return grain(img, rnd, 0.1)


def bg_teal_fabric():
    rnd = random.Random(103)
    W, H = BG_CANVAS
    img = lut_color(fbm(rnd, (W, H), (3, 5), 4, 0.45), [(0, rgb('#0a6a82')), (0.55, rgb('#1590a8')), (1, rgb('#31b2c6'))])
    img = weave(img, 4, 0.3)
    return grain(vignette(img, 0.5, rgb('#022a35')), rnd, 0.16)


def bg_scribble():
    rnd = random.Random(107)
    W, H = BG_CANVAS
    img = Image.new('RGB', (W, H))
    img.paste(vgrad((W, H), [(0, rgb('#fdbd0b')), (1, rgb('#f0a800'))]), (0, 0))
    glow(img, W * 0.55, H * 0.42, W * 0.7, rgb('#ffd530'), 0.6)
    for _ in range(34):
        pts = wander(rnd, W, H, rnd.randint(16, 28), 34 * BG_SS, 0.9)
        layer(img, lambda m, p=pts: m.line(p, fill=255, width=int(rnd.choice((5, 6, 7)) * BG_SS), joint='curve'), rgb('#e49a00'), blur=BG_SS * 0.8, alpha=0.5)
    img = weave(img, 4, 0.18)
    return grain(vignette(img, 0.18, rgb('#a05a00')), rnd, 0.1)


def bg_silk():
    rnd = random.Random(109)
    w, h = BACKGROUND[0] // 2, BACKGROUND[1] // 2
    p1, p2, p3 = (rnd.uniform(0, math.tau) for _ in range(3))
    stops = [(0, rgb('#35000a')), (0.3, rgb('#8f0a1d')), (0.62, rgb('#d9202f')), (0.84, rgb('#ff5d6b')), (0.95, rgb('#ffb3ba')), (1, rgb('#fff0f0'))]
    ramp_table = [ramp(stops, i / 255) for i in range(256)]
    pixels = []
    for y in range(h):
        v = y / h
        for x in range(w):
            u = x / w
            s = math.sin(6.5 * (0.85 * u + 0.4 * v) + 2.3 * math.sin(4.2 * v + 2.8 * u + p1) + 1.1 * math.sin(9 * u - 3.5 * v + p2) + p3)
            t = (0.5 + 0.5 * s) ** 1.5
            pixels.append(ramp_table[int(t * 255)])
    img = Image.new('RGB', (w, h))
    img.putdata(pixels)
    img = img.resize(BACKGROUND, Image.BICUBIC).filter(ImageFilter.GaussianBlur(1.2))
    return grain(vignette(img, 0.3, rgb('#2a0008')), rnd, 0.06)


def bg_marbles():
    rnd = random.Random(113)
    W, H = BG_CANVAS
    img = vgrad((W, H), [(0, rgb('#c8d3ea')), (0.45, rgb('#8f7fb0')), (1, rgb('#d9633c'))])
    for _ in range(16):
        glow(img, rnd.uniform(0, W), rnd.uniform(0, H), rnd.uniform(0.08, 0.2) * W, rgb(rnd.choice(('#ffd75a', '#ff7a59', '#9a5fd0', '#ffffff', '#4aa3e0'))), 0.3)
    balls = [(0.27, 0.26, 0.2, '#3d1f78', '#c5a2f2'), (0.72, 0.17, 0.17, '#a85b05', '#ffc65a'), (0.45, 0.49, 0.29, '#c9a500', '#fff29a'), (0.12, 0.62, 0.14, '#b01f2a', '#ff8d8d'),
             (0.83, 0.57, 0.15, '#1b5fa6', '#9ed0ff'), (0.7, 0.83, 0.22, '#7d2da0', '#e3a8ff'), (0.22, 0.86, 0.17, '#cf5d12', '#ffc189')]
    for fx, fy, fr, dark, light in balls:
        cx, cy, r = fx * W, fy * H, fr * W
        layer(img, lambda m, cx=cx, cy=cy, r=r: m.ellipse([cx - r * 0.9, cy + r * 0.78, cx + r * 1.05, cy + r * 1.08], fill=255), rgb('#2b1b33'), blur=r * 0.12, alpha=0.4)
        sphere(img, cx, cy, r, rgb(dark), rgb(light))
    return grain(img, rnd, 0.05)


def bg_stalks():
    rnd = random.Random(127)
    W, H = BG_CANVAS
    img = vgrad((W, H), [(0, rgb('#0b2412')), (1, rgb('#020805'))])
    d = ImageDraw.Draw(img)
    ox, oy = W * 0.82, H * 0.64
    for _ in range(150):
        a = math.radians(rnd.uniform(188, 262))
        ln = rnd.uniform(0.35, 1.05) * H
        wd = rnd.uniform(4, 15) * BG_SS
        tip = (ox + math.cos(a) * ln, oy + math.sin(a) * ln)
        base = rgb(rnd.choice(('#2f9a2b', '#3fb736', '#58cc3e', '#8bdc4f', '#1e7a28')))
        d.line([(ox, oy), tip], fill=base, width=int(wd))
        d.line([(ox - wd * 0.2, oy), (tip[0] - wd * 0.2, tip[1])], fill=shade(base, 0.35), width=max(1, int(wd * 0.3)))
    layer(img, lambda m: m.polygon([(W * 0.55, H * 0.66), (W, H * 0.6), (W, H), (W * 0.45, H)], fill=255), rgb('#030a06'), blur=BG_SS * 2)
    layer(img, lambda m: m.polygon([(W * 0.62, H * 0.66), (W * 0.75, H * 0.7), (W * 0.68, H * 0.86), (W * 0.5, H * 0.82)], fill=255), rgb('#06140b'), alpha=0.6)
    return img.filter(ImageFilter.GaussianBlur(BG_SS * 0.9))


def bg_leaf():
    rnd = random.Random(131)
    W, H = BG_CANVAS
    img = vgrad((W, H), [(0, rgb('#5d6f8a')), (0.5, rgb('#8a98ab')), (1, rgb('#4f5d72'))])
    for _ in range(26):
        glow(img, rnd.uniform(0, W), rnd.uniform(0, H), rnd.uniform(0.03, 0.09) * W, rgb(rnd.choice(('#c9d3e0', '#e9e3b0', '#a9b9cc'))), 0.18)
    leaf(img, W * 0.18, H * 0.12, H * 0.5, W * 0.21, math.radians(62), rgb('#b69a14'), rgb('#f7e55a'), rgb('#7a5f08'), bend=0.12, veins=8)
    leaf(img, W * 0.78, H * 0.86, H * 0.28, W * 0.12, math.radians(-120), rgb('#a8851a'), rgb('#e9d044'), rgb('#6e5108'), bend=-0.1, veins=6)
    layer(img, lambda m: m.line([(W * 0.15, H * 0.1), (W * 0.1, H * 0.04)], fill=255, width=int(7 * BG_SS)), rgb('#6e5a14'))
    return grain(img.filter(ImageFilter.GaussianBlur(BG_SS * 0.35)), rnd, 0.06)


def bg_blades():
    rnd = random.Random(137)
    w, h = BACKGROUND
    row = Image.new('RGB', (w, 1))
    x, px = 0, []
    cols = [rgb('#7d2b05'), rgb('#c2540a'), rgb('#e8801d'), rgb('#f6a64a')]
    while x < w:
        bw = rnd.randint(34, 78)
        base = rnd.choice(cols)
        for i in range(bw):
            if x + i >= w:
                break
            t = i / bw
            px.append(shade(base, 0.28 * (0.5 - abs(t - 0.38)) * 2 - 0.1 - 0.18 * (t > 0.88)))
        x += bw
    row.putdata(px[:w])
    img = row.resize((w, h), Image.NEAREST)
    fibers = value_noise(rnd, (w, h), (w // 3, 3)).point(lambda v: 128 + (v - 128) // 2)
    img = ImageChops.add(img, Image.merge('RGB', [fibers] * 3), 1, -128)
    img = ImageChops.multiply(img, vgrad((w, h), [(0, rgb('#ffffff')), (0.6, rgb('#f1e0cf')), (1, rgb('#b39a8a'))]))
    return grain(img.filter(ImageFilter.GaussianBlur(0.6)), rnd, 0.06)


def bg_berries():
    rnd = random.Random(139)
    W, H = BG_CANVAS
    img = lut_color(fbm(rnd, (W, H), (3, 5), 4, 0.6), [(0, rgb('#6c8b3a')), (0.5, rgb('#b7c987')), (1, rgb('#f4f4e4'))]).filter(ImageFilter.GaussianBlur(BG_SS * 12))
    for _ in range(18):
        glow(img, rnd.uniform(0, W), rnd.uniform(0, H), rnd.uniform(0.05, 0.12) * W, rgb(rnd.choice(('#ffffff', '#e7f0b0', '#9fbf5a'))), 0.25)
    layer(img, lambda m: m.line(wander(rnd, W, H, 8, 40 * BG_SS, 0.35, (W * 0.05, H * 0.34), -0.2), fill=255, width=int(5 * BG_SS)), rgb('#3a3326'), blur=BG_SS * 0.5)
    for cx, cy, spread, count in ((0.42, 0.24, 0.15, 11), (0.22, 0.5, 0.12, 8), (0.72, 0.66, 0.16, 12)):
        pts = []
        for i in range(count):
            a = rnd.uniform(0, math.tau)
            rr = rnd.uniform(0.15, 1) * spread * W
            pts.append((cx * W + math.cos(a) * rr, cy * H + math.sin(a) * rr * 1.1))
        for px, py in pts:
            layer(img, lambda m, px=px, py=py: m.line([(cx * W, cy * H - spread * W * 1.3), (px, py)], fill=255, width=int(2 * BG_SS)), rgb('#5d5a35'), alpha=0.8)
        for px, py in sorted(pts, key=lambda p: p[1]):
            r = rnd.uniform(0.022, 0.04) * W
            sphere(img, px, py, r, rgb('#3a0f55'), rgb('#a35dc9'), specular=0.7)
    return grain(img.filter(ImageFilter.GaussianBlur(BG_SS * 0.35)), rnd, 0.05)


def bg_lamp():
    rnd = random.Random(149)
    W, H = BG_CANVAS
    img = lut_color(fbm(rnd, (W, H), (3, 5), 5, 0.55), [(0, rgb('#5a2c10')), (0.5, rgb('#b05a1a')), (1, rgb('#e89a4a'))])
    cx, cy = W * 0.5, H * 0.4
    sphere(img, cx, cy, W * 0.43, rgb('#4a4f55'), rgb('#e6eaee'), hl=(-0.15, -0.4), steps=40, specular=0.0)
    sphere(img, cx, cy, W * 0.34, rgb('#2c313a'), rgb('#9aa3ad'), hl=(0.1, 0.25), steps=30, specular=0.0)
    glass = Image.radial_gradient('L').resize((int(W * 0.5), int(W * 0.5)), Image.BICUBIC)
    lens = lut_color(glass.point(lambda v: 255 - v), [(0, rgb('#0b2f5e')), (0.5, rgb('#2f7fc8')), (1, rgb('#bfe6ff'))])
    mask = Image.new('L', lens.size, 0)
    ImageDraw.Draw(mask).ellipse([0, 0, lens.size[0] - 1, lens.size[1] - 1], fill=255)
    img.paste(lens, (int(cx - lens.size[0] / 2), int(cy - lens.size[1] / 2)), mask.filter(ImageFilter.GaussianBlur(2)))
    layer(img, lambda m: m.ellipse([cx - W * 0.17, cy - W * 0.2, cx + W * 0.02, cy - W * 0.07], fill=255), (255, 255, 255), blur=W * 0.02, alpha=0.6)
    layer(img, lambda m: m.rectangle([W * 0.35, H * 0.4 + W * 0.43, W * 0.65, H], fill=255), rgb('#7a3a12'), blur=W * 0.03, alpha=0.8)
    return grain(vignette(img, 0.35, rgb('#2a1204')), rnd, 0.1)


def bg_knocker():
    rnd = random.Random(151)
    W, H = BG_CANVAS
    img = lut_color(fbm(rnd, (W, H), (4, 6), 5, 0.6), [(0, rgb('#120c08')), (0.6, rgb('#3a2a1a')), (1, rgb('#6b5236'))])
    cx = W * 0.5
    ring = Image.new('RGB', (W, H))
    ring_mask = Image.new('L', (W, H), 0)
    ro, ri = W * 0.33, W * 0.24
    ImageDraw.Draw(ring_mask).ellipse([cx - ro, H * 0.64 - ro, cx + ro, H * 0.64 + ro], fill=255)
    ImageDraw.Draw(ring_mask).ellipse([cx - ri, H * 0.64 - ri, cx + ri, H * 0.64 + ri], fill=0)
    sphere(ring, cx, H * 0.64, ro, rgb('#5a3a14'), rgb('#e0b25a'), hl=(-0.2, -0.45), steps=40, specular=0.0)
    img.paste(ring, (0, 0), ring_mask.filter(ImageFilter.GaussianBlur(1.2)))
    # the boss and the plate it hangs from
    layer(img, lambda m: m.ellipse([cx - W * 0.2, H * 0.27 - W * 0.2, cx + W * 0.2, H * 0.27 + W * 0.2], fill=255), rgb('#0b0704'), blur=W * 0.03, alpha=0.6)
    sphere(img, cx, H * 0.26, W * 0.19, rgb('#47300f'), rgb('#f0c46a'), steps=40)
    sphere(img, cx, H * 0.26, W * 0.09, rgb('#3a2509'), rgb('#e5b559'), hl=(0.1, 0.2), steps=24, specular=0.2)
    layer(img, lambda m: m.rounded_rectangle([cx - W * 0.03, H * 0.26, cx + W * 0.03, H * 0.64 - ro * 0.9], radius=W * 0.02, fill=255), rgb('#8a6128'), blur=2)
    return grain(img, rnd, 0.1)


def bg_waves():
    rnd = random.Random(157)
    W, H = BACKGROUND
    base = value_noise(rnd, (W, H), (7, 56))
    base = Image.blend(base, value_noise(rnd, (W, H), (14, 120)), 0.5)
    base = Image.blend(base, value_noise(rnd, (W, H), (20, 120)), 0.2)
    img = lut_color(ImageOps.autocontrast(base, cutoff=1), [(0, rgb('#12353d')), (0.45, rgb('#2d6a73')), (0.8, rgb('#6aa5a3')), (1, rgb('#dcefe8'))])
    return grain(vignette(img.filter(ImageFilter.GaussianBlur(1.1)), 0.3, rgb('#07181c')), rnd, 0.02)


def bg_green_leaves():
    rnd = random.Random(163)
    W, H = BG_CANVAS
    img = vgrad((W, H), [(0, rgb('#0b2a12')), (1, rgb('#04140a'))])
    specs = [(0.05, 0.1, 0.62, 0.22, 55), (0.9, 0.18, 0.55, 0.2, 128), (0.1, 0.55, 0.6, 0.2, 18), (0.95, 0.62, 0.58, 0.21, -150), (0.3, 0.92, 0.55, 0.19, -42), (0.62, 0.45, 0.5, 0.17, 100)]
    for fx, fy, fl, fw, ang in specs:
        shade_k = rnd.uniform(-0.1, 0.1)
        leaf(img, fx * W, fy * H, fl * H, fw * W, math.radians(ang), shade(rgb('#1b6a2a'), shade_k), shade(rgb('#7bc043'), shade_k), rgb('#0f3d1a'), bend=rnd.uniform(-0.1, 0.1), veins=9)
    return grain(vignette(img, 0.35, rgb('#020a05')), rnd, 0.05)


def bg_red_foliage():
    rnd = random.Random(167)
    W, H = BG_CANVAS
    img = lut_color(fbm(rnd, (W, H), (3, 5), 4, 0.5), [(0, rgb('#5d5148')), (0.6, rgb('#8d8077')), (1, rgb('#bcb0a5'))]).filter(ImageFilter.GaussianBlur(BG_SS * 5))
    colors = ['#a31621', '#c9242f', '#e0414f', '#f26d7d', '#7d1020', '#d9526a', '#b01f45']
    for i in range(160):
        t = rnd.random()
        cx = W * (0.15 + 0.7 * t + rnd.uniform(-0.18, 0.18))
        cy = H * (0.95 - 0.8 * t + rnd.uniform(-0.12, 0.12))
        size = H * rnd.uniform(0.03, 0.075) * (0.7 + 0.5 * t)
        c = rgb(rnd.choice(colors))
        leaf(img, cx, cy, size, size * 0.34, rnd.uniform(0, math.tau), shade(c, -0.15), shade(c, 0.2), shade(c, -0.4), bend=rnd.uniform(-0.15, 0.15), veins=2)
    return grain(vignette(img, 0.2, rgb('#2a1a18')), rnd, 0.05)


def bg_orange_moon():
    rnd = random.Random(173)
    W, H = BG_CANVAS
    img = lut_color(fbm(rnd, (W, H), (2, 4), 3, 0.5), [(0, rgb('#03040a')), (1, rgb('#0d1226'))])
    cx, cy, r = W * 0.78, H * 0.62, W * 0.62
    glow(img, cx, cy, r * 1.35, rgb('#c24a00'), 0.5)
    sphere(img, cx, cy, r, rgb('#d14800'), rgb('#ffb21f'), hl=(-0.38, -0.34), steps=60, specular=0.0)
    return grain(img, rnd, 0.04)


def bg_grass():
    rnd = random.Random(179)
    W, H = BG_CANVAS
    img = vgrad((W, H), [(0, rgb('#5aa0dc')), (0.38, rgb('#cfe6f3')), (0.46, rgb('#d9d6a6'))])
    glow(img, W * 0.7, H * 0.2, W * 0.35, (255, 255, 255), 0.4)
    palette = ['#b09a4a', '#c8b560', '#8d8a3a', '#d7c97c', '#6c7a2e', '#e8dd96', '#9e8a3e']
    for depth, count, blur in ((0.0, 220, BG_SS * 2.5), (0.5, 260, BG_SS * 1.4), (1.0, 260, BG_SS * 0.5)):
        blades = Image.new('RGB', (W, H))
        mask = Image.new('L', (W, H), 0)
        bd, md = ImageDraw.Draw(blades), ImageDraw.Draw(mask)
        for _ in range(count):
            x0 = rnd.uniform(-0.05, 1.05) * W
            top = H * (0.42 + 0.2 * (1 - depth) + rnd.uniform(0, 0.28) * (1 - 0.5 * depth))
            lean, wid = rnd.uniform(-0.12, 0.12) * W, (1.5 + 3 * depth) * BG_SS
            pts = [(x0 + lean * (t ** 2), H - (H - top) * t) for t in [i / 12 for i in range(13)]]
            c = rgb(rnd.choice(palette))
            bd.line(pts, fill=shade(c, -0.15 * (1 - depth)), width=int(wid), joint='curve')
            md.line(pts, fill=255, width=int(wid), joint='curve')
        if blur:
            mask = mask.filter(ImageFilter.GaussianBlur(blur))
            blades = blades.filter(ImageFilter.GaussianBlur(blur))
        img.paste(blades, (0, 0), mask)
    return img.filter(ImageFilter.GaussianBlur(BG_SS * 0.5))


# file, picture function, alt text (mirrored by `backgroundPhotos` in src/photo-library.js)
BACKGROUNDS = [
    ('concrete', bg_concrete, 'Grey concrete wall with a long crack'),
    ('teal-fabric', bg_teal_fabric, 'Teal woven fabric'),
    ('yellow-scribble', bg_scribble, 'Yellow cloth with a looping scribble pattern'),
    ('red-silk', bg_silk, 'Folds of red silk'),
    ('glass-marbles', bg_marbles, 'Colourful glass marbles'),
    ('green-stalks', bg_stalks, 'Bright green stalks on black'),
    ('yellow-leaf', bg_leaf, 'Yellow leaves on a soft blue-grey backdrop'),
    ('orange-blades', bg_blades, 'Vertical orange blades'),
    ('purple-berries', bg_berries, 'Purple berries on a blurred green backdrop'),
    ('blue-lamp', bg_lamp, 'Chrome lamp with a blue lens on rusty orange'),
    ('bronze-knocker', bg_knocker, 'Bronze door knocker ring'),
    ('green-waves', bg_waves, 'Rippled green-blue water'),
    ('green-leaves', bg_green_leaves, 'Large green leaves'),
    ('red-foliage', bg_red_foliage, 'Red foliage on a warm grey backdrop'),
    ('orange-moon', bg_orange_moon, 'A huge orange sphere on a dark sky'),
    ('golden-grass', bg_grass, 'Golden grass against a pale sky'),
]


def save_fit(img, path, limit=BG_LIMIT):
    """Resize to BACKGROUND and save as WebP, lowering the quality until the file is at most `limit` bytes."""
    if img.size != BACKGROUND:
        img = img.resize(BACKGROUND, Image.LANCZOS)
    for soften in (0, 0.5, 0.9, 1.3):
        picture = img.filter(ImageFilter.GaussianBlur(soften)) if soften else img
        for quality in range(84, 29, -4):
            picture.save(path, 'WEBP', quality=quality, method=6)
            if path.stat().st_size <= limit:
                return img.size
    return img.size


def write_source(out, title, rerun, report):
    total = sum(path.stat().st_size for path, _ in report)
    lines = [f'{path.name:24} {size[0]}x{size[1]}  {path.stat().st_size / 1024:6.1f} KiB' for path, size in report]
    (out / 'SOURCE.txt').write_text(
        f'{title}\n'
        'Generated by tools/generate-mock-photos.py (Python + Pillow): procedural shapes and gradients only.\n'
        'No photograph, stock image or third-party artwork was downloaded, traced or embedded.\n'
        f'{rerun}\n\n'
        + '\n'.join(lines) + f'\n\ntotal {total / 1024:.1f} KiB in {len(report)} files\n', encoding='utf-8')
    print('\n'.join(lines))
    print(f'total {total / 1024:.1f} KiB')


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    media = Path(__file__).resolve().parent.parent / 'public' / 'media'
    parser.add_argument('--out', default=str(media / 'mock'))
    parser.add_argument('--backgrounds-out', default=str(media / 'backgrounds'))
    parser.add_argument('--only', choices=('mock', 'backgrounds'))
    args = parser.parse_args()
    if args.only != 'backgrounds':
        out = Path(args.out)
        out.mkdir(parents=True, exist_ok=True)
        report = []
        for person in PEOPLE:
            path = out / (person['file'] + '.webp')
            report.append((path, finish(portrait(person), PORTRAIT, path)))
        for name, scene in SCENES.items():
            path = out / (name + '.webp')
            report.append((path, finish(scene(), LANDSCAPE, path)))
        write_source(out, 'Original illustrations for the browser photo library mock data.',
                     'Re-run `python tools/generate-mock-photos.py` to regenerate; keep `mockPhotos` in src/photo-library.js in step.', report)
    if args.only != 'mock':
        out = Path(args.backgrounds_out)
        out.mkdir(parents=True, exist_ok=True)
        report = []
        for name, picture, _ in BACKGROUNDS:
            path = out / (name + '.webp')
            report.append((path, save_fit(picture(), path)))
        write_source(out, 'Original textures and abstracts for the Start background picker (Settings > start+theme > choose photo > Backgrounds).',
                     'Re-run `python tools/generate-mock-photos.py --only backgrounds` to regenerate; keep `backgroundPhotos` in src/photo-library.js in step.', report)


if __name__ == '__main__':
    main()
