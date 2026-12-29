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

/** A stored level, clamped; junk is the default rather than a muted game. A stored 0 stays muted. */
export const storedLevel = (v: unknown, fallback: number): number =>
  typeof v === "number" && Number.isFinite(v) ? clamp01(v) : fallback;
