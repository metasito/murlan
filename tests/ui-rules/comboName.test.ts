import { test } from "node:test";
import assert from "node:assert/strict";
import { comboMark, comboName } from "../../lib/comboName.ts";
import { en } from "../../locales/en.ts";
import { it } from "../../locales/it.ts";
import { sq } from "../../locales/sq.ts";
import { translate } from "../../shared/i18n.ts";
import { COMBINATION_TYPES } from "../../lib/game/gameEngine.ts";

const MARKED = { bomb: "bomb", royal_straight: "royal" } as const;

for (const [name, catalogue] of [["en", en], ["it", it], ["sq", sq]] as const) {
  test(`${name} names every combination type distinctly, in words alone`, () => {
    const t = ((key: string) => translate(name, key as never)) as Parameters<typeof comboName>[1];
    const names = COMBINATION_TYPES.map((type) => comboName(type, t));
    assert.ok(names.every((n) => n.length > 0 && !n.startsWith("term.")), `${name} has a missing name`);
    assert.equal(new Set(names).size, names.length);
    assert.ok(Object.keys(catalogue).length > 0);
    for (const n of names) assert.match(n, /^[\p{L}\p{N}][^\p{Extended_Pictographic}★☆]*$/u, `${name}: "${n}" carries a glyph`);
  });
}

test("the icon, not the name, marks the bomb and the royal straight", () => {
  for (const type of COMBINATION_TYPES) assert.equal(comboMark(type), MARKED[type as keyof typeof MARKED] ?? null, type);
  assert.equal(comboMark(undefined), null);
});
