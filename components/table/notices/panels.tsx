import { useRef, useState, type ComponentProps, type RefObject } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, { useAnimatedReaction, useAnimatedStyle, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { pressDim, TOUCH_TARGET_MIN } from "@/lib/theme";
import { useTranslation } from "@/lib/i18n";
import { byTestId, restoreFocus } from "@/lib/focus";
import { a11yHidden, a11yState, A11yStatus } from "@/lib/a11y";
import { placementMetal, positionLabel } from "@/lib/placement";
import type { PillRow } from "@/lib/game/scorePill";
import { ROUND_STEPS, roundNoteShown, roundRowPop, roundRowTotal } from "@/lib/timeline/roundEnding";
import { NoticeLine, NoticeMedal, NoticeRule, NoticeText, TableNotice } from "../TableNotice";
import { noticeBox } from "../noticeModel";

type ResultRow = Pick<PillRow, "before" | "total" | "gain" | "order" | "mine">;

function ResultCell({ caption, testID, pop, children }: { caption: string; testID: string; pop?: ComponentProps<typeof Animated.View>["style"]; children: string }) {
  return (
    <View style={styles.cell}>
      <Animated.View style={pop}>
        <NoticeText strong testID={testID}>
          {children}
        </NoticeText>
      </Animated.View>
      <NoticeLine line="hint">{caption}</NoticeLine>
    </View>
  );
}

/** What the round gave and what it makes, counting with the viewer's own row of the standings. */
function ResultPoints({ row, ending }: { row: ResultRow; ending: SharedValue<number> }) {
  const { t } = useTranslation();
  const [total, setTotal] = useState(row.total);
  useAnimatedReaction(
    () => roundRowTotal(ending.value, row, ROUND_STEPS),
    (now, prev) => {
      if (now !== prev) scheduleOnRN(setTotal, now);
    }
  );
  const pop = useAnimatedStyle(() => {
    const k = roundRowPop(ending.value, row.order, ROUND_STEPS);
    return { opacity: Math.min(1, k), transform: [{ scale: k }] };
  });
  return (
    <>
      <NoticeRule />
      <ResultCell testID="round-result-gain" pop={pop} caption={t("gameTable.roundPoints")}>{`+${total - row.before}`}</ResultCell>
      <NoticeRule />
      <ResultCell testID="round-result-total" caption={t("gameTable.roundTotal")}>{`${total}`}</ResultCell>
    </>
  );
}

const CONTINUE = "round-result-continue";
const FOCUS_SHOWN = [byTestId(CONTINUE)];

/** Where the viewer finished the round and what it paid, between the pile and the hand; where the viewer moves the table on, a press continues. */
export function RoundResultNote({
  place,
  seats,
  scale,
  room,
  onContinue,
  touchSpent,
  rows,
  ending,
}: {
  place: number;
  /** How many sit at the table: its last place wins no medal. */
  seats: number;
  scale: number;
  room?: number;
  onContinue?: () => void;
  /** The touch under way already did something else: it settled the count or closed the panel. */
  touchSpent?: RefObject<boolean>;
  /** The standings, whose own row of the viewer's, a team's in teams mode, is what the round paid; absent in a round with none. */
  rows?: readonly ResultRow[];
  ending: SharedValue<number>;
}) {
  const { t, tn } = useTranslation();
  const metal = placementMetal(place, seats);
  const spent = useRef(false);
  useAnimatedReaction(
    () => roundNoteShown(ending.value) >= 1,
    (shown, was) => {
      if (shown && !was) scheduleOnRN(restoreFocus, FOCUS_SHOWN);
    }
  );
  const row = rows?.find((r) => r.mine);
  const headline = t("gameTable.roundFinished", { position: positionLabel(place, t) });
  const spoken = row ? `${headline}. ${tn("gameTable.roundPointsA11yLabel", row.gain, { total: row.total })}` : headline;
  const hint = t("gameShared.startReasonDismiss");
  const { gap } = noticeBox("roundResult", scale);
  const card = (
    <View {...a11yHidden()}>
      <TableNotice kind="roundResult" tone="neutral" scale={scale} room={room} still>
        <View style={[styles.row, { gap }]}>
          {metal && <NoticeMedal metal={metal} order={row?.order ?? place - 1} ending={ending} />}
          <View>
            <NoticeLine line="main">{headline}</NoticeLine>
            {onContinue && (
              <View style={styles.row}>
                <NoticeLine line="hint">{hint}</NoticeLine>
              </View>
            )}
          </View>
          {row && <ResultPoints row={row} ending={ending} />}
        </View>
      </TableNotice>
    </View>
  );
  return (
    <>
      <A11yStatus label={spoken} />
      {onContinue ? (
        <Pressable
          testID={CONTINUE}
          style={pressDim(styles.reach)}
          // Only a touch passes here, after the table's own capture: a key or a screen reader presses without one.
          onStartShouldSetResponderCapture={() => {
            spent.current = touchSpent?.current ?? false;
            return false;
          }}
          onPress={() => {
            if (!spent.current) onContinue();
            spent.current = false;
          }}
          accessibilityLabel={`${spoken}. ${hint}`}
          {...a11yState({ role: "button" })}
        >
          {card}
        </Pressable>
      ) : (
        card
      )}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  cell: { alignItems: "center" },
  reach: { minHeight: TOUCH_TARGET_MIN, minWidth: TOUCH_TARGET_MIN, justifyContent: "center" },
});
