# Music

The loops `lib/device/musicTracks.ts` names and `lib/device/audioEngine.ts` plays. Both are **our own composition**,
made by `scripts/sounds/music.py`: one tune in D minor turning to F, 96 to the minute, a light swing, on one seven-note motif, "the bow"
(D D A B C E D). Both have the same tempo and key, so a change of screen is a change of arrangement, not of music.

| File | Plays on | Arrangement | Length | Loudness |
|---|---|---|---|---|
| `menu.webm` | every menu screen | the tune and its middle part, 16 bars: pizzicato strings, the harpsichord's lute stop, clarinet, muted trumpet, electric piano, double bass, tuba, soft kit, timpani | 40 s | -18 LUFS |
| `hand.webm` | the table, while a round is live | 24 bars without the tune: bass, crossstick and hi-hat, a thin chord now and then, the motif once, far off | 60 s | -22.5 LUFS |

The match's own flourish, `assets/sounds/match_won.mp3`, is the same motif for the whole band, and comes from the same script.

The files stay as mastered; playback levels them. Each deck fades to its own trim (`TRACK_GAIN` in
`lib/device/audioShared.ts`: menu 0.7, hand 1.175), so both loops land at about -21.1 LUFS before the
music slider and the -3 dB master, with peaks at -7.4 and -6.6 dBTP at full slider — a change of
screen changes the arrangement, not the level, and neither loop needs the other's headroom (ADR-0029).

## Licence and sources

The notes are this repository's. The instruments are recordings, each under a licence that lets them be used in music without
attribution; it is given because the work deserves it. `scripts/sounds/sources.py` pins the commit of each.

| Source | Used for | Licence |
|---|---|---|
| Versilian Studios, [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) | pizzicato violins, violas and cellos, clarinet, bassoon, trumpet, horn | CC0 1.0 |
| Versilian Studios, [VCSL](https://github.com/sgossner/VCSL) | harpsichords, timpani | CC0 1.0 |
| Karoryfer Samples, [Meatbass](https://github.com/sfzinstruments/karoryfer.meatbass) | double bass | CC0 1.0 |
| Karoryfer Samples and Bigcat Instruments, [Cello](https://github.com/sfzinstruments/karoryfer-bigcat.cello) | solo cello, plucked | CC0 1.0 |
| Karoryfer Samples, [War Tuba](https://github.com/sfzinstruments/karoryfer.war-tuba) | tuba | CC0 1.0 |
| Versilian Studios, [Virtuosity Drums](https://github.com/sfzinstruments/virtuosity_drums) | the drum kit | CC0 1.0 |
| Jeffrey Learman, [jRhodes3d](https://github.com/sfzinstruments/jlearman.jRhodes3d) | electric piano | CC0 1.0 for music made with it; CC BY 4.0 for the samples themselves, which are not in this repository |

## How they are made

    pip install numpy scipy soundfile
    SOUND_SOURCES=<folder with the clones> python3 scripts/sounds/music.py [menu hand win]

ffmpeg with libopus has to be on the path. Neither is needed to build the app: the output is committed.

- **The loop is a ring.** Every note, the reverb, each filter and the bus compressor wrap past the end into the beginning, so the
  join is continuous by construction and needs no crossfade.
- **`webm.py` writes the container itself.** The encoder is fed the end of the loop before its start, and that run-in is
  declared as pre-skip. Opus's 312-sample pre-skip is 6.5 ms, which ffmpeg's 1 ms timestamp scale cannot hold: from Chromium 156 the
  decode trims the rounded 7 ms and breaks the join. On a 0.5 ms scale it is exact, and every decoder returns
  1,920,000 and 2,880,000 samples.
- **Each form ends on the chord that leads back to its first bar** (A7 to D minor), so the seam is also where a listener expects a new start.

**WebM, not Ogg**: Safari decodes WebM Opus from 17.0 and Ogg Opus only from 18.4. **Not MP3**: encoder delay and frame padding make
a gap at every join.

## The native encode

iOS and Android decode the music with react-native-audio-api, whose bundled miniaudio reads FLAC and MP3 but
not WebM, Ogg or ALAC once FFmpeg is off (ADR 0009, `docs/adr/`). Web keeps WebM (`lib/device/musicTracks.web.ts`).
Each `native/*.flac` is the same master as the matching `*.webm`, 48 kHz, 16-bit, stereo. FLAC has no encoder delay
to declare or lose; Opus in MP4 and AAC in M4A were both measured and failed at the join (#178).

`thin.py` makes the FLACs small before FLAC sees them: 24 times a second it zeroes as many of the lowest bits as the
music hides, shapes that rounding like the music's own spectrum, and lets it rise above 13 kHz. The two files
are 3.7 MB, against 9.6 MB unthinned, once in each native bundle and never over the wire. The rounding's median distance
under the music is 35 dB or more below 1 kHz, 24 dB or more from 1 to 4 kHz, 17 dB or more from 4 to 8 kHz.

## Memory

A decoded loop is 48,000 x 2 channels x 4 bytes a second. The engines keep only the loop that plays: another is decoded when
a screen asks for it, while the old one plays on, and the old one is let go when the crossfade ends.

| | Loops | With the 26 s of effects (5.0 MB) |
|---|---|---|
| Resting, menu | 15.4 MB | 20.4 MB |
| Resting, table | 23.0 MB | 28.0 MB |
| Peak, from the new loop's decode to the end of the 0.6 s crossfade | 38.4 MB | 43.4 MB |

These are the decoded samples' sizes, not a reading from a phone; `engineStats().resident` counts the loops held.

The subfolder keeps a FLAC from sharing an Android raw-resource name with its WebM (a probe build failed on
`menu.flac` beside `menu.webm`).

## What the tests hold

`tests/tooling/musicAssets.test.ts` pins every track in both containers and each FLAC's STREAMINFO;
`tests/e2e/musicLoops.spec.ts` decodes both in Chromium and measures the join: no step larger than 1x the
waveform's own 95th percentile, no silence at either end, the FLAC as long as the WebM.

Music and the sound effects share one `AVAudioSession` category, set once before the engine's one context is
built (`lib/device/audioEngine.ts`).
