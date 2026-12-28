// tests/ui-rules/textFit.test.ts — a word is never split across lines: capped
// words shrink to their box instead (sq's "Vazhdo" came out "vazhd" over "O"
// on the round-onward key), and a phrase still wraps between its words.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { KEY_LETTER, keyStep, longestWord, twoLineStep } from "../../components/nameFit.ts";
import { faceWordsWidth, keyLabelSize } from "../../components/table/noticeWidth.ts";
import { tableLayout } from "../../components/tableLayout.ts";
import { FontSize, TEXT_FIT_MIN_SCALE } from "../../lib/tokens.ts";
import { en } from "../../locales/en.ts";
import { it as itLocale } from "../../locales/it.ts";
import { sq } from "../../locales/sq.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SOURCES = ["app", "components"].flatMap((dir) =>
  readdirSync(path.join(repoRoot, dir), { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".tsx"))
    .map((f) => `${dir}/${f.split(path.sep).join("/")}`)
);

/** The opening tags of every `<Text>` in `source`, brace- and quote-aware. */
function textTags(source: string): string[] {
  const tags: string[] = [];
  for (const m of source.matchAll(/<Text(?=[\s>])/g)) {
    let depth = 0;
    let quote: string | null = null;
    for (let i = m.index + 5; i < source.length; i++) {
      const c = source[i]!;
      if (quote) {
        if (c === quote) quote = null;
      } else if (c === '"' || c === "'" || c === "`") quote = c;
      else if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) {
        tags.push(source.slice(m.index, i + 1));
        break;
      }
    }
  }
  return tags;
}

const cappedWithoutShrink = (source: string): string[] =>
  textTags(source).filter((tag) => tag.includes("numberOfLines") && !tag.includes("adjustsFontSizeToFit"));

describe("capped words shrink rather than split", () => {
  test("the scan sees a planted capped label with no shrink", () => {
    assert.equal(cappedWithoutShrink(`<Text numberOfLines={2} style={s}>Vazhdo</Text>`).length, 1);
    assert.equal(cappedWithoutShrink(`<Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>Vazhdo</Text>`).length, 0);
    assert.equal(textTags(`<Text onLayout={(e) => f(e.nativeEvent.layout.width)} numberOfLines={1}>x</Text>`).length, 1);
  });

  test("every capped Text in the app shrinks to its box, to the shared floor", () => {
    const offenders: string[] = [];
    // TableText is the owner: it defaults the shrink and the floor for capped
    // table words, which tests/native/textFit.test.tsx renders and reads back.
    for (const rel of SOURCES.filter((rel) => rel !== "components/table/TableText.tsx")) {
      const source = readFileSync(path.join(repoRoot, rel), "utf8");
      for (const tag of textTags(source)) {
        if (!tag.includes("numberOfLines")) continue;
        if (!tag.includes("adjustsFontSizeToFit")) offenders.push(`${rel}: capped, no shrink: ${tag.slice(0, 80)}`);
        else if (!tag.includes("minimumFontScale={TEXT_FIT_MIN_SCALE}")) offenders.push(`${rel}: shrink, no shared floor: ${tag.slice(0, 80)}`);
      }
    }
    assert.deepEqual(offenders, []);
  });

  test("nothing asks a renderer to break a word", () => {
    const offenders = SOURCES.filter((rel) => /wordBreak|overflowWrap|hyphens|textBreakStrategy="simple"/.test(readFileSync(path.join(repoRoot, rel), "utf8")));
    assert.deepEqual(offenders, []);
    assert.ok(/wordBreak/.test("wordBreak: 'break-all'"), "the planted shape is the one refused");
  });

  test("the shrink floor gives, but stays a size that can be read", () => {
    assert.ok(TEXT_FIT_MIN_SCALE < 1 && TEXT_FIT_MIN_SCALE >= 0.5);
  });
});

describe("a key's words fit whole at every width", () => {
  const KEYS = ["gameTable.playLabel", "gameTable.passLabel", "exchange.confirm", "result.nextRound"] as const;
  const labels = [en, itLocale, sq].flatMap((catalogue) => KEYS.map((key) => catalogue[key]));

  test("every table-key label stands clear of its key's sides, and only the one too wide for that is set smaller", () => {
    for (const [width, height] of [[568, 320], [667, 375], [874, 402]] as const) {
      const { scale, buttons } = tableLayout({ width, height, insets: { top: 0, bottom: 0, left: 0, right: 0 } });
      const { w } = buttons.gioca;
      const full = keyLabelSize("O", w, scale);
      for (const label of labels) {
        const size = keyLabelSize(label, w, scale);
        const air = (w - faceWordsWidth("title", { size, tracking: 0, upper: false }, "en", label, "linear")) / 2;
        assert.ok(air >= 5.5, `${label} stands ${air.toFixed(1)} from the sides of a ${w} key`);
        assert.equal(size < full, label === sq["result.nextRound"], `${label} at ${size} of ${full}`);
      }
    }
  });

  test("the longest words the catalogues carry fit a menu key whole, or rest at the floor", () => {
    const words = ["paparashikueshëm", "Pakëso dritat pulsuese", "padisponueshëm", "automaticamente", "definitivamente", "consecutively", "Shkruaj kodin e dhomës"];
    for (const label of words) {
      for (const room of [64, 90, 130, 200]) {
        for (const size of [keyStep(label, room, FontSize.xl), twoLineStep(label, room, FontSize.md)]) {
          assert.ok(
            longestWord(label) * KEY_LETTER * size <= room + 1e-9 || size === FontSize.xs * TEXT_FIT_MIN_SCALE,
            `${label} at ${size} in ${room} would split`
          );
        }
      }
    }
  });
});
