# Music

The loops `lib/device/musicTracks.ts` names and `lib/device/audioEngine.ts` plays. Both are **our own composition**,
made by `scripts/sounds/music.py`: one tune in F major, 72 to the minute, eight bars, 26.666667 s. A change
of screen is a change of arrangement, not of music.

| File | Plays on | Arrangement |
|---|---|---|
| `menu.webm` | every menu screen | the whole tune: marimba and vibraphone, plucked double bass, shaker, cajon |
| `hand.webm` | the table, while a round is live | two phrases of it, vibraphone chords, a thinner figure, no drums |

## Licence and sources

The notes are this repository's. The instruments are recordings under **CC0 1.0 (public domain dedication)**, no
attribution required: Versilian Studios' [VCSL](https://github.com/sgossner/VCSL) (marimba, vibraphone, shaker, cajon,
bass drum) and [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) (double bass). `scripts/sounds/sources.py`
pins the commit of each.

## How they are made

    pip install numpy scipy soundfile
    SOUND_SOURCES=<folder with the clones> python3 scripts/sounds/music.py

ffmpeg with libopus has to be on the path. Neither is needed to build the app: the output is committed.

- **The loop is a ring.** Every note, the reverb and each filter wrap past the end into the beginning, so the join is
  continuous by construction and needs no crossfade.
- **A phone's speaker starts at some 450 Hz.** The table's chords and figure are doubled an octave up and both loops are
  lifted over 500 Hz, so the table's music is heard there without being louder elsewhere.
- **`webm.py` writes the container itself.** The encoder is fed the end of the loop before its start, and that run-in is
  declared as pre-skip. Opus's 312-sample pre-skip is 6.5 ms, which ffmpeg's 1 ms timestamp scale cannot hold: from Chromium 156 the
  decode trims the rounded 7 ms and breaks the join. On a 0.5 ms scale it is exact, and every decoder returns
  1,280,000 samples.
- `START` moves where in the ring the file begins, until the encoded join is well under the test's limit.

**WebM, not Ogg**: Safari decodes WebM Opus from 17.0 and Ogg Opus only from 18.4. **Not MP3**: encoder delay and frame padding make
a gap at every join.

## The native encode

iOS and Android decode the music with react-native-audio-api, whose bundled miniaudio reads FLAC and MP3 but
not WebM, Ogg or ALAC once FFmpeg is off (ADR 0009, `docs/adr/`). Web keeps WebM (`lib/device/musicTracks.web.ts`).
Each `native/*.flac` is the same master as the matching `*.webm`, 48 kHz, 16-bit, stereo. Lossless, so there is no
quantization noise near the join and no encoder delay to declare or lose; Opus in MP4 and AAC in M4A were both
measured and failed at the join (#178). It costs about 3.3 MB, once in each native bundle and never over the wire.

The subfolder keeps a FLAC from sharing an Android raw-resource name with its WebM (a probe build failed on
`menu.flac` beside `menu.webm`).

## What the tests hold

`tests/tooling/musicAssets.test.ts` pins every track in both containers and each FLAC's STREAMINFO;
`tests/e2e/musicLoops.spec.ts` decodes both in Chromium and measures the join: no step larger than 1x the
waveform's own 95th percentile, no silence at either end, the FLAC as long as the WebM.

Music and the sound effects share one `AVAudioSession` category, set once before the engine's one context is
built (`lib/device/audioEngine.ts`).
