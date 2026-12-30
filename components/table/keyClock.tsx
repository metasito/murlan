import { useEffect, useEffectEvent } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import { tableFontSize } from "@/components/cardFaceModel";
import { CLOCK_RUNNING_OUT_SECONDS, urgentThresholdSeconds } from "@/components/turnTimerUi";
import { KEY_RING, KEY_RING_REACH, SEAT_SECONDS } from "@/components/seatLayout";
import type { WordPlace } from "@/components/tableLayout";
import { a11yHidden } from "@/lib/a11y";
import { uiFeedback } from "@/lib/device/feedback";
import { lightInSteps } from "@/lib/motion";
import { Colors, Enamel, Font, Scrim, TableLook } from "@/lib/theme";
import { useSecondsLeft, type CountdownClock } from "./countdown";
import { TableText } from "./TableText";

const RING = KEY_RING;
const BEAD = { h: SEAT_SECONDS.h, minW: SEAT_SECONDS.w, padX: 7, edge: 2 };
const BEAD_FS = 14.5;
/** The smallest the count is drawn: it is read at a glance, and only when time runs out. */
const BEAD_FS_MIN = 13;

/** The seconds left, on a black bead, its rim red unless told: at the figure on move, and on the viewer's own key. */
export function ClockBead({ seconds, scale, testID, rim = TableLook.red }: { seconds: number; scale: number; testID: string; rim?: string }) {
  return (
    <View
      style={[styles.bead, { height: BEAD.h * scale, minWidth: BEAD.minW * scale, paddingHorizontal: BEAD.padX * scale, borderRadius: BEAD.h * scale, borderWidth: BEAD.edge * scale, borderColor: rim }]}
    >
      <TableText testID={testID} style={[styles.count, { fontSize: Math.max(BEAD_FS_MIN, tableFontSize(BEAD_FS, scale)) }]}>
        {seconds}
      </TableText>
    </View>
  );
}

/** The viewer's own bead: as tall as the word it stands for, on the cloth. */
const LAST = { fs: 27, edge: 2.5, drop: 3, blur: 9 };

/** Tells the light how a turn's last seconds go, and draws nothing. */
export function Hurry({ clock, tell }: { clock: CountdownClock; tell: (secondsLeft: number) => void }) {
  const left = useSecondsLeft(clock, clock.counting, CLOCK_RUNNING_OUT_SECONDS + 1);
  const late = clock.counting && left <= CLOCK_RUNNING_OUT_SECONDS ? left : 0;
  const say = useEffectEvent(tell);
  useEffect(() => {
    say(late);
    return () => say(0);
  }, [late]);
  return null;
}

/** The viewer's last seconds, on a large bead on the cloth where their turn was called, each one felt. */
export function LastSeconds({ clock, at, scale }: { clock: CountdownClock; at: WordPlace; scale: number }) {
  const left = useSecondsLeft(clock, clock.counting, CLOCK_RUNNING_OUT_SECONDS + 1);
  const last = left > 0 && left <= CLOCK_RUNNING_OUT_SECONDS ? left : null;
  useEffect(() => {
    if (last !== null) uiFeedback("light");
  }, [last]);
  if (last === null) return null;
  return (
    <View testID="last-seconds" pointerEvents="none" {...a11yHidden()} style={[styles.lastAt, { top: at.y, height: at.h }]}>
      <View style={[styles.bead, { width: at.h, height: at.h, borderRadius: at.h / 2, borderWidth: LAST.edge * scale, boxShadow: `0px ${LAST.drop * scale}px ${LAST.blur * scale}px ${Scrim.medium}` }]}>
        <TableText testID="key-clock-count" style={[styles.count, { fontSize: tableFontSize(LAST.fs, scale) }]}>{last}</TableText>
      </View>
    </View>
  );
}

/** A box's outline from the middle of its top, against the clock: a dash of what is left then ends where the time has got to. */
function outline(w: number, h: number, r: number): { d: string; length: number } {
  const [x0, y0, x1, y1] = [-w / 2, -h / 2, w / 2, h / 2];
  const turn = `A ${r} ${r} 0 0 0`;
  return {
    d: `M 0 ${y0} H ${x0 + r} ${turn} ${x0} ${y0 + r} V ${y1 - r} ${turn} ${x0 + r} ${y1} H ${x1 - r} ${turn} ${x1} ${y1 - r} V ${y0 + r} ${turn} ${x1 - r} ${y0} Z`,
    length: 2 * (w + h) - 8 * r + 2 * Math.PI * r,
  };
}

