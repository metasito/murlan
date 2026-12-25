import { useEffect, useRef } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { Easing, ReduceMotion, useAnimatedStyle, withDelay, withSequence, withTiming, type EasingFunction } from "react-native-reanimated";
import { tableFontSize } from "@/components/cardFaceModel";
import { Figure, FIGURE_OVER_MEDAL } from "@/components/parts/Figure";
import type { Figure as FigureOf } from "@/components/parts/figureModel";
import { a11yHidden, A11yArriving } from "@/lib/a11y";
import { usePrefersReducedMotion } from "@/lib/accessibility";
import { useTranslation } from "@/lib/i18n";
import { useOwnedValue } from "@/lib/motion";
import { placementMetal, positionLabel } from "@/lib/placement";
import { Font, Hold, motionMs, TableLook } from "@/lib/theme";
import { ClothWord } from "./clothWord";
import { SEAT_MEDAL, SeatMedal } from "./medal";
import { TableText } from "./TableText";
import { evenly } from "@/lib/evenly";

const FIGURE = 64;
/** How large it stands while its medal is new. */
const PROUD = 104;
/** And over it, up to the pile. */
const AIR = 6;
const WORD_H = 32;
const UNDER = { text: 14, h: 18 };
const BETWEEN = 16;
const RISE = 14;

/** Says that the viewer is out, and in what place. Mounted for as long as the table is: a region that comes with its words in it is not read out. */
export function FinishStatus({ place }: { place: number | null }) {
  const { t } = useTranslation();
  return <A11yArriving testID="finish-status" label={place === null ? "" : `${t("scorePill.place", { position: positionLabel(place, t) })}. ${t("gameTable.waitingOthers")}`} />;
}

/** Where the viewer's hand was, once they are out: their own figure, its medal and their place, until the round ends. */
export function FinishStand({ place, seats, name, look, height, room, foot, scale: u, arrives, over }: {
  place: number;
  /** How many sit at the table: its last place wins no medal. */
  seats: number;
  name: string;
  look: FigureOf;
  height: number;
  /** From the row's floor to the pile's foot. */
  room: number;
  /** How far over the row's floor it stands. */
  foot: number;
  scale: number;
  /** False where the viewer was already out when the table was first drawn. */
  arrives: boolean;
  /** The round has ended, and its result takes this place. */
  over: boolean;
}) {
  const { t } = useTranslation();
  const reduceMotion = usePrefersReducedMotion();
  const at = useOwnedValue(arrives || over ? 0 : 1);
  const fade = motionMs("shift", reduceMotion);
  const wait = motionMs("travel", reduceMotion);
  useEffect(() => {
    const move = withTiming(over ? 0 : 1, { duration: fade, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.Never });
    at.set(over ? move : withDelay(wait, move, ReduceMotion.Never));
  }, [over, fade, wait, at]);
  const metal = placementMetal(place, seats);
  const size = Math.min(FIGURE * u, height / (1 + FIGURE_OVER_MEDAL));
  const grows = Math.max(0, Math.min(PROUD * u, (room - foot - AIR * u) / (1 + FIGURE_OVER_MEDAL)) - size);
  const proud = useOwnedValue(0);
  const moves = motionMs("shake", reduceMotion);
  const fresh = useRef(arrives);
  useEffect(() => {
    if (!fresh.current) return;
    fresh.current = false;
    if (moves === 0) return;
    const to = (k: number, easing: EasingFunction) => withTiming(k, { duration: moves, easing, reduceMotion: ReduceMotion.Never });
    proud.set(withDelay(wait, withSequence(ReduceMotion.Never, to(1, Easing.out(Easing.back(1.4))), withDelay(Hold.word, to(0, Easing.inOut(Easing.cubic)), ReduceMotion.Never)), ReduceMotion.Never));
  }, [moves, wait, proud]);
  const figured = useAnimatedStyle(() => ({ transform: [{ translateY: (-proud.value * grows) / 2 }, ...evenly(1 + (proud.value * grows) / size)] }));
  const aside = useAnimatedStyle(() => ({ transform: [{ translateX: (proud.value * grows) / 2 }, { translateY: (-proud.value * grows) / 2 }] }));
  const standing = useAnimatedStyle(() => ({ opacity: at.value, transform: [{ translateY: (1 - at.value) * RISE * u }] }));
  const medalOut = (-SEAT_MEDAL * u) / 3;
  const title = t("scorePill.place", { position: positionLabel(place, t) });
  return (
    <Animated.View testID="finish-stand" pointerEvents="none" {...a11yHidden()} style={[styles.stand, { gap: BETWEEN * u, paddingTop: size * FIGURE_OVER_MEDAL, marginBottom: foot - medalOut }, standing]}>
      <Animated.View testID="finish-figure" style={figured}>
        <Figure name={name} look={look} size={size} />
        {metal && (
          <View style={[styles.medal, { right: medalOut, bottom: medalOut }]}>
            <SeatMedal place={place} seats={seats} scale={u} arrives={arrives} />
          </View>
        )}
      </Animated.View>
      <Animated.View style={[styles.words, aside]}>
        <ClothWord mine numberOfLines={1} scale={u} height={WORD_H * u}>
          {place === 1 ? `${title}!` : title}
        </ClothWord>
        <TableText numberOfLines={1} style={[styles.under, { fontSize: tableFontSize(UNDER.text, u), lineHeight: UNDER.h * u }]}>
          {t("gameTable.waitingOthers")}
        </TableText>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  stand: { flexDirection: "row", alignItems: "center" },
  medal: { position: "absolute" },
  words: { flexShrink: 1, alignItems: "flex-start" },
  under: { fontFamily: Font.tableBold, color: TableLook.ivory },
});
