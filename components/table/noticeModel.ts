// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { Font, Hold, type IconStep, Motion, motionMs, Radius, type NoticePalette } from "../../lib/tokens.ts";
import { cardScale, tableFontSize } from "../cardFaceModel.ts";
import { CHIP_H, SEAT_LINE, TOP_ROW_RADIUS } from "../seatLayout.ts";
import { USERNAME_MAX } from "../../shared/username.ts";
import { CLOCK_CEILING_MS, clockDigits } from "../../shared/clock.ts";
import { SEATS_MAX } from "../../shared/seats.ts";

export type NoticeShape = "pill" | "bar" | "chip" | "float" | "panel";
export type NoticeTone = "neutral" | "lit" | "urgent" | "ok" | "bad" | "solid" | "gold" | "quiet";
type ToneOf<S extends NoticeShape> = keyof (typeof NoticePalette)[S] & NoticeTone;

const FULL = "full";
const CHIP = { height: FULL, padX: 12, gapX: 6, radius: FULL, font: 13, weight: 600, tracking: 0.2 } as const;
const EXTRA_PILL = { ...CHIP, gapX: 7 } as const;
const PLATE = { minHeight: FULL, padX: 12, padY: 5, gapX: 7, radius: 12, font: 14, weight: 600, tracking: 0.2, leading: 1.25, maxWidth: 480, lines: 2 } as const;
const REJECT = { ...PLATE, padY: 4, font: 13, maxWidth: 300, lines: 5 } as const;
const TOAST = { ...EXTRA_PILL, maxWidth: PLATE.maxWidth } as const;

const MOCKUP = {
  ".chip": CHIP,
  ".floatchip": CHIP,
  // content-box: 18 px and its two 1 px edges
  ".cchip": { height: 20, padX: 10, gapX: 3, radius: FULL, font: 15, weight: 700, tracking: 0 },
  "#score": { padX: 10, gapX: 6, radius: 12, font: 9.5, weight: 700, tracking: 2 },
  "#panel": { padX: 10, padY: 10, gapX: 6, radius: 12, font: 15, weight: 700, tracking: 0.3, width: 280 },
  "#n-offline": EXTRA_PILL,
  "#n-reject": REJECT,
  "#n-toast": TOAST,
  // The mockup draws no table note: a two-line plate at the toast's width, or one row as wide as the strip lets it.
  "#n-note": PLATE,
  "#n-note-row": { ...PLATE, maxWidth: 2 * TOAST.maxWidth, lines: 1 },
  "#n-empty": EXTRA_PILL,
  "#n-vote": EXTRA_PILL,
} as const;
export type NoticeSelector = keyof typeof MOCKUP;

/** The table's sentence and the line under a seat's name, in points at scale 1. */
const LINES = {
  turn: { height: 36, padX: 12, gapX: 7, radius: TOP_ROW_RADIUS, font: 15, strongFont: 16, bold: true, lines: 2, leading: 1.1 },
  seat: { height: SEAT_LINE.markH, padX: 7, gapX: 0, radius: 5, font: 13, strongFont: 13, bold: false, lines: 1, leading: undefined },
} as const;

/** The turn pill's Riprova key, `#turn u` in the mockup's px. */
export const NOTICE_KEY = { padX: 7, padY: 3, radius: 8, tracking: 1 } as const;

export const MOCKUP_STAGE_H = 402;
const RISE = 6;
const DOT = 6;

type Spec<S extends NoticeShape> = {
  shape: S;
  selector: NoticeSelector;
  tones: readonly ToneOf<S>[];
  /** Sized in the table's own points (`LINES`), with no plate border of its own. */
  line?: keyof typeof LINES;
  /** One row on the bare cloth, as wide as its words, in place of the panel's stack. */
  strip?: true;
};
export type NoticeSpec = { [S in NoticeShape]: Spec<S> }[NoticeShape];

