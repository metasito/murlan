// JSX-free, runtime imports relative — docs/agents/checks.md, "Node's TypeScript loader".
import { Font, Hold, type IconStep, Motion, motionMs, Radius, Spacing, type NoticePalette } from "../../lib/tokens.ts";
import { cardScale, tableFontSize } from "../cardFaceModel.ts";
import { CHIP_H } from "../seatLayout.ts";
import { USERNAME_MAX } from "../../shared/username.ts";
import { CLOCK_CEILING_MS, clockDigits } from "../../shared/clock.ts";
import { SEATS_MAX } from "../../shared/seats.ts";
import { createDeck, getCardDisplayRank, type Combination } from "../../lib/game/gameEngine.ts";
import { comboName } from "../../lib/comboName.ts";
import type { TFn } from "../../lib/i18n.ts";

export type NoticeShape = "pill" | "chip" | "float" | "panel";
export type NoticeTone = "neutral" | "lit" | "urgent" | "ok" | "bad" | "solid" | "gold";
type ToneOf<S extends NoticeShape> = keyof (typeof NoticePalette)[S] & NoticeTone;

const FULL = "full";
const CHIP = { height: FULL, padX: 12, gapX: 6, radius: FULL, font: 10, weight: 600, tracking: 1.55 } as const;
const EXTRA_PILL = { ...CHIP, gapX: 7 } as const;
const REJECT = { minHeight: FULL, padX: 12, padY: 5, gapX: 7, radius: 12, font: 11, weight: 600, tracking: 0.5, leading: 1.25, maxWidth: 260, lines: 2 } as const;
const TOAST = { ...EXTRA_PILL, maxWidth: 420 } as const;

