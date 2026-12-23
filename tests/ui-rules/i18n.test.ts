// Localization layer tests (lib/i18n.ts, locales/{it,en,sq}.ts).
//
// This is what stops a future string being added to one locale only: the
// type system already forces locales/it.ts and locales/sq.ts to declare the
// exact key set of locales/en.ts (see the `Record<keyof typeof en, string>`
// annotation on each), but that only catches a *missing* key, not a stray
// runtime mismatch, an empty translation, or an interpolation placeholder
// that no longer matches across locales — hence these tests.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import ts from "typescript";
import { it } from "../../locales/it.ts";
import { en } from "../../locales/en.ts";
import { sq } from "../../locales/sq.ts";
import { interpolate, DEFAULT_LOCALE, getLocale, setLocale, tn, t } from "../../lib/i18n.ts";
import { translate } from "../../shared/i18n.ts";
import { moduleEdges } from "../helpers/moduleEdges.ts";
import { CARD_BACK_IDS, TABLE_FELT_IDS } from "../../lib/cosmetics.ts";
import { BOT_PERSONALITIES } from "../../lib/game/botPersonalities.ts";
import { dealCards } from "../../lib/game/gameEngine.ts";
import { sourcesUnder } from "../helpers/sourceScan.ts";
import { localPath } from "../helpers/specifiers.ts";

const LOCALES = { it, en, sq } as const;
type LocaleName = keyof typeof LOCALES;
const LOCALE_NAMES = Object.keys(LOCALES) as LocaleName[];
/** en is the set every other locale is compared against, so it cannot diverge from itself. */
const TRANSLATED = LOCALE_NAMES.filter((name) => name !== "en");

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SERVER_DIR = path.join(REPO_ROOT, "server");

/** The server's sources, plus the shared modules whose schemas are the restore path's refusal text. */
function serverSources(): { file: string; source: string }[] {
  return [
    ...sourcesUnder(REPO_ROOT, ["server"], /\.ts$/).map(([file]) => file),
    "shared/persistedEnvelope.ts",
    "shared/gameStateSchema.ts",
    "shared/socketSchemas.ts",
    "shared/httpSchemas.ts",
  ].map((file) => ({ file, source: readFileSync(path.join(REPO_ROOT, file), "utf8") }));
}

/**
 * The property names a payload puts a sentence in. The last two are zod's: a
 * schema states its own refusal text there, and `unpackPersistedState`
 * (shared/persistedEnvelope.ts) hands the first complaint back as a `reason`, so
 * a schema is a payload's wording however far it sits from the payload.
 */
const TEXT_FIELDS = new Set([
  "message",
  "error",
  "body",
  "reason",
  "required_error",
  "invalid_type_error",
]);

/**
 * The text of every string and template literal below `node`, with `${expr}`
 * rendered as `{{expr}}` so the server's own sentences read like the
 * catalogues'. Stops at a nested call: its arguments are that call's payload.
 */
function literalsIn(node: ts.Node, sourceFile: ts.SourceFile): string[] {
  const found: string[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      found.push(n.text);
      return;
    }
    if (ts.isTemplateExpression(n)) {
      found.push(
        n.head.text +
          n.templateSpans
            .map((s) => `{{${s.expression.getText(sourceFile)}}}${s.literal.text}`)
            .join("")
      );
      return;
    }
    if (ts.isCallExpression(n)) return;
    ts.forEachChild(n, visit);
  };
  visit(node);
  return found;
}

/**
 * Whether an expression is rooted at the zod namespace, so `z.string()` and
 * `z.number().int()` both answer yes and a same-named method on anything else
 * answers no.
 */
function isZodChain(node: ts.Expression): boolean {
  let current: ts.Expression = node;
  for (;;) {
    // `text()` is shared/text.ts's own chain root, and only when called.
    if (ts.isCallExpression(current) && ts.isIdentifier(current.expression) && current.expression.text === "text") return true;
    if (ts.isCallExpression(current)) current = current.expression;
    else if (ts.isPropertyAccessExpression(current)) current = current.expression;
    else return ts.isIdentifier(current) && current.text === "z";
  }
}

/**
 * Every sentence the server puts in a payload's text field.
 *
 * A zod validator takes its refusal text as a trailing argument rather than a
 * named property — `.int("no deal rotation")`, `.min(1, "no join code")` — so
 * the field names above cannot reach it and `literalsIn` stops at the call.
 * Scoping it to a `z.` chain is what keeps `t("some.key")` out.
 */
