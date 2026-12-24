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

/**
 * The offline turn clock's row, in the settings menu and in an offline table's sheet; `scale` is the
 * sheet's. The sheet is too narrow for a named option over its seconds, so there a timed one shows its
 * seconds alone and still speaks its name.
 */
export function TurnClockRow({ scale }: { scale?: number }) {
  const { t } = useTranslation();
  const { offlineClock, setOfflineClock } = useSettings();
  const label = t("settings.turnClock");
  const inSheet = scale !== undefined;
  return (
    <SettingsRow testID={`settings-row-${label}`} icon="timer-outline" label={label} hint={inSheet ? undefined : t("settings.turnClockSubtitle")} scale={scale} stacked flush={inSheet}>
      <Track
        options={OFFLINE_CLOCKS.map((v) => {
          const seconds = offlineTurnSeconds(v);
          const name = t(CLOCK_LABELS[v]);
          if (seconds === null) return { value: v, label: name };
          const time = t("settings.turnClockSeconds", { seconds });
          const a11yLabel = `${name}, ${time}`;
          return inSheet ? { value: v, label: time, a11yLabel } : { value: v, label: name, detail: time, a11yLabel };
        })}
        k={scale}
        height={inSheet ? physicalTouchTarget(scale) + SHEET_PAD * scale : undefined}
        value={offlineClock}
        onChange={setOfflineClock}
        a11yLabel={t("settings.turnClockA11yLabel")}
      />
    </SettingsRow>
  );
}
