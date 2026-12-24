// tests/ui-rules/phrasePlaces.test.ts — a phrase's bubble covers nothing on the table and is never
// cut, on every window, safe area, language and side the keys may stand on. Pure math over
// `phrasePlace`; that the browser draws it there is tests/e2e/phrases.spec.ts.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { phrasePlace, phraseSet } from "../../components/phrasePlaces.ts";
import { inTwo, TRAY, trayPlace, trayTall } from "../../components/trayPlace.ts";
import { aligned } from "../../components/flexAlign.ts";
import type { FlyDirection } from "../../components/seatLayout.ts";
import type { EdgeInsets } from "../../components/tableFrame.ts";
import { resultRowH } from "../../components/table/noticeModel.ts";
import { faceWordsWidth, roundRowScale, roundRowWidth } from "../../components/table/noticeWidth.ts";
import { intersects, tableRects, type Rect, type RectName, type TableState } from "../../components/tableRects.ts";
import { tableLayout, type TableStage } from "../../components/tableLayout.ts";
import { SUPPORTED_LOCALES, translate, type Locale } from "../../shared/i18n.ts";
import { PHRASES } from "../../shared/reactions.ts";
import { USERNAME_MAX } from "../../shared/username.ts";
import { FontSize, Spacing, TABLE_FONT_SCALE_MAX } from "../../lib/tokens.ts";
import { PHONES } from "../e2e/helpers/phones.ts";
import { INSETS, WINDOWS } from "../helpers/tableMatrix.ts";
import { exchangeScenes, scoreWords, TABLETS } from "../helpers/tableScenes.ts";

const DIRECTIONS: readonly FlyDirection[] = ["bottom", "left", "top", "right"];
const VIEWPORTS = [...WINDOWS, ...PHONES, ...TABLETS, { width: 1280, height: 800 }];
const NAME = "W".repeat(USERNAME_MAX);

interface Case { label: string; width: number; height: number; insets: EdgeInsets; playOnLeft: boolean; locale: Locale }

const NARROWEST = 568;
const TABLET_H = 768;
const SHOWN = 25;
/** From here up a window's safe part has room for the tray beside the pile. */
const ROOMY = { width: 667, height: 360 };

function* cases(): Generator<Case> {
  for (const { width, height } of VIEWPORTS)
    for (const [inset, insets] of Object.entries(INSETS)) {
      // The narrowest phone reports no inset, and no tablet a cutout.
      if (width <= NARROWEST ? inset !== "0/0" : insets.left > 0 && height >= TABLET_H) continue;
      for (const playOnLeft of [false, true])
        for (const locale of SUPPORTED_LOCALES) yield { label: `${width}x${height}, ${inset}, ${playOnLeft ? "mirrored" : "plain"}, ${locale}`, width, height, insets, playOnLeft, locale };
    }
}

/** The bubble holding `words` in its room: broken between words only, and hugging its corner. */
function bubble(c: Case, dir: FlyDirection, stage: TableStage, words: string, text: "drawn" | "largest" = "drawn"): { box: Rect; lines: number; room: Rect; breaksAWord: boolean } {
  const layout = tableLayout(c);
  const { room, across, down, named } = phrasePlace(layout, dir, stage, false);
  const set = phraseSet(layout.scale);
  const grown = text === "largest" ? TABLE_FONT_SCALE_MAX : 1;
  const width = (s: string) => faceWordsWidth("regular", { size: set.fontSize * grown, tracking: 0, upper: false }, c.locale, s, text === "largest" ? "linear" : "snapped");
  const inner = room.w - 2 * set.padX;
  const lines = [""];
  for (const word of words.split(" ")) {
    const next = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
    if (width(next) <= inner || !lines.at(-1)) lines[lines.length - 1] = next;
    else lines.push(word);
  }
  const w = Math.max(...lines.map((line) => width(line))) + 2 * set.padX;
  const h = (lines.length + (named ? 1 : 0)) * set.lineHeight * grown + 2 * set.padY;
  return { box: { x: aligned(across, room.x, room.w, w), y: aligned(down, room.y, room.h, h), w, h }, lines: lines.length, room, breaksAWord: w > room.w + 1e-6 };
}

const bubbles = (c: Case, dir: FlyDirection, stage: TableStage, text: "drawn" | "largest") => PHRASES.map((p) => bubble(c, dir, stage, translate(c.locale, `reactionLayer.phrase.${p}`), text));

