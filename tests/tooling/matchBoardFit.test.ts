// tests/tooling/matchBoardFit.test.ts — the match board's and the score pill header's words fit the
// boxes they are drawn in, in every locale and at every scale the table is drawn at. The notice
// words are held by textMetrics.test.ts; these are the other table words it excuses
// (NOT_NOTICE_TEXT), shaped against the same served fonts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadFont, shapeRun } from "../../scripts/build-text-metrics.mjs";
import { SUPPORTED_LOCALES, catalogs, translate, type Locale, type TranslationKey } from "../../shared/i18n.ts";
import { tableFontSize, tableScale } from "../../components/cardFaceModel.ts";
import { keyScale } from "../../components/seatLayout.ts";
import { OPEN_W, PILL_HEADER, pillUnit } from "../../components/table/scorePillModel.ts";
import { tableLayout } from "../../components/tableLayout.ts";
import { FRAME_TALL } from "../../components/parts/frameModel.ts";
import { BOARD, matchBoardPlace, winnerFrame } from "../../components/table/matchBoardModel.ts";
import { roomCloth } from "../../components/parts/roomCloth.ts";
import { IconSize } from "../../lib/tokens.ts";
import { pillRace } from "../../lib/game/scorePill.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const fonts = {
  semi: await loadFont(readFileSync(path.join(repoRoot, "public", "fonts", "SpecialGothic_Small.woff2"))),
  bold: await loadFont(readFileSync(path.join(repoRoot, "public", "fonts", "SpecialGothic_Name.woff2"))),
  display: await loadFont(readFileSync(path.join(repoRoot, "public", "fonts", "SpecialGothic_Title.woff2"))),
};
type Face = keyof typeof fonts;
/** The menu key in its corner. */
const KEY = { x: 8, y: 8, w: 40, h: 40 };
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
  const title = (text: string) => fits(text, width("display", text, BOARD.title.text, u), BOARD.right.least);
  for (const k of ["matchBoard.youWon", "matchBoard.theyWin", "result.matchOverTitle", "result.matchDrawTitle"] as const) title(t(k));
  for (const place of [1, 2, 3, 4] as const) title(t("scorePill.place", { position: t(`result.position${place}`) }));
  for (const target of TARGETS) fits(`race to ${target}`, width("bold", pillRace({ target }, t), BOARD.sub.text, u), BOARD.right.least);
  fits("good game", width("bold", t("reactionLayer.phrase.goodGame"), BOARD.sub.text, u), BOARD.right.least);
  title(t("matchBoard.winsName", { name: "Shpresa" }));
  const { rating, list } = BOARD;
  assert.ok(rating.lead * (rating.change + rating.value) <= BOARD.title.h + BOARD.sub.h && rating.w < list.row * 4);
  fits("a rating's change", width("bold", "+125", rating.change, u), rating.w);
  fits("a rating", width("bold", "2150", rating.value, u) + (IconSize.s + rating.between) * u, rating.w);
  fits("the moulded win beside a rating", BOARD.won.h * WIDEST_WON * u, BOARD.right.least - rating.w);
  fits("the viewer beside the winner", width("bold", t("gameShared.you"), BOARD.name.text, u), BOARD.beside.own);
  if (probe) title(probe);
  return over;
}

/** The lines a note wraps to in a slot `slot` wide, a word at a time. */
function wrapped(text: string, slot: number, u: number): number {
  let lines = 1;
  let line = 0;
  for (const word of text.split(" ")) {
    const w = width("semi", `${word} `, BOARD.note.text, u);
    if (line + w > slot && line > 0) { lines++; line = 0; }
    line += w;
  }
  return lines;
}

