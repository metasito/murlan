import { memo, useMemo } from "react";
import { Image, Platform, StyleSheet, View, type ViewStyle } from "react-native";
import { Asset } from "expo-asset";
import { BACK_ART } from "@/components/CardView";
import { heldFan, type HeldBack } from "@/components/fanGeometry";
import { drawnDisc, type OpponentSide } from "@/components/seatLayout";
import { a11yHidden } from "@/lib/a11y";
import { useCardBackId, type CardBackId } from "@/lib/cosmetics";
import { fanBacks } from "./cardRects";
import { useCardTable, useStaticCardRects } from "./useCardRects";

// The mockup's back (#2192), in its own units: lengths are px of a 42-point-tall back, scaled by `s`.
const BACK_FILL = "#13213f";
const EDGE_INK = "255,246,228";
const RIM = "rgba(255,250,240,.24)";
const RIM_TOP = "rgba(255,250,240,.30)";
const SPEC_INK = "255,244,222";
const SHADE_INK = "4,8,16";
const CONTACT = "rgba(0,0,0,.55)";
const UNIT_H = 42;
const RADIUS = 2.4;
const SPEC_HALF = 16;

/**
 * A back's paint layers, top first: the lamp's highlight, the rims, the free edge's light, the top-lit wash, the lamp's
 * shade. The rims are gradients, not inset shadows or a border: a card on the felt carries no shadow of its own (the felt
 * casts every card's, `tests/native/tableCards.test.tsx`), and a border reads as a second frame (`tests/e2e/cardScale.spec.ts`).
 */
function layers({ light, w, h }: HeldBack, s: number, mirrored: boolean): string[] {
  const edge = `linear-gradient(${mirrored ? "to left" : "to right"}, rgba(${EDGE_INK},.75), rgba(${EDGE_INK},.75) ${0.55 * s}px, rgba(${EDGE_INK},.10) ${1.1 * s}px, rgba(${EDGE_INK},0) ${3 * s}px)`;
  const wash = "linear-gradient(to bottom, rgba(255,238,205,.16), rgba(255,238,205,0) 30%, rgba(0,0,0,0) 62%, rgba(0,0,0,.28))";
  const dark = light?.dark ?? 0;
  const shade = `linear-gradient(rgba(${SHADE_INK},${dark.toFixed(3)}), rgba(${SHADE_INK},${dark.toFixed(3)}))`;
  const spec = light ? light.spec : 0;
  const at = light ? light.at : 50;
  const highlight = `linear-gradient(${light ? light.angle : 115}deg, rgba(255,255,255,0) ${(at - SPEC_HALF).toFixed(1)}%, rgba(${SPEC_INK},${spec.toFixed(3)}) ${at.toFixed(1)}%, rgba(255,255,255,0) ${(at + SPEC_HALF).toFixed(1)}%)`;
  const [x, y, top] = [(40 * s) / w, (40 * s) / h, (80 * s) / h];
  // Each rim fades over twice its width rather than stopping hard: a hard stop under a point wide lands on whole device
  // pixels differently at DPR 2 and 3 (`tests/e2e/tableDpr3.spec.ts`); the fade carries the same light.
  const sides = `linear-gradient(to right, ${RIM}, rgba(0,0,0,0) ${2 * x}%, rgba(0,0,0,0) ${100 - 2 * x}%, ${RIM})`;
  const ends = `linear-gradient(to bottom, ${RIM_TOP}, rgba(0,0,0,0) ${2 * top}%, rgba(0,0,0,0) ${100 - 2 * y}%, ${RIM})`;
  return [highlight, sides, ends, edge, wash, shade];
}

/** Where a back stands: its box on the hand's grip, turned there by its whole baked chain. */
function placed(back: HeldBack): ViewStyle {
  return {
    position: "absolute",
    left: -back.origin.x,
    top: -back.origin.y,
    width: back.w,
    height: back.h,
    transformOrigin: [back.origin.x, back.origin.y, 0],
    // React Native Web writes `matrix` as a 2D `matrix()`; the 16 numbers are CSS's `matrix3d`.
    transform: [Platform.OS === "web" ? ({ matrix3d: back.matrix } as never) : { matrix: back.matrix }],
  } as ViewStyle;
}

