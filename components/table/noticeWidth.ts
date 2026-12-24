// How wide a table notice is, before it renders: the measured runs (textMetrics.generated.ts) in the
// notice's own box (noticeModel.ts). An upper bound wherever the words exist only at render time.
//
// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".

import { BADGE, BAR_NAME, barCards, mockupPx, noticeBox, noticeRun, NOTICE_KEY, NOTICES, panelLine, panelParts, RESULT_MEDAL, VOTE_GLYPH, type NoticeBox, type NoticeKind, type NoticeRole } from "./noticeModel.ts";
import { IconSize, TABLE_FONT_SCALE_MAX } from "../../lib/tokens.ts";
import { TEXT_METRICS } from "./textMetrics.generated.ts";
import { tableFontSize } from "../cardFaceModel.ts";
import { SEATS_MAX } from "../../shared/seats.ts";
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
  | { icon: true }
  /** The last play in the bar: how many cards, and what it is called. */
  | { play: { cards: number; name: string } };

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
  const line = role === "main" || role === "sub" || role === "hint" ? panelLine(role, scale) : null;
  const size = line ? line.fontSize : strong ? box.strongFontSize : box.fontSize;
  const tracking = line ? line.tracking : role === "badge" ? mockupPx(BADGE.tracking, scale) : role === "key" ? mockupPx(NOTICE_KEY.tracking, scale) : strong ? box.strongTracking : box.tracking;
  const advances: Readonly<Record<string, number>> = face.advances;
  const digits: Readonly<Record<string, number>> = face.tabularDigits;
  return { upem: face.upem, widest: face.widestGlyph, digit: face.tabularDigit, digits, tabular: run.tabular, advances, upper: run.upper, size, tracking };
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

/** GIOCA's sub-label as the key sets it: the words in at most two lines of the key's width, or null where they would be clipped. */
export function keySub(words: string, scale: number, locale: NoticeLocale): string | null {
  const room = actionBtnSize(scale) * KEY_ASPECT - 2 * KEY_BORDER;
  const width = (s: string) => faceWordsWidth("regular", { size: tableFontSize(KEY_SUB_FS, scale), tracking: 0, upper: false }, locale, s);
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
  return role === "key" ? text + 2 * mockupPx(NOTICE_KEY.padX, scale) : text;
}

/**
 * The widest `count` digits a notice's words may read in its own face, where a run set without
 * tabular figures changes width as it ticks and is priced at its widest.
 */
export function widestDigits(kind: NoticeKind, scale: number, count: number): string {
  const { advances, digits, tabular } = glyphs(noticeBox(kind, scale), "text", scale);
  const drawn = tabular ? digits : advances;
  return [..."0123456789"].reduce((a, b) => (drawn[b]! > drawn[a]! ? b : a)).repeat(count);
}

