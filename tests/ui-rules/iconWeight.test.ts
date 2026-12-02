// tests/ui-rules/iconWeight.test.ts — icons are drawn in outline. A filled glyph is kept only as ink
// on the gold CTA, or as a state mark of 14 pt or less, where an outline thins to a hairline and loses
// its colour; each one is listed below by the file that writes its name, with how many sites write it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { analyzeIcons, analyzeSnippet, vectorIconsVendorDir } from "../../scripts/iconSubsetChars.mjs";
import { pendingProblems } from "../helpers/pendingList.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const glyphMap: Record<string, number> = JSON.parse(readFileSync(path.join(vectorIconsVendorDir("glyphmaps"), "Ionicons.json"), "utf8"));

const GOLD_CTA = "ink on the gold CTA";
const SMALL_MARK = "a state mark of 14 pt or less";

/** Every filled glyph the app keeps, its site count, and why. A new one is a design decision, made here in review. */
const ALLOWED: Record<string, [number, typeof GOLD_CTA | typeof SMALL_MARK]> = {
  "app/(online)/friends.tsx person-add": [1, GOLD_CTA],
  "app/(online)/friends.tsx search": [1, GOLD_CTA],
  "app/(online)/room.tsx play-circle": [1, GOLD_CTA],
  "app/lobby.tsx play": [1, GOLD_CTA],
  "app/rules.tsx school": [1, GOLD_CTA],
  "app/tutorial.tsx arrow-forward": [3, GOLD_CTA],
  "app/tutorial.tsx game-controller": [1, GOLD_CTA],
  "app/tutorial.tsx play": [1, GOLD_CTA],
  "app/tutorial.tsx swap-horizontal": [1, GOLD_CTA],
  "components/ErrorFallback.tsx refresh": [1, GOLD_CTA],
  "components/ReplayControls.tsx pause": [1, GOLD_CTA],
  "components/ReplayControls.tsx play": [1, GOLD_CTA],
  "app/(online)/friends.tsx ellipse": [1, SMALL_MARK],
  "app/index.tsx lock-closed": [1, SMALL_MARK],
  "app/index.tsx warning": [1, SMALL_MARK],
  "app/lobby.tsx lock-closed": [1, SMALL_MARK],
  "components/ChoiceChips.tsx lock-closed": [1, SMALL_MARK],
  "components/ReplayControls.tsx flame": [2, SMALL_MARK],
  "components/ReplayControls.tsx star": [1, SMALL_MARK],
  "components/table/notices/hud.tsx flame": [1, SMALL_MARK],
  "components/table/notices/hud.tsx star": [2, SMALL_MARK],
  "components/table/notices/hud.tsx warning": [1, SMALL_MARK],
  "components/table/notices/netNotes.tsx checkmark-circle": [1, SMALL_MARK],
  "components/table/notices/netNotes.tsx flag": [1, SMALL_MARK],
  "components/table/notices/pileNotices.tsx star": [1, SMALL_MARK],
  "components/table/notices/tableLines.tsx checkmark-circle": [1, SMALL_MARK],
  "components/table/notices/tableLines.tsx trophy": [1, SMALL_MARK],
  "components/table/seats.tsx trophy": [1, SMALL_MARK],
};

/** Still filled, still to be ported; delete an entry when it is, and never add one. */
const PENDING: Record<string, [number, string]> = {
  "components/table/matchBoard.tsx trophy": [1, "the match board is another change's, in flight"],
  "components/table/voteLook.tsx checkmark-circle": [1, "the rematch vote is another change's, in flight"],
  "components/GameTable.tsx close": [1, "a table glyph: its swap owes RULES 51's captures"],
  "components/GameTable.tsx menu": [1, "a table glyph: its swap owes RULES 51's captures"],
};

const isFilled = (name: string) => !/-(outline|sharp)$/.test(name) && glyphMap[`${name}-outline`] !== undefined;

type Literal = { family: string; name: string; file: string; line: number };

/** Filled sites by `file name`, counted. */
function filledCounts(literals: Literal[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const l of literals) if (isFilled(l.name)) counts[`${l.file} ${l.name}`] = (counts[`${l.file} ${l.name}`] ?? 0) + 1;
  return counts;
}

const countsOf = (list: Record<string, [number, string]>) => Object.fromEntries(Object.entries(list).map(([k, [n]]) => [k, n]));

test("an icon is outline unless it is listed as gold-CTA ink or a small state mark", () => {
  const { literals } = analyzeIcons(root) as { literals: Literal[] };
  assert.ok(literals.length > 100, `only ${literals.length} icon names resolved: the scan is not looking`);
  assert.ok(literals.some((l) => l.name.endsWith("-outline")), "no outline name found: the scan is not looking");
  assert.deepEqual(pendingProblems(filledCounts(literals), countsOf(ALLOWED), countsOf(PENDING)), []);
});

test("a filled name is caught where it is written, through a wrapper's prop, and counted per site", () => {
  const { literals } = analyzeSnippet(
    'import { Ionicons } from "@expo/vector-icons";\nfunction Key({ name }) { return <Ionicons name={name} />; }\nfunction X() { return <><Key name="trophy" /><Key name="trophy" /><Key name="trophy-outline" /></>; }'
  ) as { literals: Literal[] };
  assert.deepEqual(filledCounts(literals), { "snippet.tsx trophy": 2 });
  assert.deepEqual(pendingProblems(filledCounts(literals), { "snippet.tsx trophy": 1 }, {}), ["snippet.tsx trophy: allowed 1, found 2"]);
});
