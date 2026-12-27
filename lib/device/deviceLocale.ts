/** The device's preferred language codes, best first; empty where the platform cannot say. */
export function deviceLanguages(): readonly string[] {
  try {
    // Deferred require, not a static import: keeps lib/i18n.ts importable
    // under plain Node (tests/ui-rules/i18n.test.ts, via `node --test`)
    // without pulling in expo-localization's native binding, which only
    // resolves inside the Expo/RN runtime — and doubles as the try/catch's
    // coverage for "expo-localization unavailable" on top of the lookup.
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- deferred on purpose, see above.
    const Localization = require("expo-localization") as typeof import("expo-localization");
    return (Localization.getLocales?.() ?? []).flatMap((entry) => (entry.languageCode ? [entry.languageCode] : []));
  } catch {
    // expo-localization can be unavailable in some test environments.
    return [];
  }
}
