// tests/tooling/matchBoardFit.test.ts — the match board's and the score pill header's words fit the
// boxes they are drawn in, in every locale and at every scale the table is drawn at. The notice
// words are held by textMetrics.test.ts; these are the other table words it excuses
// (NOT_NOTICE_TEXT), shaped against the same served fonts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadFont, shapeRun } from "../../scripts/fonts/build-text-metrics.mjs";
import { SUPPORTED_LOCALES, catalogs, translate, type Locale, type TranslationKey } from "../../shared/i18n.ts";
import { tableFontSize, tableScale } from "../../components/cardFaceModel.ts";
import { LEAST } from "../../components/nameFit.ts";
import { OPEN_W, PILL_HEADER, pillUnit } from "../../components/table/scorePillModel.ts";
import { tableLayout } from "../../components/tableLayout.ts";
import { clothOf } from "../../components/table/clothRect.ts";
import { NAME, nameSet, PODIUM, podiumPlace } from "../../components/table/roundPodiumModel.ts";
import { BOARD, matchStands, titleSet } from "../../components/table/matchBoardModel.ts";
import { roomCloth } from "../../components/parts/roomCloth.ts";
import { IconSize } from "../../lib/tokens.ts";
import { pillRace } from "../../lib/game/scorePill.ts";
import { USERNAME_MAX } from "../../shared/username.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const fonts = {
  semi: await loadFont(readFileSync(path.join(repoRoot, "public", "fonts", "SpecialGothic_Small.woff2"))),
  bold: await loadFont(readFileSync(path.join(repoRoot, "public", "fonts", "SpecialGothic_Name.woff2"))),
  display: await loadFont(readFileSync(path.join(repoRoot, "public", "fonts", "SpecialGothic_Title.woff2"))),
};
type Face = keyof typeof fonts;
/** Of the moulded "you won", in shares of its height: `WON` of matchBoard.tsx. */
const WIDEST_WON = 583 / 160;
const TARGETS = [11, 16, 21, 26, 31, 41, 51];
/** The short edges the table is drawn at, from the smallest phone to past the scale cap. */
const UNITS = [
  ...[320, 360, 390, 412, 600, 900].map((edge) => pillUnit(tableScale({ width: edge * 2, height: edge }))),
  tableLayout({ width: 568, height: 320, insets: { top: 0, bottom: 0, left: 0, right: 0 } }).matchBoard.unit,
];

/** The score pill's own small size (`PX.small`). */
const PANEL_SMALL = 13;

/** A run's width at unit `u`: its glyphs at the table's floored size. */
function width(face: Face, text: string, size: number, u: number): number {
  const { face: f, font } = fonts[face];
  const units = shapeRun(font, text, false).reduce((sum, g) => sum + (g.advance ?? 0), 0);
  const w = (units / f.upem) * tableFontSize(size, u);
  assert.ok(text === "" || w > 0, `"${text}" shaped to no width: the font or its glyphs are missing`);
  return w;
}
const key = (text: string, u: number) => width("bold", text, BOARD.keys.text, u) + 2 * BOARD.keys.padX * u;

const says = (locale: Locale) => (k: TranslationKey, params?: Record<string, string | number>) => translate(locale, k, params);

const MEASURED = [
  "scorePill.race", "result.singleRoundFormat", "matchBoard.youWon",
  "result.matchOverTitle", "result.matchDrawTitle", "reactionLayer.phrase.goodGame", "result.position1", "result.position2", "result.position3", "result.position4",
  "result.home", "result.newMatch", "result.tableStops", "roundOverOverlay.nextRoundWaiting",
  "matchBoard.winsName", "matchBoard.theyWin", "gameShared.you",
  "room.botsUnrecordedNote", "matchBoard.notRanked", "matchBoard.provisional",
];
/** The resting pill's words, which `tests/ui-rules/scorePillGeometry.test.ts` prices against its width in every language. */
const PRICED_AT_REST = ["scorePill.place", "scorePill.of", "scorePill.us", "scorePill.them"];
const SPOKEN_ONLY = [
  "scorePill.standings", "matchBoard.finished", "scorePill.a11yLabel", "scorePill.a11yLabelUnplaced", "scorePill.a11yRow", "roundOverOverlay.newMatchA11yLabel", "roundOverOverlay.waitingA11yLabel",
  "matchBoard.ratingLabel", "matchBoard.ratingSpoken", "matchBoard.withdrawVoteA11yHint", "lobby.team",
];

