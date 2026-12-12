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
import { USERNAME_MAX } from "../../shared/username.ts";
import { FontSize, Tracking } from "../../lib/tokens.ts";
import { tableFontSize, tableScale } from "../../components/cardFaceModel.ts";
import { BOARD_H, BOARD_PX, HEADER_PX, pillUnit, scorePillHeader } from "../../components/table/scorePillModel.ts";
import { BOT_PERSONALITIES } from "../../lib/game/botPersonalities.ts";
import { matchBoardFor, pillRace, scorePillStandings } from "../../lib/game/scorePill.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const fonts = {
  semi: await loadFont(readFileSync(path.join(repoRoot, "public", "fonts", "Rajdhani_600SemiBold.woff2"))),
  bold: await loadFont(readFileSync(path.join(repoRoot, "public", "fonts", "Rajdhani_700Bold.woff2"))),
};
type Face = keyof typeof fonts;
const TARGETS = [11, 16, 21, 26, 31, 41, 51];
/** The short edges the table is drawn at, from the smallest phone to past the scale cap. */
const UNITS = [320, 360, 390, 412, 600, 900].map((edge) => pillUnit(tableScale({ width: edge * 2, height: edge })));

/** A run's width at unit `u`: its glyphs at the table's floored size, and the tracking each character carries. */
function width(face: Face, text: string, size: number, u: number, upper = false, trackingPx = size * Tracking.caps): number {
  const { face: f, font } = fonts[face];
  const shown = upper ? text.toLocaleUpperCase() : text;
  const units = shapeRun(font, shown, false).reduce((sum, g) => sum + (g.advance ?? 0), 0);
  const w = (units / f.upem) * tableFontSize(size, u) + [...shown].length * trackingPx * u;
  assert.ok(shown === "" || w > 0, `"${shown}" shaped to no width: the font or its glyphs are missing`);
  return w;
}
const small = (face: Face, text: string, u: number) => width(face, text, FontSize.xs, u);
const key = (text: string, u: number) => width("bold", text, FontSize.sm, u, true) + 2 * (BOARD_PX.btnPadH * u + BOARD_PX.btnBorder);
const lineHeight = (face: Face, size: number, u: number) => {
  const { face: f, font } = fonts[face];
  const e = font.hExtents();
  return ((e.ascender - e.descender + e.lineGap) / f.upem) * tableFontSize(size, u);
};

const says = (locale: Locale) => (k: TranslationKey, params?: Record<string, string | number>) => translate(locale, k, params);

const MEASURED = [
  "scorePill.standings", "scorePill.race", "result.singleRoundFormat", "matchBoard.youWon", "matchBoard.winsName",
  "result.matchOverTitle", "result.matchDrawTitle", "matchBoard.finished", "result.position1", "result.position2", "result.position3", "result.position4",
  "result.home", "result.newMatch", "result.tableStops", "roundOverOverlay.nextRoundWaiting",
  "room.botsUnrecordedNote", "matchBoard.ratingLabel", "matchBoard.provisional",
];
/** Drawn, and held by a length check rather than a width one: the resting pill's chip. */
const LENGTH_CHECKED = ["scorePill.you"];
const SPOKEN_ONLY = [
  "scorePill.a11yLabel", "scorePill.a11yRow", "roundOverOverlay.newMatchA11yLabel", "roundOverOverlay.waitingA11yLabel",
  "matchBoard.ratingSpoken", "matchBoard.withdrawVoteA11yHint", "lobby.team",
];

const solo = scorePillStandings({
  players: [{ id: "player_0", name: "Arta" }, { id: "player_1", name: "Luan" }],
  teams: false,
  scores: { player_0: 51, player_1: 12 },
  placementPoints: {},
  finishingOrder: [],
  viewerId: "player_0",
});
const boardIn = (locale: Locale, target: number, single: boolean) =>
  matchBoardFor({ standings: solo, players: [{ id: "player_0" }, { id: "player_1" }], winners: ["player_0"], score: { target, single }, actions: null, t: says(locale) }).winner;

/** The names a match can be won under: every bot and alias, and a team's label. */
const winnerNames = (t: ReturnType<typeof says>) => [
  ...BOT_PERSONALITIES.flatMap((p) => [p.name, ...p.aliases]),
  ...["A", "B", "C", "D"].map((team) => t("lobby.team", { team })),
];

