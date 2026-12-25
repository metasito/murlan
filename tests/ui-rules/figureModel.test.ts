// One figure per player: the same on every screen, and apart from its neighbours wherever the app itself does the naming.
import { figureOf, figuresAt, guestAt, type AtTable } from "../../components/parts/figureModel.ts";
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

const look = (f: ReturnType<typeof figureOf>) => `${f.hat} ${f.medal[0]}`;
const distinct = (seats: AtTable[]) => new Set(figuresAt(seats).map(look)).size;
const HATS = 5;
const person = (name: string): AtTable => ({ name, type: "human" });
const bot = (name: string): AtTable => ({ name, type: "bot" });

test("a name keeps its figure, however it is spaced or cased", () => {
  assert.deepEqual(figureOf("Agron"), figureOf(" agron "));
});

test("no two bots of one table share a figure, whatever difficulty each plays at", () => {
  const ids = BOT_PERSONALITIES.map((p) => p.id);
  let tables = 0;
  for (const a of ids) for (const b of ids) for (const c of ids) {
    const names = botSeatNames([a, b, c]);
    assert.equal(distinct(names.map(bot)), 3, names.join(", "));
    tables++;
  }
  assert.equal(tables, 27);
});

test("the bots a full table opens with differ in both hat and medal", () => {
  const opened = figuresAt(botSeatNames(BOT_PERSONALITIES.map((p) => p.id)).map(bot));
  assert.equal(new Set(opened.map((f) => f.hat)).size, 3);
  assert.equal(new Set(opened.map((f) => f.medal)).size, 3);
});

test("a person is a person whatever they are called, a bot a bot, and a bot in a person's place wears their hat", () => {
  for (const name of [...BOT_PERSONALITIES.flatMap((p) => [p.name, ...p.aliases]), "Murlan"]) {
    assert.equal(figureOf(name).who, "person", name);
    const [taken, own, theirs] = figuresAt([{ ...person(name), vacated: true }, person(name), bot(name)]);
    assert.deepEqual([taken, own.who, theirs.who], [{ ...figureOf(name), who: "bot" }, "person", "bot"], name);
  }
});

test("the players of one phone wear the hats in the order of their seats, whatever they are called", () => {
  const seats = figuresAt(["Arta", "Besa", "Ilir", "Dea"].map(guestAt));
  assert.deepEqual(seats.map((f) => f.hat), ["crown", "horns", "nightcap", "cone"]);
  assert.deepEqual(figuresAt(["a", "b", "c", "d"].map(guestAt)), seats);
});

test("the players of one phone, named by the app, differ in every language", () => {
  for (const words of [en, italian, sq]) {
    const names = [1, 2, 3, 4].map((n) => words["lobby.playerName"].replace("{{n}}", String(n)));
    assert.equal(names[0], words["lobby.defaultPlayerName1"]);
    assert.equal(distinct(names.map(guestAt)), 4, names.join(", "));
  }
});

test("every hat and every medal is reached", () => {
  const met = Array.from({ length: 500 }, (_, i) => figureOf(`player${i}`));
  assert.equal(new Set(met.map((f) => `${f.hat} ${f.medal[0]}`)).size, HATS * FigureMedals.length);
});

function assertTable(names: string[], people: number) {
  const figures = figuresAt(names.map((name, seat) => (seat < people ? person(name) : bot(name))));
  const said = `${names.join(", ")}: ${figures.map((f) => `${f.hat} ${f.medal[0]}`).join(", ")}`;
  names.slice(0, people).forEach((name, seat) => assert.deepEqual(figures[seat], figureOf(name), said));
  const bots = figures.slice(people);
  assert.equal(new Set(bots.map((f) => f.hat)).size, Math.min(HATS, bots.length), said);
  const worn = new Set(figures.slice(0, people).map((f) => f.hat));
  assert.equal(new Set(figures.map((f) => f.hat)).size, Math.min(HATS, worn.size + bots.length), said);
  const own = new Set(figures.slice(0, people).map(look));
  for (const one of bots) assert.ok(!own.has(look(one)), said);
}

test("every person keeps their own figure, and no hat comes twice while there are enough", () => {
  const ids = BOT_PERSONALITIES.map((p) => p.id);
  for (let i = 0; i < 40; i++) {
    const guest = (n: number) => `guest${i}-${n}`;
    for (const a of ids) {
      for (const people of [1, 2, 3]) assertTable([...Array.from({ length: people }, (_, n) => guest(n)), ...botSeatNames([a])], people);
      for (const b of ids) {
        for (const people of [1, 2]) assertTable([...Array.from({ length: people }, (_, n) => guest(n)), ...botSeatNames([a, b])], people);
        for (const c of ids) assertTable([guest(0), ...botSeatNames([a, b, c])], 1);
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
    const before = [person(`player${i}`), ...["Luan", "Besnik", "Gent"].map(bot)];
    for (const [seat, name] of [[1, "Marko"], [2, "Leon"], [3, "Arben"]] as const) {
      const after = figuresAt(before.with(seat, bot(name)));
      figuresAt(before).forEach((figure, other) => (other === seat ? assert.notDeepEqual(after[other], figure) : assert.deepEqual(after[other], figure)));
    }
  }
});
