// The in-app FAQ and the tutorial say what docs/GAME-RULES.md § Decisions says and the engine does: what the winner
// may hand back, how a match tied at its last target ends, what beats a royal straight, and when the 3♠ opens.
import { test } from "node:test";
import assert from "node:assert/strict";
import { en } from "../../locales/en.ts";
import { it } from "../../locales/it.ts";
import { sq } from "../../locales/sq.ts";

const FAQ = [
  [en, "3 to 10", "never the card just received", "one-way"],
  [it, "da 3 a 10", "mai la carta appena ricevuta", "a senso unico"],
  [sq, "nga 3 deri në 10", "kurrë letrën që sapo mori", "me një drejtim"],
] as const;

test("every language's exchange answer carries the whole giveback rule, one-way case included", () => {
  for (const [locale, range, never, oneWay] of FAQ) {
    const answer = locale["rules.faq.a10"];
    for (const part of [range, never, oneWay]) assert.ok(answer.includes(part), `"${part}" is missing from: ${answer}`);
  }
});

const LAST_TARGET = [
  [en, "the highest score wins", "only equal top scores"],
  [it, "vince il punteggio più alto", "solo a parità di punteggio in testa"],
  [sq, "fitojnë pikët më të larta", "vetëm nëse pikët më të larta janë të barabarta"],
] as const;

test("every language's scoring answer gives the last target to the highest score, a draw only on equal ones (§ Decisions, \"Tie at the final target\")", () => {
  for (const [locale, highest, drawn] of LAST_TARGET) {
    const answer = locale["rules.faq.a8"];
    for (const part of [highest, drawn]) assert.ok(answer.includes(part), `"${part}" is missing from: ${answer}`);
  }
});

const ROYAL = [
  [en, "higher royal straight with the same number of cards"],
  [it, "scala reale più alta con lo stesso numero di carte"],
  [sq, "shkallë mbretërore më e lartë me të njëjtin numër letrash"],
] as const;

test("the lesson and the rules both name the one play that beats a royal straight (§ Decisions, \"Royal straight beats any play\")", () => {
  for (const [locale, beaten] of ROYAL) {
    for (const key of ["tutorial.beat.royal.successNarrative", "tutorial.errRoyalBeatsAll", "rules.faq.a13"] as const) assert.ok(locale[key].includes(beaten), `${key}: ${locale[key]}`);
  }
});

/** What beats a bomb (§7.3): a higher bomb, or a royal straight of any strength. */
const OVER_A_BOMB = [
  [en, /higher bomb/i, /royal straight/i],
  [it, /bomba più alta/i, /scala reale/i],
  [sq, /katërshe(je)? më (e|të) lartë/i, /shkall(a|ë|e) mbretërore/i],
] as const;

test("every sentence that says what beats a bomb names both a higher bomb and a royal straight (§7.3)", () => {
  for (const [locale, bomb, royal] of OVER_A_BOMB) {
    for (const key of ["gameTable.playA11ySpokenBombOnly", "tutorial.errOnlyHigherBomb", "rules.comboBombDesc"] as const) {
      assert.match(locale[key], bomb, key);
      assert.match(locale[key], royal, key);
    }
    const last = locale["rules.faq.a12"].split("\n").at(-1)!;
    assert.match(last, bomb, "rules.faq.a12");
    assert.match(last, royal, "rules.faq.a12");
  }
});

const NEW_TABLE = [
  [en, "first round at a new table"],
  [it, "prima smazzata a un tavolo nuovo"],
  [sq, "Raundi i parë në një tavolinë të re"],
] as const;

test("the 3♠ opens a new table, not every match (§ Decisions, \"How long a table lasts\")", () => {
  for (const [locale, when] of NEW_TABLE) {
    for (const key of ["tutorial.beat.open.instruction", "rules.faq.a2"] as const) assert.ok(locale[key].includes(when), `${key}: ${locale[key]}`);
  }
});