/** What the winner box draws, each against its width; `joined` is the form that put race and total on one line. */
function winnerLineOverflows(locale: Locale, u: number, joined: boolean): string[] {
  const t = says(locale);
  const over: string[] = [];
  const fits = (what: string, w: number) => { if (w > BOARD_PX.box * u) over.push(`${locale} u=${u.toFixed(2)} ${what}: ${w.toFixed(1)} of ${(BOARD_PX.box * u).toFixed(1)}`); };
  for (const k of ["matchBoard.youWon", "result.matchOverTitle", "result.matchDrawTitle"] as const) fits(k, small("semi", t(k), u));
  const line = (text: string) => width("bold", text, FontSize.lg, u, false, Tracking.title);
  for (const name of winnerNames(t)) fits(`winsName ${name}`, line(t("matchBoard.winsName", { name })));
  // The verb is never cut: a name of the longest length shrinks to an ellipsis, and the line around it still fits.
  fits(`winsName ellipsed, for a name of ${USERNAME_MAX} characters`, line(t("matchBoard.winsName", { name: "…" })));
  assert.ok(t("matchBoard.winsName", { name: "x" }) !== t("matchBoard.winsName", { name: "" }), "the kicker has no name slot");
  for (const place of [1, 2, 3, 4] as const) {
    fits(`finished ${place}`, small("semi", t("matchBoard.finished", { position: t(`result.position${place}`), total: 4 }), u));
  }
  for (const single of [false, true]) {
    for (const target of TARGETS) {
      const { race, total } = boardIn(locale, target, single);
      if (joined) fits(`race and total ${target}`, small("semi", `${race} · ${total}`, u));
      else {
        fits(`race ${target}${single ? " single" : ""}`, small("semi", race, u));
        fits(`total ${total}`, small("semi", String(total), u));
      }
    }
  }
  return over;
}

/** The lines a note wraps to in a slot `slot` wide, a word at a time. */
function wrapped(text: string, slot: number, u: number): number {
  let lines = 1;
  let line = 0;
  for (const word of text.split(" ")) {
    const w = small("semi", `${word} `, u);
    if (line + w > slot && line > 0) { lines++; line = 0; }
    line += w;
  }
  return lines;
}

/** The unit of the table lying down on an iPhone SE, where the longest status line (sq) wraps. */
const SMALL_PHONE_UNIT = pillUnit(tableScale({ width: 667, height: 375 }));
/** The air kept above and below the stack, in mockup px. */
const AIR_FLOOR = 10;

/** The winner box's stack, lost with a rating: the longest of the two notes a rated board can end on. */
function ratedStack(locale: Locale, u: number): number {
  const t = says(locale);
  const slot = BOARD_PX.ratingSlot * u;
  const notes = [t("room.botsUnrecordedNote"), translate(locale, "matchBoard.provisional_other", { count: 12 })];
  const rating = Math.max(
    ...notes.map((note, i) => {
      const lines = i === 0 ? [wrapped(note, slot, u) * lineHeight("semi", FontSize.xs, u)] : [
        lineHeight("semi", FontSize.xs, u),
        lineHeight("bold", FontSize.md, u),
        wrapped(note, slot, u) * lineHeight("semi", FontSize.xs, u),
      ];
      return (BOARD_PX.ratingAround - BOARD_PX.between + BOARD_PX.ratingAround) * u + lines.reduce((a, b) => a + b, 0) + (lines.length - 1) * BOARD_PX.ratingGap * u;
    })
  );
  const small1 = lineHeight("semi", FontSize.xs, u);
  const children = [BOARD_PX.ring * u, small1, lineHeight("bold", FontSize.xl, u), small1, small1, small1, rating];
  return children.reduce((a, b) => a + b, 0) + (children.length - 1) * BOARD_PX.between * u;
}