/** The table at its fullest, and what `tableRects` does not name: the band a chosen card rises through. */
function covered(c: Case, stage: TableStage): [string, Rect][] {
  const full = { name: NAME, cards: 13, badge: { kind: "reconnecting", seconds: 60 } } as const;
  const state: TableState = {
    seats: { top: full, left: full, right: full },
    hand: { cards: 18, onTurn: true, faceDown: false },
    pile: 13,
    chips: {
      turn: exchangeScenes(NAME, undefined, c.locale).find((s) => s.name.startsWith("oneWay as watcher"))!.turn,
      score: scoreWords(c.locale, c, { total: 100, target: 101, place: 2 }),
    },
  };
  const { rects, layout } = tableRects({ ...c, state });
  // A round's result stands on a swept table, with no key to press and no card to choose.
  const gone: readonly RectName[] = stage === "play" ? [] : ["passa", "gioca", "pile"];
  const named = Object.entries(rects).filter(([name, r]) => r && !["window", "handZone", ...gone].includes(name)) as [string, Rect][];
  const hand = rects.hand!;
  const { result } = layout;
  if (stage === "play") return [...named, ["a chosen card", { x: hand.x, y: result.y, w: hand.w, h: hand.y + hand.h - result.y }]];
  const rowScale = roundRowScale(c.locale, layout.scale, result.w, true);
  const rowW = roundRowWidth(c.locale, rowScale, true);
  const rowH = resultRowH(rowScale);
  return [...named, ["the round's result", { x: result.x + (result.w - rowW) / 2, y: result.y + result.h - rowH, w: rowW, h: rowH }]];
}

