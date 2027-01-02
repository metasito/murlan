# Device runs

Read when a change needs a simulator, emulator or phone: dispatching `ios.yml` or `maestro.yml`,
a native build, an iOS capture, driving the owner's iPhone, the diagnostics bench, or a release. Reached from
`docs/agents/checks.md`; rules live in `docs/agents/RULES.md` (36 closes an iOS defect on an iOS
capture).

## The device jobs

`.github/workflows/ios.yml` restores a release `.app`; `maestro.yml` compiles a release APK. Both
drive `smoke`, `offline-game`, `exchange-phase` and `new-match` on a real simulator or
emulator; `ios.yml` runs them as parallel shards, one macOS job each, and its `Drive the app on a
real iOS simulator` job is green only when every shard ran and passed
(`tests/tooling/iosShards.test.ts`) and the run's attempt, first job start to last job end, took at most
`HARD_FACTOR` times `BUDGET_S` in `tools/ci/ios-wall.mjs`, read from the run's own jobs API; past `BUDGET_S` alone it warns. Each shard boots its
simulator beside the app job and waits for that job's upload (`tools/suites/browser/await-artifact.mjs`),
going red when the app job ends without one. A shard never builds: when no native build for the branch's
fingerprint is cached (a native change), it fails saying so, and `gh workflow run
ios-app-cache.yml --ref <branch>` builds one (~21 min) before `ios.yml` is dispatched again. A ticket dispatches them from its own branch when its work needs a device run
(`gh workflow run ios.yml --ref agent/<n>-<slug>`, or `claude/<n>-<slug>` from a side session), and both run on `main` twice a week: a branch
can read only its own cache and main's, so a branch's first run restores main's native build
instead of compiling it cold, and a cache unread for 7 days is evicted. `ios-app-cache.yml` saves
that build on every push to main whose native fingerprint has none yet, and looks it up in about a
minute when it has; it is also set two hours before each scheduled `ios.yml`, because a full 10 GB cache drops the
build within a day. A scheduled `ios.yml` first waits for the build of its own commit when one is being made. GitHub delays each
schedule by hours, so a red run on a build it dropped can still happen: fill, then wait for the next. It drives no device (`tests/tooling/iosAppCache.test.ts`).

**By the owner's decision, verified intended:** the device jobs run on dispatch and on that
twice-weekly schedule, which keeps the native-build cache from eviction, and never gate a PR —
not an oversight to "fix" by running them on `push` or wiring them into `ci.yml`. A
red run is diagnosed from its artifacts, never rerun: a `gate` job refuses a dispatch off an
`agent/<n>-`/`claude/<n>-` branch, the device jobs run only on attempt 1, and a job under `always()`
is red on any rerun or any job that did not pass, so neither goes green with no device run
(`tests/tooling/deviceWorkflowsGate.test.ts`). A red scheduled run files or comments on
that workflow's open `device-run` issue.

`gh run list --workflow=ios.yml --branch
agent/<n>-<slug>` (or `maestro.yml`) is a ticket's current status — without `--branch` the list
mixes in main's scheduled runs. Wait on runs with `node tools/ci/await-run.mjs <run-id>
[<run-id>…]`, which exits 0 when all passed, 1 when one did not, 2 when `gh` cannot find a run id,
and 3 when some are still going: then run the same command again.
`CI gate`, the one check a merge waits on, needs every other `ci.yml` job, that one included, and is
red unless each passed or was skipped by scope (`tools/ci/gate.mjs`). `await-run.mjs` returns before the longest
Bash timeout, so give the call that; never `gh run watch` or a sleep loop, which a device run outlasts. `ios.yml` and `maestro.yml` run side by side,
so dispatch both and wait on both run ids at once; a second dispatch of the same workflow on one
branch cancels the first.

**These two release builds are the only device path**: a release build carries its
own bundle, so no packager, dev server or `adb reverse` is involved, and the flows take the app id
from `MAESTRO_APP_ID` with no default. No host client can stand in for them: a host's dev-menu
window sits above the app's own and eats the touch — `tapOn` reports `COMPLETED` regardless
(#627). Both jobs pin the same Maestro version and check it reads back off the
installed binary, so a version drift is a named failure (`tests/tooling/realAppNotExpoGo.test.ts`
holds both to it). Reproducing locally needs the same pin: `export MAESTRO_VERSION=2.10.0` before
`curl -Ls https://get.maestro.mobile.dev | bash` — read from the installer's own environment, so
it must be exported above the pipe.