for (const locale of SUPPORTED_LOCALES) {
  test(`${locale}: the winner box's lines fit its width at every table scale`, () => {
    assert.deepEqual(UNITS.flatMap((u) => winnerLineOverflows(locale, u, false)), []);
  });

  // The open panel (board 0, fit 1) is the narrowest the header gets; a fit below 1 scales it and the box together.
  test(`${locale}: the header's title, race label and chevron fit the open panel at every table scale`, () => {
    const t = says(locale);
    for (const u of UNITS) {
      const room = scorePillHeader(0, u, 1).w;
      for (const target of TARGETS) {
        const used =
          small("semi", t("scorePill.standings"), u) + small("semi", pillRace({ target }, t), u) + (2 * HEADER_PX.between + HEADER_PX.chevW) * u;
        assert.ok(used <= room, `${locale} u=${u.toFixed(2)} ${target}: ${used.toFixed(1)} of ${room.toFixed(1)}`);
      }
    }
  });

  test(`${locale}: the two keys, voted too, and the table-stops line beside Menu fit the actions row at every table scale`, () => {
    const t = says(locale);
    for (const u of UNITS) {
      const row = BOARD_PX.actionsW * u;
      const gap = BOARD_PX.btnGap * u;
      const home = key(t("result.home"), u);
      const mark = (FontSize.sm + BOARD_PX.voteMarkGap) * u;
      const need = [
        ["keys", home + gap + key(t("result.newMatch"), u)],
        ["stops", home + gap + small("semi", t("result.tableStops"), u)],
        ...[2, 3, 4].map((n) => [`voted ${n}`, home + gap + key(t("roundOverOverlay.nextRoundWaiting", { count: n, total: n }), u) + mark] as const),
      ] as const;
      for (const [what, w] of need) assert.ok(w <= row, `${locale} u=${u.toFixed(2)} ${what}: ${w.toFixed(1)} of ${row.toFixed(1)}`);
    }
  });

  test(`${locale}: the winner box's stack, lost with a rating, fits its height at every table scale`, () => {
    const tall: string[] = [];
    for (const u of UNITS) {
      const stack = ratedStack(locale, u);
      if (stack > BOARD_H * u) tall.push(`${locale} u=${u.toFixed(2)}: ${stack.toFixed(1)} of ${(BOARD_H * u).toFixed(1)}`);
    }
    assert.deepEqual(tall, []);
  });

  test(`${locale}: the rated stack keeps air under its status line at the small phone`, () => {
    const u = SMALL_PHONE_UNIT;
    const air = (BOARD_H * u - ratedStack(locale, u)) / 2;
    assert.ok(air >= AIR_FLOOR * u, `${locale}: ${air.toFixed(1)}pt under the stack, floor ${(AIR_FLOOR * u).toFixed(1)}`);
  });

  test(`${locale}: the resting pill's "you" is the three letters its chip is sized for`, () => {
    assert.ok([...translate(locale, "scorePill.you")].length <= 3);
  });
}

test("a word is shaped to a real width: the served font is loaded", () => {
  for (const face of ["semi", "bold"] as const) assert.ok(width(face, "Race to 21", FontSize.xs, 1) > 20);
});

test("the winner-line check sees race and total joined on one line overflow, at the smallest table", () => {
  const smallest = Math.min(...UNITS);
  const found = SUPPORTED_LOCALES.flatMap((locale) => winnerLineOverflows(locale, smallest, true));
  assert.ok(found.length > 0, "the joined `race · total` form fits the box everywhere: the check no longer sees an overflow");
  assert.deepEqual(SUPPORTED_LOCALES.flatMap((locale) => winnerLineOverflows(locale, smallest, false)), []);
});

test("every word the board and the pill draw is named by a fit check, or only spoken", () => {
  const sources = ["components/table/matchBoard.tsx", "components/table/scorePill.tsx", "lib/game/scorePill.ts"];
  const named = new Set(
    sources.flatMap((file) => [...readFileSync(path.join(repoRoot, file), "utf8").matchAll(/\bt[n]?\(\s*"([\w.]+)"/g)].map((m) => m[1]!))
  );
  assert.ok(named.size >= 15, `the scan found ${named.size} keys: it no longer reads the board's and the pill's words`);
  for (const k of ["matchBoard.youWon", "scorePill.standings", "result.newMatch", "matchBoard.finished"]) assert.ok(named.has(k), `the scan misses ${k}`);
  const known = new Set([...MEASURED, ...LENGTH_CHECKED, ...SPOKEN_ONLY]);
  assert.deepEqual([...named].filter((k) => !known.has(k)).sort(), [], "a word the board or pill draws that no fit check names: measure it, or list it as spoken only");
  for (const k of known) assert.ok(k in catalogs.en || `${k}_other` in catalogs.en, `${k} is not a catalogue key`);
});
