// Design system entry point: re-exports the pure tokens and adds the
// platform-aware Shadow.
import { Platform } from "react-native";

import { CardGlow, CardShadow, Colors, Enamel, RoundMoment, withAlpha } from "./tokens";

export * from "./tokens";

// Exported because the table's shadows scale with the card, so they cannot be
// frozen into the `Shadow` map below.
export function makeShadow(
  color: string,
  offsetX: number,
  offsetY: number,
  opacity: number,
  radius: number,
  elevation: number
): Record<string, any> {
  return makeLayeredShadow([{ color, offsetX, offsetY, opacity, radius }], elevation);
}

export interface ShadowLayer {
  color: string;
  offsetX?: number;
  offsetY: number;
  opacity: number;
  radius: number;
}

/**
 * A card lying on cloth casts two shadows, and having only one is what makes it
 * read as a sticker: a tight near-offsetless **contact** shadow in the
 * millimetre where card meets felt, and a softer **cast** shadow thrown away
 * from it. Lifting the card moves them in opposite directions — the contact
 * weakens and spreads as the card leaves the cloth, the cast travels and
 * softens.
 *
 * `boxShadow` takes a list, on web and — since RN 0.76, under the New
 * Architecture this app enables — on native too, so both layers ride one prop
 * on one node rather than a wrapper view per shadow.
 */
const shadowCss = (x: string, y: string, radius: number, color: string, opacity: number) =>
  `${x} ${y} ${radius}px ${withAlpha(color, opacity)}`;

/** Android draws an outset `boxShadow` only from 9; below it the prop is ignored outright. */
export function drawsBoxShadow(): boolean {
  const api = Number(Platform.Version);
  return !(Platform.OS === "android" && Number.isFinite(api) && api < 28);
}

export function makeLayeredShadow(layers: readonly ShadowLayer[], elevation: number): Record<string, any> {
  // Where `boxShadow` is not drawn, the single-shadow props carry the cast
  // layer. There Android reads only `elevation`, so it is floored: a caller
  // passing 0 would otherwise get no shadow at all.
  if (!drawsBoxShadow()) {
    const cast = layers[layers.length - 1];
    return {
      shadowColor: cast.color,
      shadowOffset: { width: cast.offsetX ?? 0, height: cast.offsetY },
      shadowOpacity: cast.opacity,
      shadowRadius: cast.radius,
      elevation: Math.max(elevation, Math.ceil(cast.radius / 2)),
    };
  }
  return {
    boxShadow: layers
      .map(({ color, offsetX = 0, offsetY, opacity, radius }) => shadowCss(`${offsetX}px`, `${offsetY}px`, radius, color, opacity))
      .join(", "),
  };
}

const contactLayer = (opacity: number) => ({ color: '#000000', offsetY: CardShadow.contact.y, opacity, radius: CardShadow.contact.blur });
const fallLayer = { color: '#000000', offsetY: CardShadow.fall.drop, opacity: CardShadow.cast.alpha, radius: CardShadow.cast.blur };

const CARD_LAYERS = {
  /** A card resting on the felt. */
  face: [contactLayer(CardShadow.alpha.face), fallLayer],
  /** A card held above the cloth: the one card whose shadow is larger than the contact and the felt's cast. */
  lifted: [
    contactLayer(CardShadow.alpha.face),
    { color: '#000000', offsetY: CardShadow.lifted.y, opacity: CardShadow.lifted.alpha, radius: CardShadow.lifted.blur },
  ],
  /** A card of the viewer's held hand, its shade on the card at its left. */
  held: [
    contactLayer(CardShadow.alpha.face),
    { color: '#000000', offsetX: CardShadow.held.x, offsetY: CardShadow.held.y, opacity: CardShadow.held.alpha, radius: CardShadow.held.blur },
  ],
  /** A card back: an opponent's fan resting on the felt. */
  back: [contactLayer(CardShadow.alpha.back), fallLayer],
} as const;
const CARD_ELEVATION = { face: 3, lifted: 14, held: 5, back: 5 } as const;

export function cardShadow(kind: keyof typeof CARD_LAYERS): Record<string, any> {
  return makeLayeredShadow(CARD_LAYERS[kind], CARD_ELEVATION[kind]);
}

const contacts: Partial<Record<"face" | "back", { s: number; style: { boxShadow: string } }>> = {};

/**
 * A table card's contact alone, at the table's scale `s`, as the browser harness knows it. Only where
 * `boxShadow` is drawn (`cardContacts`): `elevation`, the only fallback, paints a card over its later siblings.
 */
