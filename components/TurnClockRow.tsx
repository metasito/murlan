import { Track } from "@/components/parts/Track";
import { useSettings } from "@/context/SettingsContext";
import { OFFLINE_CLOCKS, offlineTurnSeconds, type OfflineClock } from "@/lib/game/turnSchedule";
import { useTranslation, type TranslationKey } from "@/lib/i18n";

const CLOCK_LABELS: Record<OfflineClock, TranslationKey> = {
  standard: "settings.turnClockStandard",
  relaxed: "settings.turnClockRelaxed",
  off: "settings.turnClockOff",
};

/** The offline turn clock's own track. */
export function TurnClockTrack({ k, height }: { k: number; height: number }) {
  const { t } = useTranslation();
  const { offlineClock, setOfflineClock } = useSettings();
  return (
    <Track
      options={OFFLINE_CLOCKS.map((v) => {
        const seconds = offlineTurnSeconds(v);
        const name = t(CLOCK_LABELS[v]);
        if (seconds === null) return { value: v, label: name };
        const time = t("settings.turnClockSeconds", { seconds });
        return { value: v, label: name, detail: time, a11yLabel: `${name}, ${time}` };
      })}
      k={k}
      height={height}
      value={offlineClock}
      onChange={setOfflineClock}
      a11yLabel={t("settings.turnClockA11yLabel")}
    />
  );
}
