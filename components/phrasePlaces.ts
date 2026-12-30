// Where what a seat says stands on the table: the room a phrase's bubble keeps to and the corner of it the
// bubble hugs, clear of everything `tableRects` names, a chosen card's whole lift included; and a reaction's
// place at its sender.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { CARD_H } from "./cardFaceModel.ts";
import { drawnFanBounds } from "./fanGeometry.ts";
import type { Align } from "./flexAlign.ts";
import { lapsKey, OWN_WORDS_OFF, ownWordsH, phraseSet, REACTION_LEAST } from "./phraseSet.ts";
import { figureReach, keyScale, pastPhone, SEAT_LINE, SEAT_SECONDS, type FlyDirection } from "./seatLayout.ts";
import { faceWordsWidth, type NoticeLocale } from "./table/noticeWidth.ts";
import { PODIUM } from "./table/roundPodiumModel.ts";
import { clothOf } from "./table/clothRect.ts";
import { PILE_TURN_OUT } from "./tableFrame.ts";
import { pileScale, type Rect, type TableLayout, type TableStage } from "./tableLayout.ts";
import { Spacing } from "../lib/tokens.ts";

export interface PhrasePlace {
  room: Rect;
  across: Align;
  down: Align;
  /** Where the speaker's name goes, for one whose seat does not say it. */
  named: "over" | null;
  /** The side of the bubble its tail leaves for the speaker; `room` leaves the tail its place. */
  tail: "left" | "right" | null;
  /** The bubble's own padding across and down, and what the OS text size may add to its words. */
  padX: number;
  padY: number;
  grows: number;
}

/** What the OS text size may add to a phrase, which starts larger than the table's other words. */
export const PHRASE_GROWS = 1.1;
/** How far a tilted card of the pile reaches over the pile's own height, at scale 1. */
const PILE_TILT_OUT = 3;
/** How far a bubble's tail stands out of it. */
export const PHRASE_TAIL = 6;

const BOARD_ORDER: readonly FlyDirection[] = ["bottom", "left", "top", "right"];

/** How far in from a side seat's middle its figure and its hand reach over the cloth. */
const sideIn = ({ scale }: Pick<TableLayout, "scale">) => Math.max(drawnFanBounds(scale).sideReach, figureReach(scale, "left").half) + Spacing.xs;
/** How far the pile reaches from its middle, up and down; a wide one, which alone comes near a side seat, lies smaller and turns its ends more. */
const pileHalf = (scale: number) => CARD_H(scale * pileScale(1)) / 2 + PILE_TILT_OUT * scale;
const wideHalf = (scale: number) => CARD_H(scale * pileScale(WIDE.cards)) / 2 + WIDE.tiltOut * scale;
const WIDE = { cards: 13, tiltOut: 4.2 };
const topHalf = ({ stands }: Pick<TableLayout, "stands">) => drawnFanBounds(stands.top).topW / 2 + Spacing.xs;

/** How far a tilted end card of the widest hand reaches out of the window the hand is drawn in, at most, in points of the furniture. */
const HAND_TILT = 6.5;
/** Which side of what the viewer says their hand is on: PASSA is on the other. */
const handSide = ({ buttons, anchors }: TableLayout) => (buttons.passa.x < anchors.bottom.x ? "right" : "left");
/** The corner over PASSA, between a side seat's marks and the first card of the hand, where no card of theirs ever rises, and a low one with the bare top of the key. */
function ownRoom(layout: TableLayout): Rect {
  const { anchors, buttons, frame, handWindow, furniture: u, scale, window } = layout;
  const y = anchors.left.y + (SEAT_LINE.side.mark + SEAT_LINE.markH / 2) * u + OWN_WORDS_OFF.over;
  const foot = Math.max(buttons.passa.y - OWN_WORDS_OFF.under, Math.min(buttons.passa.y + lapsKey(scale), y + ownWordsH(scale)));
  const [x0, x1] = handSide(layout) === "right" ? [frame.leftPad, handWindow.x - HAND_TILT * u] : [handWindow.x + handWindow.w + HAND_TILT * u, window.width - frame.rightPad];
  return { x: x0, y, w: x1 - x0, h: foot - y };
}

