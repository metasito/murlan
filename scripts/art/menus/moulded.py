"""Letters of Passion One moulded in enamel on one dark plate: the outlines, the materials, the light and the camera."""

import os
from types import SimpleNamespace
import numpy as np
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.ttLib import TTFont
from shapely.ops import transform
from scene import *

FONT = TTFont(os.path.join(os.path.dirname(os.path.abspath(__file__)), "fonts", "passion-one-900.woff2"))
CAP = FONT["OS/2"].sCapHeight


def outline(font, ch, fine=0):
    """The contours of a letter, and how far the next one stands. `fine` cuts the straight lines too, for letters that are bent."""
    n = font.getBestCmap()[ord(ch)]
    g = font.getGlyphSet()
    p = DecomposingRecordingPen(g)
    g[n].draw(p)
    cs = []
    cur = []
    for op, a in p.value:
        if op == "moveTo":
            cur = [a[0]]
        elif op == "lineTo":
            cur.append(a[0])
        elif op == "curveTo":
            P = [cur[-1], *a]
            cur += [
                tuple((1 - t) ** 3 * P[0][i] + 3 * (1 - t) ** 2 * t * P[1][i] + 3 * (1 - t) * t * t * P[2][i] + t**3 * P[3][i] for i in (0, 1))
                for t in [k / 12 for k in range(1, 13)]
            ]
        elif op == "qCurveTo":
            pts = list(a)
            if pts[-1] is None:
                pts = pts[:-1]
                m = ((pts[-1][0] + pts[0][0]) / 2, (pts[-1][1] + pts[0][1]) / 2)
                cur = [m]
                pts.append(m)
            st = cur[-1]
            for i in range(len(pts) - 1):
                c = pts[i]
                e = pts[i + 1] if i == len(pts) - 2 else ((pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2)
                cur += [tuple((1 - t) ** 2 * st[j] + 2 * (1 - t) * t * c[j] + t * t * e[j] for j in (0, 1)) for t in [k / 10 for k in range(1, 11)]]
                st = e
        elif op in ("closePath", "endPath"):
            cs.append(cur)
    if fine:
        cs = [
            [
                (x0 + (x1 - x0) * t / k, y0 + (y1 - y0) * t / k)
                for (x0, y0), (x1, y1) in zip(c, c[1:] + c[:1])
                for k in [max(1, int(math.hypot(x1 - x0, y1 - y0) / fine))]
                for t in range(k)
            ]
            for c in cs
        ]
    return cs, font["hmtx"][n][0]


def glyphs(text, fine=0):
    x = 0
    out = []
    for ch in text:
        cs, step = outline(FONT, ch, fine)
        if cs:
            out.append((x, cs))
        x += step
    return out


def suit(k, h, x, y, rot=0):
    q = SUITS[k]
    a, b, c, d = q.bounds
    f = h / (d - b)
    return affinity.translate(
        affinity.rotate(affinity.scale(affinity.translate(q, -(a + c) / 2, -(b + d) / 2), f, -f, origin=(0, 0)), rot, origin=(0, 0)), x, y
    )


def word(text, w, holes={}, fine=0):
    """The letters of `text`, `w` wide, and how tall that makes a capital. A counter named in `holes` becomes a suit."""
    G = []
    for i, (x, cs) in enumerate(glyphs(text, fine)):
        P = [Polygon(c).buffer(0) for c in cs if len(c) > 2]
        P.sort(key=lambda q: -q.area)
        g = P[0]
        for q in P[1:]:
            if g.contains(q.representative_point()):
                if i in holes:
                    c = q.centroid
                    su, h, dy = holes[i]
                    q = suit(su, h * CAP, c.x, c.y + dy * CAP)
                g = g.difference(q)
            else:
                g = g.union(q)
        G.append(affinity.translate(g, x, 0))
    x0 = G[0].bounds[0]
    x1 = G[-1].bounds[2]
    f = w / (x1 - x0)
    return [affinity.scale(affinity.translate(g, -x0, 0), f, f, origin=(0, 0)) for g in G], CAP * f


def workshop(s):
    s.cycles.max_bounces = 6
    s.view_settings.view_transform = "Standard"
    s.view_settings.exposure = -0.35
    return SimpleNamespace(
        pearl=mat("pearl", "#F4F1EE", rough=0.22, coat=1, coat_rough=0.05),
        yellow=mat("yel", "#FFC107", rough=0.30, coat=0.8, coat_rough=0.06),
        edge=mat("edge", "#1C1D25", rough=0.28, metal=0.8, coat=0.5),
        rim=mat("rim", "#9A9DAD", rough=0.2, metal=1),
    )


def slab(p, d, bev, m, y, step=0.014, res=8):
    o = solid(p, d, bev, m, flip=False, step=step, res=res)
    o.location = (0, y, 0)
    return o


def look(F, px, D=11, ox=0, oz=-2.2):
    fw, fh = F[2] - F[0], F[3] - F[1]
    cx, cz = F[0] + fw / 2, F[1] + fh / 2
    c = bpy.data.cameras.new("c")
    o = bpy.data.objects.new("c", c)
    link(o)
    bpy.context.scene.camera = o
    o.location = (cx + ox, -D, cz + oz)
    o.rotation_euler = (math.pi / 2, 0, 0)
    c.sensor_fit = "HORIZONTAL"
    c.angle = 2 * math.atan(fw / 2 / D)
    c.shift_x = -ox / fw
    c.shift_y = -oz / fw
    s = bpy.context.scene
    s.render.resolution_x = px
    s.render.resolution_y = round(px * fh / fw)
    s.world.node_tree.nodes["Background"].inputs[0].default_value = (0.05, 0.05, 0.06, 1)
    k = fw / 7
    area((cx - 3.5 * k, -4.6 * k, cz + 4.6 * k), (cx, 0, cz), 3 * k, 620 * k * k, "#FFFDFA", size_y=2 * k)
    a = area((cx, -8 * k, cz + 0.5), (cx, 0, cz), 7 * k, 150 * k * k, "#FFFFFF", size_y=3 * k)
    a.visible_glossy = False
    area((cx + 5.4 * k, -1.4 * k, cz + 1), (cx, 0, cz), 0.7 * k, 300 * k * k, "#FFFFFF", size_y=4 * k)
    area((cx, -1.6 * k, cz - 4.2 * k), (cx, 0, cz), 9 * k, 150 * k * k, "#FFF1EA", size_y=1 * k)
    area((cx, -2.2 * k, cz + 4.4 * k), (cx, 0, cz), 9 * k, 190 * k * k, size_y=0.5 * k)
    area((cx - 5.6 * k, -1.4 * k, cz), (cx, 0, cz), 0.7 * k, 260 * k * k, "#FFFFFF", size_y=4 * k)