function payloadSentences(sourceFile: ts.SourceFile): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isPropertyAssignment(node) &&
      (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
      TEXT_FIELDS.has(node.name.text)
    ) {
      found.push(...literalsIn(node.initializer, sourceFile));
    }
    if (ts.isCallExpression(node) && isZodChain(node.expression)) {
      const last = node.arguments[node.arguments.length - 1];
      if (last && (ts.isStringLiteral(last) || ts.isNoSubstitutionTemplateLiteral(last))) {
        found.push(last.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

/**
 * `payload()` (server/shared/payload.ts) moved most of a payload's own fallback
 * text out of server/ source — where payloadSentences() above can see it —
 * and into `locales/en.ts`'s `server.*` values, resolved at runtime through
 * a call this scan deliberately stops at. Both scans below that walk
 * payloadSentences() also need these, or the class of defect they exist to
 * catch (an Italian or gendered sentence shipped as the neutral English
 * fallback) can recur here unseen.
 */
function serverEnFallbackSentences(): [string, string][] {
  return Object.entries(en).filter(([key]) => key.startsWith("server."));
}

describe("locale key parity", () => {
  const enKeys = Object.keys(en).sort();

  for (const name of TRANSLATED) {
    test(`${name} has exactly the same key set as en (the source of truth)`, () => {
      const keys = Object.keys(LOCALES[name]).sort();
      assert.deepEqual(
        keys,
        enKeys,
        `${name} key set diverges from locales/en.ts`
      );
    });
  }

  test("every locale has the same number of keys", () => {
    const counts = LOCALE_NAMES.map((name) => Object.keys(LOCALES[name]).length);
    assert.ok(
      counts.every((c) => c === counts[0]),
      `key counts differ: ${LOCALE_NAMES.map((n, i) => `${n}=${counts[i]}`).join(", ")}`
    );
  });
});

describe("no server string assumes the player's gender", () => {
  // A server.* string names one player and is shown to the whole table several
  // times a round, so a form that agrees with that player's gender misgenders
  // someone on most rounds. Italian and Albanian both inflect; English does not,
  // which is why en.ts reads as the neutral original and the translations —
  // and the server's own English fallbacks — are where the assumption creeps in.
  //
  // Matching is by frame, not by vocabulary. The same endings agree with an
  // object all over both catalogues (`carta scambiata`, `questa sessione è
  // stata chiusa`, `Lëvizje e pavlefshme`), so only a marker in a position that
  // can refer to a person counts. Italian possessives are deliberately absent:
  // `suo` agrees with the thing possessed, so `il suo posto` says nothing about
  // whose seat it is — Albanian `tij`/`saj` agrees with the possessor and says
  // everything.

  /** Italian participle and adjective endings that carry gender. */
  const AGREEING = String.raw`\w*(?:at|it|ut|st|ss|tt|nt|iv|ur|or)[oa]\b`;

  const PATTERNS: Record<"it" | "sq", [string, RegExp][]> = {
    it: [
      ["predicated of the addressee", new RegExp(String.raw`\b(?:sei|siete)\s+(?:non\s+)?(?:stat[oa]\s+)?${AGREEING}`, "i")],
      ["predicated of the named player", new RegExp(String.raw`\{\{username\}\}\s+(?:non\s+)?(?:si\s+)?(?:è|era|sarà)\s+(?:stat[oa]\s+)?${AGREEING}`, "i")],
      ["a bare participle, so about the reader", new RegExp(String.raw`^Non\s+${AGREEING}`, "i")],
      ["reflexive", /\b(?:me|te|se|sé)\s+stess[oaie]\b/i],
      ["third-person pronoun", /\b(?:lui|lei|esso|essa)\b/i],
      ["a gendered adjective predicated of the named player", /\{\{name\}\}\s+(?!ha\b|hanno\b|hai\b|ho\b|avete\b|abbiamo\b)\w+\s+\w+[oa](?=[.!?\n]|$)/i],
    ],
    sq: [
      ["possessive, which agrees with the possessor", /\b(?:tij|saj)\b/i],
      ["adjectival article after the copula", /\bje(?:ni)?\s+[ie]\b/i],
      ["a leading adjectival article, so about the reader", /^(?:I|E)\s+\w/],
      ["third-person pronoun", /\b(?:ai|ajo)\b/i],
      ["an adjectival article predicated of the named player", /\{\{name\}\}\s+\w+\s+[ie]\s+\w/i],
    ],
  };

  function offences(text: string, patterns: [string, RegExp][]): string[] {
    return patterns.filter(([, re]) => re.test(text)).map(([label]) => label);
  }

  for (const name of ["it", "sq"] as const) {
    test(`${name}'s server.* strings are neutral`, () => {
      const catalogue = LOCALES[name] as Record<string, string>;
      const offenders = Object.entries(catalogue)
        .filter(([key]) => key.startsWith("server."))
        .flatMap(([key, value]) =>
          offences(value, PATTERNS[name]).map((label) => `${key} (${label}): ${value}`)
        );
      assert.deepEqual(offenders, [], `${name}: ${offenders.join(" | ")}`);
    });
  }


  // The same frames reach the player outside server.*: a client string that
  // interpolates a username predicates on it just as readily, and a username
  // carries no gender for it to agree with.
  const NAMES_A_PLAYER = /\{\{(?:name|username|from|to|winner|loser|player)\}\}/;

  for (const name of ["it", "sq"] as const) {
    test(`${name}'s client strings that name a player are neutral`, () => {
      const named = Object.entries(LOCALES[name] as Record<string, string>).filter(
        ([key, value]) => !key.startsWith("server.") && NAMES_A_PLAYER.test(value)
      );
      assert.ok(named.length > 25, `expected the client strings that name a player, got ${named.length}`);
      const offenders = named.flatMap(([key, value]) =>
        offences(value, PATTERNS[name]).map((label) => `${key} (${label}): ${value}`)
      );
      assert.deepEqual(offenders, [], `${name}: ${offenders.join(" | ")}`);
    });
  }
  // The catalogues were de-gendered once already while the same four sentences
  // stayed masculine in server/, where the guard could not see them — and the
  // fallback is exactly what a client too old to know the code renders.
  test("the server's own fallback sentences are neutral", () => {
    const all = [...PATTERNS.it, ...PATTERNS.sq];
    const offenders: string[] = [];
    const sentences: string[] = [];
    for (const { file, source } of serverSources()) {
      const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
      for (const text of payloadSentences(sourceFile)) {
        sentences.push(text);
        for (const label of offences(text, all)) {
          offenders.push(`${file} (${label}): ${text}`);
        }
      }
    }
    // payload()'s own fallback text: not in server/ source at all (#894
    // review, finding 7) — see serverEnFallbackSentences() above.
    for (const [key, text] of serverEnFallbackSentences()) {
      sentences.push(text);
      for (const label of offences(text, all)) {
        offenders.push(`locales/en.ts:${key} (${label}): ${text}`);
      }
    }
    // The scan's own floor, and why it is a sentence and not only a number:
    // this one exists nowhere but a schema's option key, so a scan that stops
    // descending schemas fails here outright instead of merely counting lower,
    // which is a thing that can be answered by lowering the count.
    assert.ok(
      sentences.includes("no join code"),
      "the scan no longer reaches a schema's own refusal text (shared/persistedEnvelope.ts) — " +
        "if that sentence was reworded, name the new one here rather than dropping the check"
    );
    // A floor of its own for the trailing-argument half of the scan
    // (isZodChain): "no join code" above exists as a required_error /
    // invalid_type_error property too, so it stayed true even with the whole
    // isZodChain branch deleted — it was never really testing this half.
    // "Invalid room code" (shared/socketSchemas.ts) has no options object on
    // that field at all, so it is reachable only through the trailing-argument
    // path.
    assert.ok(
      sentences.includes("Invalid room code"),
      "the scan no longer reaches a validator's own trailing message " +
        "(shared/socketSchemas.ts) — if that sentence was reworded, name the new one here"
    );
    // Restored after #896's payload() helper moved most hand-written
    // { message, code } literals across server/ into locales/en.ts's
    // server.* values, resolved at runtime through a call this scan stops
    // at — dropping this floor from >120 to >35 (127 to 49) let the class of
    // defect this test exists to catch recur inside en.ts unseen (#894
    // review, finding 7). Restored by scanning en.ts's server.* values too.
    assert.ok(
      sentences.length > 100,
      `expected server/'s payload sentences plus locales/en.ts's server.* values, got ${sentences.length} (114 when this floor was set)`
    );
    assert.deepEqual(offenders, [], offenders.join(" | "));
  });
});

// `locales/en.ts` is the source of truth, and a payload's own sentence is the
// fallback a client too old to know the code renders. Three of them shipped
// Italian prose, so an English or Albanian player read Italian for want of a
// key that already existed — the code and the params were being sent all
// along, only the fallback was written out by hand in the wrong language.
describe("the server writes its fallbacks in the source language", () => {
  // Italian is whatever it.ts writes that en.ts and sq.ts never do. Words under
  // four letters are left out: `la` and `non` would answer for `a la` and `non-null`.
  const words = (s: string) => s.toLowerCase().match(/\p{L}{4,}/gu) ?? [];
  const vocabulary = (locale: Record<string, string>) => new Set(Object.values(locale).flatMap(words));
  const [english, albanian] = [vocabulary(en), vocabulary(sq)];
  const italianOnly = new Set([...vocabulary(it)].filter((w) => !english.has(w) && !albanian.has(w)));
  const ITALIAN = { test: (s: string) => words(s).some((w) => italianOnly.has(w)) };

  test("the marker list can see an Italian sentence", () => {
    // Without this the assertion below would also hold on a list that matches
    // nothing at all.
    assert.ok(ITALIAN.test("Devi giocare il 3♠ come prima carta"));
    assert.ok(ITALIAN.test("{{username}} ha lasciato la partita."));
    // The one the first sweep's shorter list walked straight past.
    assert.ok(ITALIAN.test("Solo lettere, numeri e underscore"));
    assert.ok(!ITALIAN.test("You must play the {{rank}}♠ as your first card"));
    assert.ok(!ITALIAN.test("Deletion failed"));
  });

  test("no payload sentence under server/ is written in Italian", () => {
    const offenders: string[] = [];
    let scanned = 0;
    for (const { file, source } of serverSources()) {
      const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
      for (const text of payloadSentences(sourceFile)) {
        scanned++;
        if (ITALIAN.test(text)) offenders.push(`${file}: ${text}`);
      }
    }
    // payload()'s own fallback text: not in server/ source at all (#894
    // review, finding 7) — see serverEnFallbackSentences() above.
    for (const [key, text] of serverEnFallbackSentences()) {
      scanned++;
      if (ITALIAN.test(text)) offenders.push(`locales/en.ts:${key}: ${text}`);
    }
    // See the matching floor above: restored after payload() moved most of
    // server/'s literals into locales/en.ts's server.* values (#894 review,
    // finding 7) — scanning en.ts's server.* values too is what restores it.
    assert.ok(
      scanned > 100,
      `expected server/'s payload sentences plus locales/en.ts's server.* values, got ${scanned} (114 when this floor was set)`
    );
    assert.deepEqual(offenders, [], `these ship Italian to every locale: ${offenders.join(" | ")}`);
  });
});

// A hand-written `message`/`error` beside a hand-written `code` is exactly
// what drifted out of sync with locales/en.ts before (#896) — payload()
// derives the fallback from the code so the two cannot disagree. The four
// sites this once carved the register route out for were
// rewritten wholesale for neutral registration (#897); the carve-out went
// with them — a scan with one is a scan that stops being true (design doc,
// Q2).
describe("no empty translations", () => {
  for (const name of LOCALE_NAMES) {
    test(`${name} has no key with an empty string value`, () => {
      const empty = Object.entries(LOCALES[name]).filter(([, v]) => v === "");
      assert.deepEqual(
        empty.map(([k]) => k),
        [],
        `${name} has empty-string translations for these keys`
      );
    });
  }
});

// #806: the two-player deal moved from 21 each to 14 each (docs/GAME-RULES.md § Decisions,
// 2026-08-31), and the in-app FAQ — "rules.faq.a15", read by a real player,
// in all three locales — still said "21 cards each — 12 stay face down" long
// after docs/GAME-RULES.md itself was corrected. Deriving the expected numbers
// from `dealCards`'s own arithmetic, rather than hand-copying them again, is
// what stops a future deal-size change from updating the doc and missing the
// copy every player actually reads.
describe("the two-player deal FAQ names dealCards's own numbers, in every locale (#806)", () => {
  test("en states the per-seat and undealt counts dealCards(2) actually produces", () => {
    const { hands, excluded } = dealCards(2);
    assert.match(en["rules.faq.a15"], new RegExp(`${hands[0].length} cards each`));
    assert.match(en["rules.faq.a15"], new RegExp(`${excluded.length} stay face down`));
    assert.match(en["rules.faq.a15"], new RegExp(`undealt ${excluded.length}`));
  });

  for (const name of TRANSLATED) {
    test(`${name} names the same undealt count as en`, () => {
      const { excluded } = dealCards(2);
      assert.match(LOCALES[name]["rules.faq.a15"], new RegExp(String(excluded.length)));
    });
  }
});

describe("one name per card", () => {
  /** Not a name any player reads on a card: the black joker is black, not black-and-white. */
  const ABBREVIATIONS = ["B/W", "B/N", "B/Z"];
  /** Every key that names a joker in the UI; each must agree with the cardView name. */
  const JOKER_ALIASES = {
    "cardView.jokerColored": ["rules.strengthJokerColored"],
    "cardView.jokerBlack": ["rules.strengthJokerBlack"],
  } as const;

  test("no locale abbreviates a joker's colour", () => {
    const violations: string[] = [];
    let scanned = 0;
    for (const name of LOCALE_NAMES) {
      for (const [key, value] of Object.entries(LOCALES[name] as Record<string, string>)) {
        scanned += 1;
        for (const abbreviation of ABBREVIATIONS) {
          if (value.includes(abbreviation)) violations.push(`${name}:${key} — ${abbreviation}`);
        }
      }
    }
    assert.ok(scanned > 1500, `expected to scan every locale string, got ${scanned}`);
    assert.deepEqual(violations, [], `these strings abbreviate a joker: ${violations.join(" | ")}`);
  });

  test("a joker is called the same thing on the card, in the lobby and in the rules", () => {
    const violations: string[] = [];
    for (const name of LOCALE_NAMES) {
      const catalogue = LOCALES[name] as Record<string, string>;
      for (const [canonical, aliases] of Object.entries(JOKER_ALIASES)) {
        for (const alias of aliases) {
          const expected = catalogue[canonical];
          assert.ok(expected, `${name} has no key "${canonical}"`);
          if (catalogue[alias] !== expected) {
            violations.push(`${name}:${alias} is "${catalogue[alias]}", not "${expected}"`);
          }
        }
      }
    }
    assert.deepEqual(violations, [], `these disagree: ${violations.join(" | ")}`);
  });
});

describe("pluralisation pairs", () => {
  test("every _one key has a matching _other key and vice versa, in every locale", () => {
    const pairs = Object.keys(en).filter((k) => k.endsWith("_one")).length;
    assert.ok(pairs >= 8, `expected en's plural keys, got ${pairs} (8 when this floor was set)`);

    for (const name of LOCALE_NAMES) {
      const keys = new Set(Object.keys(LOCALES[name]));
      for (const key of keys) {
        if (key.endsWith("_one")) {
          const base = key.slice(0, -"_one".length);
          assert.ok(
            keys.has(`${base}_other`),
            `${name}: "${key}" has no matching "${base}_other"`
          );
        }
        if (key.endsWith("_other")) {
          const base = key.slice(0, -"_other".length);
          assert.ok(
            keys.has(`${base}_one`),
            `${name}: "${key}" has no matching "${base}_one"`
          );
        }
      }
    }
  });

  test("tn takes only a base that has both plural forms", () => {
    assert.equal(tn("history.players", 2), translate(getLocale(), "history.players_other", { count: 2 }));
    // @ts-expect-error -- "history.player" has no _one/_other pair, so it is no plural base.
    assert.equal(tn("history.player", 2), "history.player_other");
    // @ts-expect-error -- a whole plural key is not its base.
    assert.equal(tn("history.players_one", 1), "history.players_one_one");
  });
});

/** Every en key whose value an earlier key already holds, ignoring case and edge spaces. */
function repeatedValues(catalogue: Record<string, string>): string[] {
  const seen = new Set<string>();
  return Object.entries(catalogue).flatMap(([key, value]) => {
    const word = value.trim().toLowerCase();
    if (seen.has(word)) return [key];
    seen.add(word);
    return [];
  });
}

describe("a glossary word is keyed once, as term.*", () => {
  /**
   * Each locale's own count, exact: lower it when a repeat goes; a new one reads the key that
   * already holds the word. The key floor is the catalogue's size when this was set.
   */
  const REPEATED_VALUES: Record<LocaleName, number> = { en: 66, it: 64, sq: 67 };
  const KEY_FLOOR = 900;

  for (const name of LOCALE_NAMES) {
    test(`${name} repeats no more values than it did`, () => {
      const catalogue: Record<string, string> = LOCALES[name];
      assert.ok(Object.keys(catalogue).length >= KEY_FLOOR, `${name} is empty or failed to load`);
      assert.equal(
        repeatedValues(catalogue).length,
        REPEATED_VALUES[name],
        `${name} repeats ${repeatedValues(catalogue).join(", ")}`
      );
    });

    test(`${name}: a per-screen copy of a mode word counts as one more repeat`, () => {
      const catalogue: Record<string, string> = LOCALES[name];
      assert.ok(!("room.modeTeams" in catalogue));
      const restored = { ...catalogue, "room.modeTeams": catalogue["term.mode.teams"] };
      assert.equal(repeatedValues(restored).length, repeatedValues(catalogue).length + 1);
    });
  }
});

describe("interpolation placeholders stay in sync across locales", () => {
  function placeholders(template: string): string[] {
    return [...template.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();
  }

  // Both directions: a translation that drops en's placeholder renders a raw
  // `{{username}}`, and one that invents a placeholder en does not have renders
  // it too, because no call site passes a param nobody asked for.
  test("every locale uses the same {{placeholder}} names as en for a given key", () => {
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      const expected = placeholders(en[key]);
      for (const name of TRANSLATED) {
        const actual = placeholders(LOCALES[name][key]);
        assert.deepEqual(
          actual,
          expected,
          `${name}["${key}"] placeholders ${JSON.stringify(actual)} != en's ${JSON.stringify(expected)}`
        );
      }
    }
  });
});

describe("every sentence that names the opening card interpolates it", () => {
  // The spoken form names the whole card, the banners its rank and suit — so the
  // placeholder differs, and only the ♠ half of the rule is common to all three.
  const KEYS = [
    ["gameTable.playA11ySpokenStartCard", "{{card}}"],
    ["gameTable.startCardBannerSelf", "{{suit}}"],
    ["gameShared.startReasonCard", "{{suit}}"],
  ] as const;

  test("no locale hardcodes ♠ — the 2-player fallback opener can hold any suit", () => {
    for (const [key, placeholder] of KEYS) {
      for (const name of LOCALE_NAMES) {
        assert.ok(
          !LOCALES[name][key].includes("♠"),
          `${name}["${key}"] hardcodes ♠ instead of interpolating ${placeholder}`
        );
        assert.ok(
          LOCALES[name][key].includes(placeholder),
          `${name}["${key}"] is missing the ${placeholder} placeholder entirely`
        );
      }
    }
  });
});

describe("interpolate()", () => {
  // One row per branch of interpolate(): substitution, the global sweep a
  // first-only regex would fail, and the two shapes that must render the
  // template rather than the string "undefined".
  for (const [name, template, params, expected] of [
    ["a single placeholder", "Hello {{name}}", { name: "Ana" }, "Hello Ana"],
    ["multiple distinct placeholders", "{{a}}/{{b}}", { a: 1, b: 2 }, "1/2"],
    ["every occurrence of a repeated placeholder", "{{x}} and {{x}} again", { x: "3" }, "3 and 3 again"],
    ["a placeholder whose param is missing", "Hi {{name}}", {}, "Hi {{name}}"],
    ["a template given no params at all", "plain text", undefined, "plain text"],
  ] as [string, string, Record<string, string | number> | undefined, string][]) {
    test(`interpolates ${name}`, () => {
      assert.equal(interpolate(template, params), expected);
    });
  }
});

describe("translate() produces the expected output per locale", () => {
  // translate() resolves a gap through DEFAULT_LOCALE, and en.ts is the catalogue it.ts and
  // sq.ts are typed against, so a key missing from either fails tsc.
  test("English is the fallback catalogue", () => {
    assert.equal(DEFAULT_LOCALE, "en");
  });

  test("simple key, no params, in every locale", () => {
    assert.equal(translate("it", "common.close"), "Chiudi");
    assert.equal(translate("en", "common.close"), "Close");
    assert.equal(translate("sq", "common.close"), "Mbyll");
  });

  test("interpolated key substitutes the param in every locale", () => {
    assert.equal(
      translate("it", "friends.removeConfirmBody", { username: "Marco" }),
      "Vuoi rimuovere Marco dagli amici?"
    );
    assert.equal(
      translate("en", "friends.removeConfirmBody", { username: "Marco" }),
      "Do you want to remove Marco from your friends?"
    );
    assert.equal(
      translate("sq", "friends.removeConfirmBody", { username: "Marco" }),
      "Dëshiron ta heqësh Marco nga miqtë?"
    );
  });

  test("a key with two params interpolates both", () => {
    const out = translate("en", "friendRecord.openA11yLabel", { username: "Ana", status: "Online" });
    assert.equal(out, "Ana, Online. See your rounds together");
  });

  test("renders an unknown key as itself rather than blank", () => {
    // @ts-expect-error — deliberately an invalid key to exercise the fallback path
    const out = translate("en", "this.key.does.not.exist");
    assert.equal(out, "this.key.does.not.exist");
  });

  test("every game:rejoin_failed reason is renderable and distinct in every locale", () => {
    // No two reasons may render the same sentence, or the codes carry no information. What the
    // emit carries is pinned by tests/server/rejoinFailure.test.ts.
    const source = readFileSync(path.join(SERVER_DIR, "socket", "rejoinFailure.ts"), "utf8");
    // The reasons themselves, from the table that emit spreads.
    const table = /REJOIN_FAILURE[^=]*=\s*\{([\s\S]*?)\n\};/.exec(source)?.[1] ?? "";
    const entries = [...table.matchAll(/payload\("([A-Z_]+)"\)/g)];
    assert.ok(entries.length >= 4, `the rejoin failure table has ${entries.length} reasons`);
    const codes = new Set(entries.map((m) => m[1]));
    assert.deepEqual(
      [...codes].sort(),
      ["GAME_NOT_FOUND", "GAME_NO_LONGER_VALID", "INVALID_PAYLOAD", "RATE_LIMITED", "SEATED_ELSEWHERE", "SEAT_RELEASED", "SERVER_ERROR", "TABLE_UNREACHABLE", "UNAUTHORIZED"]
    );
    for (const locale of ["it", "en", "sq"] as const) {
      const rendered = [...codes].map((code) =>
        translate(locale, `server.${code}` as keyof typeof en)
      );
      assert.equal(
        new Set(rendered).size,
        codes.size,
        `${locale} renders two rejoin failures identically: ${rendered.join(" / ")}`
      );
    }
  });

  test("no server.* key is unused", () => {
    // The mirror of the test above: a key nothing can emit is dead weight
    // that three catalogues have to keep translating.
    const sources = serverSources()
      .map(({ source }) => source)
      .join("\n");
    const unused = Object.keys(en)
      .filter((key) => key.startsWith("server."))
      .map((key) => key.slice("server.".length))
      .filter((code) => !sources.includes(`"${code}"`));
    assert.deepEqual(unused, [], `unused server.* keys: ${unused.join(", ")}`);
  });
});

describe("no key outlives its last reader", () => {
  // The test above is this one for a single prefix. Every other key had
  // nothing: a screen could be deleted and the sentences it used stayed
  // behind, translated in three languages for nobody, which is how #507's
  // seven survived #502.

  /**
   * Where a `t()` call can live. `tests/` is deliberately out: a key a test
   * names in an assertion has no reader in the app, and counting one would
   * let a suite keep a dead sentence alive.
   */
  const READER_DIRS = ["app", "components", "context", "lib", "scripts", "server", "shared"];

  /**
   * A key nothing spells out because it is assembled at runtime, against the
   * single place that assembles it. `where` and `needle` are read from disk
   * on every run, so an entry cannot outlive its constructor — one cannot be
   * added to silence a real orphan without naming code that builds the key.
   *
   * What it still cannot see: `rules.faq` is bounded by a count private to
   * `app/rules.tsx`, so lowering that count leaves the keys above it exempt,
   * and `server.*` is a prefix — its per-code check is the separate test
   * above. The other five entries name the id or the range, which is what
   * closes them.
   */
  const CONSTRUCTED: {
    covers: (key: string, named: Set<string>) => boolean;
    where: string;
    needle: string;
  }[] = [
    {
      covers: (key) => key.startsWith("server."),
      where: "lib/i18n.ts",
      needle: "`server.${payload.code}`",
    },
    {
      // Both halves ride the base `tn()` is called with, so a pair whose
      // caller is gone is reported as both halves.
      covers: (key, named) =>
        /_(one|other)$/.test(key) && named.has(key.replace(/_(one|other)$/, "")),
      where: "lib/i18n.ts",
      needle: '`${base}${Math.abs(count) === 1 ? "_one" : "_other"}`',
    },
    {
      covers: (key) => /^rules\.faq\.q\d+$/.test(key),
      where: "app/rules.tsx",
      needle: "`rules.faq.q${n}`",
    },
    {
      // The question and the answer are built a line apart and one can go
      // without the other, so an entry covering both would keep half the
      // catalogue exempt on the strength of the other half's constructor.
      covers: (key) => /^rules\.faq\.a\d+$/.test(key),
      where: "app/rules.tsx",
      needle: "`rules.faq.a${n}`",
    },
    {
      covers: (key) => /^month\.(?:[1-9]|1[0-2])$/.test(key),
      where: "lib/game/rating.ts",
      needle: "`month.${month}`",
    },
    // The three id-derived sets take the ids themselves rather than the
    // prefix. A prefix exempts whatever is written under it, so dropping a
    // card back would leave its name translated in three languages with
    // nothing able to reach it — the shape this whole block exists to catch.
    {
      covers: (key) => CARD_BACK_IDS.some((id) => key === `cosmetics.back.${id}`),
      where: "lib/cosmetics.ts",
      needle: "`cosmetics.back.${id}`",
    },
    {
      covers: (key) => TABLE_FELT_IDS.some((id) => key === `cosmetics.felt.${id}`),
      where: "lib/cosmetics.ts",
      needle: "`cosmetics.felt.${id}`",
    },
    {
      covers: (key) => BOT_PERSONALITIES.some((p) => key === `bot.${p.id}Blurb`),
      where: "lib/game/botPersonalities.ts",
      needle: "`bot.${id}Blurb`",
    },
  ];

  function readerSources(): { file: string; source: string }[] {
    return sourcesUnder(REPO_ROOT, READER_DIRS).map(([file, source]) => ({ file, source }));
  }

  /**
   * Every quoted key-shaped token in `source`, in all three quote styles.
   *
   * Deliberately not a string tokenizer: an apostrophe in a comment opens a
   * literal that runs to the next one, and every name after it in the file
   * is lost — a scan that fails that way reports live keys as dead, which is
   * indistinguishable from the defect. A key has no whitespace, so matching
   * one directly cannot desynchronise.
   */
  function namesIn(source: string, into: Set<string>): void {
    for (const m of source.matchAll(/(["'`])([\w.]+)\1/g)) into.add(m[2]);
  }

  function orphansAmong(keys: string[], named: Set<string>): string[] {
    return keys.filter(
      (key) => !named.has(key) && !CONSTRUCTED.some(({ covers }) => covers(key, named))
    );
  }

  // Read on first use rather than here: every other scan in this file walks
  // the tree inside a test body, so a directory that cannot be read fails one
  // test instead of the whole file's collection.
  let cached: Set<string> | undefined;
  function namedKeys(): Set<string> {
    if (!cached) {
      cached = new Set<string>();
      for (const { source } of readerSources()) namesIn(source, cached);
    }
    return cached;
  }

  test("every constructed-key entry still points at the code that builds it", () => {
    for (const { where, needle } of CONSTRUCTED) {
      const source = readFileSync(path.join(REPO_ROOT, where), "utf8");
      assert.ok(source.includes(needle), `${where} no longer builds ${needle}`);
    }
  });

  test("no constructed-key entry covers nothing", () => {
    // A shape that matches no key is a claim going spare, and the next key
    // written under it inherits an exemption nobody chose to give it.
    for (const { where, needle, covers } of CONSTRUCTED) {
      const covered = Object.keys(en).filter((key) => covers(key, namedKeys()));
      assert.ok(covered.length > 0, `${where}'s ${needle} covers no key in en`);
    }
  });

  test("the scan can tell a named key from an orphan", () => {
    assert.deepEqual(orphansAmong(["lobby.title", "lobby.gone"], new Set(["lobby.title"])), [
      "lobby.gone",
    ]);
    assert.deepEqual(orphansAmong(["server.ANY", "month.3", "bot.luanBlurb"], new Set()), []);
    assert.deepEqual(orphansAmong(["x_one", "x_other"], new Set(["x"])), []);
    assert.deepEqual(orphansAmong(["x_one", "x_other"], new Set()), ["x_one", "x_other"]);
  });

  /**
   * Keys written ahead of their reader (the Impeccable batches B to F consume them). Each is
   * exempt only while nothing reads it: the first reader fails the test below until the key
   * leaves this list, so the list shrinks to empty and cannot shelter a key that stayed unread.
   */
  const AWAITING_READER: string[] = [
  ];

  test("every key in en is named by something outside locales/", () => {
    const orphans = orphansAmong(Object.keys(en), namedKeys()).filter((key) => !AWAITING_READER.includes(key));
    assert.deepEqual(orphans, [], `nothing reads these keys: ${orphans.join(", ")}`);
  });

  test("the list of keys awaiting a reader only shrinks", () => {
    assert.ok(AWAITING_READER.length <= 0, `${AWAITING_READER.length} keys await a reader: lower the bound as each is read`);
  });

  test("a key awaiting its reader exists and still has none", () => {
    for (const key of AWAITING_READER) {
      for (const name of LOCALE_NAMES) assert.ok(key in LOCALES[name], `${key} is not in ${name}`);
      assert.ok(!namedKeys().has(key), `${key} is read now: delete it from AWAITING_READER`);
    }
  });
});

describe("every player-facing server response carries a code", () => {
  // The test above enumerates codes the server emits and checks each is
  // translatable — it can only see a code that exists. A response with no
  // code at all is invisible to it, which is exactly how validate.ts and
  // socketSafety.ts leaked raw Italian to every locale. This scans response
  // and socket-emit payloads directly instead of known codes, so it catches
  // an absence.

  /**
   * Anything that hands a payload to a player: the response and socket
   * primitives, and the helpers that wrap them. `notifyUser` is why the list
   * is not just `json`/`emit` — a push body reaches a lock screen with no
   * client in the loop, so it is the payload that can least afford to be
   * unreadable, and it is invisible to a scan that only knows method calls.
   */
  const DELIVERS_TO_A_PLAYER = new Set(["json", "emit", "notifyUser", "emitToUser"]);

  /** Every call that delivers a payload to a player, anywhere in `sourceFile`. */
  function responseCalls(sourceFile: ts.SourceFile): ts.CallExpression[] {
    const calls: ts.CallExpression[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node)) {
        const callee = ts.isPropertyAccessExpression(node.expression)
          ? node.expression.name.text
          : ts.isIdentifier(node.expression)
            ? node.expression.text
            : null;
        if (callee && DELIVERS_TO_A_PLAYER.has(callee)) calls.push(node);
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
    return calls;
  }

  /**
   * An object literal's own top-level property names. `...payload("CODE")`
   * (server/shared/payload.ts) always spreads in `code`, `message` and `params`, so
   * it counts as naming those without the scan having to evaluate the call.
   */
  function propertyNames(obj: ts.ObjectLiteralExpression): Set<string> {
    const names = new Set<string>();
    for (const prop of obj.properties) {
      if (
        (ts.isPropertyAssignment(prop) || ts.isShorthandPropertyAssignment(prop)) &&
        (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name))
      ) {
        names.add(prop.name.text);
      }
      if (
        ts.isSpreadAssignment(prop) &&
        ts.isCallExpression(prop.expression) &&
        ts.isIdentifier(prop.expression.expression) &&
        prop.expression.expression.text === "payload"
      ) {
        names.add("code");
        names.add("message");
        names.add("params");
      }
    }
    return names;
  }

  /** Same-file functions by name — `function f() {}` and `const f = () => {}` alike. */
  function localFunctions(sourceFile: ts.SourceFile): Map<string, ts.Node> {
    const functions = new Map<string, ts.Node>();
    const visit = (node: ts.Node) => {
      if (ts.isFunctionDeclaration(node) && node.name && node.body) {
        functions.set(node.name.text, node.body);
      } else if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.initializer &&
        (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
      ) {
        functions.set(node.name.text, node.initializer.body);
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
    return functions;
  }

  /** What a body hands back: a concise arrow's expression, or every `return`. */
  function returnedExpressions(body: ts.Node): ts.Node[] {
    const returned: ts.Node[] = [];
    if (!ts.isBlock(body)) return [body];
    const visit = (node: ts.Node) => {
      // A nested function's returns are its own, not this one's.
      if (
        ts.isFunctionDeclaration(node) ||
        ts.isFunctionExpression(node) ||
        ts.isArrowFunction(node)
      ) {
        return;
      }
      if (ts.isReturnStatement(node) && node.expression) returned.push(node.expression);
      ts.forEachChild(node, visit);
    };
    visit(body);
    return returned;
  }

  /**
   * Every `ObjectLiteralExpression` reachable from `node` without crossing
   * into a nested call's own arguments — so `a ? {x} : {y}`, `a ?? {x}`,
   * `{x} as T` and any other wrapper report the object literals inside them,
   * while `helper({x})` reports none: that argument belongs to `helper`.
   *
   * What a same-file helper *returns* is the opposite case — that is this
   * response's payload, wherever it was assembled. `res.json(sessionUser(user))`
   * was invisible here until the callee was followed, which took register,
   * login and /api/auth/me out of the scan without failing anything.
   */
  function objectLiteralsIn(
    node: ts.Node,
    functions: Map<string, ts.Node>,
    following: Set<string> = new Set()
  ): ts.ObjectLiteralExpression[] {
    const found: ts.ObjectLiteralExpression[] = [];
    const visit = (n: ts.Node) => {
      if (ts.isObjectLiteralExpression(n)) {
        found.push(n);
        return;
      }
      if (ts.isCallExpression(n)) {
        const callee = ts.isIdentifier(n.expression) ? n.expression.text : null;
        const body = callee === null ? undefined : functions.get(callee);
        // `following` is what stops a helper that calls itself recursing forever.
        if (callee !== null && body !== undefined && !following.has(callee)) {
          following.add(callee);
          for (const returned of returnedExpressions(body)) {
            found.push(...objectLiteralsIn(returned, functions, following));
          }
          following.delete(callee);
        }
        return;
      }
      ts.forEachChild(n, visit);
    };
    visit(node);
    return found;
  }

  /**
   * The functions `sourceFile` imports by name from a relative module, under the name it uses.
   * A helper one file over is as much the response's payload as one in the same file:
   * `res.json(sessionUser(user))` reads sessionUser from server/http/accountSession.ts.
   */
  function importedFunctions(sourceFile: ts.SourceFile): Map<string, ts.Node> {
    const functions = new Map<string, ts.Node>();
    for (const statement of sourceFile.statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
      const specifier = statement.moduleSpecifier.text;
      const bindings = statement.importClause?.namedBindings;
      const target = localPath(sourceFile.fileName, specifier);
      if (target === null || !bindings || !ts.isNamedImports(bindings)) continue;
      const full = path.resolve(REPO_ROOT, target);
      if (!existsSync(full)) throw new Error(`${sourceFile.fileName}: cannot resolve the import "${specifier}"`);
      const imported = localFunctions(
        ts.createSourceFile(full, readFileSync(full, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
      );
      for (const element of bindings.elements) {
        const body = imported.get((element.propertyName ?? element.name).text);
        if (body) functions.set(element.name.text, body);
      }
    }
    return functions;
  }

  /** Every object literal reachable from a delivering call's arguments, at any position and depth. */
  function payloadObjects(sourceFile: ts.SourceFile): { text: string; names: Set<string> }[] {
    const objects: { text: string; names: Set<string> }[] = [];
    const functions = new Map([...importedFunctions(sourceFile), ...localFunctions(sourceFile)]);
    for (const call of responseCalls(sourceFile)) {
      for (const arg of call.arguments) {
        for (const obj of objectLiteralsIn(arg, functions)) {
          objects.push({
            text: obj.getText(),
            names: propertyNames(obj),
          });
        }
      }
    }
    return objects;
  }

  /** The scan run against a source written to exercise one shape of it. */
  function scan(source: string): { text: string; names: Set<string> }[] {
    return payloadObjects(
      ts.createSourceFile("synthetic.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
    );
  }

  test("a payload a same-file helper returns is still the response's payload", () => {
    const objects = scan(`
      function sessionUser(user) {
        return { id: user.id, username: user.username, message: "welcome back" };
      }
      app.post("/api/login", (req, res) => res.json(sessionUser(user)));
    `);

    assert.equal(objects.length, 1, "the helper's payload was never reached");
    assert.ok(objects[0].names.has("message"));
    assert.ok(!objects[0].names.has("code"), "this is the payload the scan must be able to fail");
  });

  test("the same helper with a code is reached too, and has nothing to report", () => {
    const objects = scan(`
      function sessionUser(user) {
        return { id: user.id, code: "OK", message: "welcome back" };
      }
      app.post("/api/login", (req, res) => res.json(sessionUser(user)));
    `);

    assert.equal(objects.length, 1);
    assert.ok(objects[0].names.has("code"));
  });

  test("what a helper is passed still belongs to the helper", () => {
    const objects = scan(`
      function render(options) { return { code: "OK" }; }
      app.get("/x", (req, res) => res.json(render({ message: "an argument, not a payload" })));
    `);

    assert.deepEqual(
      objects.map((o) => [...o.names].sort()),
      [["code"]],
      "an argument handed to a helper was mistaken for the response"
    );
  });

  test("an import the scan cannot resolve fails it rather than going unread", () => {
    assert.throws(
      () => scan(`import { sessionUser } from "./nowhere/accountSession.ts";\napp.get("/x", (req, res) => res.json(sessionUser(u)));`),
      /cannot resolve/
    );
  });

  test("a payload an imported helper returns is reached too", () => {
    const file = path.join("server", "http", "routes", "auth.ts");
    const sourceFile = ts.createSourceFile(
      file,
      readFileSync(path.join(REPO_ROOT, file), "utf8"),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS
    );
    assert.ok(
      payloadObjects(sourceFile).some((o) => o.names.has("emailVerified")),
      "sessionUser's payload, imported from accountSession.ts, was never reached"
    );
  });

  test("a helper that calls itself does not hang the scan", () => {
    const objects = scan(`
      function build(n) { return n > 0 ? build(n - 1) : { message: "done" }; }
      app.get("/x", (req, res) => res.json(build(3)));
    `);

    assert.equal(objects.length, 1);
    assert.ok(objects[0].names.has("message"));
  });

  test("no player-facing JSON response or socket error emit omits a code", () => {
    const files = serverSources();
    assert.ok(
      files.length >= 28,
      `expected to find server/'s .ts files, got ${files.length} (29 when this floor was set)`
    );

    const violations: string[] = [];
    let objectCount = 0;
    for (const { file, source } of files) {
      const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
      const objects = payloadObjects(sourceFile);
      objectCount += objects.length;
      for (const { text, names } of objects) {
        if (![...TEXT_FIELDS].some((field) => names.has(field))) continue;
        if (names.has("code")) continue;
        violations.push(`${file}: ${text.replace(/\s+/g, " ").trim().slice(0, 90)}`);
      }
    }
    // A floor against the scanner silently matching nothing, not a count of
    // the server's responses — it moved down when server/game/tableBroadcasts.ts collapsed the
    // twice- and thrice-built socket emits into one declaration each, which
    // removed real payload literals rather than hiding any.
    assert.ok(
      objectCount > 80,
      `expected to find the server's response payload objects, got ${objectCount} (86 when this floor was set)`
    );
    assert.deepEqual(
      violations,
      [],
      `these player-facing responses carry no code: ${violations.join(" | ")}`
    );
  });
});

describe("Albanian card terminology", () => {
  /**
   * Attested against primary Albanian-language sources for #29. `Trefla` and `Pika`
   * were a calque of *trefoil* and a borrowing of German *Pik*, attested as card
   * suits nowhere; docs/GAME-RULES.md's cited Albanian text opens the game with
   * "ai lojtar që ka 3 maç". `Kupë`, not `Kupa`, is the bare singular the
   * `{{rank}} {{suit}}` slot wants — `Kupa` is the noun's plural, per #29.
   */
  const SUITS = {
    "cards.suitHearts": "Kupë",
    "cards.suitDiamonds": "Karo",
    "cards.suitClubs": "Spathi",
    "cards.suitSpades": "Maç",
  } as const;

  /** `vlerë` and `ngjyrë` are feminine; `bojë` is paint, not a card's suit. */
  const AGREEMENT_ERRORS = ["të të njëjtit vlerë", "të njëjtit bojë", "të njëjtin bojë", "bojë"];

  test("each suit carries its attested name", () => {
    for (const [key, expected] of Object.entries(SUITS)) {
      assert.equal((sq as Record<string, string>)[key], expected, `sq.ts ${key}`);
    }
  });

  test("no Albanian string mis-genders vlerë or calls a suit paint", () => {
    const violations: string[] = [];
    let scanned = 0;
    for (const [key, value] of Object.entries(sq as Record<string, string>)) {
      scanned += 1;
      for (const error of AGREEMENT_ERRORS) {
        if (value.includes(error)) violations.push(`${key} — "${error}"`);
      }
    }
    assert.ok(scanned > 500, `expected to scan all of sq.ts, got ${scanned}`);
    assert.deepEqual(violations, [], `these disagree in gender: ${violations.join(" | ")}`);
  });

  /** Attested over "Zonja" in #29. */
  const QUEEN = {
    "cards.rankQueen": "Çupa",
    "cards.rankQueens": "Çupa",
  } as const;

  test("the Queen is named Çupa, not Zonja", () => {
    for (const [key, expected] of Object.entries(QUEEN)) {
      assert.equal((sq as Record<string, string>)[key], expected, `sq.ts ${key}`);
    }
  });

  /** Attested combination names, settled in #29. */
  const COMBO_NAMES = {
    "term.combo.pair": "Dyshe",
    "term.combo.triple": "Treshe",
    "tutorial.typePair": "një dyshe",
    "tutorial.typeTriple": "një treshe",
    "tutorial.typeBomb": "një katërshe",
  } as const;

  test("combination names use the attested register, not a literal Bombë calque", () => {
    for (const [key, expected] of Object.entries(COMBO_NAMES)) {
      assert.equal((sq as Record<string, string>)[key], expected, `sq.ts ${key}`);
    }
    assert.match((sq as Record<string, string>)["term.combo.bomb"], /Katërshe/, "sq.ts term.combo.bomb");
  });

  /**
   * "mund" takes its object clitic to mean "beats": bare, it is the modal "can" (#29).
   */
  test("the strings refusing an answer to a royal straight keep mund's clitic", () => {
    for (const key of ["gameTable.playA11ySpokenRoyalUnbeatable", "tutorial.errRoyalBeatsAll"] as const) assert.match(sq[key], /\be mund\b/i, key);
  });
});

describe("a count is never interpolated into a noun", () => {
  // "1 matches" is what `t("key", { n })` says for 1 when the sentence names the thing counted:
  // `tn()` picks the form. A key that carries a number without a noun it must agree with, or whose
  // value cannot be 1, is allowed here with the reason, and an entry whose call is gone fails.
  const CALL = /\bt\(\s*["'`]([\w.]+)["'`]\s*,\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g;
  const PARAM = /(?:^|[,{\s])(n|count)\s*(?::|,|$)/g;

  const NOT_A_PLURAL: Record<string, string> = {
    "common.pointsAbbrev": "an abbreviation, the same word for any number",
    "lobby.playerName": "an ordinal label, not a quantity",
    "profile.formAveragePlacement": "an average, not a count of things",
    "replay.speedValue": "a speed multiplier",
    "replay.moveOf": "a position in a sequence",
    "roundOverOverlay.nextRoundWaiting": "a fraction of votes",
    "roundOverOverlay.waitingA11yLabel": "a fraction of votes",
    "friends.timeMinutesAgo": "an abbreviated unit, the same for any number",
    "history.door": "shown only past HISTORY_ROWS_SHOWN (5) rows",
    "history.doorA11yLabel": "shown only past HISTORY_ROWS_SHOWN (5) rows",
    "ladder.roundsLabel": "shown only from PROVISIONAL_ROUNDS (5) rounds",
    "ladder.emptyBody": "the constant PROVISIONAL_ROUNDS (5)",
    "lobby.playerCountOptionA11yLabel": "SEAT_COUNTS is 2, 3, 4",
    "lobby.seatsNeedModeA11yLabel": "TEAMS_PLAYER_COUNT is 4",
    "lobby.modeNeedsSeatsA11yLabel": "TEAMS_PLAYER_COUNT is 4",
    "gameShared.comboMultiplier": "printed only for combinations of more than 2 cards",
    "gameTable.a11yLastPlayStraight": "a straight is at least 3 cards",
    "gameTable.a11yLastPlayRoyalStraight": "a royal straight is at least 3 cards",
  };

  function interpolating(): Map<string, string[]> {
    const found = new Map<string, string[]>();
    for (const [file, source] of sourcesUnder(REPO_ROOT, ["app", "components", "lib", "context", "server", "shared"])) {
      for (const [, key, args] of source.matchAll(CALL)) {
        const text = (en as Record<string, string>)[key];
        if (text === undefined) continue;
        for (const [, name] of args.matchAll(PARAM)) {
          if (text.includes(`{{${name}}}`)) found.set(key, [...(found.get(key) ?? []), file]);
        }
      }
    }
    return found;
  }

  test("every such call goes through tn() or is listed with its reason", () => {
    const isPluralBase = (key: string) => `${key}_one` in en;
    const offenders = [...interpolating()]
      .filter(([key]) => !isPluralBase(key) && !(key in NOT_A_PLURAL))
      .map(([key, files]) => `${key} (${[...new Set(files)].join(", ")})`);
    assert.deepEqual(offenders, [], `use tn() with a _one/_other pair, or list the key with a reason: ${offenders.join("; ")}`);
  });

  test("every listed key is still interpolated by a call", () => {
    const live = interpolating();
    const gone = Object.keys(NOT_A_PLURAL).filter((key) => !live.has(key));
    assert.deepEqual(gone, [], `no call interpolates these any more: ${gone.join(", ")}`);
  });
});

describe("the page language follows the in-app language", () => {
  test("setLocale sets <html lang> on web", async () => {
    const host = globalThis as { document?: unknown };
    const before = getLocale();
    const documentElement = { lang: "" };
    host.document = { documentElement };
    try {
      await setLocale("sq");
      assert.equal(documentElement.lang, "sq");
      await setLocale("it");
      assert.equal(documentElement.lang, "it");
    } finally {
      await setLocale(before);
      delete host.document;
    }
  });
});

describe("a player downloads only the catalogue they use", () => {
  const HELD_BACK = new Set(["shared/i18n", "locales/it", "locales/sq"]);
  const eagerEdges = (sources: [string, string][]) =>
    sources
      .filter(([file]) => file !== "shared/i18n.ts")
      .flatMap(([file, text]) => moduleEdges(file, text))
      .filter((e) => !e.dynamic && HELD_BACK.has(e.to))
      .map((e) => `${e.from} -> ${e.to}`);

  test("the scan flags a static import and passes import()", () => {
    assert.deepEqual(
      eagerEdges([
        ["app/a.tsx", 'import { it } from "../locales/it.ts";'],
        ["shared/b.ts", 'import { SUPPORTED_LOCALES } from "./i18n.ts";'],
        ["app/c.tsx", 'const load = () => import("../locales/sq.ts");'],
        ["shared/d.ts", 'import type { Locale } from "./i18n.ts";'],
        ["shared/e.ts", 'export * from "../shared/i18n.ts";'],
      ]),
      ["app/a.tsx -> locales/it", "shared/b.ts -> shared/i18n", "shared/e.ts -> shared/i18n"]
    );
  });

  test("no client module reaches it, sq or shared/i18n.ts but through import()", () => {
    const sources = sourcesUnder(REPO_ROOT, ["app", "components", "context", "lib", "modules", "shared"]);
    assert.ok(sources.length > 100, `read ${sources.length} sources — the scan is not reading the tree`);
    assert.deepEqual(eagerEdges(sources), []);
  });

  test("lib/localeCatalogs.ts loads it and sq on demand", () => {
    const file = "lib/localeCatalogs.ts";
    const loads = moduleEdges(file, readFileSync(path.join(REPO_ROOT, file), "utf8"))
      .filter((e) => e.dynamic)
      .map((e) => e.to)
      .sort();
    assert.deepEqual(loads, ["locales/it", "locales/sq"]);
  });

  test("the active language moves only once its catalogue is in", async () => {
    const before = getLocale();
    try {
      await setLocale("en");
      const switching = setLocale("sq");
      assert.equal(t("common.close"), "Close");
      await switching;
      assert.equal(t("common.close"), "Mbyll");
      const superseded = setLocale("it");
      await setLocale("en");
      await superseded;
      assert.equal(getLocale(), "en");
    } finally {
      await setLocale(before);
    }
  });
});
