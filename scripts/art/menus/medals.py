"""The places of a match: `gold`, `silver`, `bronze`, and the last seat's own, `last2`, `last3`, `last4`."""

from moulded import *

NUMERALS = TTFont(os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../../assets/fonts/SpecialGothic_Title.ttf"))
# Rim, enamel, numeral.
SET = {
    "gold": ("#F0B83A", "#FFC61E", "1"),
    "silver": ("#D9DDE6", "#C9D0DE", "2"),
    "bronze": ("#C77A3C", "#C4622A", "3"),
    **{f"last{n}": ("#4A4D5A", "#1D1E25", str(n)) for n in (2, 3, 4)},
}


def numeral(ch):
    rings = [Polygon(c).buffer(0) for c in outline(NUMERALS, ch)[0]]
    rings.sort(key=lambda r: -r.area)
    g = rings[0]
    for r in rings[1:]:
        g = g.difference(r) if g.contains(r.representative_point()) else g.union(r)
    x0, y0, x1, y1 = g.bounds
    k = 0.40 / (y1 - y0)
    g = affinity.scale(affinity.translate(g, -(x0 + x1) / 2, -(y0 + y1) / 2), k, k, origin=(0, 0))
    if ch == "1":
        g = affinity.translate(g, -0.012, 0)
    return g.buffer(0.008, quad_segs=8)


def medal(kind):
    rim, face, ch = SET[kind]
    R = mat("rim", rim, rough=0.2, metal=0.8 if not kind.startswith("last") else 0.75, coat=0.7, coat_rough=0.06)
    E = mat("enamel", face, rough=0.3, coat=1, coat_rough=0.05)
    K = mat("ink", "#15151A" if not kind.startswith("last") else "#EFE3C6", rough=0.2, coat=1)
    o = []
    o.append(solid(Point(0, 0).buffer(0.40, 96), 0.10, 0.04, E, flip=False, step=0.012))
    bpy.ops.mesh.primitive_torus_add(
        location=(0, -0.035, 0), major_radius=0.405, minor_radius=0.062, major_segments=192, minor_segments=40, rotation=(math.pi / 2, 0, 0)
    )
    t = bpy.context.object
    t.data.materials.append(R)
    smooth(t)
    o.append(t)
    n = 28
    for i in range(n):
        a = 2 * math.pi * i / n
        o.append(ball((0.318 * math.cos(a), -0.052, 0.318 * math.sin(a)), 0.0135, R))
    m = solid(numeral(ch), 0.07, 0.014, K, flip=False, step=0.004)
    m.location = (0, -0.07, 0)
    o.append(m)
    g = group(o, "medal")
    g.rotation_euler = (math.radians(5), 0, math.radians(-6))
    return g


if __name__ == "__main__":
    s, name, px = start(SET, 480, 72)
    g = medal(name)
    camera(s, 1.0, 1.0, px, D)
    studio("#FFFFFF", key=95, front=38)
    area((0.2, -3.4, -1.4), (0, 0, 0), 2.6, 20, size_y=0.8)
    render(name, [g], [g])