/** The winner's column, lost with a rating: the longest of the notes a rated board can end on. */
function ratedColumn(locale: Locale, u: number): number {
  const t = says(locale);
  const { plate, note: set } = BOARD;
  const small = tableFontSize(set.text, u) * set.lead;
  const lines = (note: string) => wrapped(note, (BOARD.column - 2 * BOARD.plate.padX) * u, u) * small;
  const tallest = Math.max(
    lines(t("room.botsUnrecordedNote")),
    lines(t("matchBoard.notRanked")),
    lines(translate(locale, "matchBoard.provisional_other", { count: 12 })),
  );
  return (winnerFrame(1, true, true) * FRAME_TALL + BOARD.name.over + BOARD.name.h + winnerFrame(1, true, true) * BOARD.medal.w * BOARD.medal.hangs + plate.below + 2 * plate.padY) * u + tallest;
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

  test(`${locale}: the two keys, voted too, and the table-stops line beside Menu fit the actions row at every table scale`, () => {
    const t = says(locale);
    for (const u of UNITS) {
      const { keys, right: { least: right } } = BOARD;
      const beside = (right - keys.between) * u;
      const each = beside / (1 + keys.on);
      assert.ok(key(t("result.home"), u) <= each, `${locale} u=${u.toFixed(2)} home: ${key(t("result.home"), u).toFixed(1)} of ${each.toFixed(1)}`);
      const need = [
        ["keys", key(t("result.newMatch"), u)],
        ["stops", width("semi", t("result.tableStops"), BOARD.stops, u)],
        ...[2, 3, 4].map((n) => [`voted ${n}`, key(t("roundOverOverlay.nextRoundWaiting", { count: n, total: n }), u) + (keys.text + keys.mark) * u] as const),
      ] as const;
      for (const [what, w] of need) assert.ok(w <= each * keys.on, `${locale} u=${u.toFixed(2)} ${what}: ${w.toFixed(1)} of ${(each * keys.on).toFixed(1)}`);
    }
  });

  test(`${locale}: the winner's column, lost with a rating, is no taller than the board`, () => {
    for (const [w, h] of [[667, 375], [844, 390], [932, 430], [1180, 820]] as const) {
      const { unit: u, box } = matchBoardPlace({ x: 0, y: 0, w, h }, KEY, keyScale(tableScale({ width: w, height: h })), roomCloth({ width: w, height: h }));
      const column = ratedColumn(locale, u);
      assert.ok(column <= box.h, `${locale} ${w}×${h}: ${column.toFixed(1)} of ${box.h.toFixed(1)}`);
    }
  });
}

test("the winners' frames stand inside their column and the board, however many share the win", () => {
  const tall = matchBoardPlace({ x: 0, y: 0, w: 844, h: 390 }, KEY, 1, roomCloth({ width: 844, height: 390 }));
  for (const n of [1, 2, 3, 4]) {
    const w = winnerFrame(n, false, false);
    const over = winnerFrame(n, false, true) * (FRAME_TALL + BOARD.medal.w * BOARD.medal.hangs) + BOARD.name.over + BOARD.name.h;
    assert.ok(over * tall.unit <= tall.box.h, `a frame over its name, ${over}`);
    assert.ok(n * w + (n - 1) * BOARD.framesApart <= BOARD.column + BOARD.apart.least, `${n} frames of ${w}`);
    assert.ok(w * FRAME_TALL * tall.unit <= tall.box.h, `a frame of ${w}`);
  }
  assert.ok(winnerFrame(1, false, true, true) + BOARD.framesApart + BOARD.beside.own <= BOARD.column, "the viewer stands out of the column beside the winner");
  assert.ok(winnerFrame(1, false, false) * FRAME_TALL * tall.unit >= 280, "the winner stands small in the room");
});

test("the winner's frame stands clear of the menu key, and the board inside the window, at every size a window lies down in", () => {
  for (const [width, height] of [[568, 320], [667, 375], [740, 360], [844, 390], [932, 430], [1180, 820], [1920, 1080]])
    for (const insets of [{ top: 0, bottom: 0, left: 0, right: 0 }, { top: 0, bottom: 21, left: 59, right: 59 }]) {
      const { corners: { menu }, matchBoard: { box } } = tableLayout({ width, height, insets });
      assert.ok(box.x >= menu.x + menu.w || box.y >= menu.y + menu.h, `${width}×${height}: the frame at ${box.x}, the key to ${menu.x + menu.w}`);
      assert.ok(box.x + box.w <= width - insets.right && box.y + box.h <= height, `${width}×${height}`);
      const cloth = roomCloth({ width, height });
      assert.ok(box.x >= cloth.x + 8 && box.x + box.w <= cloth.x + cloth.w - 8 && box.y + box.h <= cloth.y + cloth.h - 6, `${width}×${height}: ${JSON.stringify(box)} runs off the cloth ${JSON.stringify(cloth)}`);
    }
});

test("a word is shaped to a real width: the served font is loaded", () => {
  for (const face of Object.keys(fonts) as Face[]) assert.ok(width(face, "Race to 21", BOARD.sub.text, 1) > 20);
});

test("the winner-line check reports a line wider than the box, at the smallest table", () => {
  const smallest = Math.min(...UNITS);
  for (const locale of SUPPORTED_LOCALES) {
    assert.ok(lineOverflows(locale, smallest, "Match to 51 points · 51 points · 51 points").length > 0, `${locale}: an over-wide line passed the check`);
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
