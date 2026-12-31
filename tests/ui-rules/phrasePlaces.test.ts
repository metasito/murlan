// tests/ui-rules/phrasePlaces.test.ts — a phrase's bubble covers nothing on the table and is never
// cut, on every window, safe area, language and side the keys may stand on. Pure math over
// `phrasePlace`; that the browser draws it there is tests/e2e/phrases.spec.ts.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { phrasePadX, phrasePlace, reactionPlace } from "../../components/phrasePlaces.ts";
import { chosenRect, heldRect, passaWord, phraseBubble, phraseRect, trayRect } from "../helpers/shownRects.ts";
import { CARD_W, INDEX_W } from "../../components/cardFaceModel.ts";
import { chosenLift } from "../../components/handLayout.ts";
import { CLEAR, type FlyDirection } from "../../components/seatLayout.ts";
import { TRAY, trayPlace } from "../../components/trayPlace.ts";
import { phraseSet } from "../../components/phraseSet.ts";
import { faceWordsWidth } from "../../components/table/noticeWidth.ts";
import { noticeBox } from "../../components/table/noticeModel.ts";
import { noteRowH, setNote, type NoteLine } from "../../components/table/noteSet.ts";
import { Spacing, TABLE_FONT_SCALE_MAX, TOUCH_TARGET_MIN } from "../../lib/tokens.ts";
import { clothOf } from "../../components/table/clothRect.ts";
import type { EdgeInsets } from "../../components/tableFrame.ts";
import { scorePillBox } from "../../components/table/scorePillModel.ts";
import { podiumPlace } from "../../components/table/roundPodiumModel.ts";
import { intersects, tableRects, type Rect, type RectName, type TableState } from "../../components/tableRects.ts";
import { pileScale, tableLayout, type TableStage } from "../../components/tableLayout.ts";
import { SUPPORTED_LOCALES, translate, type Locale } from "../../shared/i18n.ts";
import { PHRASES } from "../../shared/reactions.ts";
import { USERNAME_MAX } from "../../shared/username.ts";
import { PHONES } from "../e2e/helpers/phones.ts";
import { INSETS, WINDOWS } from "../helpers/tableMatrix.ts";
import { LINK_SCENES, scoreWords, TABLETS } from "../e2e/helpers/tableScenes.ts";

const DIRECTIONS: readonly FlyDirection[] = ["bottom", "left", "top", "right"];
const VIEWPORTS = [...WINDOWS, ...PHONES, ...TABLETS, { width: 1280, height: 800 }];
const NAME = "W".repeat(USERNAME_MAX);

interface Case { label: string; width: number; height: number; insets: EdgeInsets; playOnLeft: boolean; locale: Locale }

const NARROWEST = 568;
const TABLET_H = 768;
const SHOWN = 25;
/** From here up a window's safe part has room for a full reaction. */
const ROOMY = { width: 667 };
/** What the tray needs beside the pile at its narrowest. */
const NEEDED = 200;
/** From here up a window's safe part has room for it between the pile and the player beside it. */
const BESIDE = 720;
/** How much of the fan opposite may go under it. */
const FAN_END = 0.25;
/** How much lower the hand's ends stand than its middle, at least. */
const ARC = 3;

function* cases(): Generator<Case> {
  for (const { width, height } of VIEWPORTS)
    for (const [inset, insets] of Object.entries(INSETS)) {
      // The narrowest phone reports no inset, and no tablet a cutout.
      if (width <= NARROWEST ? inset !== "0/0" : insets.left > 0 && height >= TABLET_H) continue;
      for (const playOnLeft of [false, true])
        for (const locale of SUPPORTED_LOCALES) yield { label: `${width}x${height}, ${inset}, ${playOnLeft ? "mirrored" : "plain"}, ${locale}`, width, height, insets, playOnLeft, locale };
    }
}

const bubbles = (c: Case, dir: FlyDirection, stage: TableStage, text: "drawn" | "largest") => {
  const layout = tableLayout(c);
  return PHRASES.map((p) => phraseBubble(layout, dir, stage, p, c.locale, { largest: text === "largest" }));
};

