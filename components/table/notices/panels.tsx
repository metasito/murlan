import { useRef, useState, type RefObject } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useAnimatedReaction, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { pressDim, TOUCH_TARGET_MIN } from "@/lib/theme";
import { useTranslation } from "@/lib/i18n";
import { byTestId, restoreFocus } from "@/lib/focus";
import { a11yHidden, a11yState, A11yStatus } from "@/lib/a11y";
import { positionLabel } from "@/lib/placement";
import type { PillRow } from "@/lib/game/scorePill";
import { roundNoteShown } from "@/lib/timeline/roundEnding";
import { NoticeLine, TableNotice } from "../TableNotice";
import { noticeBox } from "../noticeModel";

type ResultRow = Pick<PillRow, "total" | "gain" | "mine">;

const CONTINUE = "round-result-continue";
const FOCUS_SHOWN = [byTestId(CONTINUE)];

/** Where the viewer finished the round, in a line on the cloth under the podium, whose points it says aloud; where the viewer moves the table on, a press continues. */
export function RoundResultNote({
  place,
  scale,
  room,
  onContinue,
  touchSpent,
  rows,
  ending,
}: {
  place: number;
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
  const spent = useRef(false);
  const [read, setRead] = useState(false);
  useAnimatedReaction(
    () => roundNoteShown(ending.value) >= 1,
    (shown, was) => {
      if (shown !== was) scheduleOnRN(setRead, shown);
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
          <NoticeLine line="main">{headline}</NoticeLine>
          {onContinue && <NoticeLine line="hint">{hint}</NoticeLine>}
        </View>
      </TableNotice>
    </View>
  );
  return (
    <>
      <A11yStatus label={read ? spoken : ""} />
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
  reach: { minHeight: TOUCH_TARGET_MIN, minWidth: TOUCH_TARGET_MIN, justifyContent: "center" },
});
