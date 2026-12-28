import { useEffect, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { cancelAnimation, ReduceMotion, useAnimatedStyle, useSharedValue, withSequence, withTiming } from "react-native-reanimated";
import { boxStyle } from "@/components/boxStyle";
import { tableFontSize } from "@/components/cardFaceModel";
import { FRAME_TALL } from "@/components/parts/frameModel";
import { Portrait } from "@/components/parts/Portrait";
import { Slab } from "@/components/parts/Slab";
import { Leaves, useLanding } from "@/components/sheetMotion";
import type { Rect } from "@/components/tableLayout";
import { a11yGroup, a11yHidden, a11yVeiled } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { Font, Motion, TableLook } from "@/lib/theme";
import { ClothSlab, SlabWords } from "./ClothSlab";
import { CLOTH_SLAB, EXCHANGE_SLAB } from "./clothSlabModel";
import type { ExchangeSays } from "./exchangeModel";
import { MedalFace } from "./medal";
import type { Seated } from "./matchBoard";
import { TableText } from "./TableText";
import { evenly } from "@/lib/evenly";

const PULSE = { scale: 1.06, dim: 0.45 };

/** Beats twice at every refused card, `pulse` counting them. */
function useRefusal(pulse: number) {
  const reduceMotion = usePrefersReducedMotion();
  const beat = useSharedValue(1);
  const dim = useSharedValue(1);
  useEffect(() => {
    if (pulse === 0) return;
    const [value, to] = reduceMotion ? [dim, PULSE.dim] : [beat, PULSE.scale];
    const leg = { duration: Motion.duration.tap, reduceMotion: ReduceMotion.Never };
    value.set(withSequence(ReduceMotion.Never, withTiming(to, leg), withTiming(1, leg), withTiming(to, leg), withTiming(1, leg)));
    return () => cancelAnimation(value);
  }, [pulse, reduceMotion, beat, dim]);
  return useAnimatedStyle(() => ({ opacity: dim.value, transform: [...evenly(beat.value)] }));
}

/** Somebody the exchange is about, with the medal of the round that brought it. */
function Trader({ who, place, seats, scale: u, named = false }: { who: Seated; place: number; seats: number; scale: number; named?: boolean }) {
  const px = EXCHANGE_SLAB;
  const size = px.medal * u;
  return (
    <View testID="exchange-trader">
      <Portrait name={who.name} look={who.look} difficulty={who.difficulty} w={px.figure * u} />
      <View style={[styles.medal, { right: -size / 4, top: px.figure * FRAME_TALL * u - size }]}>
        <MedalFace testID="exchange-medal" place={place} seats={seats} size={size} />
      </View>
      {named && (
        <TableText numberOfLines={1} style={[styles.name, { width: px.figure * u, height: px.name * u, lineHeight: px.name * u, fontSize: tableFontSize(CLOTH_SLAB.note, u) }]}>{who.name}</TableText>
      )}
    </View>
  );
}

/**
 * The exchange on the cloth. While a card is on its way the two it goes between stand at the slab's ends, each on
 * the side of the table they sit at, and the card rests between them; while one of them chooses, they stand alone
 * beside what is asked. Drawn under the cards that fly.
 */
export function ExchangeSlab({ says, figures, places, ask, scale: u, pulse, veiled }: {
  says: ExchangeSays;
  figures: readonly Seated[];
  /** Where a card is passed, and where one is asked for, in the points this is drawn in. */
  places: { pass: Rect; ask: Rect };
  /** The choice is the viewer's. */
  ask: boolean;
  scale: number;
  pulse: number;
  veiled: boolean;
}) {
  const refused = useRefusal(pulse);
  if (says.kind === "ask") {
    return (
      <View testID={says.asks ? "exchange-prompt" : undefined} pointerEvents="none" {...(ask ? a11yGroup(says.sentence) : a11yHidden())} {...a11yVeiled(veiled)} style={[styles.place, boxStyle(places.ask)]}>
        <Animated.View testID="exchange-prompt-pulse" {...a11yHidden()} style={[StyleSheet.absoluteFill, refused]}>
          <ClothSlab
            testID="exchange-slab"
            at={{ ...places.ask, x: 0, y: 0 }}
            scale={u}
            lead={<Trader who={figures[says.who.seat]} place={says.who.place} seats={figures.length} scale={u} />}
            sentence={says.sentence}
            note={says.note?.text}
            noteID={says.note?.testID}
          />
        </Animated.View>
      </View>
    );
  }
  return <PassSlab says={says} figures={figures} at={places.pass} scale={u} />;
}

/** Words that come on a slab already there: seen from their first frame, which is the card's at rest. */
function Coming({ children }: { children: ReactNode }) {
  const reduceMotion = usePrefersReducedMotion();
  const seen = useOwnedValue(reduceMotion ? 1 : 0.3);
  useEffect(() => {
    seen.set(withTiming(1, { duration: Motion.duration.notice }));
  }, [seen]);
  return <Animated.View style={useAnimatedStyle(() => ({ opacity: seen.value }))}>{children}</Animated.View>;
}

/** A card on its way between the two at the slab's ends. */
function PassSlab({ says, figures, at, scale: u }: { says: Extract<ExchangeSays, { kind: "pass" }>; figures: readonly Seated[]; at: Rect; scale: number }) {
  const reduceMotion = usePrefersReducedMotion();
  const lands = useLanding();
  const px = CLOTH_SLAB;
  const { closes } = says;
  const there = useOwnedValue(1);
  useEffect(() => {
    if (closes) there.set(withTiming(0, { duration: Motion.duration.tap, reduceMotion: ReduceMotion.Never }));
  }, [closes, there]);
  const closing = useAnimatedStyle(() => ({ opacity: there.value }));
  return (
    <Animated.View
      testID="exchange-slab"
      pointerEvents="none"
      {...a11yHidden()}
      exiting={reduceMotion ? undefined : Leaves}
      style={[styles.place, boxStyle(at)]}
    >
      <Animated.View style={[StyleSheet.absoluteFill, closing]}>
        <Animated.View style={[StyleSheet.absoluteFill, lands]}>
          <Slab k={u} corner={px.corner} style={[styles.face, { paddingHorizontal: px.side * u, paddingTop: px.over * u, paddingBottom: px.over * u }]}>
            <View style={styles.ends}>
              {says.ends.map((end) => (
                <Trader key={end.seat} named who={figures[end.seat]} place={end.place} seats={figures.length} scale={u} />
              ))}
            </View>
            <View style={[styles.foot, { height: (px.line + px.noteLine) * u }]}>
              {says.said && (
                <Coming>
                  <SlabWords scale={u} sentence={says.sentence} sentenceID={says.sentenceID} note={says.note?.text ?? " "} noteID={says.note?.testID} />
                </Coming>
              )}
            </View>
          </Slab>
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  place: { position: "absolute" },
  face: { flex: 1 },
  ends: { flex: 1, flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between" },
  foot: { alignItems: "center" },
  medal: { position: "absolute" },
  name: { fontFamily: Font.tableText, color: TableLook.ivory, textAlign: "center" },
});
