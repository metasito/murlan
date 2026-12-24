import React, { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Animated from "react-native-reanimated";
import { EmptyMedal, Figure, FIGURE_OVER_MEDAL } from "@/components/parts/Figure";
import { a11yHidden, a11yState } from "@/lib/a11y";
import { uiFeedback } from "@/lib/device/feedback";
import { useOrientedWindow } from "@/lib/device/orientation";
import { Colors, Font, FontSize, pressDim, Radius, Spacing, TeamColor, type Team, TOUCH_TARGET_MIN, Type } from "@/lib/theme";
import { useTranslation } from "@/lib/i18n";
import { useEntrance } from "@/lib/useEntrance";

export interface StageSeat {
  /** Changes with whoever is in it, so a seat that changes hands enters again. */
  key: string;
  /** Absent for a seat nobody is in. */
  player?: string;
  /** What stands under the figure. */
  words: string;
  /** Whether the words are news rather than a wait. */
  lit?: boolean;
  /** A quieter line under the words. */
  note?: string;
  /** Before the note, as its picture. */
  mark?: ReactNode;
  team?: Team;
  /** Something to press about whoever is in it, under everything else. */
  foot?: ReactNode;
  /** Pressed to be the one the controls beside the stage are about. */
  pick?: { chosen: boolean; onPress: () => void };
  testID?: string;
}

/** The widest a medal is of its seat: its figure's hat is half as wide again. */
const MEDAL_OF_SEAT = 0.6;
/** The largest a player stands: on a phone lying down, and where the window has the height. */
const LARGEST = { short: 84, tall: 120 };
const SHORT_WINDOW = 500;
const GAP = Spacing.xs;
const RING = { off: 7, width: 3 };
/** Before the stage is measured: about the share of the window it is given. */
const FIRST_GUESS = 0.45;

function Ring({ color, step }: { color: string; step: number }) {
  const inset = -(RING.off + step * (RING.width + 2));
  return <View style={[styles.ring, { top: inset, right: inset, bottom: inset, left: inset, borderColor: color }]} />;
}

function Seat({ seat, index, medal }: { seat: StageSeat; index: number; medal: number }) {
  const entrance = useEntrance(index);
  const { t } = useTranslation();
  const { player, words, lit, note, mark, team, pick } = seat;
  const side = team && t("lobby.team", { team });
  // A mark already says what the note does.
  const noted = [mark && side ? undefined : note, side].filter(Boolean).join("\n");
  const body = (
    <>
      <View style={{ paddingTop: medal * FIGURE_OVER_MEDAL, paddingBottom: Spacing.snug }}>
        {player === undefined ? (
          <EmptyMedal size={medal} />
        ) : (
          <Figure name={player} size={medal}>
            {team && <Ring color={TeamColor[team]} step={0} />}
            {pick?.chosen && <Ring color={Colors.chosen} step={team ? 1 : 0} />}
          </Figure>
        )}
      </View>
      <Text style={[styles.words, player === undefined && styles.waiting, lit && styles.lit]} numberOfLines={2} {...a11yHidden(!!pick)}>
        {words}
      </Text>
      {(mark || noted) && (
        <View style={styles.note} {...a11yHidden(!!pick)}>
          {mark}
          {noted ? <Text style={styles.noteText} numberOfLines={2}>{noted}</Text> : null}
        </View>
      )}
    </>
  );
  return (
    <Animated.View testID={seat.testID} style={[styles.seat, entrance]}>
      {pick ? (
        <Pressable
          onPress={() => {
            uiFeedback("selection");
            pick.onPress();
          }}
          accessibilityLabel={[words, note, side].filter(Boolean).join(", ")}
          {...a11yState({ role: "button", selected: pick.chosen })}
          style={pressDim(styles.face)}
        >
          {body}
        </Pressable>
      ) : (
        <View style={styles.face}>{body}</View>
      )}
      {seat.foot}
    </Animated.View>
  );
}

/** Everyone at a table that has not been dealt yet, side by side, as large as the width lets them be. */
export function SeatStage({ seats }: { seats: readonly StageSeat[] }) {
  const { width: windowWidth, height: windowHeight } = useOrientedWindow();
  const [width, setWidth] = useState(windowWidth * FIRST_GUESS);
  const each = (width - GAP * (seats.length - 1)) / seats.length;
  const medal = Math.round(Math.min(windowHeight < SHORT_WINDOW ? LARGEST.short : LARGEST.tall, each * MEDAL_OF_SEAT));
  return (
    <View style={styles.lineup} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {seats.map((seat, i) => (
        <Seat key={seat.key} seat={seat} index={i} medal={medal} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  lineup: { flexDirection: "row", justifyContent: "center", gap: GAP, width: "100%" },
  seat: { flex: 1, alignItems: "center" },
  face: { alignItems: "center", width: "100%", minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN },
  ring: { position: "absolute", borderRadius: Radius.full, borderWidth: RING.width },
  words: { fontFamily: Font.name, fontSize: FontSize.md, color: Colors.text, textAlign: "center", maxWidth: "100%" },
  waiting: { ...Type.body, textAlign: "center" },
  note: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: Spacing.slim, maxWidth: "100%" },
  noteText: { ...Type.caption, color: Colors.textSecondary, flexShrink: 1, textAlign: "center" },
  lit: { color: Colors.chosen },
});
