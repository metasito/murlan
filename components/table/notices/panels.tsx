import { useState } from "react";
import { View } from "react-native";
import { useAnimatedReaction, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { TFn, TnFn } from "@/lib/i18n";
import { useTranslation } from "@/lib/i18n";
import { a11yHidden, A11yStatus } from "@/lib/a11y";
import { positionLabel } from "@/lib/placement";
import type { PillRow } from "@/lib/game/scorePill";
import { roundNoteShown } from "@/lib/timeline/roundEnding";
import { NoticeLine, TableNotice } from "../TableNotice";

const roundHeadline = (place: number, name: string | undefined, t: TFn) =>
  name === undefined ? t("gameTable.roundFinished", { position: positionLabel(place, t) }) : t("gameTable.roundFinishedNamed", { name, position: positionLabel(place, t) });

/** Where the viewer finished the round and what it paid them, a team's points in teams mode, as a screen reader hears it. */
export function roundResultSpoken(place: number, row: Pick<PillRow, "gain" | "total"> | undefined, t: TFn, tn: TnFn, name?: string): string {
  const headline = roundHeadline(place, name, t);
  return row ? `${headline}. ${tn("gameTable.roundPointsA11yLabel", row.gain, { total: row.total })}` : headline;
}

/** Where the viewer, or whoever is named, finished the round, in a line on the cloth under the podium. */
export function RoundResultNote({ place, name, scale, room, spoken, ending }: { place: number; name?: string; scale: number; room?: number; spoken: string; ending: SharedValue<number> }) {
  const { t } = useTranslation();
  const [read, setRead] = useState(false);
  useAnimatedReaction(
    () => roundNoteShown(ending.value) >= 1,
    (shown, was) => {
      if (shown !== was) scheduleOnRN(setRead, shown);
    }
  );
  return (
    <>
      <A11yStatus label={read ? spoken : ""} />
      <View {...a11yHidden()}>
        <TableNotice kind="roundResult" tone="neutral" scale={scale} room={room} still>
          <NoticeLine line="main">{roundHeadline(place, name, t)}</NoticeLine>
        </TableNotice>
      </View>
    </>
  );
}
