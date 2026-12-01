import { test } from "node:test";
import assert from "node:assert/strict";
import { resumeOrDiscard } from "../../lib/game/resumeOrDiscard.ts";

test("a save the session takes is resumed and kept", () => {
  let dropped = 0;
  assert.equal(resumeOrDiscard({ resumeGame: () => true, resetGame: () => void dropped++ }), true);
  assert.equal(dropped, 0);
});

test("a save the session cannot take is dropped, so Resume is not offered again", () => {
  let dropped = 0;
  assert.equal(resumeOrDiscard({ resumeGame: () => false, resetGame: () => void dropped++ }), false);
  assert.equal(dropped, 1);
});
