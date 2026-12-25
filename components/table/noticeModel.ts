// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { Font, Hold, Motion, motionMs, Radius, type NoticePalette } from "../../lib/tokens.ts";
import { cardScale, tableFontSize } from "../cardFaceModel.ts";
import { CHIP_H, SEAT_LINE, TOP_ROW_RADIUS } from "../seatLayout.ts";

export type NoticeShape = "pill" | "bar" | "chip" | "float";
export type NoticeTone = "neutral" | "lit" | "urgent" | "ok" | "bad" | "gold" | "quiet";
type ToneOf<S extends NoticeShape> = keyof (typeof NoticePalette)[S] & NoticeTone;

const FULL = "full";
const CHIP = { height: FULL, padX: 12, gapX: 6, radius: FULL, font: 13, weight: 600, tracking: 0.2 } as const;
const EXTRA_PILL = { ...CHIP, gapX: 7 } as const;
const PLATE = { minHeight: FULL, padX: 12, padY: 5, gapX: 7, radius: 12, font: 14, weight: 600, tracking: 0.2, leading: 1.25, maxWidth: 480, lines: 2 } as const;
const REJECT = { ...PLATE, padY: 4, font: 13, maxWidth: 300, lines: 5 } as const;
/** The corners of a slab one row tall. */
const ROW_RADIUS = 8;
const TOAST = { ...EXTRA_PILL, radius: ROW_RADIUS, maxWidth: PLATE.maxWidth } as const;

const MOCKUP = {
  ".chip": CHIP,
  ".floatchip": { ...CHIP, radius: ROW_RADIUS },
  // content-box: 18 px and its two 1 px edges
  ".cchip": { height: 20, padX: 10, gapX: 3, radius: FULL, font: 15, weight: 700, tracking: 0 },
  "#score": { padX: 10, gapX: 6, radius: 12, font: 9.5, weight: 700, tracking: 2 },
  "#n-reject": REJECT,
  "#n-toast": TOAST,
  // The mockup draws no table note: a two-line plate at the toast's width, or one row as wide as the strip lets it.
  "#n-note": PLATE,
  "#n-note-row": { ...PLATE, radius: ROW_RADIUS, maxWidth: 2 * TOAST.maxWidth, lines: 1 },
  "#n-empty": EXTRA_PILL,
} as const;
export type NoticeSelector = keyof typeof MOCKUP;

/** The table's sentence and the line under a seat's name, in points at scale 1. */
const LINES = {
  turn: { height: 43, padX: 12, gapX: 7, radius: TOP_ROW_RADIUS, font: 15, strongFont: 16, bold: true, lines: 2, leading: 1.1 },
  seat: { height: SEAT_LINE.markH, padX: 7, gapX: 0, radius: 5, font: 13, strongFont: 13, bold: false, lines: 1, leading: undefined },
} as const;

export const MOCKUP_STAGE_H = 402;
const RISE = 6;
const DOT = 6;

type Spec<S extends NoticeShape> = {
  shape: S;
  selector: NoticeSelector;
  tones: readonly ToneOf<S>[];
  /** Sized in the table's own points (`LINES`), with no plate border of its own. */
  line?: keyof typeof LINES;
};
export type NoticeSpec = { [S in NoticeShape]: Spec<S> }[NoticeShape];

export const NOTICES = {
  turn: { shape: "bar", selector: ".chip", tones: ["ok"], line: "turn" },
  passed: { shape: "bar", selector: ".chip", tones: ["quiet"], line: "seat" },
  away: { shape: "bar", selector: ".chip", tones: ["quiet"], line: "seat" },
  passFloat: { shape: "float", selector: ".floatchip", tones: ["neutral"] },
  rejectFloat: { shape: "float", selector: "#n-reject", tones: ["bad"] },
  errorToast: { shape: "float", selector: "#n-toast", tones: ["bad"] },
  tableNote: { shape: "float", selector: "#n-note", tones: ["neutral", "bad"] },
  tableNoteRow: { shape: "float", selector: "#n-note-row", tones: ["neutral", "bad"] },
  emptyHand: { shape: "pill", selector: "#n-empty", tones: ["gold"] },
} as const satisfies Record<string, NoticeSpec>;
export type NoticeKind = keyof typeof NOTICES;
export type KindTone<K extends NoticeKind> = (typeof NOTICES)[K]["tones"][number];

const at = (px: number, scale: number) => (px / cardScale(MOCKUP_STAGE_H)) * scale;
export const mockupPx = at;

export type NoticeBox = {
  height: number | undefined;
  minHeight: number | undefined;
  maxWidth: number | undefined;
  lines: number;
  lineHeight: number | undefined;
  padX: number;
  padY: number;
  gap: number;
  radius: number;
  fontSize: number;
  strongFontSize: number;
  bold: boolean;
  tracking: number;
  strongTracking: number;
  dot: number;
  runtime: Partial<Record<NoticeRole, RuntimeBound>>;
};

/** What bounds a run whose words only render time knows: its length, or the width the plate clips it to. */
export type RuntimeBound = { chars: number } | { maxWidth: number; lines: number; on: "plate" };
type RuntimePx = { chars: number } | "plate";

const RUNTIME: { [K in NoticeKind]?: Partial<Record<NoticeRole, RuntimePx>> } = {
  rejectFloat: { text: "plate" },
  errorToast: { text: "plate" },
  tableNote: { text: "plate", strong: "plate" },
  tableNoteRow: { text: "plate", strong: "plate" },
};

