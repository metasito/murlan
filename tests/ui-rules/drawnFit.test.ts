// tests/ui-rules/drawnFit.test.ts — the fits tests/e2e/tableRects.spec.ts holds the page to stay as tight
// as the drawn tables measured, and see what they are for.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { fits, HINT_PER_GLYPH, TOLERANCE, unpriced, type Box } from "../e2e/helpers/drawnFit.ts";
import { noticeBox } from "../../components/table/noticeModel.ts";
import { TEXT_METRICS } from "../../components/table/textMetrics.generated.ts";

const EM = 14;
const LINEAR = 60;
const word = (words: string, drawn = LINEAR): Box["text"] => ({ words, em: EM, drawn, linear: LINEAR });
const ROW = { x: 100, y: 40, w: 120, h: 24 };
/** What the solver priced past linear for snapping. */
const OVERCOUNT = 5;

describe("the drawn fits stay as tight as the evidence", () => {
  test("a layout unit of rounding, no more", () => {
    assert.equal(TOLERANCE, 1);
  });

  test("a renderer may draw half a pixel a glyph off linear; only a glyph no face holds may fall short of its price", () => {
    assert.equal(HINT_PER_GLYPH, 0.5);
    assert.equal(unpriced(word("TURNO")!), 0);
    assert.equal(unpriced(word("你")!), (TEXT_METRICS.faces.bold.widestGlyph / TEXT_METRICS.faces.bold.upem) * EM);
  });
});

