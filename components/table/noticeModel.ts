// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { Font, Hold, type IconStep, Motion, motionMs, Radius, type NoticePalette } from "../../lib/tokens.ts";
import { cardScale, tableFontSize } from "../cardFaceModel.ts";
import { CHIP_H, SEAT_LINE, TOP_ROW_H, TOP_ROW_RADIUS } from "../seatLayout.ts";
import { USERNAME_MAX } from "../../shared/username.ts";
import { CLOCK_CEILING_MS, clockDigits } from "../../shared/clock.ts";
import { SEATS_MAX } from "../../shared/seats.ts";
import { createDeck, getCardDisplayRank, type Combination } from "../../lib/game/gameEngine.ts";
import { comboName } from "../../lib/comboName.ts";
import type { TFn } from "../../lib/i18n.ts";

export type NoticeShape = "pill" | "bar" | "chip" | "float" | "panel";
export type NoticeTone = "neutral" | "lit" | "urgent" | "ok" | "bad" | "solid" | "gold" | "quiet";
type ToneOf<S extends NoticeShape> = keyof (typeof NoticePalette)[S] & NoticeTone;

const FULL = "full";
const CHIP = { height: FULL, padX: 12, gapX: 6, radius: FULL, font: 11, weight: 600, tracking: 0.2 } as const;
const EXTRA_PILL = { ...CHIP, gapX: 7 } as const;
const REJECT = { minHeight: FULL, padX: 12, padY: 5, gapX: 7, radius: 12, font: 12, weight: 600, tracking: 0.2, leading: 1.25, maxWidth: 260, lines: 2 } as const;
const TOAST = { ...EXTRA_PILL, maxWidth: 420 } as const;

const MOCKUP = {
  ".chip": CHIP,
  ".floatchip": CHIP,
  // content-box: 15 px and its two 1 px edges
  ".cchip": { height: 15, padX: 9, gapX: 0, radius: FULL, font: 10, weight: 700, tracking: 0.2 },
  "#score": { padX: 10, gapX: 6, radius: 12, font: 9.5, weight: 700, tracking: 2 },
  "#panel": { padX: 10, padY: 10, gapX: 6, radius: 12, font: 15, weight: 700, tracking: 0.3, width: 280 },
  "#n-offline": EXTRA_PILL,
  "#n-reject": REJECT,
  "#n-toast": TOAST,
  // The mockup draws no table note: the refusal's two-line plate at the toast's width, or one row as wide as the strip lets it.
  "#n-note": { ...REJECT, maxWidth: TOAST.maxWidth },
  "#n-note-row": { ...REJECT, maxWidth: 2 * TOAST.maxWidth, lines: 1 },
  "#n-waiting": EXTRA_PILL,
  "#n-empty": EXTRA_PILL,
  "#n-vote": EXTRA_PILL,
} as const;
export type NoticeSelector = keyof typeof MOCKUP;

/** The bar's halves and the line under a seat's name, in points at scale 1. */
const LINES = {
  turn: { height: TOP_ROW_H, padX: 12, gapX: 7, radius: TOP_ROW_RADIUS, font: 15, strongFont: 16, bold: true },
  lastPlay: { height: TOP_ROW_H, padX: 10, gapX: 8, radius: TOP_ROW_RADIUS, font: 15, strongFont: 15, bold: true },
  seat: { height: SEAT_LINE.markH, padX: 0, gapX: 0, radius: 0, font: 13, strongFont: 13, bold: false },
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
  /** One row, as wide as its words, in place of the panel's stack. */
  strip?: true;
};
export type NoticeSpec = { [S in NoticeShape]: Spec<S> }[NoticeShape];

