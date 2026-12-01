// tests/ui-rules/localeGlossary.test.ts — each catalogue uses CONTEXT.md's word for each thing, in its own language.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { en } from "../../locales/en.ts";
import { it } from "../../locales/it.ts";
import { sq } from "../../locales/sq.ts";

type Rule = { why: string; re: RegExp; sample: string; keys?: string[] };

/** A word, not a fragment of one: `\b` is ASCII-only, and Albanian ends words in ë and ç. */
const word = (body: string, flags = "iu") => new RegExp(`(?<!\\p{L})(?:${body})(?!\\p{L})`, flags);

/** Keys whose shouting is a deliberate label: the table keys and a code field's placeholder. */
const CAPS_KEYS = [
  "gameShared.passedLabel",
  "gameTable.passLabel",
  "gameTable.playLabelGioca",
  "gameSettingsSheet.playOnLeftA11yHint",
  "onlineLobby.roomCodePlaceholder",
];

const EVERY_LOCALE: Rule[] = [
  { why: "an emoji or star glyph (suits are text)", re: /(?![♠♥♦♣])\p{Extended_Pictographic}|[★☆●]/u, sample: "💣 Bomb" },
  { why: "three dots instead of the … character", re: /\.\.\./, sample: "Waiting..." },
  { why: "shouted capitals", re: /(?<!\p{L})\p{Lu}{4,}(?!\p{L})/u, sample: "VALID COMBINATIONS", keys: CAPS_KEYS },
];

const RULES: Record<"en" | "it" | "sq", Rule[]> = {
  en: [
    { why: "a bot is a bot", re: word("AI|computer|virtual players?", "u"), sample: "Play vs AI" },
    { why: "round, not manche", re: word("manche"), sample: "Next manche" },
    { why: "sign in and sign out, not log", re: word("log(?:ged)?[ -]?(?:in|out)"), sample: "Log out" },
  ],
  it: [
    { why: "a bot is a bot", re: word("IA|AI|computer|giocatori virtuali", "u"), sample: "Gioca contro l'IA" },
    { why: "smazzata, not manche or round", re: word("manche|round"), sample: "Prossima manche" },
    { why: "a team is a squadra", re: word("a coppie"), sample: "Modalità a coppie" },
    { why: "a room is entered, not joined", re: word("unisciti|unirti|unirsi"), sample: "Unisciti alla stanza" },
  ],
  sq: [
    { why: "a bot is a bot", re: word("IA|AI|kompjuter\\p{L}*|virtual\\p{L}*", "u"), sample: "Luaj kundër AI" },
    { why: "bot-ë is the plural; botë is the world", re: word("botë|botët"), sample: "shumë botë" },
    { why: "raund, not manche", re: word("manch\\p{L}*"), sample: "edhe 1 manche" },
    { why: "four of a kind is a katërshe", re: word("bomb(?:ë|a|ën|ës|at|ave)"), sample: "një Bombë", keys: ["reactionLayer.emoji.bomb"] },
    { why: "the reader is ti, not ju", re: word("juaj|tuaj|luani|prekni|kthejeni|u nxorët"), sample: "pranoi kërkesën tuaj" },
    { why: "signing in is hyr", re: word("identifik\\p{L}*|kyçja|i kyçur"), sample: "Identifikohu" },
  ],
};

const CATALOGUES = { en, it, sq } as Record<"en" | "it" | "sq", Record<string, string>>;

function offenders(catalogue: Record<string, string>, rules: Rule[]): string[] {
  return Object.entries(catalogue).flatMap(([key, value]) =>
    rules.filter((r) => !r.keys?.includes(key) && r.re.test(value)).map((r) => `${key} (${r.why}): ${value}`)
  );
}

describe("each catalogue uses the glossary's words", () => {
  for (const name of ["en", "it", "sq"] as const) {
    const rules = [...EVERY_LOCALE, ...RULES[name]];

    test(`${name}: every rule catches its own planted string`, () => {
      for (const rule of rules) {
        assert.deepEqual(offenders({ planted: rule.sample }, [rule]).length, 1, `${name}: "${rule.why}" missed "${rule.sample}"`);
      }
    });

    test(`${name}: no string uses a word the glossary replaced`, () => {
      const catalogue = CATALOGUES[name];
      assert.ok(Object.keys(catalogue).length > 900, `${name}: expected the whole catalogue, got ${Object.keys(catalogue).length}`);
      for (const key of rules.flatMap((r) => r.keys ?? [])) assert.ok(key in catalogue, `${name}: allowlisted key ${key} no longer exists`);
      const found = offenders(catalogue, rules);
      assert.deepEqual(found, [], `${name} — CONTEXT.md § The game names the word to use:\n${found.join("\n")}`);
    });
  }
});
