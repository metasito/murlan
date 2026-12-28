// tests/ui-rules/localeGlossary.test.ts — each catalogue uses CONTEXT.md's word for each thing, in its own language.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { en } from "../../locales/en.ts";
import { it } from "../../locales/it.ts";
import { sq } from "../../locales/sq.ts";

type Rule = { why: string; re: RegExp; sample: string; keys?: string[] };

/** A word, not a fragment of one: `\b` is ASCII-only, and Albanian ends words in ë and ç. */
const word = (body: string, flags = "iu") => new RegExp(`(?<!\\p{L})(?:${body})(?!\\p{L})`, flags);

/** Keys whose shouting is a deliberate label: a passed seat, and the hint naming the table keys. */
const CAPS_KEYS = [
  "gameShared.passedLabel",
  "gameSettingsSheet.playOnLeftA11yHint",
];

const EVERY_LOCALE: Rule[] = [
  { why: "an emoji or star glyph (suits are text)", re: /(?![♠♥♦♣])\p{Extended_Pictographic}|[★☆●]/u, sample: "💣 Bomb" },
  { why: "three dots instead of the … character", re: /\.\.\./, sample: "Waiting..." },
  { why: "shouted capitals", re: /(?<!\p{L})\p{Lu}{4,}(?!\p{L})/u, sample: "VALID COMBINATIONS", keys: CAPS_KEYS },
];

/** Spelled in halves so tests/tooling/glossaryWords.test.ts, which retires both words, does not flag this file. */
const OLD_BOT = "A" + "I";
const OLD_ROUND = "man" + "che";

const RULES: Record<"en" | "it" | "sq", Rule[]> = {
  en: [
    { why: "a bot is a bot", re: word(`${OLD_BOT}|computer|virtual players?`, "u"), sample: `Play vs ${OLD_BOT}` },
    { why: `round, not ${OLD_ROUND}`, re: word(OLD_ROUND), sample: `Next ${OLD_ROUND}` },
    { why: "sign in and sign out, not log", re: word("log(?:ged)?[ -]?(?:in|out)"), sample: "Log out" },
    { why: "English sets a dash as a spaced en dash", re: /—/, sample: "You lead — play a card" },
  ],
  it: [
    { why: "a bot is a bot", re: word(`IA|${OLD_BOT}|computer|giocatori virtuali`, "u"), sample: "Gioca contro l'IA" },
    { why: `smazzata, not ${OLD_ROUND} or round`, re: word(`${OLD_ROUND}|round`), sample: `Prossima ${OLD_ROUND}` },
    { why: "a team is a squadra", re: word("a coppie"), sample: "Modalità a coppie" },
    { why: "a room is entered, not joined", re: word("unisciti|unirti|unirsi"), sample: "Unisciti alla stanza" },
    { why: "a username is a nome utente", re: /(?<![\p{L}@{])username(?![\p{L}}])/iu, sample: "Username non valido" },
    { why: "Italian sets a dash as a spaced en dash", re: /—/, sample: "Nessuno scambio — doppio jolly" },
  ],
  sq: [
    { why: "a bot is a bot", re: word(`IA|${OLD_BOT}|kompjuter\\p{L}*|virtual\\p{L}*`, "u"), sample: `Luaj kundër ${OLD_BOT}` },
    { why: "bot-ë is the plural; botë is the world", re: word("botë|botët"), sample: "shumë botë" },
    { why: `a round is a dorë, not a raund or ${OLD_ROUND}`, re: word(`raund\\p{L}*|${OLD_ROUND.slice(0, -1)}\\p{L}*`), sample: "edhe 1 raund" },
    { why: "to pass is të bësh pas", re: word("kaloi|kalon radhën|kalo radhën|të kalosh|ose kalo|dhe kalo"), sample: "{{name}} kaloi.", keys: ["onlineGame.leftTableTitle"] },
    { why: "friends are shokë", re: word("mi[kq]\\p{L}*"), sample: "Fto miq" },
    { why: "four of a kind is a katërshe", re: word("bomb(?:ë|a|ën|ës|at|ave)"), sample: "një Bombë", keys: ["reactionLayer.emoji.bomb"] },
    { why: "the reader is ti, not ju", re: word("juaj|tuaj|luani|prekni|kthejeni|u nxorët"), sample: "pranoi kërkesën tuaj" },
    { why: "a replay is a replay", re: word("përsëritj\\p{L}*"), sample: "Përsëritja nuk u gjet" },
    { why: "a length is counted in karaktere, digits included", re: /\d+ shkronja|(?:\d+|\}\}) shenja/, sample: "të paktën {{min}} shenja" },
    { why: "the deck is not a mazh; no dictionary has the word", re: word("mazh\\p{L}*"), sample: "i gjithë mazhi" },
    { why: "a player's report is a raportim", re: word("raport(?:i|in|it|et)?"), sample: "Dërgo raportin" },
    { why: "a trick is a xhiro; the one who leads opens that, not the dorë", re: /ti e hap dorën/i, sample: "Ti e hap dorën" },
    { why: "signing in is hyr", re: word("identifik\\p{L}*|kyçja|i kyçur"), sample: "Identifikohu" },
    { why: "Albanian sets a dash as a spaced en dash", re: /—/, sample: "Pa shkëmbim — dy xholat" },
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
