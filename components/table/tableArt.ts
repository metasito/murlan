import type { TableFeltId } from "@/lib/cosmetics";
import type { Suit } from "@/lib/game/gameEngine";
import type { Locale } from "@/lib/i18n";
import type { FlyDirection } from "@/components/seatLayout";
import type { Rect } from "@/components/tableLayout";
import { LAMP_GLINT, LAMP_RIM, TABLE_ART, type ClothCopy } from "./clothRect";

/** Per cloth, the table seen from above in its room, in each of its copies (`clothCopyFor`): the head of it is what the page that chooses a cloth shows. */
export const TABLE_COPIES: Record<TableFeltId, Record<ClothCopy, () => number>> = {
  verde: {
    whole: () => require("../../assets/images/table/cloth_verde.webp") as number,
    table: () => require("../../assets/images/table/sharp/table_verde.webp") as number,
    tableLarge: () => require("../../assets/images/table/sharp/table_large_verde.webp") as number,
    head: () => require("../../assets/images/table/sharp/head_verde.webp") as number,
    tall: () => require("../../assets/images/table/sharp/tall_verde.webp") as number,
    headLarge: () => require("../../assets/images/table/sharp/head_large_verde.webp") as number,
  },
  blu: {
    whole: () => require("../../assets/images/table/cloth_blu.webp") as number,
    table: () => require("../../assets/images/table/sharp/table_blu.webp") as number,
    tableLarge: () => require("../../assets/images/table/sharp/table_large_blu.webp") as number,
    head: () => require("../../assets/images/table/sharp/head_blu.webp") as number,
    tall: () => require("../../assets/images/table/sharp/tall_blu.webp") as number,
    headLarge: () => require("../../assets/images/table/sharp/head_large_blu.webp") as number,
  },
  bordeaux: {
    whole: () => require("../../assets/images/table/cloth_bordeaux.webp") as number,
    table: () => require("../../assets/images/table/sharp/table_bordeaux.webp") as number,
    tableLarge: () => require("../../assets/images/table/sharp/table_large_bordeaux.webp") as number,
    head: () => require("../../assets/images/table/sharp/head_bordeaux.webp") as number,
    tall: () => require("../../assets/images/table/sharp/tall_bordeaux.webp") as number,
    headLarge: () => require("../../assets/images/table/sharp/head_large_bordeaux.webp") as number,
  },
  rosso: {
    whole: () => require("../../assets/images/table/cloth_rosso.webp") as number,
    table: () => require("../../assets/images/table/sharp/table_rosso.webp") as number,
    tableLarge: () => require("../../assets/images/table/sharp/table_large_rosso.webp") as number,
    head: () => require("../../assets/images/table/sharp/head_rosso.webp") as number,
    tall: () => require("../../assets/images/table/sharp/tall_rosso.webp") as number,
    headLarge: () => require("../../assets/images/table/sharp/head_large_rosso.webp") as number,
  },
  notte: {
    whole: () => require("../../assets/images/table/cloth_notte.webp") as number,
    table: () => require("../../assets/images/table/sharp/table_notte.webp") as number,
    tableLarge: () => require("../../assets/images/table/sharp/table_large_notte.webp") as number,
    head: () => require("../../assets/images/table/sharp/head_notte.webp") as number,
    tall: () => require("../../assets/images/table/sharp/tall_notte.webp") as number,
    headLarge: () => require("../../assets/images/table/sharp/head_large_notte.webp") as number,
  },
  petrolio: {
    whole: () => require("../../assets/images/table/cloth_petrolio.webp") as number,
    table: () => require("../../assets/images/table/sharp/table_petrolio.webp") as number,
    tableLarge: () => require("../../assets/images/table/sharp/table_large_petrolio.webp") as number,
    head: () => require("../../assets/images/table/sharp/head_petrolio.webp") as number,
    tall: () => require("../../assets/images/table/sharp/tall_petrolio.webp") as number,
    headLarge: () => require("../../assets/images/table/sharp/head_large_petrolio.webp") as number,
  },
};

/** What the effects throw and lay: every sprite of theirs, on one sheet (particleSprites.ts). */
export const PIECES_ART = () => require("../../assets/images/table/pieces.webp") as number;

/** The light of the carved suit, in each cloth's own. */
export const SUIT_LIGHT_ART: Record<TableFeltId, () => number> = {
  verde: () => require("../../assets/images/table/light_suit_verde.webp") as number,
  blu: () => require("../../assets/images/table/light_suit_blu.webp") as number,
  bordeaux: () => require("../../assets/images/table/light_suit_bordeaux.webp") as number,
  rosso: () => require("../../assets/images/table/light_suit_rosso.webp") as number,
  notte: () => require("../../assets/images/table/light_suit_notte.webp") as number,
  petrolio: () => require("../../assets/images/table/light_suit_petrolio.webp") as number,
};

/** A picture of a lamp's, and the piece of the table's it covers in that one's units; `over`: turned over, for the other side of the table. */
export interface LampPiece extends Rect { art: () => number; over: boolean }

const lampShade = (art: () => number, over = false): LampPiece => ({ art, over, x: 0, y: 0, w: TABLE_ART.w, h: TABLE_ART.h });
const rimLeft = { art: () => require("../../assets/images/table/lamp_rim_left.webp") as number, ...LAMP_RIM.left };
const rimTop = { art: () => require("../../assets/images/table/lamp_rim_top.webp") as number, ...LAMP_RIM.top };
const rimHand = { art: () => require("../../assets/images/table/lamp_rim_hand.webp") as number, ...LAMP_RIM.hand };
const shadeLeft = () => require("../../assets/images/table/lamp_left.webp") as number;

