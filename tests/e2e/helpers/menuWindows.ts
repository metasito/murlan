// Which windows a menu page is looked at in, by language. No Playwright here: tests/tooling/parityNightly.test.ts reads it too.

/** Every window lying down, from the shortest to the tablet. */
export const LYING = [
  { width: 568, height: 320 },
  { width: 667, height: 375 },
  { width: 844, height: 390 },
  { width: 1180, height: 820 },
];
export const UPRIGHT = { width: 390, height: 844 };

export const LOCALES = ["it", "en", "sq"] as const;
export type Locale = (typeof LOCALES)[number];

/** Set to 1 by the nightly run (.github/workflows/parity-nightly.yml): every language in every window. */
export const EVERY_WINDOW = "MENUS_IN_EVERY_WINDOW";

/** Albanian, whose words run longest, takes every window on a pull request too; the others take the shortest. */
export const windowsOf = (locale: Locale, env: Record<string, string | undefined> = process.env) =>
  locale === "sq" || env[EVERY_WINDOW] === "1" ? [...LYING, UPRIGHT] : [LYING[0]];