/** What stands on one line of the board, each against its width. */
function lineOverflows(locale: Locale, u: number, probe?: string): string[] {
  const t = says(locale);
  const over: string[] = [];
  const fits = (what: string, w: number, room: number) => { if (w > room * u) over.push(`${locale} u=${u.toFixed(2)} ${what}: ${w.toFixed(1)} of ${(room * u).toFixed(1)}`); };
  const title = (text: string) => {
    const set = titleSet(text, u);
    if (!set) return void over.push(`${locale} u=${u.toFixed(2)} ${text}: too long`);
    const { size, lines } = set;
    const took = wrapped(text, BOARD.side.w * u, "display", size / u, u);
    if (took > lines) over.push(`${locale} u=${u.toFixed(2)} ${text}: ${took} lines of ${lines}`);
  };
  for (const k of ["matchBoard.youWon", "matchBoard.theyWin", "result.matchOverTitle", "result.matchDrawTitle"] as const) title(t(k));
  for (const place of [1, 2, 3, 4] as const) title(t("scorePill.place", { position: t(`result.position${place}`) }));
  for (const target of TARGETS) for (const word of pillRace({ target }, t).split(" ")) fits(`race to ${target}`, width("bold", word, BOARD.sub.text, u), BOARD.side.w);
  fits("good game", width("bold", t("reactionLayer.phrase.goodGame"), BOARD.sub.text, u), BOARD.side.w);
  for (const name of ["Shpresa", "Alessandro_87", ...LONGEST]) {
    const wins = t("matchBoard.winsName", { name });
    if (titleSet(wins, u) || name.length < 14) title(wins);
  }
  const { rating } = BOARD;
  fits("a rating and its change", width("bold", "+125", rating.change, u) + width("bold", "2150", rating.value, u) + (rating.apart + IconSize.s + rating.between) * u, BOARD.side.w);
  fits("the moulded win", BOARD.title.h * WIDEST_WON * u, BOARD.side.w);
  if (probe) title(probe);
  return over;
}

/** The lines `text` wraps to in a slot `slot` wide: a word at a time, and one that is wider than the slot a letter at a time. */
function wrapped(text: string, slot: number, face: Face, size: number, u: number): number {
  let lines = 1;
  let line = "";
  const wide = (run: string) => (run ? width(face, run, size, u) : 0);
  for (const word of text.split(" ")) {
    const run = line ? `${line} ${word}` : word;
    if (wide(run) <= slot) { line = run; continue; }
    if (line) lines++;
    line = "";
    for (const letter of word) {
      if (wide(line + letter) > slot) { lines++; line = ""; }
      line += letter;
    }
  }
  return lines;
}

const LONGEST = ["Massimiliano_Alessandro_Ferr87", "Wilhelmina_Wagner_Hohenzollern", "ALESSANDRO_BIANCHI_1987_ROMA_9", "Shpresa_e_Tiranes_nga_Shkodra_"];

/** What stands beside the row, with a rating: the title, the rating over the longest of the notes a rated board can end on, and both keys. */
function ratedSide(locale: Locale, u: number): number {
  const t = says(locale);
  const { note: set, side, title, rating, keys } = BOARD;
  const small = tableFontSize(set.text, u) * set.lead;
  const lines = (note: string) => wrapped(note, (side.w - 2 * set.padX) * u, "semi", set.text, u) * small;
  const tallest = Math.max(
    lines(t("room.botsUnrecordedNote")),
    lines(t("matchBoard.notRanked")),
    rating.change * rating.lead * u + side.between * u + lines(translate(locale, "matchBoard.provisional_other", { count: 12 })),
  );
  const race = Math.max(...TARGETS.map((target) => wrapped(pillRace({ target }, t), side.w * u, "bold", BOARD.sub.text, u))) * tableFontSize(BOARD.sub.text, u) * BOARD.sub.lead;
  return (title.h + side.between + keys.between + 2 * keys.h + keys.between) * u + Math.max(race, 2 * set.padY * u + tallest);
}

