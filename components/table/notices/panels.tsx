import { useState } from "react";
import { useAnimatedReaction, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { TFn, TnFn } from "@/lib/i18n";
import { A11yStatus } from "@/lib/a11y";
import { positionLabel } from "@/lib/placement";
import type { PillRow } from "@/lib/game/scorePill";
import { roundNoteShown } from "@/lib/timeline/roundEnding";

const roundHeadline = (place: number, name: string | undefined, t: TFn) =>
  name === undefined ? t("gameTable.roundFinished", { position: positionLabel(place, t) }) : t("gameTable.roundFinishedNamed", { name, position: positionLabel(place, t) });

/** Where the viewer finished the round and what it paid them, a team's points in teams mode, as a screen reader hears it. */
export function roundResultSpoken(place: number, row: Pick<PillRow, "gain" | "total"> | undefined, t: TFn, tn: TnFn, name?: string): string {
  const headline = roundHeadline(place, name, t);
  return row ? `${headline}. ${tn("gameTable.roundPointsA11yLabel", row.gain, { total: row.total })}` : headline;
}

/** What the round gave, `spoken`, as the counting is done. */
export function RoundResultSpoken({ spoken, ending }: { spoken: string; ending: SharedValue<number> }) {
  const [read, setRead] = useState(false);
  useAnimatedReaction(
    () => roundNoteShown(ending.value) >= 1,
    (shown, was) => {
      if (shown !== was) scheduleOnRN(setRead, shown);
    }
  );
  return <A11yStatus label={read ? spoken : ""} />;
}