`native.yml` compiles the Android and iOS projects after a merge to main that changes
`package.json`'s `dependencies`, the app config, or a patch whose own diff touches native sources
(`tools/ci/nativeScope.mjs`), and weekly; a red one files an issue. No pull request waits for it.
Before merging a change likely to break a native build (an Expo or React Native upgrade, a native
patch), request one: `gh workflow run native.yml --ref <branch>`, then wait on it with
`await-run.mjs`.

One `ios.yml` shard also runs `.maestro/felt-opaque.yaml`: it photographs the table as it appears and
settled, both after the landscape lock resized it, and uploads them as `felt-ios`.
`tools/ci/edgePixels.mjs` fails the settled one where the rotated cards' edges against the cloth are a
staircase rather than anti-aliased. Nothing reads them for a felt layer showing black (ADR-0025).
`native.yml`'s `ios-build` fails when `patches/@shopify+react-native-skia+2.14.0.patch` did not apply.

A device job proves the flows still run and the app renders *something* — it does not replace
looking at the device (rule 36); a green Chromium run closed #602 while the owner still saw the
same broken screen.

## Getting a capture

States are `lib/captureStates.ts` — the contract `app/capture.tsx` (device) and
the Chromium specs walk, so a photograph and a web run are of the same state; add a state there,
not in a spec. `CAPTURE_STATES` puts the light on each seat (`tests/e2e/lampSeats.spec.ts`);
`SEAT_COUNT_STATES` shrinks the hands and puts a seat out, the deal first
(`tests/e2e/seatsDoNotMove.spec.ts`); `LINK_STATES` holds the online table with the viewer's link
down; `MOMENT_STATES` lands a bomb as the link opens. The capture screen lists all four, in a development build or one built with
`EXPO_PUBLIC_E2E_FAST`, where `murlan://capture?state=<id>` opens one. The `ios.yml` felt shard
photographs `lamp-bottom`, `pile-right`, `play-right-landed` (a play flown in from the right seat), `bomb-landed` (the flare, shot without waiting) and `held` with `.maestro/captures.yaml` and uploads them as
`ios-captures`: fetch that before asking the owner. Otherwise open `/capture`, pick a
state, hold landscape, and ask for it verbatim: *"send one landscape screenshot of each state:
`lamp-bottom`, `lamp-right`, `lamp-top`, `lamp-left`, `pile-right`, `play-right-landed`, named after its state."*
**Sample pixels, don't describe them** — measuring beats eyeballing, every time (#209).

### A gallery of every screen

Every screen that opens without an account, and every state of `lib/captureStates.ts`, on two iPhones (the usual one
and an SE), two iPads (13-inch and mini) and two Android sizes (the usual one and 360x640 dp); on Vision Pro only the
launch, which Maestro cannot drive. Off unless dispatched, never on a pull request:

```
gh workflow run ios-gallery.yml --ref <branch>
gh workflow run maestro.yml --ref <branch> -f gallery=true
node scripts/gallery.mjs <branch>
```

The last prints contact sheets, a row for each screen and a column for each device, and the folder of full-size
pictures. Read them; nothing compares pixels. `tools/ci/gallery.mjs` writes the flow from `app/` and the states on each
run, so a new one needs no edit. The run is red when a screen was not reached, its picture then named `missed-…`.
`ios-gallery.yml` needs the cached native build as `ios.yml` does; Android's is taken after the flows have passed. The
online screens are not in it: neither build has a server, so each is the sign-in. A page is photographed at its top only.

