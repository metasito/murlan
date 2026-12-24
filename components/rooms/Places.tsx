import React, { useEffect, useLayoutEffect, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Picture } from "@/components/parts/Picture";
import Animated, { useAnimatedStyle, useDerivedValue, withSpring } from "react-native-reanimated";
import { CARD_TALL, ownFace, type HomeLayout } from "@/components/homeCardField";
import { nameFit } from "@/components/nameFit";
import { beatAt, type Beat, type Flight } from "@/components/parts/camera";
import type { Figure } from "@/components/parts/figureModel";
import { Portrait } from "@/components/parts/Portrait";
import { useSink } from "@/components/parts/press";
import { Slab, SlabText } from "@/components/parts/Slab";
import { Sunk } from "@/components/parts/Track";
import { useFlight } from "@/components/rooms/Arriving";
import { useLeft, useStandsHere } from "@/components/rooms/leaving";
import { LINKS } from "@/components/rooms/CodeTiles";
import { placeAt, type RowLayout } from "@/components/rooms/placesLayout";
import { suitOf } from "@/components/rooms/suits";
import { a11yGroup, a11yHidden, a11yState } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { uiFeedback, type UiFeedbackKind } from "@/lib/device/feedback";
import type { BotDifficulty } from "@/lib/game/gameEngine";
import { thereAndBack, useAmbient, useOwnedValue } from "@/lib/motion";
import { Enamel, Font, Motion, Spacing, TeamColor, TOUCH_TARGET_MIN, type Team } from "@/lib/theme";

const PERSPECTIVE = 7;
const LEADING = 1.2;
const CORNER = 0.092;
/** Of a place nobody has, so that the wall behind it keeps its colour, and its suit's side in portrait widths. */
const HOLLOW = 0.5;
const SUIT = 0.56;
/** The key under a place, of the portrait's width. */
export const KEY_W = 0.84;
export const KEY_WORDS = { size: 14, floor: 13 };
const NAME_APART = 12;
/** Between two frames, touching neither. */
const LINK = { wide: 1.02, tall: 158 / 256 };
/** A new portrait comes up out of its place, turning from its edge to its face. */
const FROM_BELOW = 0.16;
const EDGE_ON = 88;
/** While somebody is looked for, the light goes from one empty place to the next. */
const SEEK = { keyframes: thereAndBack({ opacity: 0.32, transform: [{ scale: 0.92 }] }, { opacity: 1, transform: [{ scale: 1.12 }] }), duration: Motion.duration.dwell, apart: 260 };

export interface PlaceView {
  /** Another key is another player, who comes up anew. */
  id: string;
  testID?: string;
  /** Whoever sits here. */
  player?: { name: string; look: Figure; difficulty?: BotDifficulty };
  /** Under the portrait: the name, or what an empty place waits for. */
  words?: string;
  /** This place is kept for somebody. */
  held?: boolean;
  team?: Team;
  /** What the place says as a whole. */
  a11yLabel?: string;
  /** The one thing to do with this place, said on a key under it and done by a press anywhere on it. */
  press?: { label: string; words: string; feedback?: UiFeedbackKind; onPress: () => void };
  /** Under the words, where the place itself is not pressed: a key about whoever is here. */
  foot?: ReactNode;
}

export interface PlacesFrom {
  home: HomeLayout;
  /** Home shows the player's own face; a guest is never here. */
  mine: number;
}

const mix = (a: number, b: number, t: number) => {
  "worklet";
  return a + (b - a) * t;
};

function Suit({ seat, side, seeking }: { seat: number; side: number; seeking: boolean }) {
  const light = useAmbient(seeking ? { keyframes: SEEK.keyframes, duration: SEEK.duration, delay: seat * SEEK.apart - SEEK.duration } : null);
  return (
    <Animated.View style={light}>
      <Picture source={suitOf(seat)} resizeMode="contain" style={{ width: side, height: side }} />
    </Animated.View>
  );
}

/** A place nobody has, by itself. */
export function FreePlace({ w, seat }: { w: number; seat: number }) {
  return (
    <View style={[styles.face, { width: w, height: w * CARD_TALL }]} {...a11yHidden()}>
      <View style={[StyleSheet.absoluteFill, styles.hollow]}>
        <Sunk corner={w * CORNER} />
      </View>
      <Suit seat={seat} side={w * SUIT} seeking={false} />
    </View>
  );
}