/** The ring of a turn without a deadline, whole and still, so a border draws it: an SVG would be built anew on each of the viewer's turns. */
function WholeRing({ testID, out, stroke, width, height, corner, colour, at }: { testID?: string; out: number; stroke: number; width: number; height: number; corner: number; colour: string; at: number }) {
  return <View testID={testID} style={[styles.ring, { left: at, top: at, width: width + 2 * out, height: height + 2 * out, borderRadius: corner + out, borderWidth: stroke, borderColor: colour }]} />;
}

/** The viewer's own turn round the key that ends it: the ring gives way second by second, red with the count on it at the end, which the last seconds say on the cloth instead (`LastSeconds`); one that `countsOut` carries its count from the start to the end; where it never `hurries` it stays its own colour with no count. Full and still on a turn without a deadline. */
export function KeyClock({ clock, timed, fade, width, height, corner, scale, colour = TableLook.gold, countsOut = false, hurries = true }: { clock: CountdownClock; timed: boolean; colour?: string; countsOut?: boolean; hurries?: boolean; fade?: SharedValue<number>; width: number; height: number; corner: number; scale: number }) {
  const left = useSecondsLeft(clock, timed);
  const share = timed && clock.seconds > 0 ? Math.min(1, left / clock.seconds) : 1;
  const urgent = hurries && timed && left > 0 && left <= urgentThresholdSeconds(clock.seconds);
  const reach = KEY_RING_REACH * scale;
  const out = (RING.off + RING.stroke / 2) * scale;
  const { d, length } = outline(width + 2 * out, height + 2 * out, corner + out);
  const box = { w: width + 2 * reach, h: height + 2 * reach };
  const faded = useAnimatedStyle(() => ({ opacity: lightInSteps(fade?.value ?? 1) }));
  return (
    <Animated.View testID="key-clock" pointerEvents="none" {...a11yHidden()} style={[styles.ring, { left: -reach, top: -reach, width: box.w, height: box.h }, faded]}>
      {!timed && (
        <>
          <WholeRing out={reach} stroke={RING.groove * scale} width={width} height={height} corner={corner} colour={Enamel.track.lit} at={0} />
          <WholeRing testID="key-clock-left" out={out + (RING.stroke * scale) / 2} stroke={RING.stroke * scale} width={width} height={height} corner={corner} colour={colour} at={((RING.groove - RING.stroke) * scale) / 2} />
        </>
      )}
      {timed && <Svg preserveAspectRatio="none" width={box.w} height={box.h} viewBox={`${-box.w / 2} ${-box.h / 2} ${box.w} ${box.h}`}>
        <Path d={d} stroke={Enamel.track.lit} strokeWidth={RING.groove * scale} fill="none" />
        <Path
          testID="key-clock-left"
          d={d}
          stroke={urgent ? TableLook.red : colour}
          strokeWidth={RING.stroke * scale}
          strokeLinecap={share > 0 && share < 1 ? "round" : "butt"}
          strokeDasharray={share < 1 ? [share * length, length] : undefined}
          fill="none"
        />
      </Svg>}
      {(countsOut ? hurries && timed && left > 0 : urgent && left > CLOCK_RUNNING_OUT_SECONDS) && (
        <View style={[styles.beadAt, { top: reach - out - (BEAD.h * scale) / 2 }]}>
          <ClockBead seconds={left} scale={scale} testID="key-clock-count" rim={urgent ? undefined : colour} />
        </View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  ring: { position: "absolute" },
  lastAt: { position: "absolute", left: 0, right: 0, alignItems: "center", justifyContent: "center" },
  beadAt: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  bead: { alignItems: "center", justifyContent: "center", backgroundColor: Enamel.slab.foot },
  count: { fontFamily: Font.tableBold, color: Colors.white, fontVariant: ["tabular-nums"] },
});
