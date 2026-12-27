"""What the table says aloud: `bomb_<it|en|sq>`, `royal_<it|en|sq>`, `won_<it|en|sq>`, a run's name and length
`run_<it|en|sq><10..13>`, and a short run's length alone `run_<7..9>`."""

from moulded import *

# As locales/ has them, and moulded in capitals.
SAYS = {
    "bomb_it": "BOMBA",
    "bomb_en": "BOMB",
    "bomb_sq": "KATËRSHE",
    "royal_it": "SCALA REALE",
    "royal_en": "ROYAL STRAIGHT",
    "royal_sq": "Shkallë mbretërore",
    "won_it": "HAI VINTO!",
    "won_en": "YOU WON!",
    "won_sq": "FITOVE!",
    **{f"run_{n}": str(n) for n in (7, 8, 9)},
    **{f"run_{l}{n}": f"{w} {n}" for l, w in (("it", "SCALA"), ("en", "STRAIGHT"), ("sq", "Shkallë")) for n in range(10, 14)},
}
RUN_TALL = 1.4


def width(text):
    xs = [x + p[0] for x, cs in glyphs(text) for c in cs for p in c]
    return max(xs) - min(xs)


def arched(letters, w, cap, tall, drop):
    """The middle letters stand tallest: `tall` there, `drop` less at either end."""
    f = lambda x, y, z=None: (np.asarray(x, float), (np.asarray(y, float) / cap) * (tall - drop * ((np.asarray(x, float) - w / 2) / (w / 2)) ** 2))
    return [transform(f, q).buffer(0) for q in letters]


def say(m, name, px):
    kind, text = name.split("_")[0], SAYS[name].upper()
    if kind == "run":
        letters, _ = word(text, RUN_TALL * width(text) / CAP)
    else:
        w = 5 * {"bomb_it": 1, "bomb_en": 0.8, "bomb_sq": 1.55}.get(name, width(text) / width("BOMBA"))
        letters, cap = word(text, w)
        letters = arched(letters, w, cap, *((1.62, 0.26) if kind == "bomb" else (1.56, 0.18)))
    b = unary_union(letters).buffer(0.30, quad_segs=24).buffer(-0.15, quad_segs=24)
    b = Polygon(max(getattr(b, "geoms", [b]), key=lambda q: q.area).exterior)
    slab(b.buffer(0.045, join_style=1), 0.70, 0.05, m.rim, 0.50)
    slab(b, 0.62, 0.06, m.edge, 0.35)
    for q in letters:
        slab(q.buffer(-0.02, join_style=2), 0.30, 0.05, m.yellow, -0.02)
    x0, y0, x1, y1 = b.bounds
    look((x0 - 0.2, y0 - 0.2, x1 + 0.2, y1 + 0.2), px or {"bomb": 900, "run": round(165 * (x1 - x0 + 0.4))}.get(kind) or int(180 * w))


if __name__ == "__main__":
    s, name, px = start(SAYS, 0, 36)
    say(workshop(s), name, px)
    render(name, [], [])
