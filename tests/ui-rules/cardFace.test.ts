// tests/ui-rules/cardFace.test.ts — the card face is the thing a card game is looked at
// through, and its geometry is all magic fractions. Two properties are easy to
// break and only noticeable by eye: pips must not touch the corner index, and
// a rank must draw exactly as many pips as its number. Both are pinned
// numerically here.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  CARD_W,
  CARD_H,
  PIP_LAYOUTS,
  PIP_RANKS,
  COURT_RANKS,
  placedPips,
  pipBox,
  indexBox,
  boxesOverlap,
  rankTextWidth,
  INDEX_TEXT_W,
  isWideRank,
  cardScale,
  chipScale,
  faceMarks,
  SUIT_GLYPHS,
  suitMarksPath,
  tableScale,
} from "../../components/cardFaceModel.ts";

// Every face card draws the full pip field and the index at whatever size the
// table's own scale resolves to — checked across the realistic range, from a
// small hand card on an iPhone SE to a field card on a large tablet, since
// there is no longer a discrete "small card" the geometry only has to fit at.
const SIZES = [
  { name: "smallest (SE hand)", w: CARD_W(0.7), h: CARD_H(0.7) },
  { name: "base (scale 1)", w: CARD_W(1), h: CARD_H(1) },
  { name: "largest (tablet field)", w: CARD_W(1.3), h: CARD_H(1.3) },
];
const PIP_SIZES = SIZES;

describe("pip counts", () => {
  test("every pip rank draws exactly as many pips as its rank", () => {
    for (const rank of PIP_RANKS) {
      const expected = Number(rank);
      assert.equal(
        PIP_LAYOUTS[rank].length,
        expected,
        `rank ${rank} lays out ${PIP_LAYOUTS[rank].length} pips`
      );
      assert.equal(placedPips(rank, CARD_W(1), CARD_H(1)).length, expected);
    }
  });

  test("the pip ranks are exactly 2-10 — aces and courts are drawn another way", () => {
    assert.deepEqual(PIP_RANKS.sort(), ["10", "2", "3", "4", "5", "6", "7", "8", "9"].sort());
    for (const court of COURT_RANKS) {
      assert.ok(!(court in PIP_LAYOUTS), `${court} must not draw a pip field`);
    }
    assert.ok(!("A" in PIP_LAYOUTS), "the ace draws one large centred pip");
  });
});

describe("nothing collides with the corner index", () => {
  for (const { name, w, h } of PIP_SIZES) {
    test(`no pip overlaps the index column on a ${name} card`, () => {
      const offenders: string[] = [];
      for (const rank of PIP_RANKS) {
        const index = indexBox(rank, w, h);
        for (const [i, pip] of placedPips(rank, w, h).entries()) {
          if (boxesOverlap(pipBox(pip), index)) {
            offenders.push(
              `${rank}: pip ${i} at x=${pip.x.toFixed(1)} overlaps index right edge ${index.right.toFixed(1)}`
            );
          }
        }
      }
      assert.deepEqual(offenders, [], offenders.join("\n"));
    });
  }

  // The index is drawn at every size, so its glyphs must fit at all of them.
  for (const { name, w, h } of SIZES) {
    test(`the rank glyphs fit inside the index box on a ${name} card`, () => {
      // "10" is the only two-glyph rank and needs its own ratio; at the
      // single-glyph ratio it is wider than the box and reaches the pip field.
      const box = w * INDEX_TEXT_W;
      for (const rank of [...PIP_RANKS, "A", "J", "Q", "K"]) {
        const width = rankTextWidth(rank, h);
        assert.ok(
          width <= box,
          `${rank} renders ${width.toFixed(2)}px wide in a ${box.toFixed(2)}px index box`
        );
      }
    });
  }

  test("only 10 is treated as a wide rank", () => {
    assert.ok(isWideRank("10"));
    for (const rank of ["2", "9", "A", "J", "Q", "K"]) {
      assert.ok(!isWideRank(rank), `${rank} should not be widened`);
    }
  });
});

describe("pips do not collide with each other", () => {
  for (const { name, w, h } of PIP_SIZES) {
    test(`no two pips overlap on a ${name} card`, () => {
      const offenders: string[] = [];
      for (const rank of PIP_RANKS) {
        const pips = placedPips(rank, w, h).map(pipBox);
        for (let i = 0; i < pips.length; i++) {
          for (let j = i + 1; j < pips.length; j++) {
            if (boxesOverlap(pips[i], pips[j])) offenders.push(`${rank}: pips ${i} and ${j}`);
          }
        }
      }
      assert.deepEqual(offenders, [], offenders.join("\n"));
    });
  }
});

