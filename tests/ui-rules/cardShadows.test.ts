// tests/ui-rules/cardShadows.test.ts — a table card's shadow, as the owner's ruling of 2026-11-03 (#1966) thins it.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { pileGroupZ } from "../../components/table/pileOrder.ts";
import { CardShadow } from "../../lib/tokens.ts";

test("a card on a card casts only a contact: at most 0.5 pt down, 1 pt of blur, 0.35 of black", () => {
  assert.ok(CardShadow.contact.y <= 0.5 && CardShadow.contact.blur <= 1);
  for (const k of ["face", "back", "fan"] as const) assert.ok(CardShadow.alpha[k] <= 0.35, k);
});

test("on the cloth the cast is a third of the mockup's (drop 3, blur 10), a lifted card's shadow larger", () => {
  assert.ok(CardShadow.fall.drop <= 1 && CardShadow.cast.blur <= 10 / 3 + 0.5);
  assert.ok(CardShadow.lifted.blur > CardShadow.cast.blur && CardShadow.lifted.y > CardShadow.fall.drop);
});

test("a card's shadow is its own view's", () => {
  assert.match(fs.readFileSync(fileURLToPath(new URL("../../components/CardView.tsx", import.meta.url)), "utf8"), /cardShadow\(/);
});

test("the pile paints by its groups' zIndex, the flight over every resting play", () => {
  assert.ok(pileGroupZ(false, false, "beaten") < pileGroupZ(false, false, "top"));
  assert.ok(pileGroupZ(false, false, "top") < pileGroupZ(false, true, "buried"));
  assert.ok(pileGroupZ(false, true, "top") < pileGroupZ(true, false, "top"));
});
