import { useEffect, useId, useState } from "react";
import { StyleSheet, View, type ViewStyle } from "react-native";
import Animated, { Easing, ReduceMotion, useAnimatedReaction, useAnimatedStyle, withTiming, type SharedValue } from "react-native-reanimated";
import Svg, { Defs, Path, RadialGradient, Stop } from "react-native-svg";
import { scheduleOnRN } from "react-native-worklets";
import { PAST_WINDOW, pastWindow } from "@/components/boxStyle";
import type { FlyDirection } from "@/components/seatLayout";
import type { Point, Rect, TableLayout } from "@/components/tableLayout";
import { a11yHidden } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useOwnedValue } from "@/lib/motion";
import { webDeps } from "@/lib/platform";
import { MoodLook, motionMs, withAlpha } from "@/lib/theme";
import { RIM_ART } from "./clothRect";
import { heldAt, LAMP_SIDES } from "./lampLight";
import type { Lamps } from "./lamps";
import { RIM_PATH, RIM_STROKES } from "./rimBand";

const middle = ({ x, y, w, h }: Rect): Point => ({ x: x + w / 2, y: y + h / 2 });
const pool = (at: Point, rx: number, ry: number, stops: readonly (readonly [number, number])[], colour: string) =>
  ({ backgroundImage: `radial-gradient(ellipse ${rx}px ${ry}px at ${at.x}px ${at.y}px, ${stops.map(([to, a]) => `${withAlpha(colour, a)} ${100 * to}%`).join(", ")})` }) as ViewStyle;

/** Up for as long as `on`, and out again, under a bomb's dark. */
function useHeld(on: boolean, lamps: Lamps) {
  const held = useOwnedValue(on ? 1 : 0);
  const duration = motionMs("reveal", usePrefersReducedMotion());
  useEffect(() => held.set(withTiming(on ? 1 : 0, { duration, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.Never })), [on, held, duration]);
  return useAnimatedStyle(() => ({ opacity: held.get() * (1 - lamps.dip.get()) }));
}

const RIM_FADE = [[0, 1], [0.3, 0.86], [0.65, 0.34], [1, 0]] as const;

/** A length of the rim that stays lit beside a seat. */
function HeldRim({ at, of: { colour, rim: reach }, rim }: { at: Point; of: typeof MoodLook.last | typeof MoodLook.match; rim: Rect }) {
  const id = useId();
  const unit = rim.w / RIM_ART.rimW;
  const side = 2 * reach;
  return (
    <View style={[styles.at, { left: rim.x + (at.x - reach) * unit, top: rim.y + (at.y - reach) * unit }]}>
      <Svg width={side * unit} height={side * unit} preserveAspectRatio="xMidYMid meet" viewBox={`${at.x - reach} ${at.y - reach} ${side} ${side}`}>
        <Defs>
          <RadialGradient id={id} gradientUnits="userSpaceOnUse" cx={at.x} cy={at.y} r={reach}>
            {RIM_FADE.map(([to, a]) => <Stop key={to} offset={to} stopColor={colour} stopOpacity={a} />)}
          </RadialGradient>
        </Defs>
        {RIM_STROKES.map(({ wide, light }) => <Path key={wide} d={RIM_PATH} stroke={`url(#${id})`} strokeWidth={wide} strokeOpacity={light} fill="none" />)}
      </Svg>
    </View>
  );
}

/** The amber on the cloth about a seat with one card that has to move. */
function LastPool({ at }: { at: Rect }) {
  const { reach, stops, colour } = MoodLook.last;
  const r = reach * at.w;
  const { x, y } = middle(at);
  return <View style={[styles.at, { left: x - r, top: y - r, width: 2 * r, height: 2 * r }, pool({ x: r, y: r }, r, r, stops, colour)]} />;
}

function Held({ side, rim, at, lamps, last, match, moves }: { side: FlyDirection; rim: Rect; at: Rect; lamps: Lamps; last: boolean; match: boolean; moves: boolean }) {
  const amber = useHeld(last, lamps);
  const about = useHeld(last && moves, lamps);
  const gold = useHeld(match, lamps);
  // Built when it is first called for, and kept from then on for its own way out.
  const [built, setBuilt] = useState({ last, match });
  if ((last && !built.last) || (match && !built.match)) setBuilt({ last: last || built.last, match: match || built.match });
  return (
    <>
      {built.last && (
        <>
          <Animated.View testID={`last-pool-${side}`} style={[styles.from, about]}>
            <LastPool at={at} />
          </Animated.View>
          <Animated.View testID={`last-card-${side}`} style={[styles.from, amber]}>
            {heldAt(side).map((p) => <HeldRim key={p.x} at={p} of={MoodLook.last} rim={rim} />)}
          </Animated.View>
        </>
      )}
      {built.match && (
        <Animated.View testID={`match-point-${side}`} style={[styles.from, gold]}>
          {heldAt(side).map((p) => <HeldRim key={p.x} at={p} of={MoodLook.match} rim={rim} />)}
        </Animated.View>
      )}
    </>
  );
}

/** The table dark but for whoever has to move, as their time runs out. */
function LastLight({ at, wide, late, lamps }: { at: Rect; wide: boolean; late: SharedValue<number>; lamps: Lamps }) {
  const style = useAnimatedStyle(() => ({ opacity: late.get() * (1 - lamps.dip.get()) * (1 - lamps.swell.get()) }));
  const { seat, hand, stops, colour } = MoodLook.late;
  const [rx, ry] = wide ? hand : seat;
  const { x, y } = middle(at);
  return <Animated.View testID="last-light" style={[pastWindow, pool({ x: x + PAST_WINDOW, y: y + PAST_WINDOW }, rx * at.w, ry * at.h, stops, colour), style]} />;
}

/** The light that is held for as long as something is so: amber on the rim of a seat with one card, and on the cloth about it too once it has to move, gold on the rim of who can win the match, and the last seconds' dark round who has to move. */
export function MoodLight({ rim, places, lamps, lasts, match, on, late }: { rim: Rect; places: TableLayout["turnLight"]; lamps: Lamps; lasts: readonly FlyDirection[]; match: readonly FlyDirection[]; /** Who has to move. */ on: FlyDirection | null; late: SharedValue<number> }) {
  const [mover, setMover] = useState<FlyDirection>(on ?? "bottom");
  // Whose time ran out keeps the dark round them until it has gone: moved at once, it would jump across the table.
  useAnimatedReaction(
    () => late.get() <= 0,
    (gone) => {
      if (gone && on !== null && on !== mover) scheduleOnRN(setMover, on);
    },
    webDeps([late, on, mover])
  );
  return (
    <View testID="mood-light" pointerEvents="none" style={StyleSheet.absoluteFill} {...a11yHidden()}>
      <LastLight at={places[mover]} wide={mover === "bottom"} late={late} lamps={lamps} />
      {LAMP_SIDES.map((side) => <Held key={side} side={side} rim={rim} at={places[side]} lamps={lamps} last={lasts.includes(side)} match={match.includes(side)} moves={side === on} />)}
    </View>
  );
}

const styles = StyleSheet.create({ at: { position: "absolute" }, from: { position: "absolute", left: 0, top: 0 } });
