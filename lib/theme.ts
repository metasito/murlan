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

export function makeLayeredShadow(layers: ShadowLayer[], elevation: number): Record<string, any> {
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

/** The web table's cast, in window points, which `useCardCast` sets on the table's root as these custom properties. */
export const TABLE_CAST = { x: "--card-cast-x", y: "--card-cast-y" } as const;

/** A card view's own contact+fall pair; on the web table a resting card's fall reads `TABLE_CAST`. */
export function cardShadow(kind: keyof typeof CARD_LAYERS, cast: "table" | null = null): Record<string, any> {
  const [contact, fall] = CARD_LAYERS[kind];
  if (!cast || kind === "lifted") return makeLayeredShadow([contact, fall], CARD_ELEVATION[kind]);
  const x = `var(${TABLE_CAST.x}, 0px)`;
  const y = `var(${TABLE_CAST.y}, ${fall.offsetY}px)`;
  return {
    boxShadow: `${shadowCss("0px", `${contact.offsetY}px`, contact.radius, contact.color, contact.opacity)}, ${shadowCss(x, y, fall.radius, fall.color, fall.opacity)}`,
  };
}

const contacts: Partial<Record<"face" | "back", { s: number; style: { boxShadow: string } }>> = {};

/**
 * A table card's contact alone, at the table's scale `s`, where the Skia felt draws its cast. Only where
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

// Authored at scale 1, where the table's own shadows are quoted. The art
// direction measures them at 2x, so every distance here is half the figure on
// artboard A.
/** A panel's light along its upper edge, and the one shadow everything raised off a room casts. */
export const PanelEdge = `inset 0px 1px 0px ${withAlpha('#FFFFFF', 0.16)}, 0px 6px 14px ${withAlpha('#000000', 0.35)}`;

/** How far a panel's shadow reaches: the room a scroller leaves at its sides, so it does not cut one off. */
export const PANEL_REACH = 14;

/**
 * What the menu's things are made of, for a box that cannot be one of `components/parts`: the wide slab
 * words stand on, the groove something is chosen or typed in, a key to press, and the ivory key that is chosen.
 */
export const Surface = {
  ground: { backgroundColor: Enamel.ground, boxShadow: `inset 0px 1px 0px ${Enamel.slab.lip}, inset 0px 0px 0px 1px ${Enamel.slab.edge}, 0px 8px 18px ${withAlpha('#000000', 0.35)}` },
  sunk:   { backgroundColor: Enamel.track.foot, boxShadow: `inset 0px 2px 5px #000000, 0px 1px 0px ${Enamel.track.under}` },
  key:    { backgroundColor: Enamel.slab.lit, boxShadow: `inset 0px 1px 0px ${Enamel.slab.lip}, inset 0px 0px 0px 1px ${Enamel.slab.edge}, 0px 3px 0px ${Enamel.slab.side}` },
  ivory:  { backgroundColor: Enamel.ivory.lit, boxShadow: `0px 3px 0px ${Enamel.ivory.side}, 0px 6px 10px ${withAlpha('#000000', 0.45)}` },
} as const;

/** The side a chosen chip shows, as the gold button shows its own. */
export const ChosenSide = `0px 2px 0px #CFC7B4, 0px 5px 10px ${withAlpha('#000000', 0.3)}`;

export const Shadow = {
  button: makeShadow('#000000', 0, 4, 0.45, 10, 8),
  dark: makeShadow('#000000', 0, 4, 0.5, 8, 8),
  cardGlow: makeShadow(CardGlow.color, 0, 0, CardGlow.alpha, CardGlow.blur, 0),
  litCard: makeShadow(Colors.goldLit, 0, 0, 1, RoundMoment.litGlowPt, 0),
  raised: makeShadow('#000000', 0, 2, 0.4, 8, 10),
  overlay: makeShadow('#000000', 0, 8, 0.5, 32, 20),
  card: cardShadow("face"),
  cardLifted: cardShadow("lifted"),
  cardBack: cardShadow("back"),
};
