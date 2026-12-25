import React from "react";
import { Track } from "@/components/parts/Track";
import { QUICK_MODE_IDS, QUICK_MODES, type QuickModeId } from "@/components/rooms/quickModes";
import { useTranslation } from "@/lib/i18n";

/** A key narrower than this, on a phone's scale, has the pairs in three letters. */
const WHOLE = 58;

/** How many sit at the table, or that they are two and two: the one choice every room asks it with. */
export function TableTrack({ value, onChange, width, height, k }: { value: QuickModeId; onChange: (id: QuickModeId) => void; width: number; height: number; k: number }) {
  const { t } = useTranslation();
  const narrow = width / QUICK_MODE_IDS.length < WHOLE * Math.max(1, k);
  return (
    <Track
      testID="table-track"
      options={QUICK_MODE_IDS.map((id) => {
        const { gameMode, label } = QUICK_MODES[id];
        const pairs = t(label).replaceAll(" ", narrow ? "" : "\u00a0").replace("vs", narrow ? "v" : "vs");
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
