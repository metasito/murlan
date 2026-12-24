// Where a seat's two lines of words stand, priced before they are drawn: `seats.tsx` draws them there and `tableRects`
// holds the table to it. JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { TABLE_FONT_SCALE_MAX } from "../../lib/tokens.ts";
import { keyScale, SEAT_COUNT, SEAT_LINE, seatNameSet, type SeatLine } from "../seatLayout.ts";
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

/** The count's box for a seat holding `cards`: its last one is said louder. */
export const seatCountBox = (cards: number) => (cards === 1 ? SEAT_COUNT.last : SEAT_COUNT);

/** A seat's name, with the count of its `cards` beside it, or alone on null. A name longer than its room is cut; the count never is. */
export function seatNameRow(line: SeatLine, name: string, cards: number | null, scale: number, locale: NoticeLocale, osFontScale = 1, pricing: Pricing = "snapped"): Priced {
  const u = keyScale(scale);
  const { face, ...set } = seatNameSet(scale);
  const words = faceWordsWidth(face, { ...set, size: set.size * Math.min(osFontScale, TABLE_FONT_SCALE_MAX) }, locale, name, pricing);
  return placed(line, words + (cards === null ? 0 : (SEAT_COUNT.gap + seatCountBox(cards).w) * u), SEAT_LINE.nameH * u);
}

/** What became of a seat: it passed, its player left, or is reconnecting with `seconds` of grace shown. */
export type SeatMarkState = { kind: "passed" } | { kind: "vacated" } | { kind: "reconnecting"; seconds: number };

/** The mark of the seat whose name is drawn at `named`. A side seat's is centred under it, for as long as its own words keep to the room: what its price leaves blank may pass the edge. */
export function seatMarkRow(line: SeatLine, named: Rect, name: string, mark: SeatMarkState, scale: number, locale: NoticeLocale, osFontScale = 1, pricing: Pricing = "snapped"): Priced {
  const u = keyScale(scale) * Math.min(osFontScale, TABLE_FONT_SCALE_MAX);
  const wide = (as: Pricing) => {
    const digits = (n: number) => (as === "snapped" ? widestDigits("reconnecting", u, String(n).length) : String(n));
    const content: NoticeContent =
      mark.kind === "passed"
        ? [{ runs: [{ run: "text:gameShared.passedLabel" }] }]
        : mark.kind === "vacated"
          ? [{ runs: [{ run: "text:game.seatLeft", slots: [vacatedName(name, locale, u, line.right - line.left)] }] }]
          : [{ runs: [{ run: "text:gameTable.seatReconnecting", slots: [digits(mark.seconds)] }] }];
    return noticeWidth(mark.kind, locale, u, content, as);
  };
  const need = wide(pricing);
  const h = SEAT_LINE.markH * keyScale(scale);
  if (line.centre === null) {
    const left = named.x + named.w + SEAT_COUNT.gap * keyScale(scale);
    return placed(left + need <= line.right ? { ...line, left, y: named.y + named.h / 2 } : line, need, h);
  }
  const words = seatLineAt({ ...line, centre: named.x + named.w / 2 }, wide("linear"));
  const w = Math.min(need, line.right - line.left);
  return { rect: { x: words.x + words.w / 2 - w / 2, y: line.y - h / 2, w, h }, need };
}
