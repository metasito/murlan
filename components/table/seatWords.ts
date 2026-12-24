// Where a seat's two lines of words stand, priced before they are drawn: `seats.tsx` draws them there and `tableRects`
// holds the table to it. JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { TABLE_FONT_SCALE_MAX } from "../../lib/tokens.ts";
import { keyScale, PARTNER_MARK, SEAT_COUNT, SEAT_LINE, seatNameSet, type SeatLine } from "../seatLayout.ts";
import type { Rect } from "../tableLayout.ts";
import { faceWordsWidth, noticeWidth, vacatedName, widestDigits, type NoticeContent, type NoticeLocale, type Pricing } from "./noticeWidth.ts";

/** Where a line `w` wide stands in its room: under its seat's middle wherever that fits. */
function seatLineAt(room: Pick<SeatLine, "left" | "right" | "centre">, w: number): { x: number; w: number } {
  const fit = Math.min(w, room.right - room.left);
  const x = room.centre === null ? room.left : Math.min(Math.max(room.centre - fit / 2, room.left), room.right - fit);
  return { x, w: fit };
}

interface Priced {
  rect: Rect;
  /** What the words need, however much of it the room holds. */
  need: number;
}

const placed = (line: SeatLine, need: number, h: number): Priced => {
  const { x, w } = seatLineAt(line, need);
  return { rect: { x, y: line.y - h / 2, w, h }, need };
};

/** The count's box: a seat's `last` card is said louder. */
export const seatCountBox = (last: boolean) => (last ? SEAT_COUNT.last : SEAT_COUNT);

/** What became of a seat: it passed, its player left, or is reconnecting with `seconds` of grace shown. */
export type SeatMarkState = { kind: "passed" } | { kind: "vacated" } | { kind: "reconnecting"; seconds: number };

/** What a seat's mark needs in `room`, which only a username in it is cut to. */
function markNeed(name: string, mark: SeatMarkState, room: number, u: number, locale: NoticeLocale, pricing: Pricing): number {
  const digits = (n: number) => (pricing === "snapped" ? widestDigits("reconnecting", u, String(n).length) : String(n));
  const content: NoticeContent =
    mark.kind === "passed"
      ? [{ runs: [{ run: "text:gameShared.passedLabel" }] }]
      : mark.kind === "vacated"
        ? [{ runs: [{ run: "text:game.seatLeft", slots: [vacatedName(name, locale, u, room)] }] }]
        : [{ runs: [{ run: "text:gameTable.seatReconnecting", slots: [digits(mark.seconds)] }] }];
  return noticeWidth(mark.kind, locale, u, content, pricing);
}

const textUnit = (scale: number, osFontScale: number) => keyScale(scale) * Math.min(osFontScale, TABLE_FONT_SCALE_MAX);

/** The room of a seat's name with its `mark` beside it on one line: what the mark leaves it, and half the line at least. */
export function roomBeside(line: SeatLine, name: string, mark: SeatMarkState | null, scale: number, locale: NoticeLocale, osFontScale = 1): SeatLine {
  if (line.centre !== null || mark === null) return line;
  const room = line.right - line.left - SEAT_COUNT.gap * keyScale(scale);
  const need = markNeed(name, mark, room, textUnit(scale, osFontScale), locale, "snapped");
  return { ...line, right: line.left + Math.max(room - need, room / 2) };
}

/** What the mark of a viewer's `partner` leaves their name, which it stands before. A partner sits opposite, whose line runs from its left end. */
export function besidePartner(line: SeatLine, partner: boolean, scale: number): SeatLine {
  return partner && line.centre === null ? { ...line, left: line.left + (PARTNER_MARK.w + PARTNER_MARK.gap) * keyScale(scale) } : line;
}

/** The least share of its size a name is set at before it is cut, and its least size. */
const NAME_LEAST = { share: 0.8, size: 10 };

/** A seat's name and the `size` it is set at, with the count of its `cards` beside it, or alone on null. A name longer than its room is set smaller, then cut; the count never is. */
export function seatNameRow(line: SeatLine, name: string, cards: number | null, scale: number, locale: NoticeLocale, osFontScale = 1, pricing: Pricing = "snapped"): Priced & { size: number } {
  const u = keyScale(scale);
  const { face, ...set } = seatNameSet(scale);
  const grown = Math.min(osFontScale, TABLE_FONT_SCALE_MAX);
  const count = cards === null ? 0 : (SEAT_COUNT.gap + seatCountBox(cards === 1).w) * u;
  const at = (size: number, price: Pricing) => faceWordsWidth(face, { ...set, size: size * grown }, locale, name, price);
  const least = Math.min(set.size, Math.max(NAME_LEAST.size, NAME_LEAST.share * set.size));
  const size = Math.max(least, Math.min(1, (line.right - line.left - count) / at(set.size, "snapped")) * set.size);
  return { ...placed(line, at(size, pricing) + count, SEAT_LINE.nameH * u), size };
}

/** The mark of the seat whose name is drawn at `named`: beside it at the top seat, centred under it at a side one, for as long as its own words keep to the room. What its price leaves blank may pass the edge. */
export function seatMarkRow(line: SeatLine, named: Rect, name: string, mark: SeatMarkState, scale: number, locale: NoticeLocale, osFontScale = 1, pricing: Pricing = "snapped"): Priced {
  const u = textUnit(scale, osFontScale);
  const h = SEAT_LINE.markH * keyScale(scale);
  if (line.centre === null) {
    const at = { ...line, left: named.x + named.w + SEAT_COUNT.gap * keyScale(scale), y: named.y + named.h / 2 };
    return placed(at, markNeed(name, mark, at.right - at.left, u, locale, pricing), h);
  }
  const room = line.right - line.left;
  const need = markNeed(name, mark, room, u, locale, pricing);
  const words = seatLineAt({ ...line, centre: named.x + named.w / 2 }, markNeed(name, mark, room, u, locale, "linear"));
  const w = Math.min(need, room);
  return { rect: { x: words.x + words.w / 2 - w / 2, y: line.y - h / 2, w, h }, need };
}
