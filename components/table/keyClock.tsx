import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import { tableFontSize } from "@/components/cardFaceModel";
import { urgentThresholdSeconds } from "@/components/turnTimerUi";
import { a11yHidden } from "@/lib/a11y";
import { Colors, Enamel, Font, TableLook } from "@/lib/theme";
import { useSecondsLeft, type CountdownClock } from "./countdown";
import { TableText } from "./TableText";

const RING = { off: 2.5, stroke: 3.5, groove: 5.5 };
/** What the ring takes round a key, in points of the furniture. */
export const KEY_RING_REACH = RING.off + (RING.stroke + RING.groove) / 2;
const BEAD = { h: 22, minW: 28, padX: 7, edge: 2 };
const BEAD_FS = 14.5;
/** The smallest the count is drawn: it is read at a glance, and only when time runs out. */
const BEAD_FS_MIN = 13;

/** The seconds left, on a black bead with a red rim: at the figure on move, and on the viewer's own key. */
export function ClockBead({ seconds, scale, testID }: { seconds: number; scale: number; testID: string }) {
  return (
    <View
      style={[styles.bead, { height: BEAD.h * scale, minWidth: BEAD.minW * scale, paddingHorizontal: BEAD.padX * scale, borderRadius: BEAD.h * scale, borderWidth: BEAD.edge * scale }]}
    >
      <TableText testID={testID} style={[styles.count, { fontSize: Math.max(BEAD_FS_MIN, tableFontSize(BEAD_FS, scale)) }]}>
        {seconds}
      </TableText>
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

/** The viewer's own turn round the key that ends it: the ring gives way second by second, red with the count on it at the end. Full and still on a turn without a deadline. */
export function KeyClock({ clock, timed, fade, width, height, corner, scale }: { clock: CountdownClock; timed: boolean; fade?: SharedValue<number>; width: number; height: number; corner: number; scale: number }) {
  const left = useSecondsLeft(clock, timed);
  const share = timed && clock.seconds > 0 ? Math.min(1, left / clock.seconds) : 1;
  const urgent = timed && left > 0 && left <= urgentThresholdSeconds(clock.seconds);
  const reach = KEY_RING_REACH * scale;
  const out = (RING.off + RING.stroke / 2) * scale;
  const { d, length } = outline(width + 2 * out, height + 2 * out, corner + out);
  const box = { w: width + 2 * reach, h: height + 2 * reach };
  const faded = useAnimatedStyle(() => ({ opacity: fade?.value ?? 1 }));
  return (
    <Animated.View testID="key-clock" pointerEvents="none" {...a11yHidden()} style={[styles.ring, { left: -reach, top: -reach, width: box.w, height: box.h }, faded]}>
      {!timed && (
        <>
          <WholeRing out={reach} stroke={RING.groove * scale} width={width} height={height} corner={corner} colour={Enamel.track.lit} at={0} />
          <WholeRing testID="key-clock-left" out={out + (RING.stroke * scale) / 2} stroke={RING.stroke * scale} width={width} height={height} corner={corner} colour={TableLook.gold} at={((RING.groove - RING.stroke) * scale) / 2} />
        </>
      )}
      {timed && <Svg preserveAspectRatio="none" width={box.w} height={box.h} viewBox={`${-box.w / 2} ${-box.h / 2} ${box.w} ${box.h}`}>
        <Path d={d} stroke={Enamel.track.lit} strokeWidth={RING.groove * scale} fill="none" />
        <Path
          testID="key-clock-left"
          d={d}
          stroke={urgent ? TableLook.red : TableLook.gold}
          strokeWidth={RING.stroke * scale}
          strokeLinecap={share > 0 && share < 1 ? "round" : "butt"}
          strokeDasharray={share < 1 ? [share * length, length] : undefined}
          fill="none"
        />
      </Svg>}
      {urgent && (
        <View style={[styles.beadAt, { top: reach - out - (BEAD.h * scale) / 2 }]}>
          <ClockBead seconds={left} scale={scale} testID="key-clock-count" />
        </View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  ring: { position: "absolute" },
  beadAt: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  bead: { alignItems: "center", justifyContent: "center", backgroundColor: Enamel.slab.foot, borderColor: TableLook.red },
  count: { fontFamily: Font.tableBold, color: Colors.white, fontVariant: ["tabular-nums"] },
});
