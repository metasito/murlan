import type { TableFeltId } from "@/lib/cosmetics";
import type { Suit } from "@/lib/game/gameEngine";
import type { Locale } from "@/lib/i18n";

/** Per cloth: the table seen from above in its room, and the lights of a seat's turn, of the viewer's and of the carved suit (docs/adr/0024-the-table-surface.md). */
export const CLOTH_ART: Record<TableFeltId, Record<"table" | "seat" | "hand" | "suit", () => number>> = {
  verde: {
    table: () => require("../../assets/images/table/cloth_verde.webp") as number,
    seat: () => require("../../assets/images/table/light_turn_verde.webp") as number,
    hand: () => require("../../assets/images/table/light_hand_verde.webp") as number,
    suit: () => require("../../assets/images/table/light_suit_verde.webp") as number,
  },
  blu: {
    table: () => require("../../assets/images/table/cloth_blu.webp") as number,
    seat: () => require("../../assets/images/table/light_turn_blu.webp") as number,
    hand: () => require("../../assets/images/table/light_hand_blu.webp") as number,
    suit: () => require("../../assets/images/table/light_suit_blu.webp") as number,
  },
  bordeaux: {
    table: () => require("../../assets/images/table/cloth_bordeaux.webp") as number,
    seat: () => require("../../assets/images/table/light_turn_bordeaux.webp") as number,
    hand: () => require("../../assets/images/table/light_hand_bordeaux.webp") as number,
    suit: () => require("../../assets/images/table/light_suit_bordeaux.webp") as number,
  },
  rosso: {
    table: () => require("../../assets/images/table/cloth_rosso.webp") as number,
    seat: () => require("../../assets/images/table/light_turn_rosso.webp") as number,
    hand: () => require("../../assets/images/table/light_hand_rosso.webp") as number,
    suit: () => require("../../assets/images/table/light_suit_rosso.webp") as number,
  },
  notte: {
    table: () => require("../../assets/images/table/cloth_notte.webp") as number,
    seat: () => require("../../assets/images/table/light_turn_notte.webp") as number,
    hand: () => require("../../assets/images/table/light_hand_notte.webp") as number,
    suit: () => require("../../assets/images/table/light_suit_notte.webp") as number,
  },
  petrolio: {
    table: () => require("../../assets/images/table/cloth_petrolio.webp") as number,
    seat: () => require("../../assets/images/table/light_turn_petrolio.webp") as number,
    hand: () => require("../../assets/images/table/light_hand_petrolio.webp") as number,
    suit: () => require("../../assets/images/table/light_suit_petrolio.webp") as number,
  },
};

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
  ...cloths.flatMap((id) => Object.values(CLOTH_ART[id]).map((art) => art())),
  GROOVE_ART(),
  BOMB_ART[locale].art(),
  ROYAL_ART[locale].art(),
];
