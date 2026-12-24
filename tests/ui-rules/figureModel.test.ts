// One figure per player: the same on every screen, and apart from its neighbours wherever the app itself does the naming.
import { figureOf } from "../../components/parts/figureModel.ts";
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