/** Each seat's lamp: the shade round its light, and the light on the rim. */
export const LAMP_ART: Record<FlyDirection, { shade: LampPiece; edges: readonly LampPiece[] }> = {
  left: { shade: lampShade(shadeLeft), edges: [{ ...rimLeft, over: false }] },
  right: { shade: lampShade(shadeLeft, true), edges: [{ ...rimLeft, over: true }] },
  top: { shade: lampShade(() => require("../../assets/images/table/lamp_top.webp") as number), edges: [{ ...rimTop, over: false }] },
  bottom: { shade: lampShade(() => require("../../assets/images/table/lamp_hand.webp") as number), edges: [{ ...rimHand, over: false }, { ...rimHand, over: true }] },
};

/** The light that runs along the rim, in the picture's units. */
export const GLINT_ART = { art: () => require("../../assets/images/table/lamp_glint.webp") as number, ...LAMP_GLINT };

/** The lamps' pictures, each once. */
const lampPictures = (): number[] => [...new Set([...Object.values(LAMP_ART).flatMap(({ shade, edges }) => [shade, ...edges]), GLINT_ART].map(({ art }) => art()))];

/** A royal straight's own suit: laid into the cloth in its colour, and its outline in gold; each picture as large as the carved suit's light. */
export const ROYAL_SUIT_ART: Record<Suit, { inlay: () => number; outline: () => number }> = {
  spades: { inlay: () => require("../../assets/images/table/royal_spades.webp") as number, outline: () => require("../../assets/images/table/outline_spades.webp") as number },
  hearts: { inlay: () => require("../../assets/images/table/royal_hearts.webp") as number, outline: () => require("../../assets/images/table/outline_hearts.webp") as number },
  clubs: { inlay: () => require("../../assets/images/table/royal_clubs.webp") as number, outline: () => require("../../assets/images/table/outline_clubs.webp") as number },
  diamonds: { inlay: () => require("../../assets/images/table/royal_diamonds.webp") as number, outline: () => require("../../assets/images/table/outline_diamonds.webp") as number },
};

/** The carved suit's groove with light in it, on every cloth. */
export const GROOVE_ART = () => require("../../assets/images/table/light_groove.webp") as number;

/** A moulded word, and its width in shares of its height. */
export interface WordArt { art: () => number; aspect: number }

/** `term.combo.bomb` in each language. */
export const BOMB_ART: Record<Locale, WordArt> = {
  it: { art: () => require("../../assets/images/table/bomb_it.webp") as number, aspect: 300 / 117 },
  en: { art: () => require("../../assets/images/table/bomb_en.webp") as number, aspect: 244 / 117 },
  sq: { art: () => require("../../assets/images/table/bomb_sq.webp") as number, aspect: 384 / 117 },
};

export const ROYAL_ART: Record<Locale, WordArt> = {
  it: { art: () => require("../../assets/images/table/royal_it.webp") as number, aspect: 655 / 156 },
  en: { art: () => require("../../assets/images/table/royal_en.webp") as number, aspect: 862 / 156 },
  sq: { art: () => require("../../assets/images/table/royal_sq.webp") as number, aspect: 981 / 156 },
};

/** A long run's name with its length. */
export const LONG_RUN_ART: Record<Locale, Record<number, WordArt>> = {
  it: { 10: { art: () => require("../../assets/images/table/run_it10.webp") as number, aspect: 682 / 156 }, 11: { art: () => require("../../assets/images/table/run_it11.webp") as number, aspect: 642 / 156 }, 12: { art: () => require("../../assets/images/table/run_it12.webp") as number, aspect: 670 / 156 }, 13: { art: () => require("../../assets/images/table/run_it13.webp") as number, aspect: 673 / 156 } },
  en: { 10: { art: () => require("../../assets/images/table/run_en10.webp") as number, aspect: 949 / 156 }, 11: { art: () => require("../../assets/images/table/run_en11.webp") as number, aspect: 910 / 156 }, 12: { art: () => require("../../assets/images/table/run_en12.webp") as number, aspect: 936 / 156 }, 13: { art: () => require("../../assets/images/table/run_en13.webp") as number, aspect: 939 / 156 } },
  sq: { 10: { art: () => require("../../assets/images/table/run_sq10.webp") as number, aspect: 748 / 156 }, 11: { art: () => require("../../assets/images/table/run_sq11.webp") as number, aspect: 713 / 156 }, 12: { art: () => require("../../assets/images/table/run_sq12.webp") as number, aspect: 737 / 156 }, 13: { art: () => require("../../assets/images/table/run_sq13.webp") as number, aspect: 739 / 156 } },
};

/** The lengths of the runs that are counted and not named. */
export const RUN_COUNT_ART: Record<number, WordArt> = {
  7: { art: () => require("../../assets/images/table/run_7.webp") as number, aspect: 130 / 156 },
  8: { art: () => require("../../assets/images/table/run_8.webp") as number, aspect: 145 / 156 },
  9: { art: () => require("../../assets/images/table/run_9.webp") as number, aspect: 146 / 156 },
};

/** What the rarer plays are drawn from, to be fetched once the table is up. */
export const playPictures = (locale: Locale): number[] =>
  [...Object.values(RUN_COUNT_ART), ...Object.values(LONG_RUN_ART[locale])].map(({ art }) => art()).concat(Object.values(ROYAL_SUIT_ART).flatMap(({ inlay, outline }) => [inlay(), outline()]));

/** What a table on one of these cloths is drawn from, to be fetched before it opens. */
export const tablePictures = (cloths: readonly TableFeltId[], locale: Locale): number[] => [
  ...cloths.flatMap((id) => [TABLE_COPIES[id].whole(), SUIT_LIGHT_ART[id]()]),
  ...lampPictures(),
  GROOVE_ART(),
  BOMB_ART[locale].art(),
  ROYAL_ART[locale].art(),
];
