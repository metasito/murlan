// tests/ui-rules/iconWeight.test.ts — icons are drawn in outline (owner, decision 4). A filled glyph is
// kept only as ink on the gold CTA, or as a state mark of 14 pt or less, where an outline thins to a
// hairline and loses its colour; each one is listed below by the file that writes its name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { analyzeIcons, analyzeSnippet, vectorIconsVendorDir } from "../../scripts/iconSubsetChars.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const glyphMap: Record<string, number> = JSON.parse(readFileSync(path.join(vectorIconsVendorDir("glyphmaps"), "Ionicons.json"), "utf8"));

const GOLD_CTA = "ink on the gold CTA";
const SMALL_MARK = "a state mark of 14 pt or less";

/** Every filled glyph the app keeps, and why. A new one is a design decision, made here in review. */
const ALLOWED: Record<string, typeof GOLD_CTA | typeof SMALL_MARK> = {
  "app/(online)/friends.tsx person-add": GOLD_CTA,
  "app/(online)/friends.tsx search": GOLD_CTA,
  "app/(online)/room.tsx play-circle": GOLD_CTA,
  "app/lobby.tsx play": GOLD_CTA,
  "app/rules.tsx school": GOLD_CTA,
  "app/tutorial.tsx arrow-forward": GOLD_CTA,
  "app/tutorial.tsx game-controller": GOLD_CTA,
  "app/tutorial.tsx play": GOLD_CTA,
  "app/tutorial.tsx swap-horizontal": GOLD_CTA,
  "components/ErrorFallback.tsx refresh": GOLD_CTA,
  "components/ReplayControls.tsx pause": GOLD_CTA,
  "components/ReplayControls.tsx play": GOLD_CTA,
  "app/(online)/friends.tsx ellipse": SMALL_MARK,
  "app/index.tsx lock-closed": SMALL_MARK,
  "app/index.tsx warning": SMALL_MARK,
  "app/lobby.tsx lock-closed": SMALL_MARK,
  "components/ChoiceChips.tsx lock-closed": SMALL_MARK,
  "components/ReplayControls.tsx flame": SMALL_MARK,
  "components/ReplayControls.tsx star": SMALL_MARK,
  "components/table/notices/hud.tsx flame": SMALL_MARK,
  "components/table/notices/hud.tsx star": SMALL_MARK,
  "components/table/notices/hud.tsx warning": SMALL_MARK,
  "components/table/notices/netNotes.tsx checkmark-circle": SMALL_MARK,
  "components/table/notices/netNotes.tsx flag": SMALL_MARK,
  "components/table/notices/pileNotices.tsx star": SMALL_MARK,
  "components/table/notices/tableLines.tsx checkmark-circle": SMALL_MARK,
  "components/table/notices/tableLines.tsx trophy": SMALL_MARK,
  "components/table/seats.tsx trophy": SMALL_MARK,
};

/** Still filled, still to be ported; delete an entry when it is, and never add one. */
const PENDING: Record<string, string> = {
  "components/table/matchBoard.tsx trophy": "the match board is another change's, in flight",
  "components/table/voteLook.tsx checkmark-circle": "the rematch vote is another change's, in flight",
  "components/GameTable.tsx close": "a table glyph: its swap owes RULES 51's captures",
  "components/GameTable.tsx menu": "a table glyph: its swap owes RULES 51's captures",
};

const isFilled = (name: string) => !/-(outline|sharp)$/.test(name) && glyphMap[`${name}-outline`] !== undefined;

type Literal = { family: string; name: string; file: string; line: number };

function filledSites(literals: Literal[]): Map<string, string[]> {
  const sites = new Map<string, string[]>();
  for (const l of literals)
    if (isFilled(l.name)) sites.set(`${l.file} ${l.name}`, [...(sites.get(`${l.file} ${l.name}`) ?? []), `${l.file}:${l.line}`]);
  return sites;
}

test("an icon is outline unless it is listed as gold-CTA ink or a small state mark", () => {
  const { literals } = analyzeIcons(root) as { literals: Literal[] };
  assert.ok(literals.length > 100, `only ${literals.length} icon names resolved: the scan is not looking`);
  assert.ok(literals.some((l) => l.name.endsWith("-outline")), "no outline name found: the scan is not looking");
  const found = filledSites(literals);
  const problems = [
    ...[...found].filter(([key]) => !(key in ALLOWED) && !(key in PENDING)).map(([key, at]) => `${key.split(" ")[1]} is filled, and not listed: ${at.join(", ")}`),
    ...[...Object.keys(ALLOWED), ...Object.keys(PENDING)].filter((key) => !found.has(key)).map((key) => `${key}: listed, and no longer filled; delete it`),
  ];
  assert.deepEqual(problems, []);
});

test("a filled name is caught where it is written, through a wrapper's prop", () => {
  const { literals } = analyzeSnippet(
    'import { Ionicons } from "@expo/vector-icons";\nfunction Key({ name }) { return <Ionicons name={name} />; }\nfunction X() { return <Key name="trophy" />; }'
  ) as { literals: Literal[] };
  assert.deepEqual([...filledSites(literals).keys()], ["snippet.tsx trophy"]);
  assert.equal(isFilled("trophy-outline"), false);
});