function PlaceBody({ view, seat, slot, count, pairs, layout, seeking, seated, flight, from }: { view: PlaceView; seat: number; slot: number; count: number; pairs: boolean; layout: RowLayout; seeking: boolean; seated: boolean; flight: Flight | null; from: PlacesFrom | null }) {
  const reduceMotion = usePrefersReducedMotion();
  const { w, gap, nameY, nameSize, keyY, keyH } = layout.places;
  const h = w * CARD_TALL;
  const at = placeAt(layout, slot, count, pairs);
  const x = useOwnedValue(at.x);
  const y = useOwnedValue(at.y);
  const { player, words, held, team, press } = view;
  const { sunk, sink } = useSink(2 * layout.k);
  const still = seated || reduceMotion;
  const here = useOwnedValue(still ? 1 : 0);
  useLayoutEffect(() => {
    if (x.get() === at.x && y.get() === at.y) return;
    x.set(reduceMotion ? at.x : withSpring(at.x, Motion.spring.dealt));
    y.set(reduceMotion ? at.y : withSpring(at.y, Motion.spring.dealt));
  }, [at.x, at.y, reduceMotion, x, y]);
  useEffect(() => {
    if (!still) here.set(withSpring(1, Motion.spring.dealt));
  }, [here, still]);

  const start = from?.home.cards.places[0];
  const mine = from?.mine === seat;
  const face = from && ownFace(from.home);
  const beat = `seat${Math.min(3, seat)}` as Beat;
  const place = useAnimatedStyle(() => {
    let cx = x.get();
    let cy = y.get() + h / 2;
    let size = 1;
    let rz = 0;
    let ry = 0;
    let opacity = 1;
    if (flight && start && face) {
      const e = beatAt(beat, flight.clock.get(), flight.heading.get());
      const hop = Math.sin(Math.PI * Math.min(1, Math.max(0, e)));
      if (mine) {
        cx = mix(face.x, cx, e);
        cy = mix(face.y, cy, e) - hop * 34 * layout.k;
        size = mix(face.w / w, 1, e);
        ry = (1 - e) * -14 + hop * 40;
        rz = (1 - e) * -3 - hop * 12;
        opacity = Math.min(1, Math.max(0, e * 9));
      } else {
        cx = mix(start.x, cx, e);
        cy = mix(start.y, cy, e) - hop * 26 * layout.k;
        size = mix(0.4, 1, e);
        rz = (1 - e) * (seat % 2 ? -40 : 40);
        opacity = Math.min(1, Math.max(0, e * 4 - 0.5));
      }
    }
    return { opacity, transform: [{ translateX: cx - w / 2 }, { translateY: cy - h / 2 }, { perspective: w * PERSPECTIVE }, { rotateZ: `${rz}deg` }, { rotateY: `${ry}deg` }, { scale: size }] };
  });
  const gone = useLeft();
  const landing = useDerivedValue(() => (gone ? 1 - gone.get() : 1) * (flight ? Math.max(0, Math.min(1, (beatAt(beat, flight.clock.get(), flight.heading.get()) - 0.85) / 0.15)) : 1));
  const landed = useAnimatedStyle(() => ({ opacity: landing.get() }));
  const opened = useAnimatedStyle(() => ({ opacity: HOLLOW * (player ? (gone ? 1 - gone.get() : 1) : landing.get()) }));
  const portrait = useAnimatedStyle(() => ({
    opacity: here.get() > 0.001 ? 1 : 0,
    transform: [{ perspective: w * PERSPECTIVE }, { translateY: (1 - here.get()) * h * FROM_BELOW }, { rotateY: `${(1 - here.get()) * EDGE_ON}deg` }],
  }));
  const room = w + Math.min(gap - NAME_APART, w * 0.36);
  const dot = team ? nameSize * 0.55 : 0;
  const fit = nameFit(words ?? "", room - dot * 2, nameSize);
  const box = { width: w, height: h };
  const spoken = view.a11yLabel ?? words ?? "";
  const stands = (
    <>
      <Animated.View style={[StyleSheet.absoluteFill, opened]} {...a11yHidden()}>
        <Sunk corner={w * CORNER} />
      </Animated.View>
      {player ? (
        <Animated.View testID={view.testID && `${view.testID}-figure`} style={[StyleSheet.absoluteFill, portrait]} {...a11yHidden()}>
          <Portrait name={player.name} look={player.look} difficulty={player.difficulty} w={w} />
        </Animated.View>
      ) : (
        <Animated.View style={landed} {...a11yHidden()}>
          <Suit seat={seat} side={w * SUIT * (held ? 0.7 : 1)} seeking={seeking} />
        </Animated.View>
      )}
    </>
  );
  return (
    <Animated.View testID={view.testID ?? "room-place"} style={[styles.place, { width: w, height: keyY + keyH }, { transformOrigin: [w / 2, h / 2, 0] }, place]}>
      <View style={[styles.face, box]} {...a11yGroup(spoken)}>
        {stands}
      </View>
      {words ? (
        <Animated.View style={[styles.words, { top: nameY, left: (w - room) / 2, width: room, gap: dot * 0.6 }, landed]} {...a11yHidden()}>
          {team && <View style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: TeamColor[team] }} />}
          <View style={styles.name}>
            <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.letters, !player && !held && styles.waits, { fontSize: fit, lineHeight: nameSize * LEADING }]}>
              {words}
            </Text>
          </View>
        </Animated.View>
      ) : null}
      {press && (
        <>
          <Animated.View style={[{ position: "absolute", top: keyY, height: keyH, left: (w - w * KEY_W) / 2, width: w * KEY_W }, landed]} {...a11yHidden()}>
            <Animated.View style={[styles.whole, sunk]}>
              <Slab k={layout.k} style={styles.key}>
                <SlabText size={Math.max(KEY_WORDS.floor, KEY_WORDS.size * layout.k)}>{press.words}</SlabText>
              </Slab>
            </Animated.View>
          </Animated.View>
          <Pressable
            onPressIn={sink.onPressIn}
            onPressOut={sink.onPressOut}
            onPress={() => {
              uiFeedback(press.feedback ?? "light");
              press.onPress();
            }}
            accessibilityLabel={press.label}
            {...a11yState({ role: "button" })}
            style={[styles.overall, { width: w, height: keyY + keyH }]}
          />
        </>
      )}
      {view.foot ? <Animated.View style={[styles.foot, { top: keyY, height: keyH, left: (w - room) / 2, width: room }, landed]}>{view.foot}</Animated.View> : null}
    </Animated.View>
  );
}

