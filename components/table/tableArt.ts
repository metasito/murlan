import type { TableFeltId } from "@/lib/cosmetics";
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

/** The carved suit's groove with light in it, on every cloth. */
export const GROOVE_ART = () => require("../../assets/images/table/light_groove.webp") as number;

/** `term.combo.bomb` moulded in each language, and its width in shares of its height. */
export const BOMB_ART: Record<Locale, { art: () => number; aspect: number }> = {
  it: { art: () => require("../../assets/images/table/bomb_it.webp") as number, aspect: 300 / 117 },
  en: { art: () => require("../../assets/images/table/bomb_en.webp") as number, aspect: 244 / 117 },
  sq: { art: () => require("../../assets/images/table/bomb_sq.webp") as number, aspect: 384 / 117 },
};

export const ROYAL_ART: typeof BOMB_ART = {
  it: { art: () => require("../../assets/images/table/royal_it.webp") as number, aspect: 655 / 156 },
  en: { art: () => require("../../assets/images/table/royal_en.webp") as number, aspect: 862 / 156 },
  sq: { art: () => require("../../assets/images/table/royal_sq.webp") as number, aspect: 981 / 156 },
};

/** What a table on one of these cloths is drawn from, to be fetched before it opens. */
export const tablePictures = (cloths: readonly TableFeltId[], locale: Locale): number[] => [
  ...cloths.flatMap((id) => Object.values(CLOTH_ART[id]).map((art) => art())),
  GROOVE_ART(),
  BOMB_ART[locale].art(),
  ROYAL_ART[locale].art(),
];
