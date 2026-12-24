// One figure per player: the same on every screen, and apart from its neighbours wherever the app itself does the naming.
import { figureOf, figuresAt } from "../../components/parts/figureModel.ts";
import { BOT_PERSONALITIES, botSeatNames } from "../../lib/game/botPersonalities.ts";
import { FigureMedals } from "../../lib/tokens.ts";
import { en } from "../../locales/en.ts";
import { it as italian } from "../../locales/it.ts";
import { sq } from "../../locales/sq.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { trackedFiles } from "../helpers/trackedFiles.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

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

function assertTable(names: string[], people: number) {
  const figures = figuresAt(names);
  const said = `${names.join(", ")}: ${figures.map((f) => `${f.hat} ${f.medal[0]}`).join(", ")}`;
  names.slice(0, people).forEach((name, seat) => assert.deepEqual(figures[seat], figureOf(name), said));
  const bots = figures.slice(people);
  assert.equal(new Set(bots.map((f) => f.hat)).size, Math.min(HATS, bots.length), said);
  const worn = new Set(figures.slice(0, people).map((f) => f.hat));
  assert.equal(new Set(figures.map((f) => f.hat)).size, Math.min(HATS, worn.size + bots.length), said);
  const look = (f: (typeof figures)[number]) => `${f.hat} ${f.medal[0]}`;
  const own = new Set(figures.slice(0, people).map(look));
  for (const bot of bots) assert.ok(!own.has(look(bot)), said);
}

test("every person keeps their own figure, and no hat comes twice while there are enough", () => {
  const ids = BOT_PERSONALITIES.map((p) => p.id);
  for (let i = 0; i < 40; i++) {
    const person = (n: number) => `guest${i}-${n}`;
    for (const a of ids) {
      for (const people of [1, 2, 3]) assertTable([...Array.from({ length: people }, (_, n) => person(n)), ...botSeatNames([a])], people);
      for (const b of ids) {
        for (const people of [1, 2]) assertTable([...Array.from({ length: people }, (_, n) => person(n)), ...botSeatNames([a, b])], people);
        for (const c of ids) assertTable([person(0), ...botSeatNames([a, b, c])], 1);
      }
    }
  }
});

test("a room, a table, its podium and its result ask the one function, and tell it nothing but who sits there", () => {
  const callers = trackedFiles(repoRoot, "components").filter((file) => /\.tsx?$/.test(file) && !file.endsWith("figureModel.ts"));
  const calls = callers.flatMap((file) => [...readFileSync(path.join(repoRoot, file), "utf8").matchAll(/figuresAt\((?=[^)])/g)].map(() => file));
  assert.ok(new Set(calls).size >= 4, calls.join(", "));
  assert.equal(figuresAt.length, 1);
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