export function phrasePlace(layout: TableLayout, dir: FlyDirection, stage: TableStage): PhrasePlace {
  const { scale, window, frame, anchors, furniture: u } = layout;
  const gap = Spacing.xs;
  const { lineHeight, padY, name } = phraseSet(scale);
  const set = { padX: Spacing.sm, padY, grows: PHRASE_GROWS };

  if (stage === "board") {
    const { corners: { menu }, matchBoard: { box } } = layout;
    const x = menu.x + menu.w;
    const y = frame.tableTop;
    const column = (window.width - frame.rightPad - x) / BOARD_ORDER.length;
    return { room: { x: x + BOARD_ORDER.indexOf(dir) * column, y, w: column, h: box.y - y }, across: "center", down: "center", named: "over", tail: null, ...set, padX: Spacing.xs };
  }

  // Everybody stands on the cloth: beside it, two on either side of the table, each on their own.
  if (stage === "result") {
    const h = (2 * lineHeight + name.lineHeight) * PHRASE_GROWS + 2 * padY;
    const cloth = clothOf(layout.rim);
    const kept = PODIUM.edge.x * u - gap;
    const onLeft = dir === "left" || dir === "bottom";
    const y = (onLeft ? layout.chipsBottom : Math.max(layout.chipsBottom, layout.sentence.y + layout.sentence.h)) + gap;
    const [x0, x1] = onLeft ? [frame.leftPad + gap, cloth.x + kept] : [cloth.x + cloth.w - kept, window.width - frame.rightPad - gap];
    return { room: { x: x0, y: dir === "left" || dir === "top" ? y : y + h, w: x1 - x0, h }, across: "center", down: "center", named: "over", tail: null, ...set };
  }

  // The cloth over the pile. Its lowest line is the side seats', up to the table's middle under the top seat's hand; the top seat's phrase has what is over that, beside its hand.
  if (dir !== "bottom") {
    const lineH = lineHeight * PHRASE_GROWS + 2 * padY;
    const sidesY = anchors.pile.y - pileHalf(scale) - Spacing.xxs - lineH;
    const topY = layout.topRow.y + layout.topRow.h + Spacing.xxs;
    const inboard = sideIn(layout) + PHRASE_TAIL;
    const mid = anchors.top.x;
    if (dir === "top") {
      const x = anchors.left.x + inboard;
      return { room: { x, y: topY, w: mid - topHalf(layout) - PHRASE_TAIL - x, h: sidesY - Spacing.xxs - topY }, across: "flex-end", down: "flex-start", named: null, tail: "right", ...set };
    }
    const w = mid - gap - anchors.left.x - inboard;
    return dir === "left"
      ? { room: { x: anchors.left.x + inboard, y: sidesY, w, h: lineH }, across: "flex-start", down: "center", named: null, tail: "left", ...set }
      : { room: { x: anchors.right.x - inboard - w, y: sidesY, w, h: lineH }, across: "flex-end", down: "center", named: null, tail: "right", ...set };
  }

  // Across from the name of the seat at the foot of a table only watched.
  if (layout.watched) {
    const { at } = layout.watched;
    const h = lineHeight * PHRASE_GROWS + 2 * padY;
    const x = layout.rim.x + frame.pad;
    return { room: { x, y: at.y + (at.h - h) / 2, w: at.x - SEAT_SECONDS.out * u - PHRASE_TAIL - x, h }, across: "flex-end", down: "center", named: null, tail: "right", ...set };
  }

  // One line stands clear of PASSA; two stand in a low corner by the air round them, over the key's bare top.
  const room = ownRoom(layout);
  const air = Math.max(0, Math.min(padY, (room.h - 2 * lineHeight) / 2));
  return { room, across: handSide(layout) === "right" ? "flex-end" : "flex-start", down: room.y + room.h > layout.buttons.passa.y ? "flex-start" : "center", named: null, tail: null, padX: Spacing.xs, padY: air, grows: 1 };
}

