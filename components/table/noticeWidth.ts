// How wide a table notice is, before it renders: the measured runs (textMetrics.generated.ts) in the
// notice's own box (noticeModel.ts). An upper bound wherever the words exist only at render time.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { noticeBox, noticeRun, NOTICES, type NoticeBox, type NoticeKind, type NoticeRole } from "./noticeModel.ts";
import { TEXT_METRICS } from "./textMetrics.generated.ts";
import { tableFontSize } from "../cardFaceModel.ts";
import { actionBtnSize, KEY_ASPECT, KEY_BORDER, KEY_SUB_FS } from "../seatLayout.ts";

export type NoticeLocale = keyof typeof TEXT_METRICS.runs;

/** `${role}:${catalogue key}` as `TEXT_METRICS` names it, with the words each template slot is filled with. */
export type CatalogueRun = { run: string; slots?: readonly string[] };

/**
 * One child of a notice's plate, in drawing order: catalogue `runs` set as one text, or a `runtime`
 * run of words only render time knows, priced as `text` when the state has it and at the kind's bound when not.
 */
export type NoticePart =
  | { runs: readonly CatalogueRun[] }
  | { runtime: NoticeRole; text?: string }
  | { dot: true }
  | { icon: true };

export type NoticeContent = readonly NoticePart[];

interface Measured {
  face: keyof typeof TEXT_METRICS.faces;
  units: number;
  chars: number;
  fallback: readonly string[];
}

function glyphs(box: NoticeBox, role: NoticeRole, scale: number) {
  const run = noticeRun(box, role);
  const face = TEXT_METRICS.faces[run.face];
  const strong = role === "strong";
  const size = strong ? box.strongFontSize : box.fontSize;
  const tracking = strong ? box.strongTracking : box.tracking;
  const advances: Readonly<Record<string, number>> = face.advances;
  const digits: Readonly<Record<string, number>> = face.tabularDigits;
  return { upem: face.upem, widest: face.widestGlyph, digit: face.tabularDigit, digits, tabular: run.tabular, advances, upper: false, size, tracking };
}

/**
 * Where a renderer has no subpixel positioning (Chrome's Linux headless shell, hinted Linux
 * desktops) every glyph's advance lands on a whole pixel, up to the next one, so a glyph is priced
 * there: the linear advance alone undercounts that renderer.
 */
const snapped = (px: number): number => Math.ceil(px);

/**
 * What a run already shaped as one sum is priced per glyph for snapping: a whole pixel, the most a
 * glyph's advance can gain landing on the next one, since the sum no longer holds each advance.
 */
export const SNAP_PER_GLYPH = 1;

/**
 * `snapped` prices what a snapping renderer may draw; `linear` the same words at their linear
 * advances, which is what a renderer positioning by subpixel draws. A fallback glyph is its `TEXT_METRICS.fallbackEm` in both.
 */
export type Pricing = "snapped" | "linear";

const advance = (pricing: Pricing) => (pricing === "snapped" ? snapped : (px: number) => px);

/** Words shaped glyph by glyph, without kerning; a glyph the subset lacks is priced at the face's widest. */
export function wordsWidth(
  g: { upem: number; widest: number; advances: Readonly<Record<string, number>>; upper: boolean; size: number; tracking: number },
  locale: NoticeLocale,
  words: string,
  pricing: Pricing = "snapped"
): number {
  const chars = [...(g.upper ? words.toLocaleUpperCase(locale) : words)];
  const glyphs = chars.reduce((sum, ch) => sum + advance(pricing)(((g.advances[ch] ?? g.widest) / g.upem) * g.size), 0);
  return glyphs + chars.length * g.tracking;
}

/** `wordsWidth` in one of the notice faces, for words set outside a notice. */
export function faceWordsWidth(face: keyof typeof TEXT_METRICS.faces, set: { size: number; tracking: number; upper: boolean; tabular?: boolean }, locale: NoticeLocale, words: string, pricing: Pricing = "snapped"): number {
  const f = TEXT_METRICS.faces[face];
  const advances = set.tabular ? { ...f.advances, ...f.tabularDigits } : f.advances;
  return wordsWidth({ upem: f.upem, widest: f.widestGlyph, ...set, advances }, locale, words, pricing);
}

const KEY_LABEL_FS = 19;
/** The least air at each side of a key's label. */
const KEY_LABEL_AIR = 7;
/** The size of a key's one-line label: full, or smaller where the word would come nearer the key's sides than its air ("Vazhdo"). */
export function keyLabelSize(words: string, keyW: number, scale: number): number {
  const full = tableFontSize(KEY_LABEL_FS, scale);
  const wide = faceWordsWidth("title", { size: full, tracking: 0, upper: false }, "en", words, "linear");
  return Math.min(full, (full * (keyW - 2 * KEY_LABEL_AIR * scale)) / wide);
}