const noteFrom = (layout: ReturnType<typeof tableLayout>) => {
  const { x, w } = scorePillBox(0, layout.pill);
  return x + w;
};
/** The podium of a round, each on their own and in teams. */
const podium = (layout: ReturnType<typeof tableLayout>) => [[1, 1, 1, 1], [2, 2], [1, 1]].map((groups) => podiumPlace(layout, clothOf(layout.rim), groups, noteFrom(layout)));

/** The table at its fullest, and what `tableRects` does not name: the band a chosen card rises through. */
function covered(c: Case, stage: TableStage): [string, Rect][] {
  const full = { name: NAME, cards: 13, badge: { kind: "passed" } } as const;
  const state: TableState = {
    seats: { top: full, left: full, right: full },
    hand: { cards: 18, onTurn: true, faceDown: false },
    pile: 13,
    chips: {
      turn: LINK_SCENES[0].turn,
      score: scoreWords(c.locale, c, { total: 100, target: 101, place: 2 }),
    },
  };
  const { rects, layout } = tableRects({ ...c, state });
  const five = tableRects({ ...c, state: { ...state, pile: 5 } }).rects.pile!;
  // The round's podium stands on a swept table, every seat and hand gone to it.
  const standing: readonly RectName[] = ["menu", "reactions", "scorePill", "hudTurn"];
  const named = Object.entries(rects).filter(([name, r]) => r && !["window", "handZone"].includes(name) && (stage === "play" || standing.includes(name as RectName))) as [string, Rect][];
  const hand = rects.hand!;
  const chosen = hand.y - chosenLift(layout.handCardH, Infinity);
  if (stage === "play") return [...named, ["a pile of five", five], ["a chosen card", { x: hand.x, y: chosen, w: hand.w, h: hand.y + hand.h - chosen }]];
  return [...named, ...podium(layout).flatMap(({ stands, plates }) => [...stands.flat().map((s): [string, Rect] => ["a portrait", s.frame]), ...plates.map((p): [string, Rect] => ["a plate", p])] as [string, Rect][])];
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
            // In a low corner the viewer's own lie over the bare top of PASSA, never over its word.
            for (const [name, r] of things) if (intersects(box, r) && !(dir === "bottom" && name === "passa" && box.y + box.h <= passaWord(tableLayout(c), c.locale))) say(`covers ${name} by ${Math.min(box.y + box.h - r.y, r.y + r.h - box.y).toFixed(1)}`);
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

  test("a reaction pops up beside its own sender: over no name, count, hand, key or pile, nor over what another says", () => {
    let looked = 0;
    const broken: string[] = [];
    for (const c of cases()) {
      const layout = tableLayout({ ...c, reactions: true });
      const safe = c.width - c.insets.left - c.insets.right;
      const boxOf = (dir: FlyDirection, stand?: Rect): Rect => {
        const { x, y, size } = reactionPlace(layout, dir, "play", stand);
        return { x, y, w: size, h: size };
      };
      const say = (what: string) => broken.push(`${c.label}: ${what}`);
      const things = covered(c, "play");
      for (const dir of DIRECTIONS) {
        looked++;
        const box = boxOf(dir);
        if (box.w < (dir !== "bottom" && c.insets.top + c.insets.bottom === 0 && safe >= ROOMY.width ? 47 : 40)) say(`${box.w.toFixed(1)} across`);
        for (const [name, r] of things) if (intersects(box, r) && !(dir === "bottom" && name === "passa" && box.y + box.h <= passaWord(layout, c.locale))) say(`${dir} covers ${name} by ${Math.min(box.x + box.w - r.x, r.x + r.w - box.x).toFixed(1)} x ${Math.min(box.y + box.h - r.y, r.y + r.h - box.y).toFixed(1)}`);
        if (box.x < c.insets.left || box.x + box.w > c.width - c.insets.right || box.y < 0 || box.y + box.h > c.height) say(`${dir} leaves the safe glass`);
        const from = layout.anchors[dir];
        const gap = dir === "left" ? box.x - from.x : dir === "right" ? from.x - box.x - box.w : dir === "top" ? from.x - box.x - box.w : 0;
        if (gap > layout.seats.left.w * 1.6) say(`${dir} stands ${gap.toFixed(0)} from its sender`);
        if ((dir === "left" || dir === "right") && Math.abs(box.y + box.h / 2 - from.y) > layout.seats.left.h / 2 + 1e-6) say(`${dir} is ${(box.y + box.h / 2 - from.y).toFixed(1)} off the face`);
        for (const other of DIRECTIONS)
          if (other !== dir) {
            if (intersects(box, boxOf(other))) say(`${dir} over ${other}`);
            for (const words of bubbles(c, other, "play", "drawn")) {
              // On the narrowest cloth a long phrase of the top seat's takes a second line, whose end a reaction may touch.
              const touch = safe < ROOMY.width && other === "top" && words.lines === 2 ? box.w / 4 : 0;
              if (intersects({ ...box, y: box.y + touch, h: box.h - touch }, words.box)) say(`${dir} over ${other}'s phrase`);
            }
          }
      }
      for (const { stands } of podium(layout)) {
        const popped = stands.flat().map(({ frame }) => boxOf("left", frame));
        popped.forEach((a, i) => popped.slice(i + 1).forEach((b) => intersects(a, b) && say("two on the podium")));
        stands.flat().forEach(({ frame }, i) => {
          const face = { x: frame.x + frame.w * 0.2, y: frame.y + frame.h * 0.42, w: frame.w * 0.6, h: frame.h * 0.3 };
          if (popped.some((p) => intersects(p, face))) say(`over the eyes of ${i}`);
        });
      }
    }
    assert.ok(looked > 500, `only ${looked}`);
    assert.deepEqual([...new Set(broken)].slice(0, SHOWN), [], `${broken.length} broken`);
  });

  test("the viewer's words stand as far off their bubble's sides as anybody's, but where that would break them once more", () => {
    const padded = { [Spacing.xs]: 0, [Spacing.sm]: 0 };
    const broken: string[] = [];
    for (const c of cases()) {
      const layout = tableLayout(c);
      const place = phrasePlace(layout, "bottom", "play");
      const { fontSize } = phraseSet(layout.scale);
      for (const p of PHRASES) {
        const words = translate(c.locale, `reactionLayer.phrase.${p}`);
        const pad = phrasePadX(place, fontSize, c.locale, words);
        padded[pad]++;
        const whole = faceWordsWidth("regular", { size: fontSize, tracking: 0, upper: false }, c.locale, words, "snapped");
        if (whole <= place.room.w - 2 * Spacing.sm && pad !== Spacing.sm) broken.push(`${c.label}: ${words}`);
      }
    }
    assert.deepEqual(broken.slice(0, SHOWN), []);
    assert.ok(padded[Spacing.sm] > 3 * padded[Spacing.xs], JSON.stringify(padded));
  });

  test("no phrase breaks inside a word, at the largest text the table allows either", () => {
    const broken: string[] = [];
    for (const c of cases())
      for (const stage of ["play", "result", "board"] as const)
        for (const dir of DIRECTIONS)
          for (const key of PHRASES)
            for (const text of ["drawn", "largest"] as const)
              if (phraseBubble(tableLayout(c), dir, stage, key, c.locale, { largest: text === "largest" }).breaksAWord) broken.push(`${c.label}, ${stage}, ${dir}, ${key}, ${text}`);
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
              const { box, room, lines } = phraseBubble(tableLayout(c), dir, stage, key, c.locale, { largest: text === "largest" });
              if (box.h > room.h + 1e-6) broken.push(`${c.label}, ${stage}, ${dir}, ${key}, ${text}: ${lines} lines, ${box.h.toFixed(1)} in ${room.h.toFixed(1)}`);
            }
    assert.ok(looked > 50_000, `only ${looked} bubbles`);
    assert.deepEqual(broken.slice(0, SHOWN), [], `${broken.length} broken`);
  });

  test("the tray they are picked from stands round its key: on the glass, over no key of a play nor the hand, off every index of the pile, and off the player beside it on all but the smallest phones", () => {
    const broken: string[] = [];
    const seat = { name: NAME, cards: 13, badge: { kind: "passed" } as const };
    for (const c of cases()) {
      const at = (pile: number) => tableRects({ ...c, reactions: true, state: { seats: { top: seat, left: null, right: seat }, hand: { cards: 14, onTurn: true, faceDown: false }, pile, chips: { turn: [] } } });
      const { layout, drawn } = at(5);
      const { covers } = trayPlace(layout, c.locale);
      // Off the player it may lie over the end of a five, never of a triple.
      const { rects } = at(covers ? 5 : 3);
      const tray = trayRect(layout, c.locale);
      const { k, columns } = trayPlace(layout, c.locale);
      if (Math.min(TRAY.key * k, ...columns) < TOUCH_TARGET_MIN) broken.push(`${c.label}: a key under a finger's size`);
      const wide = tray.x + tray.w - rects.pile!.x - rects.pile!.w;
      const say = (what: string) => broken.push(`${c.label}: ${what}`);
      if (covers && c.width - c.insets.left - c.insets.right >= BESIDE) say("over the player beside it");
      if (!covers) for (const name of ["figureRight", "ringRight", "heldRight", "callRight", "markRight", "figureTop", "ringTop", "callTop", "markTop"] as const) if (intersects(tray, drawn[name]!)) say(`over ${name}`);
      // The end of the fan opposite may go under it: its backs all look alike.
      const fan = drawn.heldTop!;
      if (!covers && intersects(tray, { ...fan, w: (1 - FAN_END) * fan.w })) say("over the fan opposite");
      for (const name of ["passa", "gioca", "menu", "reactions"] as const) if (intersects(tray, rects[name]!)) say(`over ${name} by ${Math.min(tray.y + tray.h - rects[name]!.y, rects[name]!.y + rects[name]!.h - tray.y).toFixed(1)}`);
      // The tray is over the hand's end, and the hand's box is as high as its middle.
      if (tray.y + tray.h > rects.hand!.y + ARC) say(`over the hand by ${(tray.y + tray.h - rects.hand!.y).toFixed(1)}`);
      // The last card keeps its index; two cutouts of an iPhone's on a window narrower than any iPhone leave it none.
      const p = rects.pile!;
      const shown = p.w - CARD_W(layout.scale * pileScale(5)) * (wide < NEEDED ? 1 : 1 - INDEX_W);
      if (intersects(tray, { ...p, w: shown })) say(`over the pile by ${(p.x + shown - tray.x).toFixed(1)}`);
      if (tray.x < c.insets.left || tray.x + tray.w > c.width - c.insets.right || tray.y < 0 || tray.y + tray.h > c.height) say("off the glass");
    }
    assert.deepEqual(broken.slice(0, SHOWN), [], `${broken.length} broken`);
  });

  test("what comes up over the table is bounded where it is drawn", () => {
    const layout = tableLayout({ width: 844, height: 390, insets: INSETS["0/0"], reactions: true });
    for (const dir of DIRECTIONS) {
      const all = phraseRect(layout, dir);
      for (const locale of SUPPORTED_LOCALES)
        for (const p of PHRASES) {
          const { box } = phraseBubble(layout, dir, "play", p, locale);
          assert.ok(box.x >= all.x && box.x + box.w <= all.x + all.w && box.y >= all.y && box.y + box.h <= all.y + all.h, `${dir} ${locale} ${p}`);
        }
    }
    for (const side of ["left", "top", "right"] as const) {
      const all = heldRect(layout, side);
      for (const n of [1, 2, 5, 13, 18]) {
        const one = heldRect(layout, side, n);
        assert.ok(one.x >= all.x - 1e-6 && one.x + one.w <= all.x + all.w + 1e-6 && one.y >= all.y - 1e-6 && one.y + one.h <= all.y + all.h + 1e-6, `${side} ${n}`);
      }
    }
    const { rects } = tableRects({ width: 844, height: 390, insets: INSETS["0/0"], locale: "it", state: { seats: { top: null, left: null, right: null }, hand: { cards: 13, onTurn: true, faceDown: false }, pile: 0, chips: { turn: [] } } });
    const chosen = chosenRect(layout, 13);
    assert.ok(chosen.h > 10 && chosen.y + chosen.h <= rects.hand!.y + 1, `${JSON.stringify(chosen)} over ${JSON.stringify(rects.hand)}`);
  });

  test("over the match board the four seats share one row, each with its name, clear of the board, the menu key and the glass's edge", () => {
    const broken: string[] = [];
    for (const c of cases()) {
      const layout = tableLayout(c);
      const places = DIRECTIONS.map((dir) => phrasePlace(layout, dir, "board"));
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

  test("at a table only watched, what the seat at the foot says or shows stands beside it, off everybody and the pile", () => {
    const broken: string[] = [];
    const who = { name: NAME, cards: 13, badge: { kind: "passed" } } as const;
    for (const c of cases()) {
      if (c.playOnLeft) continue;
      const layout = tableLayout({ ...c, watching: true });
      const { drawn } = tableRects({ ...c, state: { seats: { top: who, left: who, right: who }, hand: { cards: 13, onTurn: false, faceDown: true }, watched: who, pile: 13, chips: { turn: [] } } });
      const { x, y, size } = reactionPlace(layout, "bottom", "play");
      const boxes = [{ x, y, w: size, h: size }, ...PHRASES.map((p) => phraseBubble(layout, "bottom", "play", p, c.locale).box)];
      for (const box of boxes) {
        for (const [name, r] of Object.entries(drawn)) if (r && intersects(box, r)) broken.push(`${c.label}: covers ${name}`);
        if (box.x < layout.rim.x || box.y + box.h > c.height) broken.push(`${c.label}: leaves the cloth`);
      }
    }
    assert.deepEqual(broken.slice(0, SHOWN), [], `${broken.length} broken`);
  });
});

test("a note at a round's end keeps a clear gap to the score pill and to the key across from it", () => {
  for (const { width, height } of VIEWPORTS)
    for (const reactions of [false, true]) {
      const layout = tableLayout({ width, height, insets: { top: 0, bottom: 0, left: 0, right: 0 }, reactions });
      const { note } = podiumPlace(layout, clothOf(layout.rim), [1, 1, 1, 1], noteFrom(layout));
      const gap = CLEAR.apart * layout.furniture - 0.01;
      const until = layout.corners.reactions?.x ?? width - layout.frame.tableRight;
      assert.ok(note.x - noteFrom(layout) >= gap, `${width}x${height}: ${note.x - noteFrom(layout)} from the pill`);
      assert.ok(until - note.x - note.w >= gap, `${width}x${height}: ${until - note.x - note.w} from the key across`);
    }
});

describe("what a seat is told of its time away", () => {
  const ROOMY = [{ width: 1024, height: 768 }, { width: 1440, height: 900 }];
  const away = (locale: Locale): NoteLine => ({
    title: translate(locale, "onlineGame.awayTitle"),
    text: [translate(locale, "onlineGame.awayPoints", { points: 128 }), translate(locale, "onlineGame.awayCards_other", { count: 13 }), translate(locale, "onlineGame.awayRounds_other", { count: 12 })].join(" · "),
  });
  for (const locale of SUPPORTED_LOCALES)
    test(`is whole at every size, the largest text's too, and breaks only between its parts: ${locale}`, () => {
      const said = away(locale);
      const parts = said.text.split(" · ");
      for (const { width, height } of [...VIEWPORTS, ...ROOMY])
        // No phone under 812 points long has an iPhone's notch.
        for (const [name, insets] of Object.entries(INSETS).filter(([, { left, right }]) => width >= 812 || Math.max(left, right) < 59))
          for (const text of [1, 2]) {
            const layout = tableLayout({ width, height, insets, reactions: true });
            const grown = Math.min(text, TABLE_FONT_SCALE_MAX);
            for (const [stage, rooms] of [["play", [[layout.noteRoom.play]]], ["result", podium(layout).map((p) => [p.note, p.noteUnder])]] as const)
              for (const set of rooms.map((r) => setNote(said, r as [Rect, Rect], layout.scale, locale, text))) {
                const what = `${width}x${height} ${name}, ${stage}, text ×${text}: ${JSON.stringify(set.lines)} at ${set.fontSize}`;
                assert.deepEqual(set.lines.flatMap((l) => l.text.split(" · ")).filter(Boolean), parts, what);
                if (set.kind === "tableNote") continue;
                const box = noticeBox("tableNoteRow", layout.scale);
                const w = (face: "bold" | "regular", words: string) => faceWordsWidth(face, { size: set.fontSize * grown, tracking: box.tracking * grown, upper: false }, locale, words, "linear");
                const inner = set.room.w - 2 * (box.padX + 1) - box.fontSize - box.tracking - box.gap;
                for (const l of set.lines) assert.ok((l.title ? w("bold", `${l.title}  `) : 0) + w("regular", l.text) <= inner + 0.01, `${what} in ${inner}`);
                const over = noteRowH(set, layout.scale, text) - set.room.h;
                if (stage !== "result") continue;
                assert.ok(set.fontSize * grown >= box.fontSize * 0.89, `${what}: under nine tenths of its size`);
                // The smallest table has no system bar or cutout on any phone, and with one its players reach up to the head row.
                if (width > 568 || insets === INSETS["0/0"]) assert.ok(over < 2 * CLEAR.apart * layout.furniture + 0.01, `${what}: ${over} over its room, which keeps that much air`);
              }
          }
    });

  test("a short one is one line in the head row, and one a little long takes two of like length there", () => {
    const layout = tableLayout({ width: 844, height: 390, insets: { top: 0, bottom: 0, left: 0, right: 0 } });
    const { note, noteUnder } = podium(layout)[0];
    const short = setNote({ title: null, text: "Besi" }, [note, noteUnder], layout.scale, "it");
    assert.deepEqual([short.room, short.lines.length], [note, 1]);
    const two = setNote({ title: null, text: "Punti +12 · Hai giocato 3 smazzate" }, [note, noteUnder], layout.scale, "it");
    assert.deepEqual([two.room, two.lines.map((l) => l.text)], [note, ["Punti +12", "Hai giocato 3 smazzate"]]);
  });
});

test("without the key that takes the table on, a round's podium stands in the middle of its cloth, and no smaller", () => {
  const at = (layout: ReturnType<typeof tableLayout>, keyed: boolean) => podiumPlace(layout, clothOf(layout.rim), [1, 1, 1, 1], noteFrom(layout), keyed);
  for (const { width, height } of VIEWPORTS) {
    const layout = tableLayout({ width, height, insets: { top: 0, bottom: 0, left: 0, right: 0 } });
    const [alone, keyed] = [at(layout, false), at(layout, true)];
    assert.ok(alone.unit >= keyed.unit, `${width}x${height}: ${alone.unit} under ${keyed.unit}`);
    const cloth = clothOf(layout.rim);
    const floor = Math.min(cloth.y + cloth.h, height - layout.frame.surplus - layout.frame.bottomPad);
    const plates = alone.plates.map((p) => p.y + p.h);
    const top = Math.min(...alone.stands.flat().map(({ frame }) => frame.y));
    const under = floor - Math.max(...plates);
    assert.ok(under < (top - cloth.y) * 1.5 + 1, `${width}x${height}: ${under.toFixed(0)} free under it, ${(top - cloth.y).toFixed(0)} over it`);
  }
});
