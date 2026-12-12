// tests/tooling/matchBoardFit.test.ts — the match board's and the score pill header's words fit the
// boxes they are drawn in, in every locale. The notice words are held by textMetrics.test.ts; these
// are the other table words it excuses (NOT_NOTICE_TEXT), shaped against the same served fonts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadFont, shapeRun } from "../../scripts/build-text-metrics.mjs";
import { SUPPORTED_LOCALES, catalogs, translate, type Locale, type TranslationKey } from "../../shared/i18n.ts";
import { FontSize, Tracking } from "../../lib/tokens.ts";
import { BOARD_PX, HEADER_PX, scorePillHeader } from "../../components/table/scorePillModel.ts";
import { matchBoardFor, pillRace, scorePillStandings } from "../../lib/game/scorePill.ts";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const fonts = {
  semi: await loadFont(readFileSync(path.join(repoRoot, "public", "fonts", "Rajdhani_600SemiBold.woff2"))),
  bold: await loadFont(readFileSync(path.join(repoRoot, "public", "fonts", "Rajdhani_700Bold.woff2"))),
};
const TARGETS = [11, 16, 21, 26, 31, 41, 51];

/** A run's width in mockup px at unit 1: its glyphs, and the tracking each character carries. */
function width(face: keyof typeof fonts, text: string, size: number, tracking: number, upper = false): number {
  const { face: f, font } = fonts[face];
  const shown = upper ? text.toLocaleUpperCase() : text;
  const units = shapeRun(font, shown, false).reduce((sum, g) => sum + (g.advance ?? 0), 0);
  return (units / f.upem) * size + [...shown].length * tracking;
}
const caps = (size: number) => size * Tracking.caps;
const small = (face: keyof typeof fonts, text: string) => width(face, text, FontSize.xs, caps(FontSize.xs));
const key = (text: string) => width("bold", text, FontSize.sm, caps(FontSize.sm), true) + 2 * (BOARD_PX.btnPadH + BOARD_PX.btnBorder);

const says = (locale: Locale) => (k: TranslationKey, params?: Record<string, string | number>) => translate(locale, k, params);

