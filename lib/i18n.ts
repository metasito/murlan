// Typed localisation layer.
//
// - `en` (English) is authoritative; `TranslationKey` is derived from it, so
//   a typo'd or missing key in any locale — or at any `t()` call site — is a
//   compile error, not a blank label at runtime (locales/it.ts, locales/sq.ts
//   are each typed `Record<TranslationKey, string>`).
// - Detects the device locale via expo-localization, falls back to English,
//   and persists an explicit override to AsyncStorage.
// - `useTranslation()` subscribes to locale changes (useSyncExternalStore),
//   so every screen calling it re-renders immediately when the player
//   changes language in SettingsModal — no app restart required.
// - `translateServerPayload` renders the `{ code, message, params }` shape
//   emitted by server/socket/socket.ts and server/http/routes/ (see docs there): the
//   server never ships its own translation table, only a stable code plus an
//   English fallback for safety.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useSyncExternalStore } from "react";
// Relative (not `@/`) on purpose, so `node --test` can load this for
// tests/ui-rules/i18n.test.ts — docs/agents/checks.md, "Node's TypeScript loader".
// Metro/Expo resolves either form fine at app runtime.
import {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  catalogs,
  interpolate,
  isLocale,
  loadCatalog,
  translate,
  type Locale,
  type TranslationKey,
  type TranslationParams,
} from "../shared/i18n.ts";
import type { ServerPayload } from "../shared/protocol.ts";
import { LOCALE_KEY as STORAGE_KEY } from "./storageKeys.ts";

export {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  interpolate,
  translate,
  type Locale,
  type TranslationKey,
  type TranslationParams,
};

export const LOCALE_LABELS: Record<Locale, string> = {
  it: "Italiano",
  en: "English",
  sq: "Shqip",
};


let currentLocale: Locale = DEFAULT_LOCALE;
/** The last language asked for: an earlier one whose words come later never replaces it. */
let wanted: Locale = DEFAULT_LOCALE;
const listeners = new Set<() => void>();

function notify() {
  // The build bakes one `lang` into public/index.html; on web the page follows the in-app language.
  if (typeof document !== "undefined") document.documentElement.lang = currentLocale;
  for (const listener of listeners) listener();
}

/** Best match between the device's preferred languages and our locales. */
export function detectDeviceLocale(): Locale {
  try {
    // Deferred require, not a static import: keeps this module importable
    // under plain Node (tests/ui-rules/i18n.test.ts, via `node --test`) without
    // pulling in expo-localization's native binding, which only resolves
    // inside the Expo/RN runtime — and doubles as the try/catch's coverage
    // for "expo-localization unavailable" on top of the lookup itself.
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- deferred on purpose, see above.
    const Localization = require("expo-localization") as typeof import("expo-localization");
    const deviceLocales = Localization.getLocales?.() ?? [];
    for (const entry of deviceLocales) {
      const code = entry.languageCode?.toLowerCase();
      if (isLocale(code)) return code;
    }
  } catch {
    // expo-localization can be unavailable in some test/web environments —
    // fall through to the default rather than throwing at startup.
  }
  return DEFAULT_LOCALE;
}

export function getLocale(): Locale {
  return currentLocale;
}

function speak(locale: Locale) {
  if (wanted !== locale || currentLocale === locale) return;
  currentLocale = locale;
  notify();
}

/** The choice still downloading: asking for it again is the same ask, not a second one. */
let asking: { locale: Locale; promise: Promise<void> } | null = null;

/**
 * Sets the active locale once its words are here, and persists it as an explicit player override.
 * Until then the old one stays on screen; rejects when they cannot be fetched, unless a later
 * choice has already replaced this one — a failure nobody is waiting for says nothing.
 */
export function setLocale(locale: Locale): Promise<void> {
  if (asking?.locale === locale) return asking.promise;
  const promise = chooseLocale(locale).finally(() => {
    if (asking?.promise === promise) asking = null;
  });
  asking = { locale, promise };
  return promise;
}

/**
 * Which choice is the latest. A language chosen again after another is a new
 * choice, not the old one come back: judging staleness by the language alone
 * lets the first ask answer for the last, refusing it in silence and falling
 * back to whatever stood before the first.
 */
let choosing = 0;

async function chooseLocale(locale: Locale): Promise<void> {
  const mine = ++choosing;
  if (locale === currentLocale && locale === wanted) return;
  const before = wanted;
  wanted = locale;
  const words = loadCatalog(locale);
  try {
    if (words) await words;
  } catch (error) {
    if (mine !== choosing) return;
    wanted = before;
    void speakOnceHere(before);
    throw error;
  }
  if (mine !== choosing) return;
  speak(locale);
  try {
    await AsyncStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // Persistence is best-effort; the in-memory locale still applies this session.
  }
}

