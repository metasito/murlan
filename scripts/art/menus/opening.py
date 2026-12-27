"""The logo in its pieces, all in one frame: the whole word on its plate (`logo`), the plate alone (`plate`), each letter alone
(`letters`: letter_0..11, and letter_12, the M whole, as it stands before the hat comes down on it); and the M of the app's icon
(`mark`). Beside them <name>.json says where the hat sits. The hat itself is hat.webp, a drawing."""

import json
from moulded import *

WORD = (-0.7, -0.6, 7.1, 3.75)
MARK = (-2.7, -2.8, 2.7, 2.6)


def outlines(whole):
    """The letters of both lines, bent as one block, their plate and the hat's seat. Not `whole`, what the hat covers is cut away."""
    W = 6.4
    m, ch = word("MURLAN", W, {2: ("heart", 0.26, 0.0), 4: ("spade", 0.27, 0.02)}, 40)
    r, rc = word("ROYALE", W, {0: ("diamond", 0.27, 0), 1: ("heart", 0.40, -0.01), 3: ("club", 0.27, 0.02)}, 40)

    def band(bot, h, h0):
        def f(x, y, z=None):
            x = np.asarray(x, float)
            y = np.asarray(y, float)
            u = (x - W / 2) / (W / 2)
            return x + 0.09 * u * (y / h0), bot(u) + (y / h0) * h(u)

        return f

    a = [transform(band(lambda u: 1.50 - 0.10 * u * u, lambda u: 1.78 - 0.50 * u * u, ch), g).buffer(0) for g in m]
    b = [transform(band(lambda u: 0.12 - 0.02 * u * u, lambda u: 1.24 - 0.08 * u * u, rc), g).buffer(0) for g in r]
    U = np.linspace(-1, 1, 90)
    mg = 0.21
    X = lambda u: W / 2 + u * (W / 2 + mg + 0.07)
    base = Polygon([(X(u), 1.50 - 0.10 * u * u + 1.78 - 0.50 * u * u + mg) for u in U] + [(X(u), 0.12 - 0.02 * u * u - mg) for u in U[::-1]])
    x0, y0, x1, y1 = a[0].bounds
    bw = (x1 - x0) * 1.36
    hx, hy = (x0 + x1) / 2 - 0.13, y1 - 0.10
    t = math.tan(math.radians(14.9))
    L = lambda x, d: hy + d + (x - hx) * t
    base = unary_union([*a, *b]).buffer(0.30, quad_segs=24).buffer(-0.155, quad_segs=24)
    base = Polygon(max(getattr(base, "geoms", [base]), key=lambda g: g.area).exterior)
    base = base.buffer(-0.10, quad_segs=24).buffer(0.10, quad_segs=24)
    uncut = a[0]
    if not whole:
        base = base.difference(Polygon([(-5, L(-5, 0.02)), (hx - 0.12, L(hx - 0.12, 0.02)), (hx - 0.12, 9), (-5, 9)]))
        q = a[0].difference(Polygon([(-5, L(-5, 0.02)), (hx + bw / 2, L(hx + bw / 2, 0.02)), (hx + bw / 2, 9), (-5, 9)]))
        a[0] = max(getattr(q, "geoms", [q]), key=lambda g: g.area)
    else:
        base = base.buffer(-0.22).buffer(0.22, quad_segs=20)
    base = base.buffer(0.002)
    return a, b, uncut, base, [hx, hy, bw]


def plate(m, base):
    return [slab(base.buffer(0.05, join_style=1), 0.75, 0.05, m.rim, 0.52), slab(base, 0.66, 0.06, m.edge, 0.36)]


def letter(g, m):
    return slab(g.buffer(-0.02, join_style=2), 0.30, 0.05, m, -0.02)


def alone(o, F):
    """Only the piece's own corner of the frame is rendered."""
    r = bpy.context.scene.render
    bpy.context.view_layer.update()
    q = [o.matrix_world @ Vector(c) for c in o.bound_box]
    x0, x1 = min(v.x for v in q), max(v.x for v in q)
    z0, z1 = min(v.z for v in q), max(v.z for v in q)
    e = 0.22
    r.use_border = True
    r.use_crop_to_border = False
    r.border_min_x = max(0, (x0 - e - F[0]) / (F[2] - F[0]))
    r.border_max_x = min(1, (x1 + e - F[0]) / (F[2] - F[0]))
    r.border_min_y = max(0, (z0 - e - F[1]) / (F[3] - F[1]))
    r.border_max_y = min(1, (z1 + e - F[1]) / (F[3] - F[1]))


def mark(m):
    w0, w1 = 1.66, 2.06
    g = Polygon([(-w1, -2.15), (w1, -2.15), (w0, 2.05), (-w0, 2.05)]).difference(Polygon([(-1.22, 2.1), (1.22, 2.1), (0.0, -0.02)]))
    sp = suit("spade", 1.80, 0, -1.19)
    fx = sp.intersection(Polygon([(-2, -2.075), (2, -2.075), (2, -2.055), (-2, -2.055)])).bounds
    g = g.difference(unary_union([sp, Polygon([(fx[0], -2.06), (fx[2], -2.06), (fx[2], -3), (fx[0], -3)])])).buffer(0.05).buffer(-0.10).buffer(0.05)
    base = Polygon([(-w1, -2.15), (w1, -2.15), (w0, 2.05), (-w0, 2.05)]).buffer(0.26, quad_segs=24)
    bw = (w0 + 0.30) * 2 * 1.10
    hx, hy = 0.0, 1.60
    t = math.tan(math.radians(12.9))
    L = lambda x, d: hy + d + (x - hx) * t
    K = Polygon([(-9, L(-9, 0.02)), (9, L(9, 0.02)), (9, 20), (-9, 20)])
    g = g.difference(K)
    base = base.difference(K)
    slab(base.buffer(0.07, join_style=1), 0.80, 0.06, m.rim, 0.54)
    slab(base, 0.70, 0.08, m.edge, 0.36)
    for q in getattr(g, "geoms", [g]):
        if q.area > 0.1:
            slab(q, 0.44, 0.10, m.pearl, -0.08)
    return [hx, hy, bw]


if __name__ == "__main__":
    s, name, px = start(["logo", "plate", "letters", "mark"], 0, 36)
    m = workshop(s)
    if name == "mark":
        F = MARK
        hat = mark(m)
        look(F, px or 1200, 9, 0, -2.4)
        render(name, [], [])
    else:
        F = WORD
        a, b, uncut, base, hat = outlines(name == "plate")
        look(F, px or 2000, 9, 0, -3.0)
        if name != "letters":
            plate(m, base)
        if name == "plate":
            render(name, [], [])
        else:
            pieces = [letter(g, m.pearl if k < 6 or k == 12 else m.yellow) for k, g in enumerate([*a, *b, *([uncut] if name == "letters" else [])])]
            if name == "logo":
                render(name, [], [])
            else:
                for k, o in enumerate(pieces):
                    for x in pieces:
                        x.hide_render = x is not o
                    alone(o, F)
                    render(f"letter_{k}", [o], [o])
    json.dump({"frame": F, "hat": hat}, open(os.path.join(sys.argv[2], name + ".json"), "w"))
