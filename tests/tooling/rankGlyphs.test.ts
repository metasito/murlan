// tests/tooling/rankGlyphs.test.ts — the rank outlines a card is drawn with are the ones the app's font gives.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RANK_GLYPHS_FILE, rankGlyphsSource } from "../../scripts/fonts/build-rank-glyphs.mjs";
import { createDeck } from "../../lib/game/gameEngine.ts";
import { RANK_GLYPHS } from "../../components/rankGlyphs.generated.ts";
import { JOKER_INDEX } from "../../components/cardFaceModel.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

test("the outlines are the generator's own", () => {
  assert.equal(readFileSync(path.join(repoRoot, RANK_GLYPHS_FILE), "utf8"), rankGlyphsSource(), "run node scripts/fonts/build-rank-glyphs.mjs");
});

test("every card of the deck has one", () => {
  for (const { rank, isJoker } of createDeck()) assert.ok(RANK_GLYPHS[isJoker ? JOKER_INDEX : rank], rank);
});
