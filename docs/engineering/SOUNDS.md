# Sound effects

The files `lib/device/soundAssets.ts` names: twenty-six sounds, five of them in several takes, so thirty-seven
files. One family, felt and ivory: real cards on cloth, mallets on wood and metal bars, plucked strings, a
hand on a drum skin. All of them but `match_won`
(`scripts/sounds/music.py`) are made by `scripts/sounds/effects.py` from public-domain recordings and
from synthesis of our own; nothing here comes from a generator service.

## Licence and sources

**CC0 1.0 (public domain dedication), every source in this table.** The plucked strings, muted trumpet, tuba and bass of `combo`, `climb`, the
`run`s and `royal`, and the whole of `match_won`, are the band of the music: its sources and licences are in `docs/engineering/MUSIC.md`. No attribution is required; it is given because the work
deserves it.

| Source | Used for | Where |
|---|---|---|
| Kenney, *Casino Audio* | every card, the fan, the chip | <https://kenney.nl/assets/casino-audio>, taken from the mirror [iwenzhou/kenney](https://github.com/iwenzhou/kenney) because kenney.nl refuses scripted requests |
| Versilian Studios, *VCSL* | marimba, vibraphone, glockenspiel, hand chimes, cajon, woodblock, frame drum, bass drum | <https://github.com/sgossner/VCSL> |
| Versilian Studios, *VSCO 2 Community Edition* | plucked cellos, the large mallet drum of the bomb | <https://github.com/sgossner/VSCO-2-CE> |
| This repository | the falling thump and the noise of the bomb, the air of a moving card, the room | `scripts/sounds/effects.py` |

`scripts/sounds/sources.py` pins the commit of each collection.

## The sounds

| File | Moment | Made of |
|---|---|---|
| `select`, `_2`, `_3`, `_4` | Select a card; lower and quieter, a deselect. `select_2` alone ticks as points count up | one card of a fan let go by a thumb |
| `play`, `_2`, `_3`, `_4` | One card lands; a card given | a card's slap over a muted drum |
| `combo`, `_2` | A pair or three of a kind lands | five slaps, one of them the hit, and a plucked fifth on D |
| `climb` | One card of a straight on its way up | a plucked A4; the engine moves it along D minor pentatonic |
| `run` | A straight of five to eleven lands | three slaps and the plucked D minor chord the climb arrives on |
| `run_long` | A straight of twelve or more | the same, wider, with the muted trumpet up to D5 |
| `royal` | A royal straight | the music's motif in little, its leap on its own heavy pulse |
| `pass`, `_2` | Pass | two knuckles: cajon and a small drum |
| `bomb` | Bomb | four cards in one slap, a mallet drum, a bass drum and a falling thump in it, a softer second blow, bells out of it |
| `deal` | The pack shuffled before a deal | its halves parted, run into each other by two thumbs, and squared on the cloth |
| `dealt`, `_2`, `_3`, `_4` | A round of the deal comes down, each a little quieter | one card's slide, more than its slap, over a muted drum |
| `fanned` | The viewer's dealt hand opens | a fan swept softly, and a hand laid on the cloth |
| `exchange` | Card exchange | two cards over the cloth |
| `turn` | Your turn | A4 to C5, marimba and vibraphone |
| `clock_running_out` | Turn clock running out | woodblock and marimba, twice as fast at the end |
| `round_won`, `round_lost`, `round_neutral` | The round's verdicts | C5 F5 A5 C6 up; A4 G4 D4 down; two notes for a drawn one (D6) |
| `match_won` | The match won | the music's motif for the whole band, after a snare roll |
| `match_lost` | The match lost | the round's fall, longer |
| `trick_start` | A trick is taken to its winner; far off, the menu's camera | a fan swept over cloth and put down |
| `trick_win` | A trick won | F4 to C5 |
| `reject` | A refused play or pass | two damped low bars |
| `seat_fill` | A seat of the lobby fills; softer, an invitation | a chip laid down on a note |
| `room_full` | The last seat; higher, a hand emptied; softer, the end of the opening | C5 to F5 |
| `reconnected` | The viewer's own connection is back | F4 C5 F5 |

## How they are made

    pip install numpy scipy soundfile
    SOUND_SOURCES=<folder with the three clones> python3 scripts/sounds/effects.py [name ...]

ffmpeg has to be on the path. Neither is needed to build the app: the output is committed. Every sound is

1. **set to its loudness** (BS.1770), then **lifted to what a phone plays**: its loudest 50 ms, measured through
   a 450 Hz high-pass that stands for a phone's speaker, reaches the figure in `LEVELS`. More than half of the
   lift is a shelf over 620 Hz, because a small speaker has nothing under it to make louder;
2. **held under a knee** at 0.80, so no true peak passes −1 dBTP once encoded;
3. **cut** where it falls 55 dB under its own peak, and at the front until the decoded file is heard within 2 ms;
4. **encoded** to mono 44.1 kHz MP3 at 96 kbps, which iOS, Android and every browser decode.

## Several takes

`TAKES` in `lib/device/soundAssets.ts` lists the recordings of the sounds that repeat through a round, and `takeOf` in
`lib/device/audioShared.ts` hands them out in turn for both engines, so none is heard twice running. Those sounds also vary a little in
pitch and gain; the stings never do, which is what keeps each recognisable.

## The deal

One recording of the whole deal cannot follow it: hands differ in length, and a frame that comes late would part the two.
So each round has its own sound, sent just ahead off the clock the cards move by (`dealStepper` in `components/table/deal.tsx`).

## What they hold decoded

Measured from the files (`tests/tooling/decodedAudioBudget.test.ts`): the 37 effects are
27.53 frame-seconds of mono, encoder padding included — 5.04 MiB as float32 at the native
engine's 48 kHz, 10.08 MiB if a decoder upmixes to stereo. Both engines hold them in a
byte-capped LRU cache (`EffectCache` in `lib/device/audioShared.ts`, cap 12 MiB, the
repeating takes plus `deal` and `turn` pinned), so today's inventory never evicts and no
play waits on a re-decode, and growth past the cap evicts the least recently played idle
effect instead of taking the memory silently. The music loops are the large resident —
14.65 MiB (`menu`) and 21.97 MiB (`hand`) decoded stereo — and the engines hold only the
playing one, plus a fading one through a crossfade; they are never in the effects cache.

## What the test holds

`tests/tooling/soundAssets.test.ts` decodes every file through `mpg123-decoder`: that each is real mono 44.1 kHz
audio of its pinned length and loudness, opens and ends without silence, stays under −1 dBFS, that the bomb's
weight falls on its heavy pulse and the sweep's pat on the cards' arrival, and that `trick_win` sits under `round_won`.
The engine measures each file's onset and hit from the decoded samples and lands the hit on the moment
(`docs/adr/0009-audio-and-haptics-libraries.md`), so a replaced file needs no numbers in the code.