export const NOTICES = {
  turn: { shape: "bar", selector: ".chip", tones: ["neutral", "ok", "bad"], line: "turn" },
  offline: { shape: "pill", selector: "#n-offline", tones: ["solid"] },
  leftTable: { shape: "panel", selector: "#panel", tones: ["neutral"] },
  roundResult: { shape: "panel", selector: "#panel", tones: ["neutral"], strip: true },
  passed: { shape: "bar", selector: ".chip", tones: ["quiet"], line: "seat" },
  reconnecting: { shape: "bar", selector: ".chip", tones: ["quiet"], line: "seat" },
  vacated: { shape: "bar", selector: ".chip", tones: ["quiet"], line: "seat" },
  trickWinner: { shape: "chip", selector: ".cchip", tones: ["lit"] },
  pileNote: { shape: "chip", selector: ".cchip", tones: ["lit"] },
  passFloat: { shape: "float", selector: ".floatchip", tones: ["neutral"] },
  rejectFloat: { shape: "float", selector: "#n-reject", tones: ["bad"] },
  errorToast: { shape: "float", selector: "#n-toast", tones: ["bad"] },
  tableNote: { shape: "float", selector: "#n-note", tones: ["neutral", "bad"] },
  tableNoteRow: { shape: "float", selector: "#n-note-row", tones: ["neutral", "bad"] },
  emptyHand: { shape: "pill", selector: "#n-empty", tones: ["gold"] },
  endMatchVote: { shape: "pill", selector: "#n-vote", tones: ["neutral", "lit"] },
  roundVote: { shape: "pill", selector: "#n-vote", tones: ["neutral", "lit"] },
} as const satisfies Record<string, NoticeSpec>;
export type NoticeKind = keyof typeof NOTICES;
export type KindTone<K extends NoticeKind> = (typeof NOTICES)[K]["tones"][number];

const at = (px: number, scale: number) => (px / cardScale(MOCKUP_STAGE_H)) * scale;
export const mockupPx = at;