export function cardContact(kind: "face" | "back", s: number): { boxShadow: string } {
  const last = contacts[kind];
  if (last?.s === s) return last.style;
  const { color, offsetY, opacity, radius } = contactLayer(CardShadow.alpha[kind]);
  const style = { boxShadow: shadowCss("0px", `${offsetY * s}px`, radius * s, color, opacity) };
  contacts[kind] = { s, style };
  return style;
}

/** How high a piece of enamel stands on its own side. */
const EDGE = 3;
/** The edges of the enamel's pieces, `k` times as large, and of a groove cut into one. */
export const EnamelEdge = {
  /** Along the foot of a field whose words were refused. */
  refused: `0px 3px 0px ${Enamel.red.face}`,
  /** Let into the wall: a frame's outline and the window in it, of a place `w` wide, and the hollow two partners share. */
  pressed: (w: number) => `inset 0px ${w * 0.03}px ${w * 0.05}px rgba(0,0,0,0.55), 0px 1.5px 0px rgba(255,255,255,0.22)`,
  window: (w: number) => `inset 0px ${w * 0.04}px ${w * 0.1}px rgba(0,0,0,0.5), 0px 1px 0px rgba(255,255,255,0.16)`,
  tray: (own: boolean) => `inset 0px 0px 0px 1.5px ${own ? "rgba(255,255,255,0.75)" : "rgba(0,0,0,0.7)"}, inset 0px 4px 9px rgba(0,0,0,0.45), 0px 1px 0px rgba(255,255,255,0.16)`,
  slab: (k: number) => `inset 0px 1px 0px ${Enamel.slab.lip}, inset 0px 0px 0px 1px ${Enamel.slab.edge}, 0px ${EDGE * k}px 0px ${Enamel.slab.side}`,
  gold: (k: number) => `inset 0px 1px 0px ${Enamel.gold.lip}, 0px ${EDGE * k}px 0px ${Enamel.gold.side}`,
  ivory: (k: number, side = EDGE) => `0px ${side * k}px 0px ${Enamel.ivory.side}`,
  sunk: `inset 0px 2px 5px #000000, 0px 1px 0px ${Enamel.track.under}`,
} as const;

/** What stands out of the wall or lies in it, with its shadow; where that is ignored, one plain line along its foot in its side's colour. */
export const withEdge = (boxShadow: string, side: string, width: number = EDGE) =>
  drawsBoxShadow() ? { boxShadow } : { borderBottomWidth: width, borderBottomColor: side };
/** The same for a card on the cloth, whose edge is all that parts it from the next. */
export const cardEdge = (boxShadow: string) => withEdge(boxShadow, withAlpha('#000000', 0.35), 1);

/** A piece of enamel on its side, `k` times as large, over what it casts besides. */
export const enamelEdge = (of: "slab" | "gold" | "ivory", k = 1, { side = EDGE, cast }: { side?: number; cast?: string } = {}) => {
  const edge = of === "ivory" ? EnamelEdge.ivory(k, side) : EnamelEdge[of](k);
  return withEdge(cast ? `${edge}, ${cast}` : edge, Enamel[of].side, side * k);
};
export const sunkEdge = withEdge(EnamelEdge.sunk, Enamel.track.under, 1);

/**
 * What the menu's things are made of, for a box that cannot be one of `components/parts`: the wide slab
 * words stand on, the groove something is chosen or typed in, a key to press, and the ivory key that is chosen.
 */
export const Surface = {
  ground: { backgroundColor: Enamel.ground, ...withEdge(`inset 0px 1px 0px ${Enamel.slab.lip}, inset 0px 0px 0px 1px ${Enamel.slab.edge}, 0px 8px 18px ${withAlpha('#000000', 0.35)}`, Enamel.slab.side) },
  sunk:   { backgroundColor: Enamel.track.foot, ...sunkEdge },
  key:    { backgroundColor: Enamel.slab.lit, ...enamelEdge("slab") },
  ivory:  { backgroundColor: Enamel.ivory.lit, ...enamelEdge("ivory", 1, { cast: `0px 6px 10px ${withAlpha('#000000', 0.45)}` }) },
} as const;

export const Shadow = {
  cardGlow: makeShadow(CardGlow.color, 0, 0, CardGlow.alpha, CardGlow.blur, 0),
  litCard: makeShadow(Colors.goldLit, 0, 0, 1, RoundMoment.litGlowPt, 0),
  raised: makeShadow('#000000', 0, 2, 0.4, 8, 10),
  overlay: makeShadow('#000000', 0, 8, 0.5, 32, 20),
};
