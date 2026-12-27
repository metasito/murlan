/**
 * The browser's preferred languages, best first: what expo-localization
 * would report on web, read from the navigator instead of shipping the
 * package in the first load for a list the page already has.
 */
export function deviceLanguages(): readonly string[] {
  return navigator.languages?.length ? navigator.languages : [navigator.language].filter(Boolean);
}