/** Has every language's words ready, for a player about to choose one. */
export function fetchCatalogs(): void {
  for (const locale of SUPPORTED_LOCALES) loadCatalog(locale)?.catch(() => {});
}

const after = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** How long the first screen waits for its language before it opens in English. */
const FIRST_WORDS_MS = 4_000;
const RETRIES_MS = [1_000, 2_000, 4_000, 8_000, 16_000, 32_000];

async function speakOnceHere(locale: Locale): Promise<void> {
  for (const wait of [0, ...RETRIES_MS]) {
    if (wait) await after(wait);
    try {
      await loadCatalog(locale);
      return speak(locale);
    } catch {
      // The next wait asks again.
    }
  }
}

let initPromise: Promise<Locale> | null = null;

/**
 * Restores a saved language override, or detects the device locale, falling
 * back to English. Call once at app startup (app/_layout.tsx). Safe to call
 * more than once — subsequent calls return the same in-flight/resolved promise.
 */
export function initLocale(): Promise<Locale> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const saved = await AsyncStorage.getItem(STORAGE_KEY).catch(() => null);
    const locale = isLocale(saved) ? saved : detectDeviceLocale();
    wanted = locale;
    if (loadCatalog(locale)) await Promise.race([speakOnceHere(locale), after(FIRST_WORDS_MS)]);
    else currentLocale = locale;
    notify();
    return currentLocale;
  })();
  return initPromise;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** A phone draws a suit in a sentence as its emoji, black on the table's black, unless each is asked for as text. */
const suitsAsText = typeof document === "undefined" ? (words: string) => words.replace(/[♠♥♦♣](?!\uFE0E)/g, "$&\uFE0E") : (words: string) => words;
const say = (...asked: Parameters<typeof translate>) => suitsAsText(translate(...asked));

/** Translate in the currently active locale. Prefer `useTranslation()` inside components. */
export function t(key: TranslationKey, params?: TranslationParams): string {
  return say(currentLocale, key, params);
}

/** Every key that has a `_one` form; tests/ui-rules/i18n.test.ts holds each to its `_other`. */
export type PluralBase = {
  [K in TranslationKey]: K extends `${infer B}_one` ? B : never;
}[TranslationKey];

/**
 * Picks `${base}_one` when `count` is 1, otherwise `${base}_other`, and
 * `count` is always available to the template as `{{count}}`.
 */
function pluralKey(base: PluralBase, count: number): TranslationKey {
  return `${base}${Math.abs(count) === 1 ? "_one" : "_other"}` as TranslationKey;
}

export function tn(base: PluralBase, count: number, params?: TranslationParams): string {
  return t(pluralKey(base, count), { count, ...params });
}

/** Their shapes, for the many functions that take a translator as a parameter. */
export type TFn = typeof t;
export type TnFn = typeof tn;

export type { ServerPayload };

/**
 * Renders a server-emitted `{ code, message, params }` payload in the
 * player's language. `code` is looked up as `server.<code>` in the current
 * catalogue. If the code is unknown to this client build (an older client
 * talking to a newer server, or a code that was never localised) the
 * server's plain-text `message` is shown instead — the plain-text
 * fallback exists precisely so nobody ever sees a blank error.
 */
function serverPayloadKey(payload: ServerPayload): TranslationKey | null {
  if (!payload.code) return null;
  const key = `server.${payload.code}` as TranslationKey;
  return Object.prototype.hasOwnProperty.call(catalogs[DEFAULT_LOCALE], key) ? key : null;
}

export function translateServerPayload(payload: ServerPayload): string {
  const key = serverPayloadKey(payload);
  if (key) return say(currentLocale, key, payload.params);
  return payload.message ?? t("common.unknownError");
}

/** One digit after the comma, or after the point where the language has one. */
export const decimal = (n: number, locale: Locale): string => n.toFixed(1).replace(".", locale === "en" ? "." : ",");

/** React hook: re-renders the caller whenever the active locale changes. */
export function useTranslation() {
  const locale = useSyncExternalStore(subscribe, getLocale, () => DEFAULT_LOCALE);

  const tBound = useCallback(
    (key: TranslationKey, params?: TranslationParams) => say(locale, key, params),
    [locale]
  );
  const tnBound = useCallback(
    (base: PluralBase, count: number, params?: TranslationParams) =>
      tBound(pluralKey(base, count), { count, ...params }),
    [tBound]
  );
  const translateServerPayloadBound = useCallback(
    (payload: ServerPayload) => {
      const key = serverPayloadKey(payload);
      if (key) return say(locale, key, payload.params);
      return payload.message ?? tBound("common.unknownError");
    },
    [locale, tBound]
  );

  return {
    t: tBound,
    tn: tnBound,
    translateServerPayload: translateServerPayloadBound,
    locale,
    setLocale,
    locales: SUPPORTED_LOCALES,
    localeLabels: LOCALE_LABELS,
  };
}