describe("the pip field stays inside the card", () => {
  for (const { name, w, h } of PIP_SIZES) {
    test(`every pip is within the ${name} card's bounds`, () => {
      for (const rank of PIP_RANKS) {
        for (const pip of placedPips(rank, w, h)) {
          const box = pipBox(pip);
          assert.ok(box.left >= 0 && box.right <= w, `${rank}: pip escapes horizontally`);
          assert.ok(box.top >= 0 && box.bottom <= h, `${rank}: pip escapes vertically`);
        }
      }
    });
  }
});

describe("a face's suit marks are one path", () => {
  const SUITS = Object.keys(SUIT_GLYPHS) as (keyof typeof SUIT_GLYPHS)[];
  const subpaths = (d: string) => d.split("M").length - 1;
  const points = (d: string) => (d.replace(/A\S+ 0 1 1 /g, "").match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

  test("every mark the face places is in the path, glyph by glyph", () => {
    const { w, h } = SIZES[1];
    for (const suit of SUITS) {
      for (const [rank, centre] of [...PIP_RANKS.map((r) => [r, Number(r)] as const), ["A", 1] as const, ["J", 0] as const]) {
        const d = suitMarksPath(suit, faceMarks(rank, w, h, false));
        assert.equal(subpaths(d), (centre + 2) * subpaths(SUIT_GLYPHS[suit]), `${rank} of ${suit}`);
      }
      assert.equal(faceMarks("10", w, h, true).length, 3);
    }
  });

  test("a mark sits at its own centre, and a flipped one is the same glyph turned about it", () => {
    const mark = { x: 40, y: 60, size: 10, flipped: false };
    for (const suit of SUITS) {
      const glyph = points(SUIT_GLYPHS[suit]);
      const upright = points(suitMarksPath(suit, [mark]));
      const turned = points(suitMarksPath(suit, [{ ...mark, flipped: true }]));
      assert.equal(upright.length, glyph.length, suit);
      upright.forEach((v, i) => {
        const centre = i % 2 === 0 ? mark.x : mark.y;
        assert.ok(Math.abs(v - (centre + glyph[i])) < 0.01, `${suit} coordinate ${i}`);
        assert.ok(Math.abs(turned[i] - (2 * centre - v)) < 0.01, `${suit} flipped coordinate ${i}`);
      });
    }
  });
});

describe("cardScale", () => {
  test("is linear in the short edge, no breakpoints, below the cap", () => {
    assert.equal(cardScale(390), 1);
    assert.ok(Math.abs(cardScale(320) - 320 / 390) < 1e-9);
    assert.ok(Math.abs(cardScale(700) - 700 / 390) < 1e-9);
  });

  test("stops growing past a maximized desktop window's short edge", () => {
    const atCap = cardScale(1440);
    assert.ok(atCap > cardScale(1080), "a 1440p monitor is drawn larger than a 1080p one");
    assert.equal(cardScale(2160), atCap);
    assert.equal(cardScale(4000), atCap);
  });
});

describe("tableScale", () => {
  test("a phone, a laptop and a monitor are scaled by their height", () => {
    for (const [w, h] of [[568, 320], [667, 375], [844, 390], [932, 430], [1440, 900], [1920, 1080]])
      assert.equal(tableScale({ width: w, height: h }), cardScale(h), `${w}x${h}`);
  });

  test("a squarer window is scaled by its width, whatever height it adds", () => {
    for (const [w, h] of [[1024, 768], [1104, 884], [1180, 820], [1366, 1024]]) {
      assert.ok(tableScale({ width: w, height: h }) < cardScale(h), `${w}x${h}`);
      assert.equal(tableScale({ width: w, height: h }), tableScale({ width: w, height: h - 10 }), `${w}x${h}`);
    }
  });
});

describe("chipScale", () => {
  test("leaves every phone's chips at the table's scale", () => {
    for (const [w, h] of [[667, 375], [844, 390], [932, 430], [640, 360], [568, 320]]) {
      const scale = tableScale({ width: w, height: h });
      assert.equal(chipScale(scale, w), scale, `${w}x${h}`);
    }
  });

  test("holds a tablet's chips to what its width can seat", () => {
    for (const [w, h] of [[1024, 768], [1112, 834]]) {
      const scale = tableScale({ width: w, height: h });
      const chips = chipScale(scale, w);
      assert.ok(chips < scale, `${w}x${h} is held back`);
      assert.ok(Math.abs(chips - w / 690) < 1e-9, `${w}x${h} sits at 690 px of width per unit of scale`);
    }
  });
});
