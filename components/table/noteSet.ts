// Where a table note stands and how its words are set, so that none of them is ever cut.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import type { Rect } from "../tableLayout.ts";
import { TABLE_FONT_SCALE_MAX } from "../../lib/tokens.ts";
import { CLEAR, keyScale } from "../seatLayout.ts";
import { noticeBox, tableNoteKind, type NoticeBox } from "./noticeModel.ts";
import { faceWordsWidth, PLATE_BORDER, type NoticeLocale } from "./noticeWidth.ts";

/** The parts of a summary, which a second line breaks between. */
const APART = " · ";
/** A title in a row with its words. */
export const AFTER_TITLE = "  ";
/** Two lines stand closer than one keeps from the plate. */
const TWO_LEADING = 1.15;
/** The smallest the words are drawn, in points of the screen. */
export const NOTE_LEAST = 10;

export interface NoteLine {
  title: string | null;
  text: string;
}

export interface NoteSet {
  kind: "tableNote" | "tableNoteRow";
  room: Rect;
  /** One or two, for a row. */
  lines: NoteLine[];
  fontSize: number;
  lineHeight: number;
}

const leading = (lines: number, box: NoticeBox) => (lines > 1 ? TWO_LEADING : (box.lineHeight ?? box.fontSize) / box.fontSize);
const rowH = (lines: number, fontSize: number, box: NoticeBox, grown: number) => Math.max(box.minHeight ?? 0, lines * fontSize * leading(lines, box) * grown + 2 * (box.padY + PLATE_BORDER));

/** A row's words over two lines at each place they may break: between a summary's parts, or else between words. */
function broken({ title, text }: NoteLine): NoteLine[][] {
  const by = text.includes(APART) ? APART : " ";
  const parts = text.split(by);
  return parts.flatMap((_, i) => {
    if (i === 0) return title === null ? [] : [[{ title, text: "" }, { title: null, text }]];
    return [[{ title, text: parts.slice(0, i).join(by) }, { title: null, text: parts.slice(i).join(by) }]];
  });
}

/**
 * The first of `rooms` that holds the words at their full size, in one line or in two of like length; where none
 * does, the last, with the words as much smaller as they must be. At their least they are kept whole across, and lap
 * what stands under the room.
 */
export function setNote(words: NoteLine, rooms: readonly [Rect, ...Rect[]], scale: number, locale: NoticeLocale, osFontScale = 1): NoteSet {
  const grown = Math.min(osFontScale, TABLE_FONT_SCALE_MAX);
  const widthAt = (lines: NoteLine[], size: number) =>
    Math.max(
      ...lines.map(({ title, text }) => {
        const run = (face: "bold" | "regular", said: string) => faceWordsWidth(face, { size: size * grown, tracking: box.tracking * grown, upper: false, tabular: face === "bold" }, locale, said);
        return (title === null ? 0 : run("bold", text ? title + AFTER_TITLE : title)) + run("regular", text);
      })
    );
  const box = noticeBox("tableNoteRow", scale);
  const chrome = 2 * (box.padX + PLATE_BORDER) + box.fontSize + box.tracking + box.gap;
  const full = box.fontSize;
  const ways = [[words], ...broken(words)];
  const air = 2 * CLEAR.apart * keyScale(scale);
  for (const room of rooms) {
    if (tableNoteKind(room.h, scale) === "tableNote") {
      const stacked = noticeBox("tableNote", scale);
      return { kind: "tableNote", room, lines: [words], fontSize: stacked.fontSize, lineHeight: stacked.lineHeight ?? stacked.fontSize };
    }
    const across = Math.min(room.w, box.maxWidth ?? room.w) - chrome;
    const sizeOf = (lines: NoteLine[]) => {
      // One line may spend the air a room keeps round it.
      const tallest = (room.h + (lines.length === 1 ? air : 0) - 2 * (box.padY + PLATE_BORDER)) / (lines.length * leading(lines.length, box) * grown);
      return Math.min(full, tallest, (full * across) / widthAt(lines, full));
    };
    const largest = ways.reduce((a, b) => {
      const [now, other] = [sizeOf(a), sizeOf(b)];
      if (other !== now) return other > now ? b : a;
      return a.length > 1 && widthAt(b, full) < widthAt(a, full) ? b : a;
    });
    const size = sizeOf(largest);
    if (size >= full || room === rooms[rooms.length - 1]) {
      const least = NOTE_LEAST / grown;
      const narrowest = () => ways.reduce((a, b) => (widthAt(b, full) < widthAt(a, full) ? b : a));
      const best = size >= least ? largest : widthAt([words], least) <= across ? [words] : narrowest();
      const fontSize = Math.max(least, size);
      return { kind: "tableNoteRow", room, lines: best, fontSize, lineHeight: fontSize * leading(best.length, box) };
    }
  }
  throw new Error("a note with no room");
}

/** How high the row is drawn. */
export function noteRowH(set: NoteSet, scale: number, osFontScale = 1): number {
  return rowH(set.lines.length, set.fontSize, noticeBox("tableNoteRow", scale), Math.min(osFontScale, TABLE_FONT_SCALE_MAX));
}
