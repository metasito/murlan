// One figure per player: the same on every screen, and apart from its neighbours wherever the app itself does the naming.
import { figureOf, figuresAt } from "../../components/parts/figureModel.ts";
import { BOT_PERSONALITIES, botSeatNames } from "../../lib/game/botPersonalities.ts";
import { FigureMedals } from "../../lib/tokens.ts";
import { en } from "../../locales/en.ts";
import { it as italian } from "../../locales/it.ts";
import { sq } from "../../locales/sq.ts";
import { test } from "node:test";
import assert from "node:assert/strict";

const key = (name: string) => `${figureOf(name).hat} ${figureOf(name).medal[0]}`;
const distinct = (names: string[]) => new Set(names.map(key)).size;

test("a name keeps its figure, however it is spaced or cased", () => {
  assert.deepEqual(figureOf("Agron"), figureOf(" agron "));
});

test("no two bots of one table share a figure, whatever difficulty each plays at", () => {
  const ids = BOT_PERSONALITIES.map((p) => p.id);
  let tables = 0;
  for (const a of ids) for (const b of ids) for (const c of ids) {
    const names = botSeatNames([a, b, c]);
    assert.equal(distinct(names), 3, names.join(", "));
    tables++;
  }
  assert.equal(tables, 27);
});

test("the bots a full table opens with differ in both hat and medal", () => {
  const opened = botSeatNames(BOT_PERSONALITIES.map((p) => p.id)).map(figureOf);
  assert.equal(new Set(opened.map((f) => f.hat)).size, 3);
  assert.equal(new Set(opened.map((f) => f.medal)).size, 3);
});

test("the players of one phone, named by the app, differ in every language", () => {
  for (const words of [en, italian, sq]) {
    const names = [1, 2, 3, 4].map((n) => words["lobby.playerName"].replace("{{n}}", String(n)));
    assert.equal(names[0], words["lobby.defaultPlayerName1"]);
    assert.equal(distinct(names), 4, names.join(", "));
  }
});

test("every hat and every medal is reached", () => {
  const met = Array.from({ length: 500 }, (_, i) => figureOf(`player${i}`));
  assert.equal(new Set(met.map((f) => `${f.hat} ${f.medal[0]}`)).size, 3 * FigureMedals.length);
});

const HATS = 3;
const seated = <T,>(figures: T[], seat: number) => figures[(seat + 1) % figures.length];

function assertSpread(names: string[], people: number) {
  const figures = figuresAt(names);
  const said = `${names.join(", ")}: ${figures.map((f) => `${f.hat} ${f.medal[0]}`).join(", ")}`;
  assert.equal(new Set(figures.map((f) => f.hat)).size, Math.min(HATS, names.length), said);
  figures.forEach((figure, seat) => {
    if (seat < people) assert.deepEqual(figure, figureOf(names[seat]), said);
    else assert.notEqual(figure.hat, seated(figures, seat).hat, said);
    const twins = figures.filter((other) => other.hat === figure.hat);
    assert.ok(twins.length <= 2, said);
    assert.equal(new Set(twins.map((twin) => twin.medal)).size, twins.length, said);
  });
}

test("one person and their bots share the hats out evenly, two alike never side by side nor on one colour", () => {
  const ids = BOT_PERSONALITIES.map((p) => p.id);
  for (let i = 0; i < 40; i++) {
    for (const a of ids) {
      assertSpread([`player${i}`, ...botSeatNames([a])], 1);
      for (const b of ids) {
        assertSpread([`player${i}`, ...botSeatNames([a, b])], 1);
        for (const c of ids) assertSpread([`player${i}`, ...botSeatNames([a, b, c])], 1);
      }
    }
  }
});

test("a bot that changes hands changes its own figure and nobody else's", () => {
  for (let i = 0; i < 40; i++) {
    const before = [`player${i}`, "Luan", "Besnik", "Gent"];
    for (const [seat, name] of [[1, "Marko"], [2, "Leon"], [3, "Arben"]] as const) {
      const after = figuresAt(before.with(seat, name));
      figuresAt(before).forEach((figure, other) => (other === seat ? assert.notDeepEqual(after[other], figure) : assert.deepEqual(after[other], figure)));
    }
  }
});

test("at a table of people whoever looks at it keeps their own look, and the hats are spread as evenly round them", () => {
  for (let i = 0; i < 300; i++) {
    const names = [0, 1, 2, 3].map((n) => `guest${i}-${n}`);
    const me = i % 4;
    const figures = figuresAt(names, me);
    assert.deepEqual(figures[me], figureOf(names[me]));
    assert.equal(new Set(figures.map((f) => f.hat)).size, 3, names.join(", "));
    figures.forEach((f, seat) => assert.notEqual(f.hat, figures[(seat + 1) % 4].hat, names.join(", ")));
    assert.equal(new Set(figures.map((f) => `${f.hat} ${f.medal[0]}`)).size, 4, names.join(", "));
  }
});

test("in two teams, shown partner beside partner, no two alike stand next to each other either", () => {
  for (let i = 0; i < 60; i++) {
    for (const names of [[`player${i}`, "Luan", "Besnik", "Gent"], [0, 1, 2, 3].map((n) => `guest${i}-${n}`)]) {
      const figures = figuresAt(names, 0, true);
      const shown = [0, 2, 1, 3].map((seat) => figures[seat].hat);
      assert.deepEqual(figures[0], figureOf(names[0]));
      assert.equal(new Set(shown).size, 3, names.join(", "));
      shown.slice(1).forEach((hat, at) => assert.notEqual(hat, shown[at], `${names.join(", ")}: ${shown.join(", ")}`));
    }
  }
});
