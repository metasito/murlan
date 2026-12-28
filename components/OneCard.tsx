import React, { useState, type ReactNode } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useDerivedValue, type SharedValue } from "react-native-reanimated";
import { useNamePlace } from "@/components/bannerPlace";
import { leafWindow, type CardPlace } from "@/components/cardPlace";
import { OfflineLine, useDeviceOffline } from "@/components/OfflineBanner";
import { useLift, useOpening } from "@/components/PageRoom";
import type { Mood } from "@/components/parts/Eyes";
import type { Figure } from "@/components/parts/figureModel";
import { alongRim, Depth, FRAME_TALL, frameMost, FRAME_WINDOW, Rim, Shade } from "@/components/parts/Frame";
import { Gradient } from "@/components/parts/Gradient";
import { Portrait } from "@/components/parts/Portrait";
import { useRoomMode } from "@/components/roomMode";
import { along } from "@/lib/timeline/easing";
import { evenly } from "@/lib/evenly";
import { ownLayer, underway } from "@/lib/motion";
import { useDensity } from "@/lib/sharp";
import { useInFront } from "@/lib/useInFront";
import { CardInside, Colors, FigureMedals, Radius, Spacing } from "@/lib/theme";

/** Whoever has no name yet: a person all the same, for the page is about one. */
const NOBODY: Figure = { hat: "crown", who: "person", medal: FigureMedals[1] };
/** Whole behind the metal, the hat's highest bell with it. */
const STANDS = { scale: 0.75, y: 0.02 };
/** How far the half that is written on reaches under the leaf. */
const TUCK = 24;
/** The leaf's own shade on the half beside it, and the light across that. */
const FALL = { w: 20, ink: "rgba(0,0,0,0.42)" };
const SHINE = ["rgba(255,255,255,0)", "rgba(255,255,255,0)", "rgba(255,255,255,0.05)", "rgba(255,255,255,0.05)", "rgba(255,255,255,0)"] as const;
const SHINE_AT = [0, 0.42, 0.43, 0.6, 0.61] as const;
const CORNER = 0.09;
const NOWHERE = { left: 0, width: 0, middle: 0 };
/** Further than the shadow and the metal reach past the card. */
const PAST = 160;
/** How far open the card is when its words begin to show, and how far they come. */
const WORDS = { from: 0.45, by: 18 };

