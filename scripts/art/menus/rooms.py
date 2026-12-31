"""The grounds the menus stand on: the inside of a card for every room, by the window's shape (`wide`, `mid`, `tall`), and
the wall behind the way into each game (`wall_<mode>`), its suit carved in it."""

from scene import *

# In points of the window each shape is drawn for: how far in from its left and right, its top and its foot the three steps begin.
SHAPES = {
    "wide": dict(win=(844, 402.67), side=(10, 22, 34), top=(41, 55, 68.1), foot=(2.6, 5.2, 8.3), r=26),
    "mid": dict(win=(1180, 813.3), side=(16, 34, 52), top=(60, 78, 95.2), foot=(4.6, 9.2, 13.9), r=34),
    "tall": dict(win=(390, 842.3), side=(3.4, 6.7, 10), top=(40, 52, 64), foot=(9, 17.5, 26), r=26),
}


def inside(s, shape, px):
    c = SHAPES[shape]
    W, H = c["win"]
    U = max(W, H) / 2.6
    w, h = W / U, H / U
    camera(s, w, h, px, D)
    T, GAP = 0.055, 0.035
    m = mat("wall", "#E2260A", rough=0.34, coat=0.35, coat_rough=0.25)
    objs = []
    for k in range(3):
        y = k * (T + GAP)
        f = (D + y) / D
        e, t, b = c["side"][k] / U, c["top"][k] / U, c["foot"][k] / U
        x0, x1, z0, z1 = -w / 2 + e, w / 2 - e, -h / 2 + b, h / 2 - t
        r = (c["r"] + (2 - k) * (c["side"][2] - c["side"][0]) * 0.36) / U
        hole = affinity.translate(rrect((x1 - x0) * f, (z1 - z0) * f, r * f), 0, -(z0 + z1) / 2 * f)
        o = solid(rrect(8, 8, 0.1, 4).difference(hole), T, 0.008, m, step=0.01)
        o.location = (0, y + T / 2, 0)
        objs.append(o)
    Y = 3 * (T + GAP)
    bpy.ops.mesh.primitive_plane_add(size=9, location=(0, Y, 0), rotation=(math.pi / 2, 0, 0))
    e = bpy.context.object
    e.data.materials.append(mat("end", "#FF5A12", rough=0.5, emit="#FF6A1C", strength=0.8))
    objs.append(e)
    zc = -(c["top"][2] - c["foot"][2]) / 2 / U
    for i in range(2):
        area((0, -0.35 - 0.4 * i, zc), (0, 1, zc), w * 1.1, 8 + 6 * i, "#FF6A1C", size_y=h * 0.95)
    studio("#FFD9C8", front=8)


# Each wall's suit and its height, its cloth, the light on it.
WALLS = {
    "online": ("spade", 5.5, "#1238BE", "#8FB2FF"),
    "friends": ("heart", 5.2, "#B00E52", "#FF9CC6"),
    "bots": ("diamond", 5.8, "#B8260A", "#FFB08A"),
    "pass": ("club", 5.5, "#04705E", "#8FF5E4"),
}


def cloth(name, col, glow, scale, amt):
    m = mat(name, col, rough=0.82, sheen=0)
    t = m.node_tree
    b = t.nodes["Principled BSDF"]
    b.inputs["Sheen Weight"].default_value = 0.35
    b.inputs["Sheen Roughness"].default_value = 0.4
    b.inputs["Sheen Tint"].default_value = srgb(glow)
    n = t.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = scale
    n.inputs["Detail"].default_value = 3
    c = t.nodes.new("ShaderNodeTexCoord")
    t.links.new(c.outputs["Object"], n.inputs["Vector"])
    u = t.nodes.new("ShaderNodeBump")
    u.inputs["Strength"].default_value = amt
    u.inputs["Distance"].default_value = 0.02
    t.links.new(n.outputs["Fac"], u.inputs["Height"])
    t.links.new(u.outputs["Normal"], b.inputs["Normal"])
    return m


def wall(s, mode, px):
    s.cycles.max_bounces = 4
    s.view_settings.view_transform = "Standard"
    s.render.film_transparent = False
    camera(s, 16.88, 7.8, px, 40)
    b = s.world.node_tree.nodes["Background"].inputs
    b[0].default_value = (0.25, 0.27, 0.33, 1)
    b[1].default_value = 0.35
    name, tall, main, glow = WALLS[mode]
    q = SUITS[name]
    x0, y0, x1, y1 = q.bounds
    f = tall / (y1 - y0)
    q = round_poly(affinity.scale(affinity.translate(q, -(x0 + x1) / 2, -(y0 + y1) / 2), f, f, origin=(0, 0)), 0.08)
    q = affinity.translate(q, -4.88, -0.22)
    solid(rrect(24, 14, 0.1).difference(q), 0.6, 0.07, cloth("felt", main, glow, 55, 0.3), step=0.04, res=10).location = (0, 0.20, 0)
    solid(q.buffer(0.06), 0.3, 0.0, cloth("carved", main, glow, 55, 0.3), step=0.04, res=2).location = (0, 0.42, 0)
    area((-6, -7, 8), (-3, 0, 0), 4, 620, "#FFFFFF", size_y=4)
    area((3, -10, 1.0), (0.6, 0, 0), 4, 420, glow)


if __name__ == "__main__":
    s, name, px = start([*SHAPES, *("wall_" + m for m in WALLS)], 0, 10)
    if name in SHAPES:
        inside(s, name, px or {"wide": 3240, "mid": 3000, "tall": 2064}[name])
    else:
        wall(s, name[5:], px or 6710)
    render(name, [], [])