describe("a phrase on the table", () => {
  test("covers nothing, stays on the glass and is whole, whoever says it", () => {
    let looked = 0;
    const broken: string[] = [];
    for (const c of cases())
      for (const [stage, text] of [["play", "drawn"], ["result", "drawn"], ["result", "largest"]] as const) {
        const things = covered(c, stage);
        const said = DIRECTIONS.map((dir) => [dir, bubbles(c, dir, stage, text)] as const);
        for (const [dir, all] of said)
          for (const { box, lines, room } of all) {
            looked++;
            const say = (what: string) => broken.push(`${c.label}, ${stage}, ${text}, ${dir}: ${what}`);
            for (const [name, r] of things) if (intersects(box, r)) say(`covers ${name}`);
            if (box.x < c.insets.left || box.x + box.w > c.width - c.insets.right || box.y < 0 || box.y + box.h > c.height) say("leaves the safe glass");
            if (lines > 2 || box.h > room.h + 1e-6) say(`${lines} lines in ${room.h}`);
          }
        for (const [a, mine] of said)
          for (const [b, others] of said)
            if (a < b && mine.some((m) => others.some((o) => intersects(m.box, o.box)))) broken.push(`${c.label}, ${stage}: ${a} over ${b}`);
      }
    assert.ok(looked > 20_000, `only ${looked} bubbles`);
    assert.deepEqual(broken.slice(0, SHOWN), [], `${broken.length} broken`);
  });

  test("no phrase breaks inside a word, at the largest text the table allows either", () => {
    const broken: string[] = [];
    for (const c of cases())
      for (const stage of ["play", "result", "board"] as const)
        for (const dir of DIRECTIONS)
          for (const key of PHRASES)
            for (const text of ["drawn", "largest"] as const)
              if (bubble(c, dir, stage, translate(c.locale, `reactionLayer.phrase.${key}`), text).breaksAWord) broken.push(`${c.label}, ${stage}, ${dir}, ${key}, ${text}`);
    assert.deepEqual(broken.slice(0, SHOWN), [], `${broken.length} broken`);
  });

  test("a phrase is no taller than its room, at the largest text the table allows either", () => {
    let looked = 0;
    const broken: string[] = [];
    for (const c of cases())
      for (const stage of ["play", "result", "board"] as const)
        for (const dir of DIRECTIONS)
          for (const key of PHRASES)
            for (const text of ["drawn", "largest"] as const) {
              looked++;
              const { box, room, lines } = bubble(c, dir, stage, translate(c.locale, `reactionLayer.phrase.${key}`), text);
              if (box.h > room.h + 1e-6) broken.push(`${c.label}, ${stage}, ${dir}, ${key}, ${text}: ${lines} lines, ${box.h.toFixed(1)} in ${room.h.toFixed(1)}`);
            }
    assert.ok(looked > 50_000, `only ${looked} bubbles`);
    assert.deepEqual(broken.slice(0, SHOWN), [], `${broken.length} broken`);
  });

  test("the tray they are picked from stays on the glass, over no key, and beside the pile wherever the window is tall enough for that", () => {
    const broken: string[] = [];
    const across = new Map<number, number>();
    for (const c of cases()) {
      const chips = { turn: exchangeScenes(NAME, undefined, c.locale).find((s) => s.name.startsWith("oneWay as watcher"))!.turn, score: scoreWords(c.locale, c, { total: 100, target: 101, place: 2 }) };
      const { rects, layout } = tableRects({ ...c, state: { seats: { top: null, left: null, right: null }, hand: { cards: 14, onTurn: true, faceDown: false }, pile: 1, chips } });
      const place = trayPlace(layout);
      const roomy = c.width - c.insets.left - c.insets.right >= ROOMY.width && c.height - c.insets.top - c.insets.bottom >= ROOMY.height;
      const wide = (row: readonly string[]) => row.reduce((w, words) => w + Math.max(TRAY.key, 2 * Spacing.xs + Math.max(...words.split("\n").map((line) => faceWordsWidth("regular", { size: place.width < TRAY.width ? FontSize.xs : FontSize.sm, tracking: 0, upper: false }, c.locale, line, "snapped")))), (row.length - 1) * TRAY.gap + 2 * TRAY.pad);
      const said = PHRASES.map((p) => inTwo(translate(c.locale, `reactionLayer.phrase.${p}`)));
      const w = Math.max(place.width, wide(said.slice(0, 4)), wide(said.slice(4)));
      const tray = { x: c.width - place.right - w, y: place.top, w, h: trayTall(place.across) };
      across.set(place.across, (across.get(place.across) ?? 0) + 1);
      for (const name of ["passa", "gioca", "menu", "scorePill"] as const) if (rects[name] && intersects(tray, rects[name])) broken.push(`${c.label}: over ${name}`);
      if (roomy && rects.pile && intersects(tray, rects.pile)) broken.push(`${c.label}: over the pile by ${(rects.pile.x + rects.pile.w - tray.x).toFixed(1)}`);
      if (tray.x < c.insets.left || tray.x + tray.w > c.width - c.insets.right || tray.y + tray.h > c.height) broken.push(`${c.label}: off the glass`);
      if (roomy && place.across !== TRAY.across) broken.push(`${c.label}: across the pile`);
    }
    assert.equal(across.size, 2, "both trays were seen");
    assert.deepEqual(broken.slice(0, SHOWN), [], `${broken.length} broken`);
  });

  test("under the match board the four seats share one row, each with its name, clear of the board, the menu key and the glass's edge", () => {
    const broken: string[] = [];
    for (const c of cases()) {
      const layout = tableLayout(c);
      const places = DIRECTIONS.map((dir) => phrasePlace(layout, dir, "board", false));
      assert.ok(places.every((p) => p.named), c.label);
      const rooms = places.map((p) => p.room);
      rooms.forEach((a, i) => rooms.slice(i + 1).forEach((b) => assert.equal(intersects(a, b), false, c.label)));
      for (const r of rooms) {
        for (const [name, rect] of [["board", layout.matchBoard.box], ["menu", layout.corners.menu]] as const) if (intersects(r, rect)) broken.push(`${c.label}: ${name}`);
        if (r.x < c.insets.left || r.x + r.w > c.width - c.insets.right || r.y + r.h > c.height - c.insets.bottom) broken.push(`${c.label}: the glass`);
      }
    }
    assert.deepEqual(broken.slice(0, SHOWN), [], `${broken.length} broken`);
  });

  test("the seat a watcher sits over says its name, and a seat with its name beside it does not", () => {
    const layout = tableLayout({ width: 844, height: 390, insets: INSETS["0/0"] });
    const named = (watching: boolean) => DIRECTIONS.filter((dir) => phrasePlace(layout, dir, "play", watching).named);
    assert.deepEqual(named(false), []);
    assert.deepEqual(named(true), ["bottom"]);
  });
});