/** Web: one element per back, its art and every light in its stacked backgrounds, the highlight screened over the rest. */
function WebBack({ id, back, art, mirrored, zIndex }: { id: string; back: HeldBack; art: string; mirrored: boolean; zIndex: number }) {
  const s = back.h / UNIT_H;
  const paint = [...layers(back, s, mirrored), `url(${art})`];
  const style = {
    ...placed(back),
    zIndex,
    borderRadius: RADIUS * s,
    backgroundColor: BACK_FILL,
    backgroundImage: paint.join(", "),
    backgroundSize: "100% 100%",
    backgroundRepeat: "no-repeat",
    backgroundBlendMode: paint.map((_, i) => (i === 0 ? "screen" : "normal")).join(", "),
  } as ViewStyle;
  return <View testID="seat-back" nativeID={`card-${id}`} style={style} />;
}

/** Native: the art, and one overlay carrying the light; React Native's gradients take no image layer. */
function NativeBack({ id, back, art, mirrored, zIndex }: { id: string; back: HeldBack; art: number; mirrored: boolean; zIndex: number }) {
  const s = back.h / UNIT_H;
  const round = { borderRadius: RADIUS * s };
  return (
    <View testID="seat-back" nativeID={`card-${id}`} style={[placed(back), round, { zIndex, backgroundColor: BACK_FILL }]}>
      <Image source={art} style={[StyleSheet.absoluteFill, round]} resizeMode="stretch" {...a11yHidden()} />
      <View style={[StyleSheet.absoluteFill, round, { backgroundImage: layers(back, s, mirrored).join(", ") } as ViewStyle]} />
    </View>
  );
}

const webArt = (id: CardBackId) => `"${Asset.fromModule(BACK_ART[id]()).uri}"`;

/**
 * A seat's hand of `count` backs, laid out in its ring's own box and drawn from the ring's centre. Static: every back's transform and
 * light is decided once per count (`heldFan`), and nothing animates.
 */
export const HeldHand = memo(function HeldHand({ count, side, scale }: { count: number; side: OpponentSide; scale: number }) {
  const fan = useMemo(() => heldFan(side, count, scale), [side, count, scale]);
  const table = useCardTable();
  const ring = table?.seats[side];
  const drawn = useMemo(() => (ring && fan.contact ? fanBacks({ x: ring.x + fan.grip.x, y: ring.y + fan.grip.y }, fan) : []), [ring, fan]);
  useStaticCardRects(table, `fan:${side}:`, drawn);
  const backId = useCardBackId();
  const art = useMemo(() => (Platform.OS === "web" ? webArt(backId) : BACK_ART[backId]()), [backId]);
  if (count <= 0) return null;
  const { contact } = fan;
  return (
    <View pointerEvents="none" style={[styles.grip, { left: drawnDisc(scale) / 2 + fan.grip.x, top: drawnDisc(scale) / 2 + fan.grip.y }]} {...a11yHidden()}>
      {contact && (
        <View
          testID="seat-fan-contact"
          style={{ position: "absolute", left: -contact.w / 2, top: -contact.h / 2, width: contact.w, height: contact.h, backgroundImage: `radial-gradient(closest-side, ${CONTACT}, transparent)` } as ViewStyle}
        />
      )}
      {fan.backs.map((back, i) =>
        typeof art === "string" ? <WebBack key={i} id={`fan:${side}:${i}`} back={back} art={art} mirrored={fan.mirrored} zIndex={i} /> : <NativeBack key={i} id={`fan:${side}:${i}`} back={back} art={art} mirrored={fan.mirrored} zIndex={i} />
      )}
    </View>
  );
});

const styles = StyleSheet.create({ grip: { position: "absolute", width: 0, height: 0 } });