export type NoticeBox = {
  height: number | undefined;
  minHeight: number | undefined;
  width: number | undefined;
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

const CLOCK_CHARS = clockDigits(CLOCK_CEILING_MS);
const TALLY_CHARS = `${SEATS_MAX}/${SEATS_MAX}`.length;

const RUNTIME: { [K in NoticeKind]?: Partial<Record<NoticeRole, RuntimePx>> } = {
  turn: { strong: { chars: CLOCK_CHARS } },
  trickWinner: { text: { chars: USERNAME_MAX } },
  rejectFloat: { text: "plate" },
  errorToast: { text: "plate" },
  tableNote: { text: "plate", strong: "plate" },
  tableNoteRow: { text: "plate", strong: "plate" },
  roundVote: { badge: { chars: TALLY_CHARS } },
  endMatchVote: { badge: { chars: TALLY_CHARS } },
};

export function selectorBox(selector: NoticeSelector, scale: number): NoticeBox {
  const px = MOCKUP[selector];
  const tall = (h: number | typeof FULL) => (h === FULL ? CHIP_H(scale) : at(h, scale));
  const fontSize = tableFontSize(at(px.font, 1), scale);
  return {
    height: "height" in px ? tall(px.height) : undefined,
    minHeight: "minHeight" in px ? tall(px.minHeight) : undefined,
    width: "width" in px ? at(px.width, scale) : undefined,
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

/** Under this much room, in points at scale 1, a refusal's words are a size smaller. */
const REFUSAL_NARROW = { room: 143, font: 12 } as const;

/** `room` is the width the table gives the plate, which it is held to whatever it holds. */
export function noticeBox(kind: NoticeKind, scale: number, room?: number): NoticeBox {
  const fitted = onStrip(NOTICES[kind], asLine(NOTICES[kind], selectorBox(NOTICES[kind].selector, scale), scale), scale);
  const box = room === undefined ? fitted : { ...fitted, maxWidth: Math.min(room, fitted.maxWidth ?? room) };
  if (kind === "turn" && room !== undefined && room < SENTENCE_NARROW) Object.assign(box, { lines: 3, height: LINES.turn.height * 1.5 * scale });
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

/** A plate with its action's key under its words, in heights of the plate: with its words on one line, and what one more takes. */
const STACKED = { height: 1.45, line: 0.45 };
export const stackedHeight = (scale: number, lines: number) => LINES.turn.height * scale * (STACKED.height + (lines - 1) * STACKED.line);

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

const RESULT_LINE = 1.3;
/** The smaller of the two lines the band over the hand is kept free for, whatever is said in it. */
const RESULT_UNDER = 10;

/** The height of the band over the hand. */
export function resultRowH(scale: number): number {
  return 2 * (noticeBox("roundResult", scale).padY + 1) + (panelLine("main", scale).fontSize + tableFontSize(RESULT_UNDER, scale)) * RESULT_LINE;
}

/** A count on gold at a plate's end, in the mockup's px; the vote's glyph is one icon step. */
export const BADGE = { padX: 7, padY: 3, radius: 8, tracking: 1 } as const;
export const VOTE_GLYPH: IconStep = "s";

const STRIP = { padX: 14, padY: 4, gapX: 12 } as const;

function onStrip(spec: NoticeSpec, box: NoticeBox, scale: number): NoticeBox {
  if (!spec.strip) return box;
  return { ...box, width: undefined, padX: at(STRIP.padX, scale), padY: at(STRIP.padY, scale), gap: at(STRIP.gapX, scale) };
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

/** `upper` is a key's alone: every other run is set in the case its words are written in. */
export type NoticeRun = { face: keyof typeof NOTICE_FACES; upper: boolean; tabular: boolean };

/** What a notice sets in a run of words: `NoticeText`'s plain and counted runs, `NoticeKey`, `NoticeBadge` and `NoticeLine`'s three. */
export type NoticeRole = "text" | "strong" | "key" | "badge" | PanelLine;

export function noticeRun(box: NoticeBox, role: NoticeRole): NoticeRun {
  if (role === "text" || role === "strong") {
    return { face: role === "strong" || box.bold ? "bold" : "regular", upper: false, tabular: role === "strong" };
  }
  if (role === "key") return { face: "bold", upper: true, tabular: false };
  if (role === "badge") return { face: "bold", upper: false, tabular: true };
  return { face: PANEL_LINES[role].weight === 700 ? "bold" : "regular", upper: false, tabular: false };
}

const PILE_NOTE_BELOW = 62.8;

/** The exchange's label: its centre, down from the pile's, clear of five cards lying there and of a hand raised under it. */
export function pileNoteBelowPile(scale: number): number {
  return at(PILE_NOTE_BELOW, scale);
}

const PANEL_LINES = {
  main: { font: 17, weight: 700, tracking: 0.3 },
  sub: { font: 13, weight: 600, tracking: 0.4 },
  hint: { font: 14, weight: 600, tracking: 0 },
} as const;
export type PanelLine = keyof typeof PANEL_LINES;

export function panelLine(line: PanelLine, scale: number): { fontSize: number; tracking: number } {
  const px = PANEL_LINES[line];
  return { fontSize: tableFontSize(at(px.font, 1), scale), tracking: at(px.tracking, scale) };
}

const PANEL_PARTS = { rowX: 7.5, subY: 2 } as const;

export function panelParts(scale: number) {
  const p = PANEL_PARTS;
  return {
    rowGap: at(p.rowX, scale),
    subGap: at(p.subY, scale),
  };
}

type Glow = { plate: number; dot: number };
const GLOW: Partial<Record<NoticeSelector, Partial<Record<NoticeTone, Glow>>>> = {
  "#n-vote": { lit: { plate: 20.6, dot: 0 } },
};

export function selectorGlow(selector: NoticeSelector, tone: NoticeTone, scale: number): Glow {
  const px = GLOW[selector]?.[tone];
  return px ? { plate: at(px.plate, scale), dot: at(px.dot, scale) } : { plate: 0, dot: 0 };
}

export function noticeGlow(kind: NoticeKind, tone: NoticeTone, scale: number): Glow {
  return selectorGlow(NOTICES[kind].selector, tone, scale);
}

export function noticeRise(scale: number, reduceMotion: boolean): number {
  return reduceMotion ? 0 : at(RISE, scale);
}

const BLINK_DIM = 0.25;

export function noticeBlink(reduceMotion: boolean): { half: number; dim: number } | null {
  return reduceMotion ? null : { half: Motion.mark.blink / 2, dim: BLINK_DIM };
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
