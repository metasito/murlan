// What comes up over the resting table, in window points as it is drawn at its largest: what a seat says,
// its held hand at its widest, a chosen card and the open tray. `tableRects` names the rest.

import { handCardSize } from "../../components/cardFaceModel.ts";
import { fanCorners, REST, type HandPose } from "../../components/fanGeometry.ts";
import { aligned } from "../../components/flexAlign.ts";
import { layoutHandRow } from "../../components/handLayout.ts";
import { PHRASE_TAIL, phrasePadX, phrasePlace } from "../../components/phrasePlaces.ts";
import { phraseSet } from "../../components/phraseSet.ts";
import { KEY_BORDER, type FlyDirection, type OpponentSide } from "../../components/seatLayout.ts";
import { faceWordsWidth, keyLabelSize, keySubLine, keySubSize, type NoticeLocale } from "../../components/table/noticeWidth.ts";
import type { Rect, TableLayout, TableStage } from "../../components/tableLayout.ts";
import { trayPlace } from "../../components/trayPlace.ts";
import { Spacing } from "../../lib/tokens.ts";
import { SUPPORTED_LOCALES, translate } from "../../shared/i18n.ts";
import { PHRASES, type Phrase } from "../../shared/reactions.ts";

function cover(points: readonly (readonly [number, number])[]): Rect {
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
const around = (rects: readonly Rect[]): Rect => cover(rects.flatMap((r) => [[r.x, r.y], [r.x + r.w, r.y + r.h]] as const));

export interface Bubble {
  box: Rect;
  lines: number;
  room: Rect;
  breaksAWord: boolean;
}

/** One phrase's bubble in its room: broken between words only, and hugging its corner. `largest` is the OS text at the most the table allows. */
export function phraseBubble(layout: TableLayout, dir: FlyDirection, stage: TableStage, phrase: Phrase, locale: NoticeLocale, o: { largest?: boolean; watching?: boolean } = {}): Bubble {
  const place = phrasePlace(layout, dir, stage, o.watching ?? false);
  const { room, across, down, named, padY, grows } = place;
  const set = phraseSet(layout.scale);
  const padX = grows === 1 ? phrasePadX(place, set.fontSize, locale, translate(locale, `reactionLayer.phrase.${phrase}`)) : place.padX;
  const grown = o.largest ? grows : 1;
  const width = (words: string) => faceWordsWidth("regular", { size: set.fontSize * grown, tracking: 0, upper: false }, locale, words, o.largest ? "linear" : "snapped");
  const lines = [""];
  for (const word of translate(locale, `reactionLayer.phrase.${phrase}`).split(" ")) {
    const last = lines[lines.length - 1];
    const next = last ? `${last} ${word}` : word;
    if (!last || width(next) <= room.w - 2 * padX) lines[lines.length - 1] = next;
    else lines.push(word);
  }
  const w = Math.max(...lines.map(width)) + 2 * padX;
  const h = (lines.length * set.lineHeight + (named ? set.name.lineHeight : 0)) * grown + 2 * padY;
  return { box: { x: aligned(across, room.x, room.w, w), y: aligned(down, room.y, room.h, h), w, h }, lines: lines.length, room, breaksAWord: w > room.w + 1e-6 };
}

/** Where PASSA's word begins, under its bare top: its capitals, over the line under it. */
export function passaWord({ buttons: { passa }, scale }: TableLayout, locale: NoticeLocale): number {
  const size = keyLabelSize(translate(locale, "gameTable.passLabel"), passa.w, scale);
  const under = translate(locale, "gameTable.passStands");
  const wide = faceWordsWidth("regular", { size: keySubSize(scale), tracking: 0, upper: false }, locale, under);
  const words = LINE * size + Spacing.xxs + Math.ceil(wide / (passa.w - 2 * KEY_BORDER)) * keySubLine(scale);
  return passa.y + (passa.h - words) / 2 + ((LINE - CAPS) / 2) * size;
}
/** Of the keys' type: a line's height and its capitals', in its own size. */
const [LINE, CAPS] = [1.2, 0.72];

/** The most a seat's phrase takes, whichever it is and in whichever language, its tail included. */
export function phraseRect(layout: TableLayout, dir: FlyDirection, stage: TableStage = "play", watching = false): Rect {
  const { tail } = phrasePlace(layout, dir, stage, watching);
  const all = around(SUPPORTED_LOCALES.flatMap((locale) => PHRASES.map((phrase) => phraseBubble(layout, dir, stage, phrase, locale, { watching }).box)));
  return { ...all, x: all.x - (tail === "left" ? PHRASE_TAIL : 0), w: all.w + (tail ? PHRASE_TAIL : 0) };
}

const POSES: readonly HandPose[] = [REST, { lift: 1, low: 0 }, { lift: 0, low: 1 }];
/** A seat's held hand of `cards`, in every pose it rests in or passes through; without a count, of every hand the table deals. */
export function heldRect(layout: TableLayout, side: OpponentSide, cards?: number): Rect {
  const counts = cards === undefined ? Array.from({ length: 18 }, (_, i) => i + 1) : [cards];
  const { x, y } = layout.anchors.pile;
  const corners = POSES.flatMap((pose) => counts.flatMap((n) => fanCorners(layout.seatPoint(side), side, n, layout.stands[side], pose).flat()));
  return cover(corners.map(([dx, dy]) => [x + dx, y + dy] as const));
}

/** What a chosen card of the viewer's hand of `cards` may take over the hand at rest: the whole row's width, from as high as one rises to the highest card's top. */
export function chosenRect(layout: TableLayout, cards: number): Rect {
  const { anchors, frame, handCeiling, handRaise, handWindow, handZone, scale } = layout;
  const { reach, lift, width, tiltOverhang } = layoutHandRow({
    ids: Array.from({ length: cards }, (_, i) => String(i)),
    size: handCardSize(scale, true, false),
    roomW: frame.handRoomW,
    availW: handWindow.w,
    ceiling: handCeiling,
    raise: handRaise,
  });
  const w = Math.min(width + 2 * tiltOverhang, handWindow.w);
  return { x: anchors.bottom.x - w / 2, y: handZone.y + handZone.h - reach - lift, w, h: lift };
}

/** The open tray's two parts, beside its key and under it. */
export function trayRect(layout: TableLayout, locale: NoticeLocale): Rect {
  return trayPlace(layout, locale).box;
}