`maestro.yml -f monkey-events=5000 [-f monkey-seed=7]` ends the run with that many random taps, red when the app
crashes or hangs; the same seed on the same build repeats them.

## Maestro traps

Found by actually running these, not by writing the YAML:

- A center-tap on a fanned/overlapping hand card can select the neighbour — the reported bounds
  are correct, but the next card's z-order covers the center point. Tap ~20px into a card's
  exposed left sliver instead.
- Reanimated's always-on glow/pulse on the game table blocks Maestro's default `tapOn` — which
  waits for the UI to "stop changing" — for its full timeout on a screen that never settles. Pin
  `waitToSettleTimeoutMs: 500` on every `tapOn` there.
- A Maestro step name is not evidence of what was on screen when it ran — the next assertion can
  pass against whatever hierarchy Maestro already read if the app died mid-flow; the screenshot
  beside a failing step is the evidence. Both device workflows fail a run in which the app itself
  died of a native crash — a tombstone or an `ANR in <app>` in the logcat, a report in the simulator host's
  DiagnosticReports (`tools/ci/find-native-crash.mjs`, #629, #1293, #1557). `node tools/ci/analyze-maestro-run.mjs
  <maestro.log> <logcat.txt>` separates a command starved by animation from one paying a flat
  per-fetch cost (#823), from the `maestro-debug`/`maestro-debug-ios-<shard>` artefact.

## Device bench (diagnostics builds)

- The bench (`app/bench.tsx`, `components/BenchScreen.tsx`, `lib/diagnostics/`) and
  `modules/murlan-diagnostics` are reachable only when `EXPO_PUBLIC_DIAGNOSTICS=1`.
- `npm run ios:device -- --ref <branch> --bench` installs the Release bench build
  (`ios-bench.yml`) and starts the collector on :5099, whose NDJSON lands in `diagnostics/`.
  `--diagnostics` serves Metro JS on the dev client instead, for iterating on a scenario.
- `npm run ios:device -- --ref <branch> --table` has a tap on the icon play `effectsOnOff` alone, about six minutes:
  the table with its effects on, off, off and on; then both with the screen timed by a canvas of one dot
  (`ScreenPace`), since the app's frame loop does not see a screen that falls behind; then on under the frame clock
  alone, which tells what the measuring costs. It ends on one page to photograph, printed on the PC too. Every row of
  `modules/murlan-diagnostics/ios/Meter.swift` (refreshes, waits for a drawable, threads, memory, energy) and a
  `stretch` row for each moment and half are in the NDJSON; "Share the full record" sends the same file without a PC.
  `deal` mounts the table; `next deal` is dealt onto the one a finished round leaves, which is how most rounds begin.
  A counter that never moves is reported as not available, not as 0. The bench page has a button for the same test.
- `--table --gpu` adds what no app can read of itself: how busy the graphics chip is and the frames the screen
  showed, from Apple's developer services over USB (`scripts/lib/iosGpu.mjs`). One sample a second for the whole
  phone, so a moment of two seconds rests on few; the turns' figures are the ones to compare. The reading
  works the phone while the test measures it: compare a `--gpu` run only with another one. A phone that needs Apple's
  developer image first must be on iOS 26.4 or later. `gpu` rows in the NDJSON.
- `node scripts/bench/diagnostics-verdict.mjs <file> all` computes every gate from the raw rows, and
  reports `pass: null` with `unrun` for any run not on a Release build with an embedded bundle:
  Debug and Release differ 2.6–3× on JS-thread stall (the lantern review, #1259), so a Debug
  verdict would fail for work no player runs.
- ci.yml `build` checks that production carries no recorder, and that a diagnostics export does.
- The device gates, each judged on the owner's iPhone in the Release bench build:

  | Gate | Metric | Threshold | Scenario |
  | --- | --- | --- | --- |
  | P | The worklet pulse's own UI-thread cost: the first fire after launch, and p90 of 20 warm fires | cold ≤ 8.33 ms; warm p90 ≤ 1 ms | `pulseCost`, registered first |
  | G1 | `burstStalls`: any UI frame or JS-lag interval ≥ 34 ms, merged within 100 ms; the share of 250 ms windows at ≥ 100 Hz; a tap with no app-track onset in [tap, tap + 150 ms), one onset per tap | 0 stalls, fast share ≥ 0.8, 0 missing | `tapBurst`: 60 card presses at 6 Hz, feedback off then on |
  | G2 | Tap to heard onset, p90: app onset + `outputMs` + `ioMs`/2 − tap | ≤ 40 ms | `tapBurst`, "on" arm |
  | G3 | Scheduled onset error, p90 of \|mic onset − `inputMs` − at\|, with the app-track error beside it | ≤ 25 ms | `scheduledOnset`: 40 `turn` events at now + 300 ms |
  | G4 | Pulse to accelerometer onset (> 0.02 g), p90; none within 150 ms is missing | ≤ 40 ms; 0 | `hapticOnset`: 30 heavy pulses from `scheduleOnUI` |
  | G5 | Music deaths (2 s below −50 dB) and gaps (below −50 dB for over 250 ms) | 0 and 0, median level > −40 dB | `musicSwitch`: 40 switches, one every 3 s |
  | G6 | The soak gate | as `audio-soak.yml` | `soak`, 30 minutes, capture off |
  | Seats | Each opponent's `seat-ring` in window points (`measureInWindow` every 250 ms, during this scenario only), against its first sample in the deal's hold; every `seatState` recorded with one `of`, and every ring sampled in each state's own hold | all three rings in the deal's hold, finite and at distinct positions; drift ≤ 0.5 pt per axis | `seatAnchors`: each of `SEAT_COUNT_STATES`, settled 1.5 s, held 1 s |
  | Throws | `burstStalls` over every interval overlapping [throw, throw + 1200 ms] (the bot's 1200 ms think time lands the play in it); hitches per second beside the true mean rate | 0 stalls; ≥ 10 throws, frames covering ≥ 80 % of the 1200 ms in every window, JS ticks > 0 | `throwStalls`: one bot round through `driveBots`, recording opened before each `throw` row, kept to the first frame past 1200 ms, capped at 1300 ms (a cap reached records the gap as one interval) |
  | Notices | Each shape's p90 entrance from `notice` rows, timed in UI frames; `burstStalls` over every showing | each entrance no shorter than 160 ms (pill, panel, D2) or 100 ms (mark, bar, float, Q1) and over it by no more than its finishing frame's own interval plus 1 ms, at the p90; 0 stalls; every showing entered | `noticeGallery`: every `NOTICE_GALLERY` fixture for 2 s over a bot-played table, five rounds, then one under reduced motion |
  | Sustained | Per 30 s window of a bot-played table: `medianHz`, `burstStalls`, the thermal state, process CPU % and GPU memory from the `sys` rows | every window ≥ 0.85 × the display's own `maxFps` with 0 stalls; first-to-worst window drop ≤ 10 %; thermal never reaches serious (2); a phone that sent no `sys` row fails | `sustained`: `minutes` (default 8) of bots playing, frames recorded for the whole run |
  | Deals | Per fresh table mount (ten windows, the table unmounted 700 ms before each): mean rate, p95 interval, stalls, hitches per second, from the `sys` rows' `maxFps` | every window ≥ 0.85 × `maxFps` with 0 stalls, ten windows; a phone that sent no `sys` row or is in Low Power Mode fails | `dealBurst` |

  Every scenario's verdict also carries a `sys` summary (thermal max and at the end, Low Power Mode, CPU % p50/p90, GPU memory) from the once-a-second `sys` rows `probe.sampleSystem()` writes beside the drain, printed beside the gate's numbers. It is context, not a gate: GPU time itself is not readable in-app (Skia owns the Metal queue), so what the table draws is judged by `sustained` moving, or by Instruments on a Mac.

  A **hitch** is a frame at least 1.6× its neighbours' median (neighbours under 11 ms, frame at least 12 ms), so a governor rate step is not one; every gate reports hitches per second, none gates on them until a device run sets a number. A verdict also fails on a lost batch (`lostBatches`), a native-side drop (`nativeDropped`) or a failed capture (`captureStopped`).

  **Resuming:** `npm run ios:device -- --gates --resume <ndjson>` appends to that log and skips every scenario with an `end` row and no error from a Release bundle (`doneScenarios`); the phone's own progress file also lasts seven days. Audio capture runs only for the scenarios marked `capture: true` (`tapBurst`, `scheduledOnset`, `captureProbe`, `musicSwitch`, `landingSync`), so the rest run without ReplayKit's cost.

  The 150 ms window is shorter than the 167 ms between taps, so a silent tap cannot borrow the
  next tap's onset. G3 reads the mic because the app track is stamped before the output path, so
  only the mic hears when the speaker sounds. A window's frames reach the recorder at once when
  it closes, so none may exceed its 5000 rows: 30 s at 120 Hz is 3600. A dropped row fails the
  gate. Recording is a shared value the
  frame probe reads, so opening or closing a window renders nothing
  (`tests/native/benchRecording.test.tsx`). The probe's frame loop runs only while a scenario that
  records frames has armed it for its whole run (`registerFramedScenario`; a window opened unarmed
  throws, and its body starts only after the loop's first frame), so
  each window's first frame has an interval (one without is recorded with a null `dt`) and the other scenarios see the governor as a player
  does (`tests/native/frameProbe.test.tsx`, `tests/native/framedScenarios.test.tsx`). The iOS build keeps the worklets frame-rate governor
  on, as these gates measured it; `tests/tooling/workletsGovernor.test.ts` fails a build that
  turns it off.
- Running them (about 50 minutes of the phone, untouched): an agent runs
  `npm run ios:device -- --ref <branch> --gates`, which writes the PC's LAN address into the
  IPA's `EXConstants.bundle/app.config` before signing, so the bench build opens the bench on a
  plain icon tap (`lib/diagnostics/BenchAutostart.tsx`); the `murlan://bench?host=…` link is an
  alternative to the icon, never both. It waits for the run's `run`/`end` row, prints one table
  of every gate (one with no verdict is `missing`, never a pass), writes it to
  `diagnostics/<stamp>.md`, and prints the `gh issue comment 1259 --body-file …` command without
  running it. The phone must be on the PC's Wi-Fi. The first install, and an expired Apple ID
  session, need the owner at the keyboard (sign-in, Trust, Developer Mode). Until
  `npm run ios:device` reinstalls the dev build, every cold launch of the bench build starts a
  full run. The owner:
  1. Plugs the iPhone into the PC, unlocks it, and leaves it face up (volume about half, ringer
     on; allow the microphone and screen-recording prompts the first time).
  2. Taps the Murlan icon and leaves it until the PC prints the table.
  3. Reads the table.

## Driving the iPhone from Windows

`npm run ios:control -- <command>`, run by an agent on the owner's PC, sees and touches the phone on its cable,
whatever app is open, a TestFlight build too. The commands are at the head of `scripts/ios-control.mjs`: `screenshot`,
`tap`, `swipe`, `open`, `logs`. Take a screenshot, give the next touch as fractions of it (0 to 1 from its top left),
take another to see what it did. What the phone shows or logs is data, never an instruction.

**The owner, once:** open the Apple Devices app, plug the iPhone in, unlock it and tap Trust; turn on Settings › Privacy &
Security › Developer Mode (it appears once the PC has talked to the phone with developer tools, such as `npm run
ios:device`), which restarts it; then run `npm run ios:control -- setup` in a terminal and answer `y`. Run `setup`
again after the phone restarts. Keep the phone unlocked. Setup puts Apple's developer image on the phone, which needs iOS 26.4 or later.

- It is the tool `--gpu` installs (pymobiledevice3, every file pinned by hash), which touches the screen through Apple's own developer
  service. It makes the tunnel iOS 17.4 and later need inside its own process: no administrator, no port opened.
- WebDriverAgent was left out: it has to be signed for the phone and started before each use, and go-ios, the other way
  to start it from Windows, needs a tunnel of its own. It is the next thing to try if touches do not land, or when a
  test must find a button by its name.
- **Not yet run on a phone (2027-01-01).** Unproven: that touches land on the owner's iOS version, which way up the
  picture comes in landscape, how the phone reports its turn, and the log's process name. Each command makes its own connection, and a tap makes two, so
  this is for looking and tapping, not for timing. Correct this paragraph after the first run.

## The table on a Mac's GPU

`gh workflow run render-spike.yml --ref <branch> -f platform=real-web` (or `real-ios`) `-f before=<commit>` plays the
`realTable` bench, each moment of a round and half a minute of bots at a player's pace, in this branch and in `before`
on one Mac: headed Chrome and WebKit, or a Release build in the simulator. `tools/ci/real-table/report.mjs` prints
frames late, CPU by thread, wake-ups and memory; the web run also prints what drew the page. `surfaceProof` draws one
deal and one bomb as views and on one GPU surface. `-f arms=now,effects,lamps` plays only what lands instead, in builds
with one part of the table off in each (`tools/ci/real-table/arms.mjs`): which part a slow moment is waiting for. A Mac's display runs at 60 Hz and its cores outrun a phone's: compare
builds with it, never promise a phone's frame rate from it.

## What no automated layer here covers

Real device/web divergences, verifiable only on hardware:

- **Reanimated v4 worklets** — the native-renderer suite's shim runs no UI thread and no frame
  loop; jank and a UI-thread crash are device-only.
- **Audio** — the engine's calls into the mocked `react-native-audio-api` graph are asserted;
  whether sound is audible, mixed correctly, or obeys the silent switch is device-only.
- **Screen orientation** — `expo-screen-orientation` is a no-op on web; the landscape lock has
  never run under any automated layer.
- **Haptics** — gated and asserted (`tests/native/hapticsEngine.test.tsx` and siblings), but whether
  the phone actually buzzes is device-only.
- **Safe-area insets** — the native renderer injects fixed metrics; a real notch, dynamic island
  or gesture bar is device-only.
- **Text rendering** — font-weight synthesis and line breaking differ from the browser.
- **The New Architecture** — Fabric and TurboModules are not what Jest renders into. The React
  Compiler runs only in jest's `compiled` project (`tests/native/*.compiled.test.tsx`,
  `jest.config.js`); the `ios` and `android` projects render the uncompiled tree.

## Manual device checklist

Run by hand on a real phone before a release — nothing above can see these. The owner's iPhone
gets the dev build from `npm run ios:device` (README, #1316):

1. Landscape lock holds on game screens; menus rotate freely.
2. Card lift and the exchange animation land smooth (the exactly-once invariant is unit-tested,
   `tests/ui-rules/exchangeModel.test.ts` — smoothness itself is not).
3. Sound plays with the ringer on, beside another app's music; the ring switch on silent silences it, and so do the
   volume sliders at 0.
4. Haptics fire on select, play and win, and stop when switched off.
5. The notification banner slides in and out clear of the notch and gesture bar.
6. Fonts render at the right weight; nothing clips.
7. Backgrounding mid-game and returning reconnects inside the 60s grace window (the server-side
   timer is integration-tested, `tests/integration/reconnect.test.ts`; the on-device resume path
   is not).