/** `words` in lines no wider than `w`, broken between words only, and how wide each is. */
function linesIn(words: string, w: number, width: (words: string) => number): number[] {
  const lines: string[] = [];
  for (const word of words.split(" ")) {
    const longer = lines.length > 0 ? `${lines.at(-1)} ${word}` : null;
    if (longer !== null && width(longer) <= w) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines.map(width);
}

/** The padding `words` stand in across their bubble: every bubble's own, but where a tight corner would break them once more for it. */
export function phrasePadX({ room, padX }: PhrasePlace, fontSize: number, locale: NoticeLocale, words: string): number {
  const width = (said: string) => faceWordsWidth("regular", { size: fontSize, tracking: 0, upper: false }, locale, said, "snapped");
  const [tight, airy] = [padX, Spacing.sm].map((pad) => linesIn(words, room.w - 2 * pad, width));
  return airy.length === tight.length && Math.max(...airy) <= room.w - 2 * Spacing.sm ? Spacing.sm : padX;
}

export interface ReactionPlace {
  x: number;
  y: number;
  size: number;
  /** Where the sender's name goes, for one whose seat does not say it. */
  named: "under" | null;
  /** The way it comes from its sender, as a share of its size. */
  from: { x: number; y: number };
}

/** Where there is less room: the share it takes of the frame it pops off, and of the cloth between a side seat and the top one's hand, but `REACTION_LEAST` at the table. */
const REACTION = { size: 48, name: 18, ofStand: 0.52, ofCloth: 0.32 };
/** A reaction's middle in from the right end of its sender's frame on the podium and down from its top: off the shoulder, clear of the face. */
const OFF_SHOULDER = { x: 6, y: 12 };
const FROM = { bottom: { x: 0, y: 0.3 }, top: { x: 0.3, y: -0.1 }, left: { x: -0.3, y: 0 }, right: { x: 0.3, y: 0 } } as const satisfies Record<FlyDirection, object>;

/** Where a seat's reaction shows: at its sender, on the side of them the table is. `stand` is their frame on the round's podium, while they stand there. */
export function reactionPlace(layout: TableLayout, dir: FlyDirection, stage: TableStage, stand?: Rect): ReactionPlace {
  const { scale, anchors, topRow } = layout;
  const leftX = anchors.left.x + sideIn(layout);
  const reach = wideHalf(scale) + Spacing.xxs;
  const most = Math.max(REACTION_LEAST, Math.min(REACTION.size * pastPhone(scale), REACTION.ofCloth * (anchors.top.x - topHalf(layout) - leftX)));
  // Level with the face, or over the widest pile where that comes this far, and there no taller than keeps it beside the medal and leaves a line of the top seat's its place: whichever leaves it larger.
  const between = anchors.pile.x - layout.frame.fieldRoomW / 2 - PILE_TURN_OUT - leftX;
  const top = phrasePlace(layout, "top", "play").room;
  const { lineHeight, padY } = phraseSet(scale);
  const over = Math.min(most, 2 * (anchors.pile.y - wideHalf(scale) - anchors.left.y) + layout.seats.left.h, anchors.pile.y - reach - top.y - lineHeight - 2 * padY - Spacing.xxs);
  const beside = between > most || between > Math.max(REACTION_LEAST, over);
  const size = beside ? Math.min(most, between) : Math.max(REACTION_LEAST, over);
  if (stage === "board") {
    const { room } = phrasePlace(layout, dir, stage);
    const fits = Math.min(size, room.h - REACTION.name);
    return { x: room.x + (room.w - fits) / 2, y: room.y + (room.h - REACTION.name - fits) / 2, size: fits, named: "under", from: FROM.bottom };
  }
  if (stand) {
    const u = keyScale(scale);
    const fits = Math.min(size, REACTION.ofStand * stand.w);
    return { x: stand.x + stand.w - OFF_SHOULDER.x * u - fits / 2, y: stand.y + OFF_SHOULDER.y * u - fits / 2, size: fits, named: null, from: FROM.bottom };
  }
  if (dir === "bottom") {
    if (layout.watched) {
      const { at } = layout.watched;
      return { x: at.x - SEAT_SECONDS.out * layout.furniture - Spacing.xs - size, y: at.y + (at.h - size) / 2, size, named: null, from: FROM.top };
    }
    const room = ownRoom(layout);
    const fits = Math.max(REACTION_LEAST, Math.min(size, room.h));
    return { x: handSide(layout) === "right" ? room.x + room.w - fits : room.x, y: room.y + Math.max(0, room.h - fits), size: fits, named: null, from: FROM.bottom };
  }
  const level = beside ? anchors.left.y - size / 2 : Math.min(anchors.left.y - size / 2, anchors.pile.y - wideHalf(scale) - size);
  // The right seat's stands under the table's sentence, and is smaller where that leaves it less over the pile.
  const said = layout.sentence.y + layout.sentence.h + 1;
  const rightSize = beside ? size : Math.max(REACTION_LEAST, Math.min(size, anchors.pile.y - reach - said));
  // The top seat's ends over what a side seat says.
  const topSize = Math.max(REACTION_LEAST, Math.min(size, phrasePlace(layout, "left", stage).room.y - topRow.y - topRow.h));
  const at = {
    top: { x: anchors.top.x - topHalf(layout) - topSize, y: topRow.y + topRow.h },
    left: { x: leftX, y: level },
    right: { x: anchors.right.x - sideIn(layout) - rightSize, y: Math.max(level, said) },
  }[dir];
  return { ...at, size: { top: topSize, left: size, right: rightSize }[dir], named: null, from: FROM[dir] };
}
