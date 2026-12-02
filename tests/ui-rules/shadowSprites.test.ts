// tests/ui-rules/shadowSprites.test.ts — the felt's pre-blurred card sprites: a card draws its own outline from a
// sprite shared with every card of its size, and the sheet packs each sprite in a cell of its own.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { cardOutline, type Outline } from "../../components/table/cardShadows.ts";
import type { CardRect } from "../../components/table/cardRects.ts";
import { cellSize, EMPTY_SHELF, pack, placeSprite, spriteDensity, spriteReach, type Cell } from "../../components/table/shadowSprites.ts";

const rect = (over: Partial<CardRect> = {}): CardRect => ({ x: 100, y: 50, w: 64, h: 90, rot: 0, back: false, lift: 0, glow: 0, seen: 1, ...over });
const felt = { sx: 1.2, sy: 1.1, s: 1.3 };
const outline = (over: Partial<CardRect> = {}, midX = 0) => cardOutline(rect(over), felt, midX)!;

describe("a card's sprite", () => {
  test("draws the card's own outline: its height exact, its width and corner within a 500th of it, its blur within 2.5 %", () => {
    for (const over of [{}, { w: 40, h: 56 }, { w: 30, h: 90 }, { seen: 0.3 }, { w: 64 * 1.37, h: 90 * 1.37 }, { h: 90 * Math.cos(0.4) }]) {
      const o = outline(over);
      const { sprite, scale } = placeSprite(o, false);
      const tag = JSON.stringify(over);
      assert.ok(Math.abs(sprite.h * scale - 2 * o.b) < 1e-9, tag);
      assert.ok(Math.abs(sprite.w * scale - 2 * o.a) <= (2 * o.b) / 512 + 1e-9, tag);
      assert.ok(Math.abs(sprite.k * scale - o.k) <= (2 * o.b) / 512 + 1e-9, tag);
      assert.ok(scale >= 1 / 1.026 && scale <= 1.026, `${tag} scale ${scale}`);
    }
  });

  test("is shared by cards of one size wherever they lie and however they turn, and differs for another size", () => {
    const key = (over: Partial<CardRect>) => placeSprite(outline(over), false).sprite.key;
    assert.equal(new Set([key({}), key({ x: 400, y: 300 }), key({ rot: 37 }), key({ back: true })]).size, 1);
    assert.equal(new Set([key({}), key({ w: 40, h: 56 }), key({ seen: 0.5 }), key({ w: 63 })]).size, 4);
  });

  test("lands on the card's centre, turned as the card is, a cut card's toward its row's middle", () => {
    const o = outline({ rot: 12 });
    const at = placeSprite(o, false);
    assert.deepEqual([at.x, at.y, at.t], [o.x, o.y, o.t]);
    const cut: Outline = outline({ seen: 0.25 }, 1000);
    assert.ok(cut.x > 100 * felt.sx);
  });

  test("of a flight steps coarser in width, so a flip or a scaling flight reuses a few sprites", () => {
    const widths = (flying: boolean) => new Set(Array.from({ length: 101 }, (_, i) => placeSprite(outline({ w: 64 * (i / 100) + 0.01 }), flying).sprite.key)).size;
    assert.ok(widths(true) <= 33, String(widths(true)));
    assert.ok(widths(false) > widths(true) * 2, `${widths(false)} vs ${widths(true)}`);
  });

  test("is baked dense enough that its blur scales up smoothly, never past the screen's own pixels", () => {
    assert.equal(spriteDensity(0.5, 3), 3);
    assert.ok(spriteDensity(1.75, 3) * 1.75 >= 2.5 - 1e-9 && spriteDensity(1.75, 3) < 3);
    assert.ok(spriteDensity(9, 3) * 9 >= 2.5 - 1e-9);
    assert.equal(spriteReach(2), 7);
  });
});

describe("the sprite sheet", () => {
  const overlaps = (a: Cell, b: Cell) => a.x < b.x + b.w + 1 && b.x < a.x + a.w + 1 && a.y < b.y + b.h + 1 && b.y < a.y + a.h + 1;

  test("gives each sprite a cell of its own, a pixel clear of every other, across row breaks and later additions", () => {
    const sizes = Array.from({ length: 12 }, (_, i) => cellSize(`s${i}`, placeSprite(outline({ w: 30 + 4 * i }), false).sprite, 1.75, 1.7));
    const first = pack(sizes.slice(0, 7), EMPTY_SHELF, 400, 2000)!;
    const then = pack(sizes.slice(7), first.shelf, 400, 2000)!;
    const cells = Object.values({ ...first.cells, ...then.cells });
    assert.equal(cells.length, 12);
    assert.ok(new Set(cells.map((c) => c.y)).size > 1, "the cells broke onto a second row");
    for (const [i, a] of cells.entries()) {
      assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= 400 && a.y + a.h <= 2000, JSON.stringify(a));
      for (const b of cells.slice(i + 1)) assert.ok(!overlaps(a, b), `${JSON.stringify(a)} ${JSON.stringify(b)}`);
    }
  });

  test("holds a sprite's blur round its box, and refuses what does not fit", () => {
    const sprite = placeSprite(outline(), false).sprite;
    const size = cellSize("a", sprite, 2, 3);
    assert.ok(size.w >= (sprite.w + 2 * spriteReach(2)) * 3 && size.h >= (sprite.h + 2 * spriteReach(2)) * 3);
    assert.equal(pack([size], EMPTY_SHELF, size.w - 1, 10_000), null);
    assert.equal(pack([size], EMPTY_SHELF, 10_000, size.h - 1), null);
    assert.equal(Object.keys(pack([size, size], EMPTY_SHELF, 10_000, 10_000)!.cells).length, 1);
  });
});
