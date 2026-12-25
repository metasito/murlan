import { Platform } from "react-native";
import type { TableFeltId } from "@/lib/cosmetics";
import type { Suit } from "@/lib/game/gameEngine";
import type { Locale } from "@/lib/i18n";
import type { Rect } from "@/components/tableLayout";
import { clothCopyFor, type ClothCopy } from "./clothRect";

type Pictures<Of extends ClothCopy> = Record<TableFeltId, Record<Of, () => number>>;

/** Per cloth, the table seen from above in its room, in the copies a phone and a tablet can use. */
const IN_THE_APP: Pictures<"whole" | "table" | "tall"> = {
  verde: {
    whole: () => require("../../assets/images/table/cloth_verde.webp") as number,
    table: () => require("../../assets/images/table/sharp/table_verde.webp") as number,
    tall: () => require("../../assets/images/table/sharp/tall_verde.webp") as number,
  },
  blu: {
    whole: () => require("../../assets/images/table/cloth_blu.webp") as number,
    table: () => require("../../assets/images/table/sharp/table_blu.webp") as number,
    tall: () => require("../../assets/images/table/sharp/tall_blu.webp") as number,
  },
  bordeaux: {
    whole: () => require("../../assets/images/table/cloth_bordeaux.webp") as number,
    table: () => require("../../assets/images/table/sharp/table_bordeaux.webp") as number,
    tall: () => require("../../assets/images/table/sharp/tall_bordeaux.webp") as number,
  },
  rosso: {
    whole: () => require("../../assets/images/table/cloth_rosso.webp") as number,
    table: () => require("../../assets/images/table/sharp/table_rosso.webp") as number,
    tall: () => require("../../assets/images/table/sharp/tall_rosso.webp") as number,
  },
  notte: {
    whole: () => require("../../assets/images/table/cloth_notte.webp") as number,
    table: () => require("../../assets/images/table/sharp/table_notte.webp") as number,
    tall: () => require("../../assets/images/table/sharp/tall_notte.webp") as number,
  },
  petrolio: {
    whole: () => require("../../assets/images/table/cloth_petrolio.webp") as number,
    table: () => require("../../assets/images/table/sharp/table_petrolio.webp") as number,
    tall: () => require("../../assets/images/table/sharp/tall_petrolio.webp") as number,
  },
};

/** Those a browser's window may ask for besides. The app's build leaves out what this condition does. */
const ON_THE_WEB: Pictures<"tableLarge" | "head" | "headLarge"> | null = Platform.OS === "web" ? {
  verde: {
    tableLarge: () => require("../../assets/images/table/sharp/table_large_verde.webp") as number,
    head: () => require("../../assets/images/table/sharp/head_verde.webp") as number,
    headLarge: () => require("../../assets/images/table/sharp/head_large_verde.webp") as number,
  },
  blu: {
    tableLarge: () => require("../../assets/images/table/sharp/table_large_blu.webp") as number,
    head: () => require("../../assets/images/table/sharp/head_blu.webp") as number,
    headLarge: () => require("../../assets/images/table/sharp/head_large_blu.webp") as number,
  },
  bordeaux: {
    tableLarge: () => require("../../assets/images/table/sharp/table_large_bordeaux.webp") as number,
    head: () => require("../../assets/images/table/sharp/head_bordeaux.webp") as number,
    headLarge: () => require("../../assets/images/table/sharp/head_large_bordeaux.webp") as number,
  },
  rosso: {
    tableLarge: () => require("../../assets/images/table/sharp/table_large_rosso.webp") as number,
    head: () => require("../../assets/images/table/sharp/head_rosso.webp") as number,
    headLarge: () => require("../../assets/images/table/sharp/head_large_rosso.webp") as number,
  },
  notte: {
    tableLarge: () => require("../../assets/images/table/sharp/table_large_notte.webp") as number,
    head: () => require("../../assets/images/table/sharp/head_notte.webp") as number,
    headLarge: () => require("../../assets/images/table/sharp/head_large_notte.webp") as number,
  },
  petrolio: {
    tableLarge: () => require("../../assets/images/table/sharp/table_large_petrolio.webp") as number,
    head: () => require("../../assets/images/table/sharp/head_petrolio.webp") as number,
    headLarge: () => require("../../assets/images/table/sharp/head_large_petrolio.webp") as number,
  },
} : null;

/** A cloth's whole picture, which stands until a sharper piece has come. */
export const wholeCloth = (id: TableFeltId): { of: ClothCopy; picture: () => number } => ({ of: "whole", picture: IN_THE_APP[id].whole });

/** The copy of a cloth to draw where the table's rim is `rim`, one of its points over `density` pixels. */
export function sharpCloth(id: TableFeltId, rim: Rect, window: { width: number; height: number }, density: number): { of: ClothCopy; picture: () => number } {
  const kept: Partial<Record<ClothCopy, () => number>> = { ...IN_THE_APP[id], ...ON_THE_WEB?.[id] };
  const of = clothCopyFor(rim, window, density, (copy) => copy in kept);
  return { of, picture: kept[of] ?? IN_THE_APP[id].whole };
}

/** The light of the carved suit, in each cloth's own. */
export const SUIT_LIGHT_ART: Record<TableFeltId, () => number> = {
  verde: () => require("../../assets/images/table/light_suit_verde.webp") as number,
  blu: () => require("../../assets/images/table/light_suit_blu.webp") as number,
  bordeaux: () => require("../../assets/images/table/light_suit_bordeaux.webp") as number,
  rosso: () => require("../../assets/images/table/light_suit_rosso.webp") as number,
  notte: () => require("../../assets/images/table/light_suit_notte.webp") as number,
  petrolio: () => require("../../assets/images/table/light_suit_petrolio.webp") as number,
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
  ...cloths.flatMap((id) => [IN_THE_APP[id].whole(), SUIT_LIGHT_ART[id]()]),
  GROOVE_ART(),
  BOMB_ART[locale].art(),
  ROYAL_ART[locale].art(),
];