for (const locale of SUPPORTED_LOCALES) {
  test(`${locale}: the board's lines fit their widths at every table scale`, () => {
    assert.deepEqual(UNITS.flatMap((u) => lineOverflows(locale, u)), []);
  });

  // A fit below 1 scales the words and the box together.
  test(`${locale}: the header's race label and chevron fit the open panel at every table scale`, () => {
    const t = says(locale);
    for (const u of UNITS) {
      const room = (OPEN_W - 2 * PILL_HEADER.x) * u;
      for (const target of TARGETS) {
        const used = width("semi", pillRace({ target }, t), PANEL_SMALL, u) + (PILL_HEADER.between + PILL_HEADER.chevW) * u;
        assert.ok(used <= room, `${locale} u=${u.toFixed(2)} ${target}: ${used.toFixed(1)} of ${room.toFixed(1)}`);
      }
    }
  });

  test(`${locale}: each key, voted too, and the table-stops line fit the width beside the row at every table scale`, () => {
    const t = says(locale);
    for (const u of UNITS) {
      const { keys, side } = BOARD;
      const need = [
        ["home", key(t("result.home"), u)],
        ["again", key(t("result.newMatch"), u)],
        ["stops", width("semi", t("result.tableStops"), BOARD.stops, u)],
        ...[2, 3, 4].map((n) => [`ready ${n}`, width("bold", t("roundOverOverlay.nextRoundWaiting", { count: n, total: n }), keys.note, u) + 2 * keys.padX * u] as const),
        ...[2, 3, 4].map((n) => [`voted ${n}`, key(t("roundOverOverlay.nextRoundWaiting", { count: n, total: n }), u) + (keys.text + keys.mark) * u] as const),
      ] as const;
      for (const [what, w] of need) assert.ok(w <= side.w * u, `${locale} u=${u.toFixed(2)} ${what}: ${w.toFixed(1)} of ${(side.w * u).toFixed(1)}`);
    }
  });

  test(`${locale}: what stands beside the row, with a rating and its note or the race, is no taller than the room it has`, () => {
    for (const { label, matchBoard } of boards()) {
      const { side } = matchStands(matchBoard, SOLO(4));
      const tall = ratedSide(locale, matchBoard.unit);
      assert.ok(tall <= side.h + 1e-6, `${locale} ${label}: ${tall.toFixed(1)} of ${side.h.toFixed(1)}`);
    }
  });
}

const SOLO = (players: number, winners = 1) => Array.from({ length: players }, (_, i) => ({ players: 1, won: i < winners }));
const TEAMS = (winners: number) => [0, 1].map((i) => ({ players: 2, won: i < winners }));
const TABLES = { two: SOLO(2), three: SOLO(3), four: SOLO(4), "two tied": SOLO(4, 2), "four tied": SOLO(4, 4), "nobody won": SOLO(4, 0), teams: TEAMS(1), "teams level": TEAMS(2) };
const SIZES = [[568, 320], [667, 375], [740, 360], [844, 390], [932, 430], [1180, 820], [1440, 900], [1920, 1080]] as const;
/** The board of every window that lies down, with a cutout on either side and without. */
function boards() {
  return SIZES.flatMap(([width, height]) =>
    [{ top: 0, bottom: 0, left: 0, right: 0 }, { top: 0, bottom: 21, left: 59, right: 59 }].map((insets) => ({ label: `${width}×${height}${insets.left ? " with a cutout" : ""}`, width, height, insets, cloth: roomCloth({ width, height }), ...tableLayout({ width, height, insets }) }))
  );
}

