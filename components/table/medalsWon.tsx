import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { Easing, FadeIn, FadeOut, ReduceMotion, useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { absoluteBox } from "@/components/boxStyle";
import { tableFontSize } from "@/components/cardFaceModel";
import { stampedWord } from "@/components/impact";
import { Slab } from "@/components/parts/Slab";
import { GoalMedal } from "@/components/profile/GoalMedal";
import type { Rect, TableLayout } from "@/components/tableLayout";
import { a11yGroup, a11yHidden, A11yStatus, A11yVeil } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { ACHIEVEMENTS } from "@/lib/achievements";
import { event, uiFeedback } from "@/lib/device/feedback";
import { evenly } from "@/lib/evenly";
import { useTranslation } from "@/lib/i18n";
import { webDeps } from "@/lib/platform";
import { Font, Hold, Layer, Motion, Spacing, TableLook } from "@/lib/theme";
import { matchEndingOnsets } from "@/lib/timeline/matchEnding";
import { roundEndingOnsets } from "@/lib/timeline/roundEnding";
import { SEATS_MAX } from "@/shared/seats";
import { TableText } from "./TableText";

/** In points of the furniture, but the shares of the medal's or of the row's width. */
const ROW = { medal: 0.92, apart: 0.74, medals: 0.5, pad: 10, gap: Spacing.sm, title: 11, name: 15 } as const;

/** The middle of the head row, which both endings leave free: between the score and the reactions key over a podium, whose `note` that is, and between the corner keys over the match's board. */
function rowAt({ topRow, corners, window, frame }: TableLayout, note: Rect | undefined): Rect {
  const { y, h } = topRow;
  if (note) return { x: note.x, w: note.w, y, h };
  const mid = window.width / 2;
  const half = Math.min(mid - corners.menu.x - corners.menu.w, (corners.reactions?.x ?? window.width - frame.tableRight) - mid);
  return { x: mid - half, w: 2 * half, y, h };
}

function Stamped({ id, size, left }: { id: string; size: number; left: number }) {
  const reduceMotion = usePrefersReducedMotion();
  const since = useSharedValue(reduceMotion ? Motion.duration.reveal : 0);
  useEffect(() => {
    since.set(withTiming(Motion.duration.reveal, { duration: reduceMotion ? 0 : Motion.duration.reveal, easing: Easing.linear, reduceMotion: ReduceMotion.Never }));
  }, [since, reduceMotion]);
  const style = useAnimatedStyle(() => {
    const { opacity, scale } = stampedWord(since.value);
    return { opacity, transform: [...evenly(scale)] };
  });
  return (
    <Animated.View testID="medal-won" style={[styles.medal, { left }, style]}>
      <GoalMedal id={id} won size={size} />
    </Animated.View>
  );
}

/**
 * The medals the viewer has just won, struck one after another once the ending has said its own, each with its
 * name while it is the newest; they stay as long as the result does. It takes no press, and gives way to a `note`
 * that is said in its place.
 */
export function MedalsWon({ ids, podium, layout, ending, givesWay, veil }: {
  /** Achievement ids as the server names them; one this build does not know is left out. */
  ids: readonly string[];
  /** The podium's place for a note; none at the end of a match. */
  podium: Rect | undefined;
  layout: TableLayout;
  ending: SharedValue<number>;
  givesWay: boolean;
  veil: ReturnType<typeof a11yHidden>;
}) {
  const { t, tn } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  const from = podium ? roundEndingOnsets(0).close : matchEndingOnsets(SEATS_MAX).settled;
  const [said, setSaid] = useState(false);
  const [struck, setStruck] = useState(0);
  useAnimatedReaction(
    () => ending.value >= from,
    (now, was) => {
      if (now && !was) scheduleOnRN(setSaid, true);
    },
    webDeps([ending, from])
  );
  const won = ACHIEVEMENTS.filter((a) => ids.includes(a.id));
  const up = said && !givesWay;
  const next = up && struck < won.length;
  useEffect(() => {
    if (!next) return;
    const strike = () => {
      if (struck === 0) event([{ kind: "trickWon", mine: true }]);
      else uiFeedback("light");
      setStruck(struck + 1);
    };
    const wait = setTimeout(strike, struck === 0 ? 0 : Hold.reveal);
    return () => clearTimeout(wait);
  }, [next, struck]);

  const title = tn("gameTable.medalsWon", won.length);
  const spoken = `${title}: ${won.map((a) => t(a.nameKey)).join(", ")}`;
  const at = rowAt(layout, podium);
  const u = layout.furniture;
  const size = at.h * ROW.medal;
  const step = Math.min(size * ROW.apart, (at.w * ROW.medals - size) / Math.max(1, won.length - 1));
  return (
    <Animated.View pointerEvents="none" {...veil} exiting={reduceMotion ? undefined : FadeOut.duration(Motion.duration.tap)} style={[absoluteBox(at), styles.row]}>
      <A11yVeil veil={veil}>
        <A11yStatus testID="medals-won-status" label={said && won.length > 0 ? spoken : ""} />
        {up && struck > 0 && (
          <Animated.View testID="medals-won" entering={reduceMotion ? undefined : FadeIn.duration(Motion.duration.tap)} exiting={reduceMotion ? undefined : FadeOut.duration(Motion.duration.tap)}>
            <View {...a11yGroup(spoken)}>
              <View {...a11yHidden()} style={[styles.plate, { height: at.h, maxWidth: at.w, paddingRight: ROW.pad * u, gap: ROW.gap * u }]}>
                <Slab k={u} style={StyleSheet.absoluteFill} />
                <View style={{ width: size + (won.length - 1) * step, height: size }}>
                  {won.slice(0, struck).map((a, i) => (
                    <Stamped key={a.id} id={a.id} size={size} left={i * step} />
                  ))}
                </View>
                <View style={styles.words}>
                  <TableText numberOfLines={1} style={[styles.title, { fontSize: tableFontSize(ROW.title, u) }]}>{title}</TableText>
                  {/* Every name is laid, so the plate is as wide as its longest from the first. */}
                  {won.map((a, i) => (
                    <View key={a.id} style={i !== struck - 1 && styles.unsaid}>
                      <TableText testID={i === struck - 1 ? "medal-won-name" : undefined} numberOfLines={1} style={[styles.name, { fontSize: tableFontSize(ROW.name, u) }]}>{t(a.nameKey)}</TableText>
                    </View>
                  ))}
                </View>
              </View>
            </View>
          </Animated.View>
        )}
      </A11yVeil>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: "center", zIndex: Layer.hint },
  plate: { flexDirection: "row", alignItems: "center" },
  medal: { position: "absolute", top: 0 },
  words: { flexShrink: 1 },
  title: { fontFamily: Font.tableSmall, color: TableLook.ivory },
  name: { fontFamily: Font.tableBold, color: TableLook.ivory },
  unsaid: { height: 0, opacity: 0 },
});
