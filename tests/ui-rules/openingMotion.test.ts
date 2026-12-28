// tests/ui-rules/openingMotion.test.ts — the opening is one clock read by pure functions, so what it
// owes home is checked here: it is short, it leaves the logo exactly where home draws it, and its one
// picture stays small enough to arrive in time.
import { test } from "node:test";
import assert from "node:assert/strict";
import { statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FIRST_UNDER_HAT, GLOW_CUT, HAT, LETTERS, PLATE, SHEET, SUIT_CUTS } from "../../components/openingArt.ts";
import { hatAt, letterAt, lightAt, logoAt, roomAt, SHORT, suitAt, WHOLE } from "../../components/openingMotion.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const ART_BUDGET = 110_000;

test("the picture the opening waits for is within its budget", () => {
  assert.ok(statSync(path.join(root, "assets/images/home/opening.webp")).size <= ART_BUDGET);
});

test("every piece is cut from inside the sheet", () => {
  for (const [x, y, w, h] of [PLATE.cut, FIRST_UNDER_HAT.cut, HAT.cut, GLOW_CUT, ...LETTERS.map((l) => l.cut), ...SUIT_CUTS]) {
    assert.ok(x >= 0 && y >= 0 && x + w <= SHEET.w && y + h <= SHEET.h, `${[x, y, w, h]}`);
  }
});

test("the film alone takes 2.75 s to hand home over the first time and 1.75 s after that", () => {
  assert.ok(WHOLE.reveal - WHOLE.from <= 2.75);
  assert.ok(SHORT.reveal - SHORT.from <= 1.75);
});

for (const [name, cut] of Object.entries({ WHOLE, SHORT })) {
  test(`${name}: the light is on, the room is in place and the logo is whole when home is handed over`, () => {
    assert.ok(lightAt(cut.reveal, cut.from).dark < 0.01);
    assert.deepEqual(roomAt(cut.reveal, cut.reveal), { off: 0, scale: 1 });
    assert.equal(logoAt(cut.reveal, cut.reveal).finished, 1);
  });

  test(`${name}: the logo ends exactly where home draws it, upright`, () => {
    const { home, turn, dip } = logoAt(cut.end, cut.reveal);
    assert.equal(home, 1);
    assert.ok(Math.abs(turn) < 1e-9 && Math.abs(dip) < 1e-9);
  });
}

test("a letter is never seen through: it is there or it is not", () => {
  for (let t = 0; t < 2.75; t += 0.01) for (let i = 0; i < 12; i++) assert.ok([0, 1].includes(letterAt(i, t, false).opacity));
});

test("no suit is left over once the logo flies, and the hat has stopped", () => {
  assert.equal(suitAt({ angle: 4, reach: 300, size: 20 }, WHOLE.reveal).scale, 0);
  assert.ok(Math.abs(hatAt(WHOLE.reveal).turn + 4) < 0.05);
});