/** What the words and marks need, the plate's border and padding round them and a `gap` between: more than it may be wide where they are cut. */
export function noticeNeed(kind: NoticeKind, locale: NoticeLocale, scale: number, content: NoticeContent, pricing: Pricing = "snapped", room?: number): number {
  const box = noticeBox(kind, scale, room);
  const widths = content.map((part) =>
    "dot" in part
      ? box.dot
      : "icon" in part
        ? advance(pricing)(box.fontSize) + box.tracking
        : "play" in part
          ? (lastPlayFit(part.play, room ?? Infinity, scale, locale, 1, pricing)?.w ?? 0)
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

export interface LastPlayFit {
  cards: "all" | "ends" | "none";
  /** The name as it is set, a line each. */
  lines: readonly string[];
  size: number;
  w: number;
}

/** `words` in at most `lines` lines no wider than `room`, or null. */
function wrapped(words: string, lines: number, room: number, width: (s: string) => number): string[] | null {
  const out: string[] = [];
  for (const word of words.split(" ")) {
    const last = out[out.length - 1];
    if (last !== undefined && width(`${last} ${word}`) <= room) out[out.length - 1] = `${last} ${word}`;
    else out.push(word);
  }
  return out.length <= lines && out.every((line) => width(line) <= room) ? out : null;
}

/** The last play in a half `room` wide, at the player's text size: its name whole before its cards, both as large as they fit, or null where not even the name does. `pricing` prices the width of what stands there, never what does. */
export function lastPlayFit(play: { cards: number; name: string }, room: number, scale: number, locale: NoticeLocale, osFontScale: number, pricing: Pricing = "snapped"): LastPlayFit | null {
  const box = noticeBox("hudCombo", scale);
  const strong = glyphs(box, "strong", scale);
  const face = { ...strong, advances: { ...strong.advances, ...strong.digits } };
  const inner = room - 2 * box.padX;
  const sets = BAR_NAME.map((type) => {
    const size = tableFontSize(type.font, scale);
    const width = (as: Pricing) => (s: string) => wordsWidth({ ...face, size: size * Math.min(osFontScale, TABLE_FONT_SCALE_MAX) }, locale, s, as);
    return { ...type, size, width: width("snapped"), priced: width(pricing) };
  });
  const cards = barCards(play.cards, scale);
  const drawn = cards.filter((c) => c.shown !== "none");
  for (const [set, of] of [...sets.map((set) => [set, drawn] as const), ...sets.map((set) => [set, cards.slice(-1)] as const)]) {
    for (const { shown, w } of of) {
      const beside = shown === "none" ? 0 : w + box.gap;
      const lines = wrapped(play.name, set.lines, inner - beside, set.width);
      if (lines) return { cards: shown, lines, size: set.size, w: beside + Math.max(...lines.map(set.priced)) };
    }
  }
  return null;
}

/** `TableNotice`'s plate border, which `box-sizing` counts inside the width. */
export const PLATE_BORDER = 1;

/** The widest the round's result may be drawn, with its "tap to continue" where the viewer moves the table on. */
function resultWidth(locale: NoticeLocale, scale: number, continues: boolean, pricing: Pricing): number {
  const box = noticeBox("roundResult", scale);
  const run = (id: string) => runWidth("roundResult", locale, box, id, [], scale, pricing);
  const points = runtimeWidth("roundResult", locale, box, "strong", scale, undefined, pricing);
  const headline = run("main:gameTable.roundFinished") + Math.max(...[1, 2, 3, 4].map((n) => run(`main:result.position${n}`)));
  const words = continues ? Math.max(headline, run("hint:gameShared.startReasonDismiss")) : headline;
  const cells = ["hint:gameTable.roundPoints", "hint:gameTable.roundTotal"].reduce((sum, id) => sum + Math.max(points, run(id)), 0);
  return 2 * (box.padX + PLATE_BORDER) + mockupPx(RESULT_MEDAL, scale) + words + cells + 2 * PLATE_BORDER + 5 * box.gap;
}

/** The widest the next round's vote may be drawn, cast or not. */
function voteWidth(locale: NoticeLocale, scale: number, pricing: Pricing): number {
  const box = noticeBox("roundVote", scale);
  const run = (id: string, slots: string[]) => runWidth("roundVote", locale, box, id, slots, scale, pricing);
  const badge = runtimeWidth("roundVote", locale, box, "badge", scale, undefined, pricing) + 2 * mockupPx(BADGE.padX, scale);
  const cast = run("text:roundOverOverlay.nextRoundWaiting", [`${SEATS_MAX}`, `${SEATS_MAX}`]);
  const open = run("text:result.nextRound", []) + box.gap + badge;
  return 2 * (box.padX + PLATE_BORDER) + mockupPx(IconSize[VOTE_GLYPH], scale) + box.gap + Math.max(cast, open);
}

/** What a round's ending lays out between the pile and the hand: the result, then online the vote beside it. */
export function roundRowWidth(locale: NoticeLocale, scale: number, vote: boolean, pricing: Pricing = "snapped"): number {
  const result = resultWidth(locale, scale, !vote, pricing);
  return vote ? result + panelParts(scale).rowGap + voteWidth(locale, scale, pricing) : result;
}

/** The scale that row is drawn at: the table's, or what fits its room. */
export function roundRowScale(locale: NoticeLocale, scale: number, room: number, vote: boolean): number {
  return scale * Math.min(1, room / roundRowWidth(locale, scale, vote));
}

/** The username a vacated badge names: whole where the badge fits `room` at snapped advances, else cut to fit, with an ellipsis. */
export function vacatedName(username: string, locale: NoticeLocale, scale: number, room: number): string {
  const fits = (name: string) => noticeWidth("vacated", locale, scale, [{ runs: [{ run: "text:game.seatLeft", slots: [name] }] }]) <= room;
  if (fits(username)) return username;
  const chars = [...username];
  let n = chars.length - 1;
  while (n > 0 && !fits(`${chars.slice(0, n).join("")}…`)) n--;
  return `${chars.slice(0, n).join("")}…`;
}
