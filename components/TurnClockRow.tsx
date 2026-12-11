import { ChoiceChips } from "@/components/ChoiceChips";
import { SettingsRow } from "@/components/SettingsRow";
import { useSettings } from "@/context/SettingsContext";
import { OFFLINE_CLOCKS, offlineTurnSeconds, type OfflineClock } from "@/lib/game/turnSchedule";
import { useTranslation, type TranslationKey } from "@/lib/i18n";

const CLOCK_LABELS: Record<OfflineClock, TranslationKey> = {
  standard: "settings.turnClockStandard",
  relaxed: "settings.turnClockRelaxed",
  off: "settings.turnClockOff",
};

/** The offline turn clock's row, in the settings menu and in an offline table's sheet; `scale` is the sheet's. */
export function TurnClockRow({ scale }: { scale?: number }) {
  const { t } = useTranslation();
  const { offlineClock, setOfflineClock } = useSettings();
  const label = t("settings.turnClock");
  return (
    <SettingsRow testID={`settings-row-${label}`} icon="timer-outline" label={label} hint={t("settings.turnClockSubtitle")} scale={scale} stacked>
      <ChoiceChips
        choices={OFFLINE_CLOCKS.map((v) => {
          const seconds = offlineTurnSeconds(v);
          const chip = t(CLOCK_LABELS[v]);
          if (seconds === null) return { value: v, label: chip };
          const detail = t("settings.turnClockSeconds", { seconds });
          return { value: v, label: chip, detail, a11yLabel: `${chip}, ${detail}` };
        })}
        fill={false}
        value={offlineClock}
        onChange={setOfflineClock}
        weight="caption"
        a11yLabel={t("settings.turnClockA11yLabel")}
      />
    </SettingsRow>
  );
}