/** What is written on the card: it comes as its half has come out, and never on the metal at that half's edge: `room` slides with it, and what is in there against it. */
function Written({ open, toGo, sideways, room, within, children }: { open: SharedValue<number>; toGo: SharedValue<number>; sideways: boolean; room: ViewStyle; within: ViewStyle; children: ReactNode }) {
  const shown = useAnimatedStyle(() => {
    const seen = along(open.get(), WORDS.from, 1);
    return { opacity: seen, transform: [{ translateX: (seen - 1) * WORDS.by }] };
  });
  const edge = useAnimatedStyle(() => ({ transform: sideways ? [{ translateX: -toGo.get() }] : [{ translateY: -toGo.get() }], ...ownLayer(underway(open.get())) }));
  const stays = useAnimatedStyle(() => ({ transform: sideways ? [{ translateX: toGo.get() }] : [{ translateY: toGo.get() }] }));
  return (
    <Animated.View pointerEvents="box-none" style={[styles.clip, room, edge]}>
      <Animated.View pointerEvents="box-none" style={[styles.written, within, stays]}>
        <Animated.View style={[styles.fill, shown]}>{children}</Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

/**
 * The menu's card opened up: whose page it is on the one half, and beside it, or upright under it, what is asked or told.
 * Shut it is a menu card and nothing else; the written half slides out from under it with the card's far side.
 */
export function OneCard({ place, name = "", mood, says: told, children }: { place: CardPlace; name?: string; mood?: Mood; /** What the figure says, over its own foot. */ says?: ReactNode; children: ReactNode }) {
  const { w, h, leaf, column } = place;
  const open = useOpening();
  const lying = leaf ?? { w, h };
  const lifted = useLift({ x: place.x, y: place.y, ...lying });
  const offline = useDeviceOffline();
  // Beside the card there is no title row to say it in.
  const cut = place.beside && offline && <View style={styles.offline}><OfflineLine /></View>;
  const mode = useRoomMode();
  const inFront = useInFront();
  const givesWay = useNamePlace(inFront && place.notice !== null, place.notice ?? NOWHERE);
  const sideways = place.along === "x";
  const long = sideways ? w : h;
  const wide = sideways ? h : w;
  const shut = leaf ? (sideways ? leaf.w : leaf.h) : long;
  const seam = leaf ? leafWindow(leaf, place.along) : 0;
  const of = Math.min(leaf?.w ?? w, (leaf?.h ?? h) / FRAME_TALL, frameMost(useDensity()));
  const tuck = leaf ? TUCK : 0;
  const toGo = useDerivedValue(() => (1 - open.get()) * (long - shut));
  const slides = useAnimatedStyle(() => ({ transform: sideways ? [{ translateX: -toGo.get() }] : [{ translateY: -toGo.get() }], ...ownLayer(underway(open.get())) }));
  const shaded = useAnimatedStyle(() => ({ transform: sideways ? [{ scaleX: (long - toGo.get()) / long }] : [{ scaleY: (long - toGo.get()) / long }], ...ownLayer(underway(open.get())) }));
  const across = (at: number, size: number) => (sideways ? { left: at, width: size, top: 0, height: wide } : { top: at, height: size, left: 0, width: wide });
  const outside = sideways ? { left: seam - tuck, right: -PAST, top: -PAST, bottom: -PAST } : { top: seam - tuck, bottom: -PAST, left: -PAST, right: -PAST };
  const inside = sideways ? { left: 0, top: PAST } : { left: PAST, top: 0 };
  const round = { borderRadius: of * CORNER };
  const figureW = leaf ? Math.min(leaf.w, leaf.h / FRAME_TALL) : 0;
  /** How tall what it says stands: a leaf taller than its figure lifts that over it. */
  const [saidH, setSaidH] = useState(0);
  const lift = leaf && told ? Math.min(leaf.h - figureW * FRAME_TALL, saidH) : 0;
  return (
    <Animated.View testID="one-card" pointerEvents="box-none" style={[{ width: w, height: h, transformOrigin: [lying.w / 2, lying.h / 2, 0] }, lifted]}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.fromCorner, shaded]}>
        <Shade of={of} />
      </Animated.View>
      <View pointerEvents="none" style={[styles.clip, outside]}>
        <Animated.View style={[styles.half, inside, sideways ? { width: long - seam + tuck, height: wide } : { width: wide, height: long - seam + tuck }, slides]}>
          <Gradient colors={CardInside[mode]} angle={140} style={[StyleSheet.absoluteFill, round]} />
          <Gradient colors={SHINE} locations={SHINE_AT} angle={115} style={[StyleSheet.absoluteFill, round]} />
          {leaf && <Gradient colors={[FALL.ink, "rgba(0,0,0,0)"]} angle={sideways ? 90 : 180} style={[styles.fall, across(tuck, FALL.w)]} />}
          <Rim w={sideways ? long - seam + tuck : wide} h={sideways ? wide : long - seam + tuck} of={of} open={leaf ? (sideways ? "left" : "top") : undefined} part={leaf ? [alongRim(seam - tuck, long, of), 1] : undefined} />
        </Animated.View>
      </View>
      {leaf && (
        <View pointerEvents="none" style={[styles.leaf, across(0, seam)]}>
          <View style={styles.leafInside}>
            <View style={[styles.leafRound, round, sideways ? { width: seam + of * CORNER, height: wide } : { width: wide, height: seam + of * CORNER }]}>
              <View style={[styles.leafRoom, across(0, seam)]}>
                <Gradient colors={CardInside[mode]} angle={140} style={styles.behind} />
                <Animated.View style={[{ position: "absolute", left: (leaf.w - figureW) / 2, top: leaf.h - figureW * FRAME_TALL - lift }, givesWay]}>
                  <Portrait
                    name={name}
                    look={name ? undefined : NOBODY}
                    w={figureW}
                    mood={mood}
                    figureStyle={{ transform: [{ translateY: STANDS.y * figureW }, ...evenly(STANDS.scale)] }}
                    stand={(medal) => (
                      <View style={{ position: "absolute", left: (figureW - leaf.w) / 2, top: figureW * FRAME_TALL + lift - leaf.h, width: leaf.w, height: leaf.h }}>
                        <Gradient colors={medal} style={StyleSheet.absoluteFill} />
                        <Depth w={leaf.w} h={leaf.h} />
                      </View>
                    )}
                  />
                </Animated.View>
                {(told || cut) && <View onLayout={(e) => setSaidH(e.nativeEvent.layout.height)} style={[styles.spoken, { left: of * FRAME_WINDOW.inset + Spacing.slim, right: (sideways ? 0 : of * FRAME_WINDOW.inset) + Spacing.slim, bottom: (sideways ? of * FRAME_WINDOW.inset : 0) + Spacing.slim }]}>{cut}{told}</View>}
              </View>
            </View>
          </View>
          <Rim w={sideways ? seam : wide} h={sideways ? wide : seam} of={of} open={sideways ? "right" : "bottom"} part={[0, alongRim(seam, long, of)]} />
        </View>
      )}
      <Written open={open} toGo={toGo} sideways={sideways} room={across(seam, long - seam - FRAME_WINDOW.inset * of)} within={{ left: column.x - (sideways ? seam : 0), top: column.y - (sideways ? 0 : seam), width: column.w, height: column.h }}>
        {children}
      </Written>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  fromCorner: { transformOrigin: "left top" },
  clip: { position: "absolute", overflow: "hidden" },
  half: { position: "absolute" },
  written: { position: "absolute" },
  fall: { position: "absolute" },
  leaf: { position: "absolute" },
  leafInside: { ...StyleSheet.absoluteFill, overflow: "hidden" },
  /** Round at all four corners and longer than the leaf by one: two round ones of four are cut by a mask on iOS (`isMasked`, tests/native/clippedShadow.test.tsx). */
  leafRound: { position: "absolute", left: 0, top: 0, overflow: "hidden" },
  leafRoom: { position: "absolute" },
  behind: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 },
  offline: { padding: Spacing.sm, backgroundColor: Colors.overlayStrong },
  spoken: { position: "absolute", borderRadius: Radius.sm, overflow: "hidden" },
});
