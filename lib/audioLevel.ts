// Volume is the only audio switch: a level of 0 *is* muted, so there is no separate on/off to disagree with it.
import type { TFn } from "./i18n.ts";
import { clamp01 } from "./timeline/easing.ts";

/** Half gain under `sliderGain`, so the default sits where the old linear half did. */
export const DEFAULT_MUSIC_VOLUME = Math.SQRT1_2;

/**
 * The stored level is a slider position, not a gain: ears hear ratios, so the
 * gain is its square — half travel is a quarter gain (-12 dB), full travel
 * unity, zero mute. A linear gain spends most of the travel near full volume
 * and leaves the quiet end too coarse to set.
 */
export function sliderGain(v: number): number {
  const position = clamp01(v);
  return position * position;
}


export function volumeText(t: TFn, v: number): string {
  return v === 0 ? t("settings.muted") : t("settings.volumePercent", { percent: Math.round(v * 100) });
}

const level = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? clamp01(v) : null;

/**
 * Reads a level out of the stored settings object, whatever build wrote it.
 *
 * A build before #414 stored `enabled` alongside the volume, and nothing writes
 * that key any more — but dropping it here would silently un-mute every account
 * that had audio off.
 */
export function migrateLevel(stored: { enabled?: unknown; volume?: unknown }, fallback: number): number {
  if (stored.enabled === false) return 0;
  // `??`, never `||`: a stored volume of 0 is a muted player, and coalescing it
  // to the fallback would un-mute the whole install base on the second launch,
  // after the first write has dropped the `enabled` key that said so.
  return level(stored.volume) ?? fallback;
}

/**
 * Which stored key feeds which level. Here rather than inline in the provider
 * because a transposition — the music volume reaching the sound level, say —
 * type-checks, and would mis-migrate every account in silence.
 */
export function migrateAudio(v: Record<string, unknown>, soundFallback: number, musicFallback: number): { soundVolume: number; musicVolume: number } {
  return {
    soundVolume: migrateLevel({ enabled: v.soundsEnabled, volume: v.soundVolume }, soundFallback),
    musicVolume: migrateLevel({ enabled: v.musicEnabled, volume: v.musicVolume }, musicFallback),
  };
}
