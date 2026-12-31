import React, { useEffect, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Pressable } from "@/components/parts/Pressable";
import { Picture } from "@/components/parts/Picture";
import Animated, { useAnimatedStyle, useDerivedValue, withSpring } from "react-native-reanimated";
import { CARD_TALL, ownFace, type HomeLayout } from "@/components/homeCardField";
import { beatAt, type Beat, type Flight } from "@/components/parts/camera";
import { FRAME_PERSPECTIVE } from "@/components/parts/frameModel";
import type { Figure } from "@/components/parts/figureModel";
import { Portrait, PortraitName } from "@/components/parts/Portrait";
import { UNDER_FRAME } from "@/components/parts/underFrame";
import { useSink } from "@/components/parts/press";
import { Slab, SlabText } from "@/components/parts/Slab";
import { PairTray } from "@/components/rooms/PairTray";
import { SuitIn, SunkPlace } from "@/components/rooms/SunkPlace";
import { useLane } from "@/components/rooms/useLane";
import { Arriving, useFlight } from "@/components/rooms/Arriving";
import { useLeft, useStandsHere, useTaken } from "@/components/rooms/leaving";
import { LINKS } from "@/components/rooms/CodeTiles";
import { pairBox, pairNameRoom, placeAt, type RowLayout } from "@/components/rooms/placesLayout";
import { a11yGroup, a11yHidden, a11yState } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { uiFeedback, type UiFeedbackKind } from "@/lib/device/feedback";
import type { BotDifficulty } from "@/lib/game/gameEngine";
import { thereAndBack, useAmbient, useOwnedValue } from "@/lib/motion";
import { Enamel, Font, Menu, Motion, Radius, Spacing, TOUCH_TARGET_MIN, type Team } from "@/lib/theme";
import { TeamDot } from "@/components/TeamMark";
import { useTranslation } from "@/lib/i18n";
import { onePlane } from "@/lib/onePlane";
import { clamp01, mix } from "@/lib/timeline/easing";
import { evenly } from "@/lib/evenly";

/** The suit of a place kept for somebody, beside what it is where nobody is meant yet. */
const HELD = 0.7;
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
const SEEK = { keyframes: thereAndBack({ opacity: 0.32, transform: [...evenly(0.92)] }, { opacity: 1, transform: [...evenly(1.12)] }), duration: Motion.duration.dwell, apart: 260 };

