import { useEffect } from "react";
import { Track } from "@/components/parts/Track";
import { useNotification } from "@/context/NotificationContext";
import { registerForPush } from "@/lib/device/pushRegistration";
import { fetchCatalogs, useTranslation, type Locale } from "@/lib/i18n";

/** The app's language. `ask` false: the choice never brings up the system's question about notifications, as over a live turn. */
export function LanguageTrack({ k, height, ask = true }: { k: number; height: number; ask?: boolean }) {
  const { t, locale, setLocale, locales, localeLabels } = useTranslation();
  const { notifyError } = useNotification();
  useEffect(fetchCatalogs, []);

  async function choose(next: Locale) {
    try {
      await setLocale(next);
    } catch {
      return notifyError(t("common.inlineError"));
    }
    // The server renders a push with no client in the loop, so this device's
    // language has to be re-registered here or the next invite arrives in the
    // old one. A no-op on every platform that cannot receive a push.
    void registerForPush({ ask });
  }

  return (
    <Track k={k} height={height} options={locales.map((code) => ({ value: code, label: localeLabels[code] }))} value={locale} onChange={(next) => void choose(next)} a11yLabel={t("settings.language")} />
  );
}