/**
 * The places of a table, large and side by side, partners beside each other: whoever sits there framed, and a suit let
 * into the wall where nobody does yet. Somebody who takes a place turns up out of it.
 */
export function Places({ layout, places, slots, pairs = false, seeking = false, linked = false, from = null }: { layout: RowLayout; places: readonly PlaceView[]; /** Where each seat is shown along the line. */ slots?: readonly number[]; pairs?: boolean; /** Players are being looked for. */ seeking?: boolean; /** Two who sit beside each other close a link between them. */ linked?: boolean; from?: PlacesFrom | null }) {
  const flight = useFlight();
  const slotOf = (seat: number) => slots?.[seat] ?? seat;
  const taken = new Set(places.flatMap(({ player }, seat) => (player ? [slotOf(seat)] : [])));
  const links = places.flatMap((_, slot) => (taken.has(slot) && taken.has(slot + 1) ? [slot] : []));
  const xOf = (slot: number) => placeAt(layout, slot, places.length, pairs).x;
  useStandsHere(
    places.map(({ player }, seat) => {
      if (!player) return null;
      const { w } = layout.places;
      const at = placeAt(layout, slotOf(seat), places.length, pairs);
      return { x: at.x - w / 2, y: at.y, w };
    })
  );
  const [first] = React.useState(() => new Set([...places.flatMap(({ id, player }) => (player ? [id] : [])), ...links.map((at) => `link${at}`)]));
  return (
    <>
      {places.map((view, seat) => (
        <PlaceBody
          key={view.id}
          view={view}
          seat={seat}
          slot={slotOf(seat)}
          count={places.length}
          pairs={pairs}
          layout={layout}
          seeking={seeking}
          seated={!view.player || first.has(view.id)}
          flight={flight}
          from={from}
        />
      ))}
      {linked && layout.landscape && links.map((at) => <Link key={at} at={at} x={(xOf(at) + xOf(at + 1)) / 2} layout={layout} there={first.has(`link${at}`)} />)}
    </>
  );
}

/** A link of the chain, closed between two portraits. */
function Link({ at, x, layout: { places: { y, w, gap } }, there }: { at: number; x: number; layout: RowLayout; there: boolean }) {
  const reduceMotion = usePrefersReducedMotion();
  const closed = useOwnedValue(there || reduceMotion ? 1 : 0);
  useEffect(() => {
    if (!there && !reduceMotion) closed.set(withSpring(1, Motion.spring.dealt));
  }, [closed, reduceMotion, there]);
  const wide = gap * LINK.wide;
  const gone = useLeft();
  const closing = useAnimatedStyle(() => ({ opacity: Math.min(1, Math.max(0, closed.get() * 3)) * (gone ? 1 - gone.get() : 1), transform: [{ rotateZ: `${(1 - closed.get()) * 120}deg` }, { scale: 0.4 + 0.6 * closed.get() }] }));
  return (
    <Animated.View pointerEvents="none" style={[styles.link, { left: x - wide / 2, top: y + (w * CARD_TALL - wide * LINK.tall) / 2 }, closing]} {...a11yHidden()}>
      <Picture source={at % 2 ? LINKS.white() : LINKS.pink()} style={{ width: wide, height: wide * LINK.tall }} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  place: { position: "absolute", left: 0, top: 0, pointerEvents: "box-none" },
  face: { minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN, alignItems: "center", justifyContent: "center" },
  hollow: { opacity: HOLLOW },
  whole: { flex: 1 },
  key: { flex: 1, alignItems: "center", justifyContent: "center" },
  overall: { position: "absolute", left: 0, top: 0, minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN },
  words: { position: "absolute", flexDirection: "row", alignItems: "center", justifyContent: "center" },
  name: { flexShrink: 1 },
  letters: { textAlign: "center", fontFamily: Font.title, color: Enamel.slab.ink },
  waits: { fontFamily: Font.text, color: Enamel.track.ink },
  link: { position: "absolute" },
  foot: { position: "absolute", gap: Spacing.slim, flexDirection: "row", alignItems: "center", justifyContent: "center" },
});
