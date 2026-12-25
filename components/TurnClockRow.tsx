import { physicalTouchTarget } from "@/components/cardFaceModel";
import { Track } from "@/components/parts/Track";
import { SettingsRow } from "@/components/SettingsRow";
import { useSettings } from "@/context/SettingsContext";
import { OFFLINE_CLOCKS, offlineTurnSeconds, type OfflineClock } from "@/lib/game/turnSchedule";
import { useTranslation, type TranslationKey } from "@/lib/i18n";

const CLOCK_LABELS: Record<OfflineClock, TranslationKey> = {
  standard: "settings.turnClockStandard",
  relaxed: "settings.turnClockRelaxed",
  off: "settings.turnClockOff",
};

/** Round the key inside its track. */
const SHEET_PAD = 4;

/** The offline turn clock's own track. `short` where a name has no room over its seconds: a timed one shows them alone, and still speaks its name. */
export function TurnClockTrack({ short = false, k, height }: { short?: boolean; k: number; height: number }) {
  const { t } = useTranslation();
  const { offlineClock, setOfflineClock } = useSettings();
  return (
    <Track
      options={OFFLINE_CLOCKS.map((v) => {
        const seconds = offlineTurnSeconds(v);
        const name = t(CLOCK_LABELS[v]);
        if (seconds === null) return { value: v, label: name };
        const time = t("settings.turnClockSeconds", { seconds });
        const a11yLabel = `${name}, ${time}`;
        return short ? { value: v, label: time, a11yLabel } : { value: v, label: name, detail: time, a11yLabel };
      })}
      k={k}
      height={height}
      value={offlineClock}
      onChange={setOfflineClock}
      a11yLabel={t("settings.turnClockA11yLabel")}
    />
  );
}

/** Its row in an offline table's sheet. */
export function TurnClockRow({ scale }: { scale: number }) {
  const { t } = useTranslation();
  const label = t("settings.turnClock");
  return (
    <SettingsRow testID={`settings-row-${label}`} icon="timer-outline" label={label} scale={scale} stacked>
      <TurnClockTrack short k={scale} height={physicalTouchTarget(scale) + SHEET_PAD * scale} />
    </SettingsRow>
  );
}