test("the board stands clear of the menu key and inside the room's cloth and the window, at every size a window lies down in", () => {
  for (const { label, width, height, insets, cloth, corners: { menu }, matchBoard: { box } } of boards()) {
    assert.ok(box.x >= menu.x + menu.w || box.y >= menu.y + menu.h, `${label}: the board at ${box.x},${box.y}, the key to ${menu.x + menu.w},${menu.y + menu.h}`);
    assert.ok(box.x >= insets.left && box.x + box.w <= width - insets.right && box.y + box.h <= height, label);
    assert.ok(box.x >= cloth.x + 8 && box.x + box.w <= cloth.x + cloth.w - 8 && box.y + box.h <= cloth.y + cloth.h - 6, `${label}: ${JSON.stringify(box)} runs off the cloth ${JSON.stringify(cloth)}`);
  }
});

test("everybody stands inside the board, clear of one another and of what is beside them, and a winner clearly over the others", () => {
  for (const { label, matchBoard } of boards())
    for (const [table, groups] of Object.entries(TABLES)) {
      const { box } = matchBoard;
      const { stands, plates, side } = matchStands(matchBoard, groups);
      const frames = stands.flat().map((s) => s.frame);
      const all = [...frames, ...plates, side];
      for (const [i, a] of all.entries()) {
        assert.ok(a.x >= box.x - 0.01 && a.y >= box.y - 0.01 && a.x + a.w <= box.x + box.w + 0.01 && a.y + a.h <= box.y + box.h + 0.01, `${label}, ${table}: ${JSON.stringify(a)} leaves ${JSON.stringify(box)}`);
        for (const b of all.slice(i + 1)) assert.ok(Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) < 0.01 || Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) < 0.01, `${label}, ${table}: ${JSON.stringify(a)} over ${JSON.stringify(b)}`);
      }
      const [won, others] = [true, false].map((w) => groups.flatMap((g, i) => (g.won === w ? stands[i].map((s) => s.frame.w) : [])));
      if (won.length && others.length) assert.ok(Math.min(...won) >= 1.5 * Math.max(...others), `${label}, ${table}`);
    }
});

test("a round's end keeps a name on one line at a size that can be read", () => {
  for (const u of [0.66, 1, 1.5]) {
    const full = tableFontSize(PODIUM.name, u, LEAST);
    for (const name of LONGEST) {
      const { size, lines } = nameSet([name], 110 * u, u, false, 1);
      assert.deepEqual(lines, [name]);
      assert.ok(size >= Math.min(full, 10), `${name} at ${u}: ${size}`);
    }
    assert.equal(nameSet(["Ana"], 110 * u, u, false, 1).size, full);
    const { lines: [both] } = nameSet(LONGEST.slice(0, 2), 170 * u, u, true, 1);
    const [first, second] = both.split(" · ");
    assert.ok(second.length > 4 && Math.abs(first.length - second.length) <= 1, `partners do not share the line: ${both}`);
    assert.deepEqual(nameSet(["Tu", "Ana"], 170 * u, u, true, 1).lines, ["Tu · Ana"]);
  }
});

