import React from "react";
import { Track } from "@/components/parts/Track";
import { QUICK_MODE_IDS, QUICK_MODES, type QuickModeId } from "@/components/rooms/quickModes";
import { useTranslation } from "@/lib/i18n";

/** What a letter takes of a key, on a phone's scale, and its ends: where the words for the pairs do not fit in one line they are three letters. */
const WHOLE = { letter: 7.4, ends: 14 };

/** How many sit at the table, or that they are two and two: the one choice every room asks it with. */
export function TableTrack({ value, onChange, width, height, k }: { value: QuickModeId; onChange: (id: QuickModeId) => void; width: number; height: number; k: number }) {
  const { t } = useTranslation();
  return (
    <Track
      testID="table-track"
      options={QUICK_MODE_IDS.map((id) => {
        const { gameMode, label } = QUICK_MODES[id];
        const narrow = width / QUICK_MODE_IDS.length < (t(label).length * WHOLE.letter + WHOLE.ends) * Math.max(1, k);
        const pairs = narrow ? t(label).replace(/ .+ /, "v") : t(label).replaceAll(" ", "\u00a0");
        return { value: id, label: gameMode === "teams" ? pairs : id, a11yLabel: t(label) };
      })}
      value={value}
      onChange={onChange}
      columns={QUICK_MODE_IDS.length}
      width={width}
      height={height}
      k={k}
      a11yLabel={t("lobby.playerCountLabel")}
    />
  );
}
