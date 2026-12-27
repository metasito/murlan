import React from "react";
import { Track } from "@/components/parts/Track";
import { QUICK_MODE_IDS, QUICK_MODES, type QuickModeId } from "@/components/rooms/quickModes";
import { useTranslation } from "@/lib/i18n";

/** How many sit at the table, or that they are two and two: the one choice every room asks it with. */
export function TableTrack({ value, onChange, width, height, k }: { value: QuickModeId; onChange: (id: QuickModeId) => void; width: number; height: number; k: number }) {
  const { t } = useTranslation();
  return (
    <Track
      testID="table-track"
      options={QUICK_MODE_IDS.map((id) => {
        const { gameMode, label: words } = QUICK_MODES[id];
        const label = t(words);
        return gameMode === "teams" ? { value: id, label, short: label.replace(/ .+ /, "v"), a11yLabel: label } : { value: id, label: id, a11yLabel: label };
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
