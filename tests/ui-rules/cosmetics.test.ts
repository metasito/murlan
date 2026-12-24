// tests/ui-rules/cosmetics.test.ts — the player can repaint the table and the card
// backs, and neither choice may make the game harder to read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { relativeLuminance } from "../../lib/contrast.ts";
import { CardBacks, Colors, FeltGradient, FeltGradients, TableLook, TablePlain } from "../../lib/tokens.ts";
import {
  CARD_BACK_IDS,
  DEFAULT_CARD_BACK,
  TABLE_FELT_IDS,
  getCardBack,
  isCardBackId,
  isTableFeltId,
} from "../../lib/cosmetics.ts";

/** WCAG relative luminance. Higher means lighter. */
function luminanceOf(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return relativeLuminance([(n >> 16) & 255, (n >> 8) & 255, n & 255]);
}

// tests/ui-rules/contrast.test.ts pins every text token against Colors.felt. That check
// is only honest for the other felts if none of them is lighter, at any
// stop, than the green it was measured on.
test("no felt is lighter than the green at any stop", () => {
  const base = FeltGradient;
  for (const id of TABLE_FELT_IDS) {
    FeltGradients[id].forEach((stop, i) => {
      assert.ok(
        luminanceOf(stop) <= luminanceOf(base[i]) + 1e-9,
        `felt "${id}" stop ${i} (${stop}) is lighter than the green's ${base[i]}`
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
    const stops = FeltGradients[id];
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
    const last = luminanceOf(FeltGradients[id][4]);
    assert.ok(
      last < luminanceOf(Colors.felt),
      `felt "${id}" ends at ${last.toFixed(4)}, no darker than Colors.felt`
    );
  }
});

// The owner's picks (#1243, #1245): change them only on the owner's word.
test("the felts and card backs are the lantern colours the owner kept", () => {
  assert.deepEqual(
    { ...FeltGradients },
    {
      verde:    ["#2E9F62", "#23854F", "#186B41", "#0F4E31", "#093320"],
      blu:      ["#2F55DE", "#2444C4", "#1B35A2", "#13267A", "#0C1A56"],
      bordeaux: ["#9A3A5E", "#80304E", "#66263F", "#4C1C2F", "#331320"],
      rosso:    ["#CC4426", "#A93319", "#882611", "#641A0B", "#411006"],
      notte:    ["#566878", "#475765", "#394652", "#2B353F", "#1E252C"],
      petrolio: ["#219482", "#197A6B", "#125F53", "#0B473E", "#062D28"],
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
  for (const id of TABLE_FELT_IDS) assert.equal(FeltGradients[id].length, 5);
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
  assert.equal(isCardBackId("not-a-back"), false);
  assert.equal(isTableFeltId("not-a-felt"), false);
  assert.equal(isCardBackId(DEFAULT_CARD_BACK), true);
  assert.equal(isTableFeltId("rosso"), true);
});

test("the default back is the first option in its picker", () => {
  assert.equal(CARD_BACK_IDS[0], DEFAULT_CARD_BACK);
});

const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminanceOf(a), luminanceOf(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test("on every cloth and in every room the names read, and a card and the gold stand out", () => {
  for (const id of TABLE_FELT_IDS) {
    const { room, cloth } = TablePlain[id];
    assert.ok(contrast(TableLook.ivory, room) >= 7, `a name in ${id}'s room: ${contrast(TableLook.ivory, room).toFixed(1)}`);
    assert.ok(contrast(TableLook.ivory, cloth) >= 4.5, `a card on ${id}: ${contrast(TableLook.ivory, cloth).toFixed(1)}`);
    assert.ok(contrast(Colors.accentTextBright, cloth) >= 3, `gold on ${id}: ${contrast(Colors.accentTextBright, cloth).toFixed(1)}`);
  }
});