describe("the drawn fits see what they are for", () => {
  const priced = { ...ROW };
  const plate = (x: number, w: number, text = word("TURNO")): Box => ({ x, y: ROW.y, w, h: ROW.h, text });
  const linearW = ROW.w - OVERCOUNT;

  test("a centred chip that keeps its centre fits, one off it does not", () => {
    const x = ROW.x + OVERCOUNT / 2;
    assert.ok(fits.words(plate(x, linearW), priced, { align: "center", overcount: OVERCOUNT }));
    assert.ok(!fits.words(plate(x - 2, linearW), priced, { align: "center", overcount: OVERCOUNT }));
    assert.ok(!fits.words(plate(x + 2, linearW), priced, { align: "center", overcount: OVERCOUNT }));
  });

  test("a chip with no alignment or no overcount from the solver never fits", () => {
    assert.ok(!fits.words(plate(ROW.x, linearW), priced, { overcount: OVERCOUNT }));
    assert.ok(!fits.words(plate(ROW.x, linearW), priced, { align: "flex-start" }));
  });

  test("a plate priced one gap wider than it draws does not fit", () => {
    const gap = noticeBox("turn", 1).gap;
    assert.ok(gap > TOLERANCE, `a gap of ${gap}`);
    assert.ok(fits.words(plate(ROW.x, linearW), priced, { align: "flex-start", overcount: OVERCOUNT }));
    assert.ok(!fits.words(plate(ROW.x, linearW - gap), priced, { align: "flex-start", overcount: OVERCOUNT }));
  });

  test("words a hinting renderer draws narrower fit by what it drew them narrower, up to half a pixel a glyph", () => {
    const glyphs = 5;
    const within = HINT_PER_GLYPH * glyphs;
    assert.ok(fits.words(plate(ROW.x, linearW - within, word("TURNO", LINEAR - within)), priced, { align: "flex-start", overcount: OVERCOUNT }));
    assert.ok(!fits.words(plate(ROW.x, linearW - within - 1, word("TURNO", LINEAR - within - 1)), priced, { align: "flex-start", overcount: OVERCOUNT }));
    assert.ok(!fits.words(plate(ROW.x, linearW - within, word("TURNO")), priced, { align: "flex-start", overcount: OVERCOUNT }));
  });

  test("a pill beside a neighbour drawn narrower than priced may sit and run that much outside its rect, and no more", () => {
    const drift = 6;
    assert.ok(fits.words(plate(ROW.x - drift, linearW + drift), priced, { align: "flex-start", overcount: OVERCOUNT, drift }));
    assert.ok(!fits.words(plate(ROW.x - drift - 2, linearW + drift), priced, { align: "flex-start", overcount: OVERCOUNT, drift }));
    assert.ok(!fits.words(plate(ROW.x - drift, linearW + drift), priced, { align: "flex-start", overcount: OVERCOUNT }));
  });

  test("a plate the table held to its room is the room wide, whatever the clipped words measure", () => {
    const hinted = word("TURNO", LINEAR - 3);
    const held = { align: "flex-start" as const, overcount: 0, capped: true };
    assert.ok(fits.words(plate(ROW.x, ROW.w, hinted), priced, held));
    assert.ok(!fits.words(plate(ROW.x, ROW.w - 4, hinted), priced, held));
    assert.ok(!fits.words(plate(ROW.x, ROW.w, hinted), priced, { ...held, capped: false }));
  });

  test("a name the label held to its width is that wide, whatever the clipped words measure", () => {
    const hinted = word("BESNIK", LINEAR - 3);
    const held = { align: "flex-end" as const, overcount: 0, capped: true };
    const name = (w: number): Box => ({ x: ROW.x + ROW.w - w, y: ROW.y + 4, w, h: ROW.h - 4, text: hinted });
    assert.ok(fits.line(name(ROW.w), priced, held));
    assert.ok(!fits.line(name(ROW.w - 10), priced, held));
    assert.ok(!fits.line(name(ROW.w), priced, { ...held, capped: false }));
  });

  test("a name too long for its label at linear advances, drawn whole by a hinting renderer, is its drawn words wide", () => {
    // CI's Chrome on an iPhone SE, the room and the words as measured there.
    const room = { x: 238.05, y: 31.18, w: 91.9, h: 13.95 };
    const held = { align: "center" as const, overcount: 0, capped: true };
    const words = (drawn: number, linear = 94): Box["text"] => ({ words: "online1i1fj0a6llel", em: 10, drawn, linear });
    const name = (w: number, text = words(w)): Box => ({ x: room.x + (room.w - w) / 2, y: 33.13, w, h: 12, text });
    assert.ok(fits.line(name(90), room, held));
    assert.ok(!fits.line(name(90), room, { ...held, capped: false }));
    assert.ok(!fits.line(name(86, words(90)), room, held), "cut short of its words");
    assert.ok(!fits.line(name(88, words(90)), room, held), "cut by less than its hint");
    assert.ok(!fits.line(name(88, words(88, 89)), room, held), "words that fit the room at linear advances are not held to it");
    const budget = HINT_PER_GLYPH * [..."online1i1fj0a6llel"].length;
    assert.ok(!fits.line(name(84, words(84, 84 + budget + 1)), room, held), "hinted past the budget");
  });

  test("a held name with its count beside it is drawn whole although the box is wider than its words", () => {
    // CI's Chrome on an iPhone 16 Pro: the box holds the name, the gap and the count.
    const room = { x: 4, y: 251.6, w: 134.7, h: 20.6 };
    const held = { align: "center" as const, overcount: 0, capped: true };
    const text = { words: "online19asr66ayie214", em: 13, drawn: 119, linear: 122.3 };
    const line = (w: number): Box => ({ x: room.x + (room.w - w) / 2, y: room.y, w, h: room.h, text });
    assert.ok(fits.line(line(132.9), room, held));
    assert.ok(!fits.line(line(130), room, held), "shorter than the hinting explains");
  });

  test("an uncapped name and its count, each rounded by layout, may fall two tolerances short of the linear price, and no more", () => {
    // CI's Chrome on an iPhone SE, every seat reconnecting: the top name and its count as drawn
    // and as solved there, overcount and the words' two widths included.
    const solved = { x: 316.8, y: 17.8, w: 132.1, h: 16.4 };
    const text = { words: "online2xxxxxxxxxx13", em: 12, drawn: 119, linear: 117.5 };
    const name = (w: number): Box => ({ x: solved.x, y: solved.y, w, h: solved.h, text });
    assert.ok(fits.line(name(128.8), solved, { align: "flex-start", overcount: 3.7 }));
    assert.ok(!fits.line(name(127.7), solved, { align: "flex-start", overcount: 3.7 }), "short by more than the two roundings");
  });

  test("a capped name gets the second rounding only where its linear price fits the room", () => {
    // CI's Chrome on an iPhone SE: the snapped price passed the room, the linear one is 3.4 inside it.
    const solved = { x: 324.2, y: 17.8, w: 124.7, h: 16.4 };
    const text = { words: "online2xxxxxxxxx13", em: 12, drawn: 111, linear: 110.4 };
    const name = (w: number): Box => ({ x: solved.x, y: solved.y, w, h: solved.h, text });
    const capped = (overcount: number) => ({ align: "flex-start", overcount, capped: true }) as const;
    assert.ok(fits.line(name(120.8), solved, capped(3.4)));
    assert.ok(!fits.line(name(119.8), solved, capped(3.4)), "short by more than the two roundings");
    assert.ok(!fits.line(name(123.1), solved, capped(0)), "a line that fills its room is held to it");
  });

  test("a plate drawn wider than its linear price does not fit", () => {
    assert.ok(!fits.words(plate(ROW.x, linearW + TOLERANCE + 0.5), priced, { align: "flex-start", overcount: OVERCOUNT }));
  });

  test("a name keeps its line's bottom and its label's alignment", () => {
    const name: Box = { x: ROW.x + ROW.w - linearW, y: ROW.y + 4, w: linearW, h: ROW.h - 4, text: word("BESNIK") };
    assert.ok(fits.line(name, priced, { align: "flex-end", overcount: OVERCOUNT }));
    assert.ok(!fits.line(name, priced, { align: "flex-start", overcount: OVERCOUNT }));
    assert.ok(!fits.line({ ...name, h: ROW.h - 6 }, priced, { align: "flex-end", overcount: OVERCOUNT }));
  });
});