export interface PlaceView {
  /** Another key is another player, who comes up anew. */
  id: string;
  testID?: string;
  /** Whoever sits here. */
  player?: { name: string; look?: Figure; difficulty?: BotDifficulty };
  /** Under the portrait: the name, or what an empty place waits for. */
  words?: string;
  /** Whoever sits here has lost their line, in a word: the frame goes dark under it, and they may still come back to it. */
  away?: string;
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

function Suit({ seat, w, seeking }: { seat: number; w: number; seeking: boolean }) {
  const light = useAmbient(seeking ? { keyframes: SEEK.keyframes, duration: SEEK.duration, delay: seat * SEEK.apart - SEEK.duration } : null);
  return (
    <Animated.View style={light}>
      <SuitIn seat={seat} w={w} />
    </Animated.View>
  );
}

function PlaceBody({ view, seat, slot, count, pairs, layout, seeking, seated, flight, from }: { view: PlaceView; seat: number; slot: number; count: number; pairs: boolean; layout: RowLayout; seeking: boolean; seated: boolean; flight: Flight | null; from: PlacesFrom | null }) {
  const { t } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  const { w, gap, nameY, nameSize, keyY, keyH } = layout.places;
  const h = w * CARD_TALL;
  const at = placeAt(layout, slot, count, pairs);
  const taken = useTaken(`place${slot}`, { x: at.x - w / 2, y: at.y, w, h });
  const { x, y, words: worded } = useLane(at);
  const { player, words, held, team, press, away } = view;
  const { sunk, sink } = useSink(2 * layout.k);
  const still = seated || reduceMotion;
  const here = useOwnedValue(still ? 1 : 0);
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
      const hop = Math.sin(Math.PI * clamp01(e));
      if (mine) {
        cx = mix(face.x, cx, e);
        cy = mix(face.y, cy, e) - hop * 34 * layout.k;
        size = mix(face.w / w, 1, e);
        ry = (1 - e) * -14 + hop * 40;
        rz = (1 - e) * -3 - hop * 12;
        opacity = clamp01(e * 9);
      } else {
        cx = mix(start.x, cx, e);
        cy = mix(start.y, cy, e) - hop * 26 * layout.k;
        size = mix(0.4, 1, e);
        rz = (1 - e) * (seat % 2 ? -40 : 40);
        opacity = clamp01(e * 4 - 0.5);
      }
    } else if (taken) {
      const { from: was, moved } = taken;
      const e = moved.get();
      cx = mix(was.x + was.w / 2, cx, e);
      cy = mix(was.y + was.h / 2, cy, e);
      size = mix(was.w / w, 1, e);
    }
    return { opacity, transform: onePlane([{ translateX: cx - w / 2 }, { translateY: cy - h / 2 }, { perspective: w * FRAME_PERSPECTIVE }, { rotateZ: `${rz}deg` }, { rotateY: `${ry}deg` }, { scale: size }]) };
  });
  const gone = useLeft();
  // An empty place the room before had too has nothing to wait for.
  const stays = useLeft(true);
  const kept = taken ? stays : gone;
  const landing = useDerivedValue(() => (gone ? 1 - gone.get() : 1) * (flight ? clamp01((beatAt(beat, flight.clock.get(), flight.heading.get()) - 0.85) / 0.15) : 1));
  const landed = useAnimatedStyle(() => ({ opacity: landing.get() }));
  const hollow = useAnimatedStyle(() => ({ opacity: taken ? 1 - (kept?.get() ?? 0) : landing.get() }));
  const said = useAnimatedStyle(() => ({ opacity: landing.get() * worded.get() }));
  const opened = useAnimatedStyle(() => ({ opacity: player || taken ? 1 - (kept?.get() ?? 0) : landing.get() }));
  const portrait = useAnimatedStyle(() => ({
    opacity: here.get() > 0.001 ? 1 : 0,
    transform: onePlane([{ perspective: w * FRAME_PERSPECTIVE }, { translateY: (1 - here.get()) * h * FROM_BELOW }, { rotateY: `${(1 - here.get()) * EDGE_ON}deg` }]),
  }));
  const room = w + Math.min(gap - NAME_APART, w * 0.36);
  const dot = team ? nameSize * 0.55 : 0;
  const box = { width: w, height: h };
  const spoken = [view.a11yLabel ?? words ?? "", team && t("lobby.team", { team })].filter(Boolean).join(". ");
  const stands = (
    <>
      <Animated.View style={[StyleSheet.absoluteFill, opened]} {...a11yHidden()}>
        <SunkPlace w={w} />
      </Animated.View>
      {player ? (
        <Animated.View testID={view.testID && `${view.testID}-figure`} style={[StyleSheet.absoluteFill, portrait]} {...a11yHidden()}>
          <Portrait name={player.name} look={player.look} difficulty={player.difficulty} w={w} frameStyle={away ? styles.away : undefined} />
          {away && (
            <View testID={view.testID && `${view.testID}-away`} style={styles.plate}>
              <View style={styles.plateFace}>
                <SlabText size={Math.max(KEY_WORDS.floor, KEY_WORDS.size * layout.k)}>{away}</SlabText>
              </View>
            </View>
          )}
        </Animated.View>
      ) : (
        <Animated.View style={hollow} {...a11yHidden()}>
          <Suit seat={seat} w={w * (held ? HELD : 1)} seeking={seeking} />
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
        <Animated.View style={[styles.words, { top: nameY, left: (w - room) / 2, width: room, gap: dot * 0.6 }, said]} {...a11yHidden()}>
          {team && <TeamDot team={team} size={dot} />}
          <View style={styles.name}>
            <PortraitName name={words} room={(pairs ? Math.min(room, pairNameRoom(layout)) : room) - dot * 2} k={nameSize / UNDER_FRAME.name} style={!player && !held && styles.waits} />
          </View>
        </Animated.View>
      ) : null}
      {press && (
        <>
          <Animated.View style={[{ position: "absolute", top: words ? keyY : nameY, height: keyH, left: (w - w * KEY_W) / 2, width: w * KEY_W }, landed]} {...a11yHidden()}>
            <Animated.View style={[styles.whole, sunk]}>
              <Slab of="ivory" k={Math.max(1, layout.k)} style={styles.key}>
                <SlabText size={Math.max(KEY_WORDS.floor, KEY_WORDS.size * layout.k)} color={Enamel.ivory.ink}>{press.words}</SlabText>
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
      {pairs &&
        [0, 1].map((pair) => {
          const box = pairBox(layout, pair, places.length);
          return (
            <Arriving key={pair} beat="words" x={box.x} y={box.y}>
              <PairTray box={{ ...box, x: 0, y: 0 }} own={pair === 0} k={layout.k} />
            </Arriving>
          );
        })}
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
  const closing = useAnimatedStyle(() => ({ opacity: clamp01(closed.get() * 3) * (gone ? 1 - gone.get() : 1), transform: [{ rotateZ: `${(1 - closed.get()) * 120}deg` }, ...evenly(0.4 + 0.6 * closed.get())] }));
  return (
    <Animated.View pointerEvents="none" style={[styles.link, { left: x - wide / 2, top: y + (w * CARD_TALL - wide * LINK.tall) / 2 }, closing]} {...a11yHidden()}>
      <Picture source={at % 2 ? LINKS.white() : LINKS.pink()} style={{ width: wide, height: wide * LINK.tall }} />
    </Animated.View>
  );
}

const AWAY = 0.45;

const styles = StyleSheet.create({
  away: { opacity: AWAY },
  plate: { position: "absolute", left: 0, right: 0, bottom: "10%", alignItems: "center" },
  plateFace: { maxWidth: "100%", paddingHorizontal: Spacing.xs, paddingVertical: Spacing.xxs, borderRadius: Radius.sm, backgroundColor: Enamel.ground },
  place: { position: "absolute", left: 0, top: 0, pointerEvents: "box-none" },
  face: { minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN, alignItems: "center", justifyContent: "center" },
  whole: { flex: 1 },
  key: { flex: 1, alignItems: "center", justifyContent: "center" },
  overall: { position: "absolute", left: 0, top: 0, minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN },
  words: { position: "absolute", flexDirection: "row", alignItems: "center", justifyContent: "center" },
  name: { flexShrink: 1 },
  waits: { fontFamily: Font.text, color: Menu.line },
  link: { position: "absolute" },
  foot: { position: "absolute", gap: Spacing.slim, flexDirection: "row", alignItems: "center", justifyContent: "center" },
});