export function selectorBox(selector: NoticeSelector, scale: number): NoticeBox {
  const px = MOCKUP[selector];
  const tall = (h: number | typeof FULL) => (h === FULL ? CHIP_H(scale) : at(h, scale));
  const fontSize = tableFontSize(at(px.font, 1), scale);
  return {
    height: "height" in px ? tall(px.height) : undefined,
    minHeight: "minHeight" in px ? tall(px.minHeight) : undefined,
    maxWidth: "maxWidth" in px ? at(px.maxWidth, scale) : undefined,
    lines: "lines" in px ? px.lines : 1,
    lineHeight: "leading" in px ? fontSize * px.leading : undefined,
    padX: at(px.padX, scale),
    padY: "padY" in px ? at(px.padY, scale) : 0,
    gap: at(px.gapX, scale),
    radius: px.radius === FULL ? Radius.full : at(px.radius, scale),
    fontSize,
    strongFontSize: tableFontSize(at(px.font, 1), scale),
    bold: px.weight === 700,
    tracking: at(px.tracking, scale),
    strongTracking: at(px.tracking, scale),
    dot: at(DOT, scale),
    runtime: {},
  };
}

/** Under this much room, in points, the table's sentence takes a third line. */
const SENTENCE_NARROW = 118;
const SENTENCE_TALL = { height: 45.5, leading: 1 };

/** Under this much room, in points at scale 1, a refusal's words are a size smaller. */
const REFUSAL_NARROW = { room: 143, font: 12 } as const;

/** `room` is the width the table gives the plate, which it is held to whatever it holds. */
export function noticeBox(kind: NoticeKind, scale: number, room?: number): NoticeBox {
  const fitted = asLine(NOTICES[kind], selectorBox(NOTICES[kind].selector, scale), scale);
  const box = room === undefined ? fitted : { ...fitted, maxWidth: Math.min(room, fitted.maxWidth ?? room) };
  if (kind === "turn" && room !== undefined && room < SENTENCE_NARROW) Object.assign(box, { lines: 3, height: SENTENCE_TALL.height * scale, lineHeight: box.fontSize * SENTENCE_TALL.leading });
  if (kind === "rejectFloat" && room !== undefined && room < REFUSAL_NARROW.room * scale) {
    const fontSize = tableFontSize(at(REFUSAL_NARROW.font, 1), scale);
    Object.assign(box, { fontSize, strongFontSize: fontSize, lineHeight: fontSize * REJECT.leading });
  }
  const runtime: NoticeBox["runtime"] = {};
  for (const [role, bound] of Object.entries(RUNTIME[kind] ?? {}) as [NoticeRole, RuntimePx][]) {
    if (bound !== "plate") runtime[role] = bound;
    else if (box.maxWidth === undefined) throw new Error(`${kind} bounds its ${role} run by a plate with no maxWidth`);
    else runtime[role] = { maxWidth: box.maxWidth, lines: box.lines, on: "plate" };
  }
  return { ...box, runtime };
}

/** The table note's shape for a strip `stripH` tall: its title over words of up to two lines, or one row where those would not fit. */
export function tableNoteKind(stripH: number, scale: number): "tableNote" | "tableNoteRow" {
  const box = noticeBox("tableNote", scale);
  const stacked = 2 * box.padY + (1 + box.lines) * (box.lineHeight ?? box.fontSize);
  return stacked <= stripH ? "tableNote" : "tableNoteRow";
}

/** The least height a table note is drawn in: its one row. */
export function tableNoteRowH(scale: number): number {
  const box = noticeBox("tableNoteRow", scale);
  return 2 * (box.padY + 1) + (box.lineHeight ?? box.fontSize);
}

function asLine(spec: NoticeSpec, box: NoticeBox, scale: number): NoticeBox {
  if (!spec.line) return box;
  const px = LINES[spec.line];
  const fontSize = tableFontSize(px.font, scale);
  return {
    ...box,
    height: px.height * scale,
    lines: px.lines,
    lineHeight: px.leading && fontSize * px.leading,
    padX: px.padX * scale,
    gap: px.gapX * scale,
    radius: px.radius * scale,
    fontSize,
    strongFontSize: tableFontSize(px.strongFont, scale),
    bold: px.bold,
    tracking: 0,
    strongTracking: 0,
  };
}

export const NOTICE_FACES = {
  regular: { fontFamily: Font.tableSmall },
  bold: { fontFamily: Font.tableBold },
} as const;

export type NoticeRun = { face: keyof typeof NOTICE_FACES; tabular: boolean };

/** What a notice sets in a run of words: `NoticeText`'s plain and counted runs. */
export type NoticeRole = "text" | "strong";

export function noticeRun(box: NoticeBox, role: NoticeRole): NoticeRun {
  return { face: role === "strong" || box.bold ? "bold" : "regular", tabular: role === "strong" };
}

export function noticeRise(scale: number, reduceMotion: boolean): number {
  return reduceMotion ? 0 : at(RISE, scale);
}

export function noticeTiming(
  shape: NoticeShape,
  reduceMotion: boolean,
): { enter: number; hold: number | null; exit: number } {
  const fade: { enter: number; exit: number } = (reduceMotion ? Motion.reduced.mark : null) ?? Motion.mark;
  if (shape === "chip" || shape === "float" || shape === "bar") return { enter: fade.enter, hold: Hold.mark, exit: fade.exit };
  const ms = motionMs("notice", reduceMotion);
  return { enter: ms, hold: null, exit: ms };
}

export { playerLabel } from "../../lib/game/playerLabel.ts";
