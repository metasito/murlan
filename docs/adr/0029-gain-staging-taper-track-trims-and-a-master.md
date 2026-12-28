# 0029. Gain staging is a squared taper, per-track trims and a -3 dB master

**Status:** Accepted
**Date:** 2026-12-27

## Context

ADR-0009 decision 7 put the music under the effects with one fixed headroom and no limiter. Three
things were wrong with the staging that left. The volume sliders were linear gains, so half travel
was -6 dB — audibly near full — and every quiet setting crowded into the first few percent. The
one headroom could not level the loops: as mastered they are 4.5 LU apart (menu -18 LUFS, peak
-1.3 dBTP; hand -22.5 LUFS, peak -5.0 dBTP, measured on both containers), so entering the table
dropped the music by that much. And the three buses summed at the destination with no headroom at
all: an effect peaking at -1 dBFS over the menu loop could pass full scale.

## Decision

1. **A stored volume is a slider position; its gain is the square** (`sliderGain` in
   `lib/audioLevel.ts`): half travel is a quarter gain (-12 dB), full travel unity, zero mute. The
   music default moves to the position whose gain is a half, so the default mix is unchanged. The
   stored keys and their meaning as positions do not change.
2. **Each loop carries its own trim on its deck** (`TRACK_GAIN` in `lib/device/audioShared.ts`:
   menu 0.7, hand 1.175, the 4.5 dB between the masters). Both land at about -21.1 LUFS before the
   slider and the master, peaks -7.4 and -6.6 dBTP at full slider. The trim rides the deck, not
   the bus, so a crossfade never re-levels the loop on its way out. The files are not re-encoded.
3. **The buses sum through a -3 dB master** (`MASTER_GAIN`, 0.708) in both engines. There is still
   no limiter: the native library has no dynamics node (ADR-0009), and a web-only compressor would
   make the two engines sound unlike each other. The master is staging, not a ceiling — it buys
   3 dB of room for coincident peaks, it does not guarantee none clip. Nothing compensates it back
   up the chain, because compensation would spend exactly the headroom it buys; the default mix
   keeps its balance and sits 3 dB lower, which the device volume returns.
4. The sting duck (-9 dB), the effect gains and their loudness pins are unchanged.

## Consequences

- Quiet settings are settable: a quarter travel is -24 dB, where linear gave -12 dB.
- The table's music is as loud as the menu's at the same slider, about 4.5 LU up from before at
  the table and unchanged in the menu, before the master's uniform -3 dB.
- A stored position from an earlier build reads quieter under the taper. The app has never been
  live, so no player's setting is reinterpreted.