/** The words the board draws and the checks below measure, and the ones it only speaks. */
export const MEASURED = [
  "scorePill.standings", "scorePill.race", "result.singleRoundFormat", "matchBoard.youWon", "matchBoard.wins",
  "result.matchOverTitle", "result.matchDrawTitle", "matchBoard.finished", "result.position1", "result.position2", "result.position3", "result.position4",
  "result.home", "result.newMatch", "result.tableStops", "roundOverOverlay.nextRoundWaiting",
  "room.botsUnrecordedNote", "matchBoard.ratingLabel", "matchBoard.provisional", "scorePill.you",
];
export const SPOKEN_ONLY = [
  "scorePill.a11yLabel", "scorePill.a11yRow", "roundOverOverlay.newMatchA11yLabel", "roundOverOverlay.waitingA11yLabel", "matchBoard.ratingSpoken", "matchBoard.withdrawVoteA11yHint", "lobby.team",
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

for (const locale of SUPPORTED_LOCALES) {
  test(`${locale}: the winner box's lines fit its width`, () => {
    const t = says(locale);
    const over: string[] = [];
    const fits = (what: string, w: number) => { if (w > BOARD_PX.box) over.push(`${what}: ${w.toFixed(1)} of ${BOARD_PX.box}`); };
    for (const k of ["matchBoard.youWon", "matchBoard.wins", "result.matchOverTitle", "result.matchDrawTitle"] as const) fits(k, small("semi", t(k)));
    for (const place of [1, 2, 3, 4] as const) {
      const position = t(`result.position${place}`);
      fits(`finished ${place}`, small("semi", t("matchBoard.finished", { position, total: 4 })));
    }
    for (const single of [false, true]) {
      for (const target of TARGETS) {
        const { race, total } = boardIn(locale, target, single) as unknown as { race: string; total: number };
        fits(`race ${target}${single ? " single" : ""}`, small("semi", race));
        fits(`total ${total}`, small("semi", String(total)));
      }
    }
    assert.deepEqual(over, []);
  });

  test(`${locale}: the header's title and race label leave a gap, and the chevron its room, in the open panel`, () => {
    const t = says(locale);
    const room = scorePillHeader(0, 1, 1).w;
    for (const target of TARGETS) {
      const used = small("semi", t("scorePill.standings")) + HEADER_PX.between + small("semi", pillRace({ target }, t)) + HEADER_PX.between + HEADER_PX.chevW;
      assert.ok(used <= room, `${locale} ${target}: ${used.toFixed(1)} of ${room}`);
    }
  });

  test(`${locale}: the two keys, and the table-stops line beside Menu, fit the actions row`, () => {
    const t = says(locale);
    const mark = FontSize.sm + BOARD_PX.voteMarkGap;
    const home = key(t("result.home"));
    const fresh = key(t("result.newMatch"));
    assert.ok(home + BOARD_PX.btnGap + fresh <= BOARD_PX.actionsW, `${locale} keys ${(home + BOARD_PX.btnGap + fresh).toFixed(1)}`);
    for (const total of [2, 3, 4]) {
      const waiting = key(t("roundOverOverlay.nextRoundWaiting", { count: total, total })) + mark;
      assert.ok(home + BOARD_PX.btnGap + waiting <= BOARD_PX.actionsW, `${locale} voted ${total}: ${(home + BOARD_PX.btnGap + waiting).toFixed(1)}`);
    }
    const stops = small("semi", t("result.tableStops"));
    assert.ok(home + BOARD_PX.btnGap + stops <= BOARD_PX.actionsW, `${locale} stops ${(home + BOARD_PX.btnGap + stops).toFixed(1)}`);
  });

  test(`${locale}: the resting pill's "you" is the three letters its chip is sized for`, () => {
    assert.ok([...translate(locale, "scorePill.you")].length <= 3);
  });

  test(`${locale}: the rating slot's notes wrap to at most three lines`, () => {
    const t = says(locale);
    const notes = [t("room.botsUnrecordedNote"), t("matchBoard.ratingLabel"), translate(locale, "matchBoard.provisional_other", { count: 12 })];
    for (const note of notes) {
      let lines = 1;
      let line = 0;
      for (const word of note.split(" ")) {
        const w = small("semi", `${word} `);
        if (line + w > BOARD_PX.ratingSlot && line > 0) { lines++; line = 0; }
        line += w;
      }
      assert.ok(lines <= 3, `${locale}: "${note}" wraps to ${lines} lines`);
    }
  });
}

test("the old one-line winner text, race and total together, overflowed the box in a locale: the check can see it", () => {
  const joined = SUPPORTED_LOCALES.map((locale) => small("semi", `${pillRace({ target: 51 }, says(locale))} · 51`));
  assert.ok(Math.max(...joined) > BOARD_PX.box, `the widest joined line is ${Math.max(...joined).toFixed(1)} of ${BOARD_PX.box}`);
});

test("every word the board and the pill draw is measured here or only spoken", () => {
  const sources = ["components/table/matchBoard.tsx", "components/table/scorePill.tsx", "lib/game/scorePill.ts"];
  const named = new Set(
    sources.flatMap((file) => [...readFileSync(path.join(repoRoot, file), "utf8").matchAll(/\bt[n]?\(\s*"([\w.]+)"/g)].map((m) => m[1]!))
  );
  const known = new Set([...MEASURED, ...SPOKEN_ONLY]);
  const unknown = [...named].filter((k) => !known.has(k)).sort();
  assert.deepEqual(unknown, [], "a word the board or pill draws that no fit check names: measure it, or list it as spoken only");
  for (const k of [...MEASURED, ...SPOKEN_ONLY]) assert.ok(k in catalogs.en || `${k}_other` in catalogs.en, `${k} is not a catalogue key`);
});
