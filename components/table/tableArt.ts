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
    wide: () => require("../../assets/images/table/sharp/wide_verde.webp") as number,
    table: () => require("../../assets/images/table/sharp/table_verde.webp") as number,
    wideMid: () => require("../../assets/images/table/sharp/wide_mid_verde.webp") as number,
    tableMid: () => require("../../assets/images/table/sharp/table_mid_verde.webp") as number,
    tableLarge: () => require("../../assets/images/table/sharp/table_large_verde.webp") as number,
    head: () => require("../../assets/images/table/sharp/head_verde.webp") as number,
    tall: () => require("../../assets/images/table/sharp/tall_verde.webp") as number,
    headLarge: () => require("../../assets/images/table/sharp/head_large_verde.webp") as number,
  },
  blu: {
    whole: () => require("../../assets/images/table/cloth_blu.webp") as number,
    wide: () => require("../../assets/images/table/sharp/wide_blu.webp") as number,
    table: () => require("../../assets/images/table/sharp/table_blu.webp") as number,
    wideMid: () => require("../../assets/images/table/sharp/wide_mid_blu.webp") as number,
    tableMid: () => require("../../assets/images/table/sharp/table_mid_blu.webp") as number,
    tableLarge: () => require("../../assets/images/table/sharp/table_large_blu.webp") as number,
    head: () => require("../../assets/images/table/sharp/head_blu.webp") as number,
    tall: () => require("../../assets/images/table/sharp/tall_blu.webp") as number,
    headLarge: () => require("../../assets/images/table/sharp/head_large_blu.webp") as number,
  },
  bordeaux: {
    whole: () => require("../../assets/images/table/cloth_bordeaux.webp") as number,
    wide: () => require("../../assets/images/table/sharp/wide_bordeaux.webp") as number,
    table: () => require("../../assets/images/table/sharp/table_bordeaux.webp") as number,
    wideMid: () => require("../../assets/images/table/sharp/wide_mid_bordeaux.webp") as number,
    tableMid: () => require("../../assets/images/table/sharp/table_mid_bordeaux.webp") as number,
    tableLarge: () => require("../../assets/images/table/sharp/table_large_bordeaux.webp") as number,
    head: () => require("../../assets/images/table/sharp/head_bordeaux.webp") as number,
    tall: () => require("../../assets/images/table/sharp/tall_bordeaux.webp") as number,
    headLarge: () => require("../../assets/images/table/sharp/head_large_bordeaux.webp") as number,
  },
  rosso: {
    whole: () => require("../../assets/images/table/cloth_rosso.webp") as number,
    wide: () => require("../../assets/images/table/sharp/wide_rosso.webp") as number,
    table: () => require("../../assets/images/table/sharp/table_rosso.webp") as number,
    wideMid: () => require("../../assets/images/table/sharp/wide_mid_rosso.webp") as number,
    tableMid: () => require("../../assets/images/table/sharp/table_mid_rosso.webp") as number,
    tableLarge: () => require("../../assets/images/table/sharp/table_large_rosso.webp") as number,
    head: () => require("../../assets/images/table/sharp/head_rosso.webp") as number,
    tall: () => require("../../assets/images/table/sharp/tall_rosso.webp") as number,
    headLarge: () => require("../../assets/images/table/sharp/head_large_rosso.webp") as number,
  },
  notte: {
    whole: () => require("../../assets/images/table/cloth_notte.webp") as number,
    wide: () => require("../../assets/images/table/sharp/wide_notte.webp") as number,
    table: () => require("../../assets/images/table/sharp/table_notte.webp") as number,
    wideMid: () => require("../../assets/images/table/sharp/wide_mid_notte.webp") as number,
    tableMid: () => require("../../assets/images/table/sharp/table_mid_notte.webp") as number,
    tableLarge: () => require("../../assets/images/table/sharp/table_large_notte.webp") as number,
    head: () => require("../../assets/images/table/sharp/head_notte.webp") as number,
    tall: () => require("../../assets/images/table/sharp/tall_notte.webp") as number,
    headLarge: () => require("../../assets/images/table/sharp/head_large_notte.webp") as number,
  },
  petrolio: {
    whole: () => require("../../assets/images/table/cloth_petrolio.webp") as number,
    wide: () => require("../../assets/images/table/sharp/wide_petrolio.webp") as number,
    table: () => require("../../assets/images/table/sharp/table_petrolio.webp") as number,
    wideMid: () => require("../../assets/images/table/sharp/wide_mid_petrolio.webp") as number,
    tableMid: () => require("../../assets/images/table/sharp/table_mid_petrolio.webp") as number,
    tableLarge: () => require("../../assets/images/table/sharp/table_large_petrolio.webp") as number,
    head: () => require("../../assets/images/table/sharp/head_petrolio.webp") as number,
    tall: () => require("../../assets/images/table/sharp/tall_petrolio.webp") as number,
    headLarge: () => require("../../assets/images/table/sharp/head_large_petrolio.webp") as number,
  },
};

