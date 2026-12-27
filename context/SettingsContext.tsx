import React, { createContext, useCallback, useContext, useEffect, useRef, useState, useMemo, useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as feedback from "@/lib/device/feedback";
import { SETTINGS_BACKUP_KEY, SETTINGS_KEY as STORAGE_KEY } from "@/lib/storageKeys";
import { isMotionPreference, setMotionPreference, setReduceFlashes, type MotionPreference } from "@/lib/accessibility";
import { decodeStoredSettings, encodeStoredSettings } from "@/lib/settingsEnvelope";
import { flushOnBackground, settingsSlot } from "@/lib/saveSlots";
import { setScreenShakeEnabled } from "@/lib/screenShake";
import { DEFAULT_MUSIC_VOLUME, migrateAudio, withVolume, type AudioLevel } from "@/lib/audioLevel";
import { isOfflineClock, type OfflineClock } from "@/lib/game/turnSchedule";
import {
  DEFAULT_CARD_BACK,
  isCardBackId,
  isTableFeltId,
  setCosmetics,
  type CardBackId,
  type TableFeltId,
} from "@/lib/cosmetics";

interface Settings {
  /** 0–1, multiplied into every effect's own level. 0 is muted. */
  soundVolume: number;
  /** What unmuting the effects returns to. */
  soundVolumeRestore: number;
  /** 0–1. Defaults below the effects so the bed never competes with them. */
  musicVolume: number;
  /** What unmuting the music returns to. */
  musicVolumeRestore: number;
  hapticsEnabled: boolean;
  screenShake: boolean;
  /** Bright flashes held back, apart from how much the table moves. */
  reduceFlashes: boolean;
  motion: MotionPreference;
  cardBack: CardBackId;
  /** Null follows the mode. */
  cloth: TableFeltId | null;
  /** PASSA and GIOCA swap sides, for a left thumb. */
  playOnLeft: boolean;
  focusMode: boolean;
  offlineClock: OfflineClock;
  fourColourSuits: boolean;
}

/** What the game table lays itself out by, and the clock an offline table keeps. */
export type TableChoices = Pick<Settings, "playOnLeft" | "focusMode" | "offlineClock" | "fourColourSuits">;

interface SettingsContextValue extends Settings {
  setPlayOnLeft: (v: boolean) => void;
  setFocusMode: (v: boolean) => void;
  setOfflineClock: (v: OfflineClock) => void;
  setFourColourSuits: (v: boolean) => void;
  setSoundVolume: (v: number) => void;
  setMusicVolume: (v: number) => void;
  setHapticsEnabled: (v: boolean) => void;
  setScreenShake: (v: boolean) => void;
  setReduceFlashes: (v: boolean) => void;
  setMotion: (v: MotionPreference) => void;
  setCardBack: (v: CardBackId) => void;
  setCloth: (v: TableFeltId | null) => void;
}

const DEFAULT_SOUND_VOLUME = 1;

const defaults: Settings = {
  soundVolume: DEFAULT_SOUND_VOLUME,
  soundVolumeRestore: DEFAULT_SOUND_VOLUME,
  musicVolume: DEFAULT_MUSIC_VOLUME,
  musicVolumeRestore: DEFAULT_MUSIC_VOLUME,
  hapticsEnabled: true,
  screenShake: true,
  reduceFlashes: false,
  motion: "system",
  cardBack: DEFAULT_CARD_BACK,
  cloth: null,
  playOnLeft: false,
  focusMode: false,
  offlineClock: "standard",
  fourColourSuits: false,
};

const SettingsContext = createContext<SettingsContextValue | null>(null);

const soundLevel = (s: Settings): AudioLevel => ({
  volume: s.soundVolume,
  restore: s.soundVolumeRestore,
});
const musicLevel = (s: Settings): AudioLevel => ({
  volume: s.musicVolume,
  restore: s.musicVolumeRestore,
});
const withSound = (s: Settings, l: AudioLevel): Settings => ({
  ...s,
  soundVolume: l.volume,
  soundVolumeRestore: l.restore,
});
const withMusic = (s: Settings, l: AudioLevel): Settings => ({
  ...s,
  musicVolume: l.volume,
  musicVolumeRestore: l.restore,
});

/**
 * Older builds wrote `tableFelt` on every install, chosen or not: their default under that name is
 * no sign of a choice, any other cloth is one.
 */
const UNCHOSEN_TABLE_FELT: TableFeltId = "verde";
function storedCloth(v: Record<string, unknown>): TableFeltId | null {
  if ("cloth" in v) return isTableFeltId(v.cloth) ? v.cloth : null;
  return isTableFeltId(v.tableFelt) && v.tableFelt !== UNCHOSEN_TABLE_FELT ? v.tableFelt : null;
}

/**
 * A stored value written by an older build can be any shape at all, and a bad
 * one here is silent: a string volume mutes the game, an unknown motion value
 * freezes every animation. Each field is validated rather than spread in.
 */
function parseStored(v: Record<string, unknown>): Partial<Settings> {
  const out: Partial<Settings> = migrateAudio(v, DEFAULT_SOUND_VOLUME, DEFAULT_MUSIC_VOLUME);
  if (typeof v.hapticsEnabled === "boolean") out.hapticsEnabled = v.hapticsEnabled;
  if (typeof v.screenShake === "boolean") out.screenShake = v.screenShake;
  if (typeof v.reduceFlashes === "boolean") out.reduceFlashes = v.reduceFlashes;
  if (isMotionPreference(v.motion)) out.motion = v.motion;
  if (isCardBackId(v.cardBack)) out.cardBack = v.cardBack;
  out.cloth = storedCloth(v);
  if (typeof v.playOnLeft === "boolean") out.playOnLeft = v.playOnLeft;
  if (typeof v.focusMode === "boolean") out.focusMode = v.focusMode;
  if (isOfflineClock(v.offlineClock)) out.offlineClock = v.offlineClock;
  if (typeof v.fourColourSuits === "boolean") out.fourColourSuits = v.fourColourSuits;
  return out;
}

/**
 * Every key this build owns in the stored record. A
 * stored key outside this set belongs to a newer build and is carried
 * through writes untouched; a legacy key inside it is dropped once read, so
 * a migrated value cannot be re-migrated over the player's newer choice.
 * The `Record` type is what keeps the list complete as fields are added.
 */
const OWNED_KEYS: Record<keyof Settings, true> = {
  soundVolume: true,
  soundVolumeRestore: true,
  musicVolume: true,
  musicVolumeRestore: true,
  hapticsEnabled: true,
  screenShake: true,
  reduceFlashes: true,
  motion: true,
  cardBack: true,
  cloth: true,
  playOnLeft: true,
  focusMode: true,
  offlineClock: true,
  fourColourSuits: true,
};
const LEGACY_KEYS = new Set(["tableFelt", "soundsEnabled", "musicEnabled"]);

function unknownFields(stored: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(stored).filter(([key]) => !(key in OWNED_KEYS) && !LEGACY_KEYS.has(key))
  );
}

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<Settings>(defaults);
  const [readFinished, setReadFinished] = useState(false);
  // Fields a newer build stored, preserved verbatim across this build's writes.
  const unknownRef = useRef<Record<string, unknown>>({});

  useEffect(() => {
    Promise.all([AsyncStorage.getItem(STORAGE_KEY), AsyncStorage.getItem(SETTINGS_BACKUP_KEY)])
      .then(([primary, backup]) => {
        settingsSlot.prime(primary, backup);
        const stored = decodeStoredSettings(primary);
        // A newer envelope is refused and kept: defaults in memory, and the
        // slot blocks every write, so nothing here overwrites it. A corrupt
        // or missing primary falls back to the backup, the previous whole
        // document; corrupt in both is simply defaults, never a crash.
        const usable =
          stored.kind === "ok"
            ? stored
            : stored.kind === "newer"
              ? null
              : decodeStoredSettings(backup);
        if (usable?.kind === "ok") {
          unknownRef.current = unknownFields(usable.settings);
          setSettings({ ...defaults, ...parseStored(usable.settings) });
        }
      },
      // A failed read primes empty: settings still persist for the session,
      // the floor the write gate below has always kept.
      () => settingsSlot.prime(null, null)
    )
      // Not in `then`: a throw there must release the write below too, or one
      // bad value stops settings persisting for the session.
      .finally(() => setReadFinished(true))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!readFinished) return;
    settingsSlot.write(encodeStoredSettings({ ...unknownRef.current, ...settings }));
  }, [settings, readFinished]);

  useEffect(() => flushOnBackground(settingsSlot), []);

  useEffect(() => {
    feedback.setSoundVolume(settings.soundVolume);
  }, [settings.soundVolume]);

  // A volume of 0 stops the track in feedback.ts, so enabled and volume are one value and one setter.
  useEffect(() => {
    feedback.setMusicVolume(settings.musicVolume);
  }, [settings.musicVolume]);

  // Their owners preload the stored value at module init, before this provider mounts —
  // pushing an unread default here would stomp it until the read above resolves.
  useEffect(() => {
    if (!readFinished) return;
    feedback.setHapticsEnabled(settings.hapticsEnabled);
    setMotionPreference(settings.motion);
    setReduceFlashes(settings.reduceFlashes);
  }, [settings.hapticsEnabled, settings.motion, settings.reduceFlashes, readFinished]);

  useEffect(() => {
    setScreenShakeEnabled(settings.screenShake);
  }, [settings.screenShake]);

  useEffect(() => {
    setCosmetics(settings.cardBack, settings.cloth);
  }, [settings.cardBack, settings.cloth]);

  useEffect(() => {
    setTableChoices({ playOnLeft: settings.playOnLeft, focusMode: settings.focusMode, offlineClock: settings.offlineClock, fourColourSuits: settings.fourColourSuits });
  }, [settings.playOnLeft, settings.focusMode, settings.offlineClock, settings.fourColourSuits]);

  useEffect(() => () => setTableChoices(DEFAULT_TABLE_CHOICES), []);

  const setSoundVolume = useCallback((v: number) =>
    setSettings((s) => withSound(s, withVolume(soundLevel(s), v))), []);
  const setMusicVolume = useCallback((v: number) =>
    setSettings((s) => withMusic(s, withVolume(musicLevel(s), v))), []);
  // Turned on, the gate opens before the state settles, so the switch's own tap is the first one felt.
  const setHapticsEnabled = useCallback((v: boolean) => {
    if (v) feedback.setHapticsEnabled(true);
    setSettings((s) => ({ ...s, hapticsEnabled: v }));
  }, []);
  const setScreenShake = useCallback((v: boolean) =>
    setSettings((s) => ({ ...s, screenShake: v })), []);
  const setReduceFlashesChoice = useCallback((v: boolean) =>
    setSettings((s) => ({ ...s, reduceFlashes: v })), []);
  const setMotion = useCallback((v: MotionPreference) =>
    setSettings((s) => ({ ...s, motion: v })), []);
  const setCardBack = useCallback((v: CardBackId) =>
    setSettings((s) => ({ ...s, cardBack: v })), []);
  const setCloth = useCallback((v: TableFeltId | null) =>
    setSettings((s) => ({ ...s, cloth: v })), []);
  const setPlayOnLeft = useCallback((v: boolean) =>
    setSettings((s) => ({ ...s, playOnLeft: v })), []);
  const setFocusMode = useCallback((v: boolean) =>
    setSettings((s) => ({ ...s, focusMode: v })), []);
  const setOfflineClock = useCallback((v: OfflineClock) =>
    setSettings((s) => ({ ...s, offlineClock: v })), []);
  const setFourColourSuits = useCallback((v: boolean) =>
    setSettings((s) => ({ ...s, fourColourSuits: v })), []);

  const contextValue = useMemo(
    () => ({
      ...settings,
      setPlayOnLeft,
      setFocusMode,
      setOfflineClock,
      setFourColourSuits,
      setSoundVolume,
      setMusicVolume,
      setHapticsEnabled,
      setScreenShake,
      setReduceFlashes: setReduceFlashesChoice,
      setMotion,
      setCardBack,
      setCloth,
    }),
    [
      settings,
      setPlayOnLeft,
      setFocusMode,
      setOfflineClock,
      setFourColourSuits,
      setSoundVolume,
      setMusicVolume,
      setHapticsEnabled,
      setScreenShake,
      setReduceFlashesChoice,
      setMotion,
      setCardBack,
      setCloth,
    ]
  );

  return (
    <SettingsContext.Provider value={contextValue}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error("useSettings must be used within SettingsProvider");
  return ctx;
}

const DEFAULT_TABLE_CHOICES: TableChoices = { playOnLeft: defaults.playOnLeft, focusMode: defaults.focusMode, offlineClock: defaults.offlineClock, fourColourSuits: defaults.fourColourSuits };
let tableChoices = DEFAULT_TABLE_CHOICES;
const tableListeners = new Set<() => void>();

function setTableChoices(next: TableChoices): void {
  if (next.playOnLeft === tableChoices.playOnLeft && next.focusMode === tableChoices.focusMode && next.offlineClock === tableChoices.offlineClock && next.fourColourSuits === tableChoices.fourColourSuits) return;
  tableChoices = next;
  tableListeners.forEach((fn) => fn());
}

function subscribeTableChoices(fn: () => void): () => void {
  tableListeners.add(fn);
  return () => tableListeners.delete(fn);
}

const readTableChoices = () => tableChoices;

/**
 * The table's own two choices, read without requiring the provider, as `GameSettingsSheet` explains: only
 * the sheet, which changes them, depends on it being mounted above the table. A store rather than the
 * context, so a volume slider's every step does not re-render the table.
 */
export function useTableChoices(): TableChoices {
  return useSyncExternalStore(subscribeTableChoices, readTableChoices, readTableChoices);
}