test("the longest names are whole on their plates, partners' too, and stand clear of the points", () => {
  assert.ok(LONGEST.every((name) => name.length === USERNAME_MAX));
  const names = { solo: LONGEST.map((name) => [name]), teams: [LONGEST.slice(0, 2), LONGEST.slice(2)], shouted: LONGEST.map(() => ["Wm".repeat(USERNAME_MAX / 2)]) };
  for (const { label, width, insets, matchBoard } of boards())
    for (const [table, of] of Object.entries(names)) {
      const groups = of.map((set, i) => ({ players: set.length, won: i === 0, names: set }));
      const { names: sets, plates, unit: u } = matchStands(matchBoard, groups);
      for (const [i, { size, lines, tall }] of sets.entries()) {
        const room = plates[i].w - ((2 * PODIUM.plate.wide) / 3 + (of[i].length > 1 ? NAME.apart + NAME.dot : 0)) * u;
        // Thirty letters on the smallest phone go a little under the ten the table's text is read at, and thirty capitals a little more; no phone of that size has a cutout.
        if (table !== "shouted" && !(width < 640 && insets.left)) assert.ok(size >= (of[i].some((name) => name === name.toUpperCase()) ? 8.9 : 9.5), `${label}, ${table}: ${size.toFixed(1)} is too small to read`);
        assert.equal(lines.join("").replace(" · ", ""), of[i].join(""), "no letter is lost");
        for (const line of lines) {
          const { face, font } = fonts.bold;
          const wide = (shapeRun(font, line, false).reduce((sum, g) => sum + (g.advance ?? 0), 0) / face.upem) * size;
          assert.ok(wide <= room + 0.01, `${label}, ${table}: ${line} is ${wide.toFixed(1)} of ${room.toFixed(1)}`);
        }
        assert.ok(lines.length * size * NAME.lead <= tall + 0.01, `${label}, ${table}: the names stand over the points`);
        assert.ok(tall + (2 * PODIUM.plate.padY + PODIUM.plate.points) * u <= plates[i].h + 0.01, `${label}, ${table}: the plate is too short`);
      }
      const { box } = matchBoard;
      for (const p of plates) assert.ok(p.y + p.h <= box.y + box.h + 0.01, `${label}, ${table}: a plate leaves the board`);
    }
});

test("a short name keeps its size and its line, beside the longest too", () => {
  for (const { label, matchBoard } of boards()) {
    const { names: [, { size, lines }], unit: u } = matchStands(matchBoard, [["Ana"], ["Gent"], [LONGEST[0]], ["Luan"]].map((names, i) => ({ players: 1, won: i === 0, names })));
    assert.deepEqual({ size, lines }, { size: tableFontSize(PODIUM.name, u, LEAST), lines: ["Gent"] }, label);
  }
});

test("the winner of a match stands larger than a round's does on the same phone", () => {
  for (const { label, matchBoard, ...layout } of boards()) {
    if (layout.insets.left || layout.width > 932) continue;
    const { stands: [[round]] } = podiumPlace({ ...layout, matchBoard } as never, clothOf(layout.rim), [1, 1, 1, 1], 0);
    const { stands: [[match]] } = matchStands(matchBoard, SOLO(4));
    assert.ok(match.frame.w > round.frame.w, `${label}: ${match.frame.w} against the round's ${round.frame.w}`);
  }
});

test("a word is shaped to a real width: the served font is loaded", () => {
  for (const face of Object.keys(fonts) as Face[]) assert.ok(width(face, "Race to 21", BOARD.sub.text, 1) > 20);
});

test("the winner-line check reports a line wider than the box, at the smallest table", () => {
  const smallest = Math.min(...UNITS);
  for (const locale of SUPPORTED_LOCALES) {
    assert.ok(lineOverflows(locale, smallest, "Match_to_51_points_ ".repeat(4).trim()).length > 0, `${locale}: an over-wide line passed the check`);
  }
});

test("every word the board and the pill draw is named by a fit check, or only spoken", () => {
  const sources = ["components/table/matchBoard.tsx", "components/table/scorePill.tsx", "lib/game/scorePill.ts"];
  const named = new Set(
    sources.flatMap((file) => [...readFileSync(path.join(repoRoot, file), "utf8").matchAll(/\bt[n]?\(\s*"([\w.]+)"/g)].map((m) => m[1]!))
  );
  assert.ok(named.size >= 15, `the scan found ${named.size} keys: it no longer reads the board's and the pill's words`);
  for (const k of ["matchBoard.youWon", "scorePill.standings", "result.newMatch", "scorePill.race"]) assert.ok(named.has(k), `the scan misses ${k}`);
  const known = new Set([...MEASURED, ...PRICED_AT_REST, ...SPOKEN_ONLY]);
  assert.deepEqual([...named].filter((k) => !known.has(k)).sort(), [], "a word the board or pill draws that no fit check names: measure it, or list it as spoken only");
  for (const k of known) assert.ok(k in catalogs.en || `${k}_other` in catalogs.en, `${k} is not a catalogue key`);
});