/** What the effects throw and lay: every sprite of theirs, on one sheet (particleSprites.ts). */
export const PIECES_ART = () => require("../../assets/images/table/pieces.webp") as number;

/** The same dust and grains as the app draws them, each a picture of its own, and the lights along the rim: on a straight, where it goes into a corner, and round one (rimLights.ts). */
export const DUST_ART = () => require("../../assets/images/table/dust.webp") as number;
export const GRAINS_ART = () => require("../../assets/images/table/grains.webp") as number;
export const RIM_LIGHT_ART = {
  along: () => require("../../assets/images/table/rim_along.webp") as number,
  into: () => require("../../assets/images/table/rim_into.webp") as number,
  round: () => require("../../assets/images/table/rim_round.webp") as number,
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

/** The bottom lamp's shade over a table only watched: `lamp_hand` with its row 448 carried down to the foot, where a player's hand would lie in the dark and here somebody sits. */
export const FOOT_SHADE = lampShade(() => require("../../assets/images/table/lamp_foot.webp") as number);

/** The light that runs along the rim, in the picture's units. */
export const GLINT_ART = { art: () => require("../../assets/images/table/lamp_glint.webp") as number, ...LAMP_GLINT };

/** The lamps' pictures, each once. */
const lampPictures = (): number[] => [...new Set([...Object.values(LAMP_ART).flatMap(({ shade, edges }) => [shade, ...edges]), GLINT_ART].map(({ art }) => art()))];

/** The piece of the table's picture its carved sign lies in, in the picture's units. */
export const SIGN_BOX = { x: 376, y: 148, w: 248, h: 232 } as const;
/** Each suit carved there: its edge in the light the table always stands in, and what each lamp leaves dark of it. The right lamp's is the left's turned over. */
export const SIGN_ART: Record<Suit, Readonly<Record<"ground" | "left" | "top" | "hand", () => number>>> = {
  spades: {
    ground: () => require("../../assets/images/table/signs/spades_ground.webp") as number,
    left: () => require("../../assets/images/table/signs/spades_left.webp") as number,
    top: () => require("../../assets/images/table/signs/spades_top.webp") as number,
    hand: () => require("../../assets/images/table/signs/spades_hand.webp") as number,
  },
  hearts: {
    ground: () => require("../../assets/images/table/signs/hearts_ground.webp") as number,
    left: () => require("../../assets/images/table/signs/hearts_left.webp") as number,
    top: () => require("../../assets/images/table/signs/hearts_top.webp") as number,
    hand: () => require("../../assets/images/table/signs/hearts_hand.webp") as number,
  },
  clubs: {
    ground: () => require("../../assets/images/table/signs/clubs_ground.webp") as number,
    left: () => require("../../assets/images/table/signs/clubs_left.webp") as number,
    top: () => require("../../assets/images/table/signs/clubs_top.webp") as number,
    hand: () => require("../../assets/images/table/signs/clubs_hand.webp") as number,
  },
  diamonds: {
    ground: () => require("../../assets/images/table/signs/diamonds_ground.webp") as number,
    left: () => require("../../assets/images/table/signs/diamonds_left.webp") as number,
    top: () => require("../../assets/images/table/signs/diamonds_top.webp") as number,
    hand: () => require("../../assets/images/table/signs/diamonds_hand.webp") as number,
  },
};
/** The cloth without the edge of the spade its picture has there. */
export const SIGN_CLOTH_ART: Record<TableFeltId, () => number> = {
  verde: () => require("../../assets/images/table/signs/cloth_verde.webp") as number,
  blu: () => require("../../assets/images/table/signs/cloth_blu.webp") as number,
  bordeaux: () => require("../../assets/images/table/signs/cloth_bordeaux.webp") as number,
  rosso: () => require("../../assets/images/table/signs/cloth_rosso.webp") as number,
  notte: () => require("../../assets/images/table/signs/cloth_notte.webp") as number,
  petrolio: () => require("../../assets/images/table/signs/cloth_petrolio.webp") as number,
};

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

/** A run's name with its length. */
export const RUN_ART: Record<Locale, Record<number, WordArt>> = {
  it: { 7: { art: () => require("../../assets/images/table/run_it7.webp") as number, aspect: 604 / 156 }, 8: { art: () => require("../../assets/images/table/run_it8.webp") as number, aspect: 622 / 156 }, 9: { art: () => require("../../assets/images/table/run_it9.webp") as number, aspect: 620 / 156 }, 10: { art: () => require("../../assets/images/table/run_it10.webp") as number, aspect: 840 / 192 }, 11: { art: () => require("../../assets/images/table/run_it11.webp") as number, aspect: 790 / 192 }, 12: { art: () => require("../../assets/images/table/run_it12.webp") as number, aspect: 826 / 192 }, 13: { art: () => require("../../assets/images/table/run_it13.webp") as number, aspect: 828 / 192 } },
  en: { 7: { art: () => require("../../assets/images/table/run_en7.webp") as number, aspect: 872 / 156 }, 8: { art: () => require("../../assets/images/table/run_en8.webp") as number, aspect: 890 / 156 }, 9: { art: () => require("../../assets/images/table/run_en9.webp") as number, aspect: 890 / 156 }, 10: { art: () => require("../../assets/images/table/run_en10.webp") as number, aspect: 1168 / 192 }, 11: { art: () => require("../../assets/images/table/run_en11.webp") as number, aspect: 1120 / 192 }, 12: { art: () => require("../../assets/images/table/run_en12.webp") as number, aspect: 1152 / 192 }, 13: { art: () => require("../../assets/images/table/run_en13.webp") as number, aspect: 1156 / 192 } },
  sq: { 7: { art: () => require("../../assets/images/table/run_sq7.webp") as number, aspect: 680 / 156 }, 8: { art: () => require("../../assets/images/table/run_sq8.webp") as number, aspect: 696 / 156 }, 9: { art: () => require("../../assets/images/table/run_sq9.webp") as number, aspect: 694 / 156 }, 10: { art: () => require("../../assets/images/table/run_sq10.webp") as number, aspect: 920 / 192 }, 11: { art: () => require("../../assets/images/table/run_sq11.webp") as number, aspect: 878 / 192 }, 12: { art: () => require("../../assets/images/table/run_sq12.webp") as number, aspect: 906 / 192 }, 13: { art: () => require("../../assets/images/table/run_sq13.webp") as number, aspect: 910 / 192 } },
};

/** What the rarer plays are drawn from, to be fetched once the table is up. */
export const playPictures = (locale: Locale, cloth: TableFeltId): number[] => [
  ...Object.values(RUN_ART[locale]).map(({ art }) => art()),
  ...Object.values(SIGN_ART).flatMap((of) => Object.values(of).map((art) => art())),
  SIGN_CLOTH_ART[cloth](),
];

/** What a table on one of these cloths is drawn from, to be fetched before it opens. */
export const tablePictures = (cloths: readonly TableFeltId[], locale: Locale): number[] => [
  ...cloths.map((id) => TABLE_COPIES[id].whole()),
  ...lampPictures(),
  PIECES_ART(),
  BOMB_ART[locale].art(),
  ROYAL_ART[locale].art(),
];
