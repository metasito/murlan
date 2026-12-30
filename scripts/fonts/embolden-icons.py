"""Sets the icons of assets/fonts/Ionicons.subset.ttf as heavy as the type they stand beside.

    pip install fonttools skia-pathops
    node scripts/fonts/build-icon-fonts.mjs && python3 scripts/fonts/embolden-icons.py

Every outline is drawn over with a round pen, so a stroke of 1/16 of the icon becomes one of 1/10; a
filled icon is heavy as it is. It is run once on a freshly built subset: a second run would make them
heavier again, and is refused.
"""
import json
import pathlib

import pathops
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
FONT = ROOT / "assets/fonts/Ionicons.subset.ttf"
GLYPHMAP = "node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json"
PEN = 1 / 10 - 1 / 16
# All line, whatever the lack of "-outline" in their names says.
LINES = {"arrow-forward", "refresh", "swap-horizontal"}
MARK = "Murlan heavy"

font = TTFont(FONT)
name = font["name"]
if any(str(record) == MARK for record in name.names):
    raise SystemExit("already heavy: build the subset again first")
codes = json.loads(next(home / GLYPHMAP for home in (ROOT, *ROOT.parents) if (home / GLYPHMAP).exists()).read_text())
filled = {code for icon, code in codes.items() if f"{icon}-outline" in codes and icon not in LINES}
glyphs, table, em = font.getGlyphSet(), font["glyf"], font["head"].unitsPerEm
for code, glyph in font.getBestCmap().items():
    if code in filled:
        continue
    path = pathops.Path()
    glyphs[glyph].draw(path.getPen(glyphSet=glyphs))
    line = pathops.Path(path)
    line.stroke(PEN * em, pathops.LineCap.ROUND_CAP, pathops.LineJoin.ROUND_JOIN, 4)
    line.convertConicsToQuads()
    heavy = pathops.op(path, line, pathops.PathOp.UNION)
    pen = TTGlyphPen(None)
    heavy.draw(Cu2QuPen(pen, em / 2000, reverse_direction=False))
    table[glyph] = pen.glyph()
    table[glyph].recalcBounds(table)
    font["hmtx"][glyph] = (font["hmtx"][glyph][0], table[glyph].xMin)
name.setName(MARK, 5, 3, 1, 0x409)
font.save(FONT)
print(f"{len(font.getGlyphOrder())} glyphs, {FONT.stat().st_size} B")