export const NOTICES = {
  hudCombo: { shape: "bar", selector: ".chip", tones: ["neutral"], line: "lastPlay" },
  turn: { shape: "bar", selector: ".chip", tones: ["neutral", "lit", "urgent", "ok", "bad"], line: "turn" },
  offline: { shape: "pill", selector: "#n-offline", tones: ["solid"] },
  whoStarts: { shape: "panel", selector: "#panel", tones: ["neutral"] },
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
  waitingOthers: { shape: "pill", selector: "#n-waiting", tones: ["gold"] },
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
/** Only a suited card draws a tile. */
const RANK_CHARS = Math.max(...createDeck().filter((card) => card.suit !== null).map((card) => getCardDisplayRank(card.rank).length));
const POINTS_CHARS = 3;
const TALLY_CHARS = `${SEATS_MAX}/${SEATS_MAX}`.length;

const RUNTIME: { [K in NoticeKind]?: Partial<Record<NoticeRole, RuntimePx>> } = {
  turn: { strong: { chars: CLOCK_CHARS } },
  whoStarts: { name: { chars: USERNAME_MAX }, initial: { chars: 1 }, tile: { chars: RANK_CHARS } },
  trickWinner: { text: { chars: USERNAME_MAX } },
  rejectFloat: { text: "plate" },
  errorToast: { text: "plate" },
  tableNote: { text: "plate", strong: "plate" },
  tableNoteRow: { text: "plate", strong: "plate" },
  roundVote: { badge: { chars: TALLY_CHARS } },
  roundResult: { strong: { chars: POINTS_CHARS } },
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

/** `room` is the width the table gives the plate, which it is held to whatever it holds. */
export function noticeBox(kind: NoticeKind, scale: number, room?: number): NoticeBox {
  const fitted = onStrip(NOTICES[kind], asLine(NOTICES[kind], selectorBox(NOTICES[kind].selector, scale), scale), scale);
  const box = room === undefined ? fitted : { ...fitted, maxWidth: Math.min(room, fitted.maxWidth ?? room) };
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

const RESULT_LINE = 1.3;

/** The height the round's result is drawn in. */
export function resultRowH(scale: number): number {
  return 2 * (noticeBox("roundResult", scale).padY + 1) + (panelLine("main", scale).fontSize + panelLine("hint", scale).fontSize) * RESULT_LINE;
}

/** A count on gold at a plate's end and the result's medal, in the mockup's px; the vote's glyph is one icon step. */
export const BADGE = { padX: 7, padY: 3, radius: 8, tracking: 1 } as const;
export const VOTE_GLYPH: IconStep = "s";
export const RESULT_MEDAL = 30;

const STRIP = { padX: 14, padY: 4, gapX: 12 } as const;

function onStrip(spec: NoticeSpec, box: NoticeBox, scale: number): NoticeBox {
  if (!spec.strip) return box;
  return { ...box, width: undefined, padX: at(STRIP.padX, scale), padY: at(STRIP.padY, scale), gap: at(STRIP.gapX, scale) };
}

function asLine(spec: NoticeSpec, box: NoticeBox, scale: number): NoticeBox {
  if (!spec.line) return box;
  const px = LINES[spec.line];
  return {
    ...box,
    height: px.height * scale,
    padX: px.padX * scale,
    gap: px.gapX * scale,
    radius: px.radius * scale,
    fontSize: tableFontSize(px.font, scale),
    strongFontSize: tableFontSize(px.strongFont, scale),
    bold: px.bold,
    tracking: 0,
    strongTracking: 0,
  };
}

/** What the bar's left says: whose turn it is, in its own half, or a sentence over the whole bar. */
export type TurnPillSays = "turn" | "sentence";

export const NOTICE_FACES = {
  regular: { fontFamily: Font.tableSmall },
  bold: { fontFamily: Font.tableBold },
} as const;

/** `upper` is a key's alone: every other run is set in the case its words are written in. */
export type NoticeRun = { face: keyof typeof NOTICE_FACES; upper: boolean; tabular: boolean };

/** What a notice sets in a run of words: `NoticeText`'s plain and counted runs, `NoticeKey`, `NoticeDisc`'s word and initial, `NoticeName`, `NoticeTile`'s rank, `NoticeBadge` and `NoticeLine`'s three. */
export type NoticeRole = "text" | "strong" | "key" | "disc" | "initial" | "name" | "tile" | "badge" | PanelLine;

export function noticeRun(box: NoticeBox, role: NoticeRole): NoticeRun {
  if (role === "text" || role === "strong") {
    return { face: role === "strong" || box.bold ? "bold" : "regular", upper: false, tabular: role === "strong" };
  }
  if (role === "key") return { face: "bold", upper: true, tabular: false };
  if (role === "initial" || role === "disc" || role === "name" || role === "tile") return { face: "bold", upper: false, tabular: false };
  if (role === "badge") return { face: "bold", upper: false, tabular: true };
  return { face: PANEL_LINES[role].weight === 700 ? "bold" : "regular", upper: false, tabular: false };
}

const FLOAT_TOP = 300;
const PILE_NOTE_BELOW = 57;

/** The exchange's label: `#xcchip`'s centre, down from the pile's, in tests/e2e/fixtures/exchange-legs (`.cchip` at 282 under `PILE` at 222), 3 px higher: at 60 the label meets a raised hand on a phone with a home indicator. */
export function pileNoteBelowPile(scale: number): number {
  return at(PILE_NOTE_BELOW, scale);
}

/** `.floatchip`'s top edge, up from the foot of the stage. */
export function floatAboveFoot(scale: number): number {
  return at(MOCKUP_STAGE_H - FLOAT_TOP, scale);
}

/** The last play's cards in the bar, in points at scale 1. */
const BAR_CARD_GAP = 3;
const BAR_CARD = { w: 19, h: 28, radius: 3, gap: BAR_CARD_GAP, font: 14, suit: 10 } as const;
export function barCard(scale: number) {
  const c = BAR_CARD;
  return { w: c.w * scale, h: c.h * scale, radius: c.radius * scale, gap: c.gap * scale, font: tableFontSize(c.font, scale), suit: c.suit * scale };
}
/** Past this many cards a play is drawn as its first and its last with a dash between. */
export const BAR_CARDS_MOST = 4;
/** What a play of `count` cards may stand as in the bar, widest first: every card, or past `BAR_CARDS_MOST` its two ends around a dash as wide as a card's half; else its name alone. */
export function barCards(count: number, scale: number): readonly { shown: "all" | "ends" | "none"; w: number }[] {
  const { w, gap } = barCard(scale);
  const all = { shown: "all", w: count * w + (count - 1) * gap } as const;
  const ends = { shown: "ends", w: 2 * w + 2 * gap + w / 2 } as const;
  const none = { shown: "none", w: 0 } as const;
  return count > BAR_CARDS_MOST ? [ends, none] : [all, none];
}
/** The type of the last play's name: on one line, or smaller on up to two where the half has no room for that. */
export const BAR_NAME = [
  { font: 15, lines: 1 },
  { font: 12, lines: 2 },
] as const;
export const BAR_NAME_LINE = 1.15;

const PANEL_LINES = {
  main: { font: 15, weight: 700, tracking: 0.3 },
  sub: { font: 11, weight: 600, tracking: 0.4 },
  hint: { font: 10, weight: 600, tracking: 1.5 },
} as const;
export type PanelLine = keyof typeof PANEL_LINES;

export function panelLine(line: PanelLine, scale: number): { fontSize: number; tracking: number } {
  const px = PANEL_LINES[line];
  return { fontSize: tableFontSize(at(px.font, 1), scale), tracking: at(px.tracking, scale) };
}

const PANEL_PARTS = { rowX: 7.5, subY: 2, tileW: 22, tileH: 30, tileRadius: 3, tileLip: 1.5, tileFont: 13, tileSuit: 11, disc: 24, discFont: 10 } as const;

export function panelParts(scale: number) {
  const p = PANEL_PARTS;
  return {
    rowGap: at(p.rowX, scale),
    subGap: at(p.subY, scale),
    tile: { width: at(p.tileW, scale), height: at(p.tileH, scale), radius: at(p.tileRadius, scale) },
    tileLip: at(p.tileLip, scale),
    tileFont: tableFontSize(at(p.tileFont, 1), scale),
    tileSuit: at(p.tileSuit, scale),
    disc: at(p.disc, scale),
    discFont: tableFontSize(at(p.discFont, 1), scale),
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

/** What the bar calls the last play: its kind, and how many cards once it no longer draws them all. */
export function comboLabel(combo: Combination | null, t: TFn): string | null {
  if (!combo) return null;
  const label = comboName(combo.type, t);
  if (combo.cards.length > BAR_CARDS_MOST) return `${label}${t("gameShared.comboMultiplier", { count: combo.cards.length })}`;
  return label;
}