/** What stands under a key's label is read in a moment, on the smallest phone too. */
const KEY_SUB_FS_MIN = 12;
export const keySubSize = (scale: number): number => Math.max(KEY_SUB_FS_MIN, tableFontSize(KEY_SUB_FS, scale));

/** Close enough that a label and two such lines stand clear of the smallest key's edges. */
export const keySubLine = (scale: number): number => keySubSize(scale) * 1.1;

/** GIOCA's sub-label as the key sets it: the words in at most two lines of the key's width, or null where they would be clipped. */
export function keySub(words: string, scale: number, locale: NoticeLocale, keyW = actionBtnSize(scale) * KEY_ASPECT): string | null {
  const room = keyW - 2 * KEY_BORDER;
  const width = (s: string) => faceWordsWidth("regular", { size: keySubSize(scale), tracking: 0, upper: false }, locale, s);
  let lines = 1;
  let line = "";
  for (const word of words.split(" ")) {
    if (width(word) > room) return null;
    const next = line ? `${line} ${word}` : word;
    if (width(next) <= room) line = next;
    else [lines, line] = [lines + 1, word];
  }
  return lines <= 2 ? words : null;
}

function runtimeWidth(kind: NoticeKind, locale: NoticeLocale, box: NoticeBox, role: NoticeRole, scale: number, text: string | undefined, pricing: Pricing): number {
  const bound = box.runtime[role];
  if (!bound) throw new Error(`${kind} has no runtime ${role} run`);
  const g = glyphs(box, role, scale);
  if ("chars" in bound) {
    const chars = text === undefined ? undefined : [...text].slice(0, bound.chars);
    if (chars === undefined) return bound.chars * (advance(pricing)(((g.tabular ? g.digit : g.widest) / g.upem) * g.size) + g.tracking);
    return wordsWidth(g.tabular ? { ...g, advances: { ...g.advances, ...g.digits } } : g, locale, chars.join(""), pricing);
  }
  return Math.min(text === undefined ? Infinity : wordsWidth(g, locale, text, pricing), bound.maxWidth);
}

function runWidth(kind: NoticeKind, locale: NoticeLocale, box: NoticeBox, id: string, slots: readonly string[], scale: number, pricing: Pricing): number {
  const measured = (TEXT_METRICS.runs[locale] as Record<string, Record<string, Measured | undefined>>)[kind][id];
  if (!measured) throw new Error(`${locale} measures no "${id}" for ${kind}`);
  const role = id.slice(0, id.indexOf(":")) as NoticeRole;
  const g = glyphs(box, role, scale);
  const text =
    (measured.units / g.upem) * g.size +
    measured.fallback.reduce((sum, cp) => sum + (TEXT_METRICS.fallbackEm as Readonly<Record<string, number>>)[cp]! * g.size, 0) +
    measured.chars * (g.tracking + (pricing === "snapped" ? SNAP_PER_GLYPH : 0)) +
    slots.reduce((sum, words) => sum + wordsWidth(g, locale, words, pricing), 0);
  return text;
}

/** What the words and marks need, the plate's border and padding round them and a `gap` between: more than it may be wide where they are cut. */
export function noticeNeed(kind: NoticeKind, locale: NoticeLocale, scale: number, content: NoticeContent, pricing: Pricing = "snapped", room?: number): number {
  const box = noticeBox(kind, scale, room);
  const widths = content.map((part) =>
    "dot" in part
      ? box.dot
      : "icon" in part
        ? advance(pricing)(box.fontSize) + box.tracking
        : "runs" in part
          ? part.runs.reduce((sum, r) => sum + runWidth(kind, locale, box, r.run, r.slots ?? [], scale, pricing), 0)
          : runtimeWidth(kind, locale, box, part.runtime, scale, part.text, pricing)
  );
  const inner = widths.reduce((sum, w) => sum + w, 0) + box.gap * Math.max(0, widths.length - 1);
  return 2 * (box.padX + ("line" in NOTICES[kind] ? 0 : PLATE_BORDER)) + inner;
}

/** The plate's outer width. */
export function noticeWidth(kind: NoticeKind, locale: NoticeLocale, scale: number, content: NoticeContent, pricing: Pricing = "snapped", room?: number): number {
  return Math.min(noticeNeed(kind, locale, scale, content, pricing, room), noticeBox(kind, scale, room).maxWidth ?? Infinity);
}

/** The plate of the table's sentence in its `room`. */
export function sentencePlate(locale: NoticeLocale, scale: number, content: NoticeContent, pricing: Pricing = "snapped", room?: number): { w: number; h: number } {
  return { w: noticeWidth("turn", locale, scale, content, pricing, room), h: noticeBox("turn", scale, room).height ?? 0 };
}

/** `TableNotice`'s plate border, which `box-sizing` counts inside the width. */
export const PLATE_BORDER = 1;
