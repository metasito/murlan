// tests/ui-rules/cosmetics.test.ts — the player can repaint the table and the card
// backs, and neither choice may make the game harder to read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { relativeLuminance } from "../../lib/contrast.ts";
import { CardBacks, Colors, FeltGradient, FeltGradients } from "../../lib/tokens.ts";
import {
  CARD_BACK_IDS,
  DEFAULT_CARD_BACK,
  DEFAULT_TABLE_FELT,
  TABLE_FELT_IDS,
  getCardBack,
  getTableFelt,
  isCardBackId,
  isTableFeltId,
} from "../../lib/cosmetics.ts";

/** WCAG relative luminance. Higher means lighter. */
function luminanceOf(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return relativeLuminance([(n >> 16) & 255, (n >> 8) & 255, n & 255]);
}

// tests/ui-rules/contrast.test.ts pins every text token against Colors.felt. That check
// is only honest for the other three felts if none of them is lighter, at any
// stop, than the green it was measured on.
test("no alternate felt is lighter than the default at any stop", () => {
  const base = FeltGradients[DEFAULT_TABLE_FELT];
  for (const id of TABLE_FELT_IDS) {
    FeltGradients[id].forEach((stop, i) => {
      assert.ok(
        luminanceOf(stop) <= luminanceOf(base[i]) + 1e-9,
        `felt "${id}" stop ${i} (${stop}) is lighter than the default's ${base[i]}`
      );
    });
  }
});

// A felt's five stops are laid along the lamp's falloff, not across a flat
// cloth: the first is the cloth directly under the light and the last is the
// cloth at the edge of its reach, handing over to the room. A ramp that does
// not fall is a wash, which is what the pool replaced.
test("every felt falls away from the lamp, stop by stop", () => {
  for (const id of TABLE_FELT_IDS) {
    const stops = getTableFelt(id);
    for (let i = 1; i < stops.length; i++) {
      assert.ok(
        luminanceOf(stops[i]) < luminanceOf(stops[i - 1]),
        `felt "${id}" stop ${i} (${stops[i]}) is no darker than stop ${i - 1} (${stops[i - 1]})`
      );
    }
  }
});

test("every felt ends dark enough to hand over to the room", () => {
  // Past the falloff the pool paints Colors.bg. A last stop far above it would
  // draw a visible ring where the cloth stops and the room starts.
  for (const id of TABLE_FELT_IDS) {
    const last = luminanceOf(getTableFelt(id)[4]);
    assert.ok(
      last < luminanceOf(Colors.felt),
      `felt "${id}" ends at ${last.toFixed(4)}, no darker than Colors.felt`
    );
  }
});

test("the default felt is the one every unthemed surface already draws", () => {
  assert.deepEqual([...FeltGradient], [...FeltGradients[DEFAULT_TABLE_FELT]]);
});

// The owner's picks (#1243, #1245): change them only on the owner's word.
test("the felts and card backs are the lantern colours the owner kept", () => {
  assert.deepEqual(
    { ...FeltGradients },
    {
      verde:    ["#2E9F62", "#23854F", "#186B41", "#0F4E31", "#093320"],
      blu:      ["#1F8A93", "#197279", "#135A60", "#0D4247", "#082C30"],
      bordeaux: ["#9A3A5E", "#80304E", "#66263F", "#4C1C2F", "#331320"],
      notte:    ["#566878", "#475765", "#394652", "#2B353F", "#1E252C"],
    }
  );
  assert.deepEqual(
    { ...CardBacks },
    {
      smeraldo:   { field: ["#26453A", "#0A1611"], ink: "#FFC72C" },
      oro:        { field: ["#4A3D24", "#181208"], ink: "#FFC72C" },
      rubino:     { field: ["#4D222E", "#190A0F"], ink: "#FFC72C" },
      zaffiro:    { field: ["#263459", "#0A0F20"], ink: "#BFC3C8" },
      inchiostro: { field: ["#303342", "#0F1016"], ink: "#FFC72C" },
    }
  );
});

test("every felt has the five stops the table's `locations` prop expects", () => {
  for (const id of TABLE_FELT_IDS) assert.equal(getTableFelt(id).length, 5);
});

test("card backs are visually distinct, not just differently named", () => {
  assert.equal(new Set(CARD_BACK_IDS.map((id) => CardBacks[id].field.join())).size, CARD_BACK_IDS.length);
});

test("a back's field and ink are hex triplets, which its bake parses", () => {
  for (const id of CARD_BACK_IDS) for (const c of [...CardBacks[id].field, CardBacks[id].ink]) assert.match(c, /^#[0-9A-Fa-f]{6}$/, id);
});

test("an unknown or missing choice resolves to the default", () => {
  assert.deepEqual(getCardBack(undefined), CardBacks[DEFAULT_CARD_BACK]);
  assert.deepEqual(getCardBack("not-a-back"), CardBacks[DEFAULT_CARD_BACK]);
  assert.deepEqual([...getTableFelt(undefined)], [...FeltGradients[DEFAULT_TABLE_FELT]]);
  assert.deepEqual([...getTableFelt("not-a-felt")], [...FeltGradients[DEFAULT_TABLE_FELT]]);
  assert.equal(isCardBackId("not-a-back"), false);
  assert.equal(isTableFeltId("not-a-felt"), false);
  assert.equal(isCardBackId(DEFAULT_CARD_BACK), true);
  assert.equal(isTableFeltId(DEFAULT_TABLE_FELT), true);
});

test("the defaults are the first option in each picker", () => {
  assert.equal(CARD_BACK_IDS[0], DEFAULT_CARD_BACK);
  assert.equal(TABLE_FELT_IDS[0], DEFAULT_TABLE_FELT);
});