const MOCKUP = {
  ".chip": CHIP,
  "#turn": { ...CHIP, padX: 13, gapX: 7, strongFont: 12 },
  ".floatchip": CHIP,
  // content-box: 15 px and its two 1 px edges
  ".passo": { height: 17, padX: 7, gapX: 0, radius: 8, font: 8, weight: 700, tracking: 1.28 },
  ".cchip": { height: 15, padX: 9, gapX: 0, radius: FULL, font: 9, weight: 700, tracking: 1.5 },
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

/** The last play's line under the turn pill, in points at scale 1. */
const CAPTION = { height: 15, gapX: 7, font: 9, tracking: 1.5, strongTracking: 0.6 } as const;

/** The turn pill's Riprova key, `#turn u` in the mockup's px. */
export const NOTICE_KEY = { padX: 7, padY: 3, radius: 8, tracking: 1 } as const;

export const MOCKUP_STAGE_H = 402;
const RISE = 6;
const DOT = 6;

type Spec<S extends NoticeShape> = {
  shape: S;
  selector: NoticeSelector;
  tones: readonly ToneOf<S>[];
  /** Words set straight on the table, with no plate behind them. */
  caption?: true;
  /** One row, as wide as its words, in place of the panel's stack. */
  strip?: true;
  keepsEmber?: true;
};
export type NoticeSpec = { [S in NoticeShape]: Spec<S> }[NoticeShape];

export const NOTICES = {
  hudCombo: { shape: "pill", selector: ".chip", tones: ["neutral"], caption: true },
  turn: { shape: "pill", selector: "#turn", tones: ["neutral", "lit", "urgent", "ok", "bad"], keepsEmber: true },
  offline: { shape: "pill", selector: "#n-offline", tones: ["solid"] },
  whoStarts: { shape: "panel", selector: "#panel", tones: ["neutral"] },
  leftTable: { shape: "panel", selector: "#panel", tones: ["neutral"] },
  roundResult: { shape: "panel", selector: "#panel", tones: ["neutral"], strip: true },
  passed: { shape: "chip", selector: ".passo", tones: ["neutral"] },
  reconnecting: { shape: "chip", selector: ".passo", tones: ["neutral"] },
  vacated: { shape: "chip", selector: ".passo", tones: ["neutral"] },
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

/** What bounds a run whose words only render time knows: its length, or the width it is clipped to on the run itself or on the plate. */
export type RuntimeBound = { chars: number } | { maxWidth: number; lines: number; on: "run" | "plate" };
type RuntimePx = { chars: number } | { runMaxWidth: number } | "plate";

/** The HUD combination pill's name run, in points at scale 1, so a long username ellipsizes rather than pushing the band wider than the felt has room for. */
const HUD_NAME_MAX_W = 88;
const CLOCK_CHARS = clockDigits(CLOCK_CEILING_MS);
/** Only a suited card draws a tile. */
const RANK_CHARS = Math.max(...createDeck().filter((card) => card.suit !== null).map((card) => getCardDisplayRank(card.rank).length));
const POINTS_CHARS = 3;
const TALLY_CHARS = `${SEATS_MAX}/${SEATS_MAX}`.length;

const RUNTIME: { [K in NoticeKind]?: Partial<Record<NoticeRole, RuntimePx>> } = {
  hudCombo: { text: { runMaxWidth: HUD_NAME_MAX_W } },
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
    strongFontSize: tableFontSize(at("strongFont" in px ? px.strongFont : px.font, 1), scale),
    bold: px.weight === 700,
    tracking: at(px.tracking, scale),
    strongTracking: at(px.tracking, scale),
    dot: at(DOT, scale),
    runtime: {},
  };
}

/** `room` is the width the table gives the plate, which it is held to whatever it holds. */
export function noticeBox(kind: NoticeKind, scale: number, room?: number): NoticeBox {
  const fitted = onStrip(NOTICES[kind], asCaption(NOTICES[kind], selectorBox(NOTICES[kind].selector, scale), scale), scale);
  const box = room === undefined ? fitted : { ...fitted, maxWidth: Math.min(room, fitted.maxWidth ?? room) };
  const runtime: NoticeBox["runtime"] = {};
  for (const [role, bound] of Object.entries(RUNTIME[kind] ?? {}) as [NoticeRole, RuntimePx][]) {
    if (bound !== "plate") runtime[role] = "chars" in bound ? bound : { maxWidth: bound.runMaxWidth * scale, lines: box.lines, on: "run" };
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
  return 2 * box.padY + (box.lineHeight ?? box.fontSize);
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

function asCaption(spec: NoticeSpec, box: NoticeBox, scale: number): NoticeBox {
  if (!spec.caption) return box;
  return {
    ...box,
    height: CAPTION.height * scale,
    padX: 0,
    gap: CAPTION.gapX * scale,
    radius: 0,
    fontSize: tableFontSize(CAPTION.font, scale),
    strongFontSize: tableFontSize(CAPTION.font, scale),
    tracking: CAPTION.tracking * scale,
    strongTracking: CAPTION.strongTracking * scale,
  };
}

const TURN_PILL = { width: 166, leastWidth: 150 } as const;

/**
 * The turn pill's box, by what kind of thing it says and never by the words: one line, or for a
 * sentence or words over a key two, over the last play's line as well.
 */
export function turnPill(says: TurnPillSays, scale: number, room: number): { w: number; h: number; lines: number } {
  const w = Math.min(room, Math.max(TURN_PILL.leastWidth, TURN_PILL.width * scale));
  if (says === "turn") return { w, h: CHIP_H(scale), lines: 1 };
  return { w, h: CHIP_H(scale) + CAPTION_GAP * scale + CAPTION.height * scale, lines: 2 };
}
export type TurnPillSays = "turn" | "sentence";
/** Between the turn pill and the last play's line, at scale 1. */
export const CAPTION_GAP = Spacing.xxs;

/** From the top disc's centre out to the far edge of the widest mark beside it, at scale 1. */
export const TOP_MARK_REACH = 90;

export const NOTICE_FACES = {
  regular: { fontFamily: Font.rajdhaniSemiBold },
  bold: { fontFamily: Font.rajdhaniBold },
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

const MARK_AT = { top: { x: -60, y: -8 }, side: { x: 0, y: 27 } } as const;

/** `.seat[data-side] .passo`: the mark's centre x and top edge, off the disc's centre. */
export function markAt(side: keyof typeof MARK_AT, scale: number): { x: number; y: number } {
  return { x: at(MARK_AT[side].x, scale), y: at(MARK_AT[side].y, scale) };
}

const FLOAT_TOP = 300;
const PILE_NOTE_BELOW = 57;

/** What a seat's badge row shows under its name. */
export type SeatBadge = "reconnecting" | "vacated";

/** The height of a seat's badge row, 0 when it shows none. */
export function seatBadgeH(badge: SeatBadge | undefined, scale: number): number {
  if (!badge) return 0;
  const { height } = noticeBox(badge, scale);
  if (height === undefined) throw new Error(`${badge} is a chip with no height`);
  return height;
}

/** The exchange's label: `#xcchip`'s centre, down from the pile's, in tests/e2e/fixtures/exchange-legs (`.cchip` at 282 under `PILE` at 222), 3 px higher: at 60 the label meets a raised hand on a phone with a home indicator. */
export function pileNoteBelowPile(scale: number): number {
  return at(PILE_NOTE_BELOW, scale);
}

/** `.floatchip`'s top edge, up from the foot of the stage. */
export function floatAboveFoot(scale: number): number {
  return at(MOCKUP_STAGE_H - FLOAT_TOP, scale);
}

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
  "#turn": { lit: { plate: 20.6, dot: DOT }, urgent: { plate: 18, dot: DOT } },
  "#n-vote": { lit: { plate: 20.6, dot: 0 } },
};
/** #1265's ember, in points at scale 1: plan 5 changes no ember value, so it stands over `#turn.urgent`'s. */
const EMBER: Glow = { plate: 18, dot: 9 };

export function selectorGlow(selector: NoticeSelector, tone: NoticeTone, scale: number): Glow {
  const px = GLOW[selector]?.[tone];
  return px ? { plate: at(px.plate, scale), dot: at(px.dot, scale) } : { plate: 0, dot: 0 };
}

export function noticeGlow(kind: NoticeKind, tone: NoticeTone, scale: number): Glow {
  const spec: NoticeSpec = NOTICES[kind];
  if (spec.keepsEmber && tone === "urgent") return { plate: EMBER.plate * scale, dot: EMBER.dot * scale };
  return selectorGlow(spec.selector, tone, scale);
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
  if (shape === "chip" || shape === "float") return { enter: fade.enter, hold: Hold.mark, exit: fade.exit };
  const ms = motionMs("notice", reduceMotion);
  return { enter: ms, hold: null, exit: ms };
}

export { playerLabel } from "../../lib/game/playerLabel.ts";

/** The HUD pill's combination text: its kind, and how many cards once there are more than two. */
export function comboLabel(combo: Combination | null, t: TFn): string | null {
  if (!combo) return null;
  const label = comboName(combo.type, t);
  if (combo.cards.length > 2) return `${label}${t("gameShared.comboMultiplier", { count: combo.cards.length })}`;
  return label;
}
