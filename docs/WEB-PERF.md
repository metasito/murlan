# Measuring the web build's frame performance

Expo's Performance Monitor and the React DevTools Profiler are native-only, so
the platform most players use has no first-party profiler. This is the
substitute: a repeatable recording, a baseline taken before #94's visual work,
and a decision about what to do with the numbers.

The constraint it exists to serve is #95's: Reanimated on web is plain
JavaScript on the main thread — there is no UI thread in a browser — with a
documented ceiling around **100 concurrently animating components** on low-end
hardware. The #94 map adds motion, effects and particles to a table that renders
up to 54 cards.

## Running it

```
npm run perf:web
```

About seven minutes, mostly the full round. It is **not** part of `npm run test:e2e` — the default
suite ignores the file, and this runs from its own config (`tests/e2e/playwright.perf.config.ts`).
`PERF_URL=http://127.0.0.1:<port>` measures a server you started by hand instead of the e2e build:
point it at a production export (`npx expo export --platform web`, no `EXPO_PUBLIC_E2E_FAST`), so
the bots think at the pace a player sees. The numbers below were taken that way.

Every case runs with **motion on** (`reducedMotion: "no-preference"`) at **device pixel ratio 3**
(`test.use` in the spec), in a 874x402 landscape phone viewport. Under reduced motion the lamp does
not sway, the motes sleep and the particle loop idles, so a number taken there measures a table
nobody plays (rule 51). The two `-4x` cases also set CDP's CPU throttle to 4x, Lighthouse's mobile
preset; a desktop at full speed hides what a phone pays.

It prints these lines, among the research cases' own:

```
[web-perf] deal {...}
[web-perf] idle {...}
[web-perf] card-nodes {...}
[web-perf] drag {...}
[web-perf] idle-4x {...}
[web-perf] turn-4x {...}
[web-perf] round-4x {...}
[web-perf] round-4x-types {...}
[web-perf] round-4x-causes {...}
[web-perf] round-4x-insertRule {...}
[web-perf] bot-move-4x {...}
[web-perf] game-state-bytes {...}
[web-perf] online-idle {...}
[web-perf] throttled-load {...}
```

`card-nodes` counts, on the settled `idle` table, the elements one face card (`card-box`) and one back
(`card-box-back`) bring: the subtree of the outermost ancestor that holds no other card, so its
shadow and wrappers count; the median over every card of the kind, with the smallest and largest.
`bot-move-4x` times `autoMoveForSeat` (`lib/game/autoMove.ts`, the call both tables make) around
every move of twenty seeded four-bot rounds, bundled by esbuild into a blank page at 4x CPU.
`game-state-bytes` sizes the `game:state` frames the online viewer receives through `online-idle`.
`round-4x-insertRule` plays a round of its own and counts the inserts into Reanimated's own stylesheet (`ReanimatedCSSStyleTag`, `domUtils.ts`) and the time they take; § Candidates measured first.
`round-4x-types` and `round-4x-causes` are § What a round's time is spent on; each plays a round of
its own, so neither the census nor the trace runs inside `round-4x`.
A production export carries no `murlanTrace`, so under `PERF_URL` the render counter's own check
(the planted loop) skips.

`deal` records for three seconds from the click that starts the game, which is
the burst worth measuring: every card in the hand animates in at once. `idle`
records a settled table as the control — the difference between the two is the
cost of the animation rather than the cost of the page.

`idle-4x` is a settled table on the viewer's own turn, at 4x CPU: nothing runs but ambient motion.
It and `turn-4x` play one seeded game: `dealCards(4, 0, rng(12).source)`, saved `fresh` with no
opening (no 3♠ gate and no start reason, so it is not dealt the way a new round is: the viewer leads
at once), and the viewer leading J♣ J♦, to which the bots answer Q Q, K K and A A, and the turn comes
back to the viewer facing A♠ A♥. The spec
replays those replies through `offlineBotMove` under eleven different random sources before it opens
the page and fails unless all agree, and after the window it compares the table's hand counts with
the engine's. Seeding `Math.random` would not do it: on a production build the particles draw from
it every frame, so a bot's draw would depend on the frame rate being measured. The seed removes
the game's variance and nothing else: three seeded runs of one build read `idle-4x` at 3.4, 12.9 and
13.6fps at load 4.7 to 9.7, so the machine's load still moves the figure, and every line carries
`load` to be read beside it.
`round-4x` records one whole four-player round at 4x, from the click to the result screen — the
deal, every throw, the bots' replies and the pauses between — so its `frames` are in the thousands
and its `transformed` and `domNodes` are sampled on the result screen.

`drag` records a card being dragged the width of the fan: the other burst, and
the only one whose dropped frames land under the finger that caused it. Its
window is sized to the drag and starts *after* the hold, because the hold is a
stationary finger — 800ms of it inside the window is 800ms of idle table
averaged into the drag's own p50, which is how the first version of this
recording reported a figure for a table nobody was touching. For the same
reason the moves are paced one per frame rather than handed to Playwright's
`steps`, which dispatches them back to back in tens of milliseconds. The test
refuses to publish a number unless the hand's order actually changed.

| Field | Means |
|---|---|
| `frames` | presented frames observed. Under ~30 for `deal` means nothing was measured. |
| `fps` | `frames` over the window's length. 60 is the display's rate. |
| `p50`, `p95`, `worst` | milliseconds between presented frames. **16.7 is one frame at 60fps.** |
| `janky` | frames that took longer than two 60fps frames to arrive |
| `longTasks`, `longTaskMs` | main-thread tasks over 50ms, via `PerformanceObserver` |
| `transformed` | elements carrying a non-identity transform when sampled |
| `domNodes` | elements in the document |
| `taskMsPerS`, `scriptMsPerS` | main-thread and script milliseconds a second, CDP's `Performance.getMetrics` `TaskDuration` and `ScriptDuration` |
| `styleMsPerS`, `layoutMsPerS` | of `taskMsPerS`, style recalculation and layout, `RecalcStyleDuration` and `LayoutDuration`; what is left of the task time is paint, compositing, garbage collection and the rest, which these metrics do not split |
| `load` | the one-minute load average when the line was printed (rule 51) |

`turn-4x` is the 2.5 s after the viewer's seeded lead on the `idle-4x` table: the throw, its
landing and the bots behind it.

**The Skia felt is gone since ADR-0024, and `PERF_SKIA` and its cases with it**; what
follows describes the figures recorded before it. `PERF_SKIA=1 npm run perf:web` recorded the Skia felt
instead of the fallback. This browser draws WebGL on SwiftShader, where the table kept its fallback felt, and only an e2e build lets a spec ask for Skia anyway, so this
mode runs against the e2e build, never `PERF_URL`, and fails a window whose trace saw any felt but
Skia's. It records at device pixel ratio 1: at 3 SwiftShader draws the Skia table at about four
frames a second, under every window's floor, and `drag` holds a floor of its own at 1
(§ The drag floor on SwiftShader). The one case at 3x is § The Skia felt at 3x. SwiftShader draws
on the CPU: its frame times say how two builds compare on this machine,
never what a phone's GPU pays. Only this mode installs the render counters and runs the trace,
which patch every draw call, observe every style write and sample every frame: their cost is in its
figures, and in no other mode's.

`online-idle` is `idle` on a two-seat online table, motion on.
`throttled-load` opens home under Lighthouse's mobile throttling (4x CPU, 150ms RTT, 1.6 Mbps)
and reports `fcp`, `lcp` and `tbt` (the sum of every long task's time past 50ms) in milliseconds.

Server capacity is `npm run soak -- --tables 8 --minutes 1`: moves/sec and broadcast p50/p99.

## The baseline

Production web export (`node scripts/e2e-server.mjs --play`) of `867c7e84` (main after #2185),
Chromium via Playwright, headless, DPR 3, motion on, 874x402 (online: 844x390, 2 seats),
2026-12-10, one run. The machine is Windows 11 on 16 logical cores, shared with other sessions
running their own builds and suites; Node reports no load average on Windows, so every line's
`load` reads 0 and says nothing. Read the figures to the nearest 5fps. Not a phone: it is a
software-rendered desktop browser, 4x slower where marked.

| | CPU | frames | fps | p50 | p95 | worst | janky | longTasks | longTaskMs | transformed | domNodes | task | script | style | layout |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **deal** | 1x | 157 | 51.5 | 16.7 | 33.4 | 99.9 | 7 | 3 | 191 | 287 | 1140 | 472 | 189 | 60 | 4.0 |
| **idle** | 1x | 121 | 59.0 | 16.7 | 16.8 | 49.9 | 1 | 0 | 0 | 350 | 1363 | 305 | 55 | 39 | 0.7 |
| **drag** | 1x | 88 | 60.0 | 16.7 | 16.8 | 16.8 | 0 | 0 | 0 | 275 | 1083 | 453 | 40 | 30 | 0.2 |
| **online-idle** | 1x | 122 | 59.0 | 16.7 | 16.8 | 50.0 | 1 | 1 | 52 | 202 | 1020 | 272 | 40 | 38 | 0.8 |
| **idle-4x** | 4x | 191 | 43.7 | 16.7 | 33.3 | 499.9 | 6 | 4 | 732 | 277 | 1103 | 819 | 136 | 165 | 1.9 |
| **turn-4x** | 4x | 25 | 6.8 | 66.7 | 450.0 | 883.3 | 21 | 17 | 2506 | 320 | 1278 | 993 | 406 | 176 | 9.2 |
| **round-4x** | 4x | 3243 | 14.4 | 50.0 | 200.0 | 1049.9 | 1923 | 496 | 64879 | 79 | 463 | 992 | 234 | 120 | 6.6 |

`task`, `script`, `style` and `layout` are milliseconds a second (`taskMsPerS` and its parts).

| | fcp | lcp | tbt |
|---|---|---|---|
| **throttled-load** | 480 | 3072 | 1630 |

Read it as: a settled table holds about 60fps at 1x and 45 at 4x, a drag still holds 60 at 1x, but
**a whole round at 4x runs at 14fps, 59% of its frames janky, with 496 long tasks totalling 64.9 s,
and the main thread busy 992 ms of every second.** The throws, replies and result are where a phone
hurts, as on 2026-11-03; first paint is now 0.5 s on a throttled load, where it was 8.5 s.

**Where the round's time goes.** Of `round-4x`'s 992 ms a second, script is 234 (24%: React,
Reanimated's JavaScript, the bots), style recalculation 120 (12%), layout 7 (under 1%), and the
remaining 632 (64%) is paint, layerization and compositing, garbage collection and the rest, which
`Performance.getMetrics` does not split (a trace does: § What a round's time is spent on). `turn-4x` splits 406 script, 176 style, 9 layout and 402
the rest; the settled `idle-4x` 136, 165, 2 and 517. So the round is not mostly script, and moving
JavaScript off the interaction path would reach about a quarter of it; style and the unsplit
paint and compositing share are the larger part. At rest the research case `bisect`, gone with the ambient groups, said which
ambient group pays: in this run, switching the gloss's animations off alone (330 elements) took a
settled 1x table's main thread from 141 to 2 ms a second.

**The round really is slower than on 2026-11-03: the table, not the machine.** On 2026-12-10, on
this machine, the two production exports were run back to back. The first was `12aae41c`, recorded
by that day's recorder (`5daaf559`). The second was `c4ac06f1` (main after #2198), recorded by its
own. Two runs each:

| | `round-4x` fps | p95 | janky | longTasks | longTaskMs | settled `transformed` | settled `domNodes` |
|---|---|---|---|---|---|---|---|
| **`12aae41c`** | 29.4, 29.0 | 83.3, 83.3 | 1910, 1828 | 115, 176 | 9454, 15439 | 165 | 1029 |
| **`c4ac06f1`** | 11.6, 13.4 | 266.6, 216.7 | 1682, 1947 | 563, 581 | 82454, 88926 | 304 | 1193 |

The old build reads here what it read on the Linux container (27.2fps), and the new one reads what
it read in § The baseline (14.4fps). So the gap is the code's. Each build was recorded by its
own recorder, and the two differ: the new one reads CDP metrics and starts a `single` round. So
"the table, not the recorder" is likely, given eight times the long-task time, but not
isolated. The rounds took 225 to 260 s on
both builds, so the work in a round grew, not its length.

**Where the transformed elements came from.** A settled four-seat table at DPR 3, with each
transformed element attributed to its nearest `testID`:
- **`card-gloss`, 162 of 328 now, none then.** These are the fans' gloss pictures from #2046 (2026-11-10,
  `rest/e-gloss-compositor`), which draws the opponents' gloss as one SVG picture per fan per end.
  Counted by element type in § What a round's time is spent on.
- **`air-mote`, 33 now, none then.** These are the motes on the compositor, from #2038 (2026-11-10,
  `rest/f-motes`).
- **The per-back gloss shrank:** `card-gloss-spot` and `card-gloss-streak` are 17 each now, 33 each
  then.

### What a round's time is spent on

Production export of `5e6d1813` (main after #2225), `round-4x` as above, 2026-12-11, on the shared
Windows machine. Other sessions' suites ran beside it, and a baseline round read anywhere from
4.6 to 14.1fps through the afternoon. So no figure here is compared across rounds unless the two
rounds ran back to back.

**What the table holds while it is played.** `counts a round's table by element type at phone
speed` plays its own round, so its counting never lands in `round-4x`'s windows. It counts the
document every 10 s by element type (the nearest `testID`; a seat's hand is `seat-back`, a
card's own gloss `card-gloss`), keeps each type's highest count, and prints `round-4x-types`. It
fails if a type in `ROUND_TYPES` reads nothing; with the typing planted blind it went red on that
floor. Two rounds, where they differ:

| Type | Elements | Of them | Transformed | Running animations |
|---|---|---|---|---|
| `card-gloss@fan` (#2046) | 333, 333 | 150 `rect`, 68 `g`, 34 `mask`, 27 `stop`, 9 `svg`, 24 `div` | 162 | 9 |
| `card-box` (faces) | 185, 221 | `div`, `img`, `svg`, `path` | 20, 22 | 0 |
| `card-box-back` | 68 | 51 `div`, 17 `img` | 0 | 0 |
| `card-gloss-spot`, `-streak`, `card-foil-band`, `seat-back` | 51, 34, 34, 34 | `div`, `img` | 17 each | 0 |
| `air-mote` (#2038) | 29, 33 | `div` | all | all |

These rounds predate #2192, whose held hands replaced the fans and their gloss with one lit
`seat-back` element per card (`PERF_HIDE=fans` hides them). The fans' gloss was 309 SVG elements: one SVG per fan per end, whose rects and groups carry the
transforms. Its 162 transformed elements are not compositor layers. A census takes 58 to 75 ms of
the page at 4x.

**Which suspect owns how much.** `PERF_HIDE=<suspect>` (`fans` or `control`; the gloss and the motes are gone) hides one suspect with `display: none` in
every other 10 s window of `round-4x`, so both kinds of window share one round and one machine
load, and prints `round-4x-ablation`. `PERF_HIDE=control` hides nothing and reads the design's own
bias. The first window is always a hidden one and holds the deal. `display: none` takes away the
suspect's style, paint, compositing and CSS animations; what it does to the script around the
suspect is untested.

Long-task ms a second and fps, shown → hidden, one paired round per entry. The rounds marked *
also counted the document every 10 s inside the windows, before the census moved to its own round:

| Suspect | Long-task ms/s, shown → hidden | fps, shown → hidden |
|---|---|---|
| Nothing (`control`) | 460 → 507, 369 → 427 | 14.7 → 14.1, 19.1 → 16.2 |
| Fans' gloss (`fanGloss`) | 701 → 579*, 556 → 461* | 8.2 → 12.1*, 12.7 → 16.0* |
| Motes (`motes`) | 612 → 488*, 587 → 478, 547 → 496 | 10.4 → 15.3*, 11.7 → 17.3, 13.2 → 16.4 |
| A card's own gloss (`cardGloss`) | 572 → 559*, 547 → 555, 822 → 817 | 11.5 → 12.5*, 12.3 → 12.6, 4.0 → 4.6 |

- **The design's bias runs against hiding.** Both `control` rounds read the hidden windows worse,
  by 47 and 58 ms a second, so a suspect's saving is if anything understated.
- **Motes: −51 to −124 ms a second in three rounds**, +3.2 to +5.6fps, every round the same way and
  each beyond the `control` spread.
- **Fans' gloss: −95 and −122 ms a second in two rounds**, +3.3 and +3.9fps, both with the census
  inside the windows. No round without the census has run.
- **A card's own gloss: −13, +8 and −5 ms a second.** No effect distinguishable from zero.

An earlier form of `PERF_HIDE` hid the suspect for a whole round, run back to back with a baseline
round. Baselines read 4.6 to 14.1fps through the afternoon, so those rounds said little: without the
fans' gloss 26.3, 12.5 and 8.4fps beside 14.1, 8.1 and 4.6; without the motes 14.5, 20.9 and 8.9
beside the same.

**The recorder's own trace.** The suite's `trace: "retain-on-failure"` snapshots the whole document
at every Playwright action. It has been on since `6525330a5` (2026-08-16), so it was on for both
builds #2200 compared. Three back-to-back rounds with and without it read 14.1 / 8.7, 8.1 / 8.5 and 4.6 / 4.0fps:
noisy, no effect on fps distinguishable. #2245 turns trace and video off in
`playwright.perf.config.ts`. The "trace off" rows below ran under that config.

**By cause.** `splits a stretch of a round's main-thread time by cause at phone speed` traces 30 s of
its own round, from 20 s in. It splits the self time on the renderer's main thread with
`tests/e2e/helpers/taskCauses.ts` and prints `round-4x-causes`. A `Paint` is charged to the element
that owns the painted layer. Milliseconds a second, one run each, different rounds:

| | script | style | layout | paint | composite | GC | other |
|---|---|---|---|---|---|---|---|
| In long tasks, recorder trace off | 213 | 91 | 11 | 41 | 133 | 6 | 239 |
| In all tasks, recorder trace off | 289 | 110 | 12 | 50 | 175 | 8 | 345 |
| In long tasks, recorder trace on | 378 | 94 | 6 | 29 | 60 | 6 | 105 |
| In all tasks, recorder trace on | 517 | 120 | 8 | 41 | 116 | 6 | 195 |

With the trace off, of 989 ms a second in all tasks, script is 289 (29%), compositing 175 (18%),
and `other` (tasks Chrome does not name as one of the six) 345 (35%), the largest part.

Paint is not where the time goes. `round-4x-causes` also prints `paintMsPerSByType`, paint in ms a
second by the element that owns the layer, from the same two runs:

| | `(document)` | `card-gloss@fan` |
|---|---|---|
| Recorder trace off | 11.5 | 0.7 |
| Recorder trace on | 6.1 | 1.1 |

No other owner reached 2 ms a second. What the fans' gloss's share is spent on is not yet split:
no trace ran under `PERF_HIDE`, and the table's script is not split by module.

### What a card costs in the document

`card-nodes` on the settled `idle` table: a **face card is 15 elements** (median of 20; 13 to 19),
**a back is 17** (all 17 backs). The 20 faces and 17 backs on that table come to about 590 of its
1,363 elements, 43%. Lighthouse warns above about 800 elements and errors above about 1,400; the
settled tables above sit at 1,020 to 1,363.

### Settled by a number

- **The bot's move choice, `bot-move-4x`:** 1,580 moves over twenty seeded four-bot rounds at 4x
  CPU: p50 0.3 ms, p95 0.7, p99 1.5, worst 11.9, none over a 16.7 ms frame. Two more runs of the
  same moves read p95 0.5 and 0.6, worst 13.6 and 41, and 0 and 3 moves over a frame, the last on
  a machine busy with another session's build. Moving the bot search off the interaction path
  would save under a millisecond at p95; it is not done.
- **First load:** 957.2 KB of gzipped JS in three files (Metro's runtime, a 1.5 KB common chunk, the
  entry; 951.1 KB when it was one file, before main's #2236), against `bundle-budget.mjs`'s 965 KB (7.8 KB
  headroom); deferred JS 159.9 KB in five files. § Zod in the client has what moved it.
  With Italian and Albanian downloaded when chosen (`shared/catalogs.web.ts`), 916.9 KB against 951.4 KB
  for the tree before it, and the ceiling 930 KB; whoever plays in one of the two downloads 19 KB more.
  The accessibility/saves/fair-bots group then measured 932.0 KB, and the ceiling rose to 945 KB
  with it (`scripts/bundle-budget.mjs` says why).
  On `05ef2fff`, 946.6 KB. Then 917.0 KB, a step at a time: zod's functions named one by one 945.5, the icon
  names the app draws 937.5, react-native-web's lists out 921.6, the router's `<Head>` out 917.0. What the web
  leaves out is in `metro.config.js`, and `tests/tooling/webBundleStubs.test.ts` holds that nothing uses it.
- **`asyncRoutes` (`app.json`):** an export of the same tree with it on loads 868.0 KB first, 99.6 KB
  (10%) less, and the switch is the whole app's, not one group's. Of the saving, the `(online)`
  group's own route chunks are 48 to 65 KB (37.5 KB for friends, history, leaderboard, quickmatch,
  replay and room, plus its game, index and layout chunks, which the export names only by file, so
  the range spans the candidates); the rest moves to shared and per-route chunks fetched on
  navigation. Five percent of the first load does not pay for every route fetching its chunk on
  navigation, so it stays off; it is the lever when the 27 KB of headroom runs out.
- **`game:state`:** `tests/server/gameStateBytes.test.ts` covers twenty seeded four-seat rounds, one
  human and three bots, 63 to 97 states a round. It projects every state the round commits for the
  human through the server's own `sanitizeStateForPlayer` and frames each one as socket.io sends an
  emit with an ack. Of 1,600 frames, the smallest is 949 bytes, p50 1,305, mean 1,365, p95 1,832
  and the largest 2,378, which comes to 109 KB a round for one viewer (at `2db546e4`). This is the
  server's projection, not bytes read off a socket; `game-state-bytes` reads the socket only on the
  settled online table. The one frame #2198 saw on a settled two-seat table,
  1,697 bytes, falls inside that range.
- **What a press waits for** (`0e5d0d80` and after, 4x CPU, 874x402 at DPR 2, a real touch, fresh pages
  alternated old and new, 8 to 12 a side, medians; no GPU, so builds are ranked and no phone is claimed):
  - The bots room's own screen, laid over home's copy of it once the camera is in, was one task of 163 ms;
    pushed in a transition it is made in slices and the longest is 67 ms, the screen there 49 ms later under
    a picture that does not change.
  - The table's one commit fell from 172 ms to 149 (162 to 139 and 159 to 135 in two series alone) once react-native-web's `Image` no
    longer drew each picture three times (`patches/`), while the room still stands.
  - Not kept, though Start's own press fell from 65 ms to 22: setting the match up in a transition. React may commit
    the later push of `/game` first, and a table that finds no match goes home.
  - Not kept, inside the spread: laying the table out while the room stands (137 to 135), fetching the wake lock at
    idle time (139 to 138), starting the music a second later (131 to 134). Baking the particle sheet a second later
    read 131 to 116 and is not done here.
  - The table's Play press is about 120 ms with no single hog: two renders of the table (44 and 27 ms) and
    their commits (18 and 15). About a fifth would go by working the throw out during the render (`usePileFlight`); not tried.
  - A particle canvas a quarter of the table's size takes 25% off main-thread paint (732 to 547 ms over a
    thrown card, 887 to 671 over a bomb) and nothing off the longest task or the late frames: left whole.
- **Ten bot matches started and left, forced GC:** each left another home mounted, so elements in the page went
  479 to 2,580, listeners 434 to 2,003 and the heap 14.7 to 38.9 MB. With the way out going back to the home
  that is there, and one element kept a prefetched picture, they stand still from the first match on (480, 527),
  and what the heap gains after it (21.0 to 25.3 MB, slowing) is compiled code.

The table before this re-recording (`12aae41c`, 2026-11-03, a Linux container at load average 8 to
12) read: deal 53.9fps, idle 49.8, drag 60.0, online-idle 47.0, idle-4x 50.9, round-4x 27.2fps
(p95 83.3, worst 350.0, 3,121 janky, 410 long tasks, 28,587 ms); `transformed` 108 to 169 and
`domNodes` 885 to 1,055 on the settled tables; throttled-load fcp 8,540, lcp 8,616, tbt 2,067.

The table before that (`eb0d4825`, 2026-09-17) was desktop, 1280x720, DPR 1 and never
throttled: deal 9 janky, idle 0, drag 0, and its online case ran under reduced motion. Its "a settled
table holds 60fps" was true of that table and of no phone. The research measured the same settled
table at 57.8fps at 1x and 17.3fps at 4x before #1968
(`docs/research/2026-11-03-table-perf/REPORT.md`); the 2026-11-03 table's 50.9fps is after it.

**A drag has headroom to spare.** Every frame arrives on time, so a
change that removes work from the gesture cannot show up here — the saving is
absorbed before it reaches the number. Moving the drop-slot decision onto the UI
thread left all four figures identical, and that is the ceiling talking, not
evidence the work was free.

Two things worth carrying forward:

- **`transformed` is 275 to 350 on a settled table**, against #95's ~100
  ceiling. The two are not the same measurement — a *static* transform counts
  here, and #95's number is about components *concurrently animating* — but it
  says the budget is not empty, and it is the cheapest proxy available for how
  many nodes a frame has to touch.
- **`worst` is the number that moves first.** p50 stays at 16.7 long after the
  experience has stopped feeling smooth; a dropped frame shows up in `worst` and
  `janky` while the median is still perfect.

### The Skia felt

`PERF_SKIA=1` against an e2e build where the felt redraws once its light has moved half a design point
(`FELT_STEP`, `lampRig.ts`), 874x402, DPR 1, motion on, 2026-11-07, the median of three runs at
load average 1.2 to 4.2. SwiftShader draws the felt on the CPU, so read these against each other and
against a run of another build on the same machine, never as a phone's. They are not comparable with
the baseline above: a different build, felt and pixel ratio, and the counters and trace running.

| | CPU | fps | p95 | worst | janky | longTasks | longTaskMs | feltFps | taskMsPerS |
|---|---|---|---|---|---|---|---|---|---|
| **deal** | 1x | 22.8 | 183.4 | 350.1 | 18 | 12 | 1919 | 4.8 | 870.5 |
| **idle** | 1x | 56.0 | 33.3 | 33.4 | 0 | 0 | 0 | 19.4 | 547.6 |
| **drag** | 1x | 8.6 | 216.6 | 216.6 | 12 | 11 | 1667 | 8.1 | 993.4 |
| **idle-4x** | 4x | 34.0 | 50.0 | 333.4 | 29 | 8 | 783 | 17.2 | 812.9 |
| **turn-4x** | 4x | 16.6 | 166.7 | 249.9 | 14 | 14 | 1797 | 6.4 | 889.0 |

The same runs of its parent, where the felt redrew every frame its light moved a hundredth of a
point: idle 43.1fps with the felt drawing 44 frames a second and the main thread busy 995 ms of
every second.

### The Skia felt at 3x

`records the Skia felt past its cap` runs under `PERF_SKIA=1` alone, at device pixel ratio 3 and
874x402, unthrottled, on the seeded table of `idle-4x`. The case reads the k the Skia felt itself
draws at (`dpr · min(sx, sy)` in the felt's canvas, reported to the trace as
`feltK`) and fails unless it passes `FELT_K_CAP` (2.5); it
confirms the lead left the hand before the turn window and checks the hand counts after. It prints
`idle-dpr3`, the seeded table at rest, and `turn-dpr3`, the 2.5 s after the seeded lead. **SwiftShader rasterises on the CPU: these figures compare runs of
this case with each other, never with a phone's GPU.** Three runs of `6f60f0fc` plus this case,
2026-11-11, load average 9.3 to 11.7 on four cores:

| | fps | frames | p95 | longTaskMs | feltFps | taskMsPerS |
|---|---|---|---|---|---|---|
| **idle-dpr3** | 1.4 / 1.8 / 1.5 | 15 / 15 / 16 | 1400 / 1033 / 1567 | 10182 / 7914 / 9976 | 2.4 / 2.2 / 1.7 | ~997 |
| **turn-dpr3** | 1.7 / 0.9 / 0.8 | 13 / 11 / 10 | 1933 / 2600 / 2367 | 7252 / 11776 / 12671 | 1.5 / 1.4 / 1.3 | ~1000 |

One later run, with the felt reporting `feltKs: [3]`, at load 2.9 to 4.5: `idle-dpr3` 2.8fps,
`feltFps` 3.4; `turn-dpr3` 36.7fps, `feltFps` 1.4. The table above ran at more than twice that load.
At device pixel ratio 2 the felt reports k 2 and the case fails.

### The drag floor on SwiftShader

`drag` holds a floor per renderer over its window of about 1.44 s: `frames > 20` on the fallback
felt at DPR 3, and `frames > 12` on the Skia felt under `PERF_SKIA=1` at DPR 1. The owner delegated
the choice on 2026-11-12 and a per-renderer floor was chosen (#1988 items 15, 46 and 101). Skia's
floor sits just under the lowest of twelve runs on main (`e9918b418`) in one 4-core container,
2026-11-12, at load average 7.4 to 20.3:

| Renderer | DPR | Runs | `frames` | Load |
|---|---|---|---|---|
| Skia | 1 | 12, 3 failed the old 20 | 31, 34, 25, 39, 26, 24, 14, 26, 25, 18, 15, 23 | 7.4 to 20.3 |
| fallback | 3 | 5, all passed | 79, 78, 64, 76, 76 | 11.6 to 16.9 |

The three under 20 (14, 15 and 18) ran at load 14.3 to 20.3; at load under 13 Skia's lowest was
24. On 2026-11-11, before the hand-shade canvas was deleted (#2076), Skia read 9, 12, 11 and 18
at load 6.5 to 11.2, and the fallback 90, 88 and 68. A Skia drag at 12 frames or fewer is the
regression this floor catches; it moves only with a new calibration recorded here.

### What counts as a regression

The thresholds that block are the gate's (§ The gate). This recorder has none, deliberately.
Compare against a run of the base build on the same machine by hand (the table above moved with its
machine, § The baseline), and treat as a regression:

- `fps` on `idle-4x` or `round-4x` falling more than ~5 below the base's
- `janky` on `deal` rising above single figures
- any `janky` at all on `drag`, or its `p95` leaving ~16.7
- `longTasks` on `idle-4x` or `longTaskMs` on `round-4x` rising

A change to the table is measured the way rule 51 says: this check, before and after, in the same
session, alternating, with the load average beside the figures.

Re-record and update this table whenever the baseline legitimately moves, in the
same commit that moves it, so the number and its cause travel together.

## Zod in the client, and Expo's granular chunking (#2240)

Production exports on a Windows desktop, `npm run expo:web:build`, sizes of `entry-*.js` and its `.br`
from `scripts/precompressDist.mjs`, gzip from `npm run bundle:budget`.

| Entry | raw | br | gzip |
|---|---|---|---|
| `867c7e84`'s tree, before | 3,626,354 | 758,858 | 992,839 (972.9 KB) |
| client schemas on `zod/mini` | 3,622,831 | 754,311 | 987,857 |
| and Metro stubbing the zod files nothing calls | 3,556,271 | 740,707 | 970,413 (951.1 KB measured by the budget) |

The mini move alone saved 3.5 KB raw: zod's weight is `zod/v4/core`, which mini shares with classic. The
saving came from stubbing six core files the client never calls (`compile`, `json-schema-processors`,
`to-json-schema`, `json-schema-generator`, `memoizer`, `visit`, about 180 KB of source) in `metro.config.js`,
as the locale index already is. The bundle still carries about 270 KB of zod source, `core/schemas.js`
alone 107 KB, so the ticket's under-80-KB-raw target was not met: what is left is the validators the client
parses with. `shared/zod.ts` registers zod's English locale, which mini does not, so every message reads as
before (`tests/engine/schemaVerdicts.test.ts` pins them). `shared/playerReport.ts` holds the report constants
`components/PlayerMenu.tsx` read from `httpSchemas.ts`, which took the server's schemas, the username filter and
the password list into the client for three numbers. `@react-navigation/bottom-tabs` (15 modules) is
still in the entry and is not stubbed: no route here uses `Tabs`, but expo-router's own `layouts/Tabs.js`
requires its bottom-tabs modules as it loads, so an empty stub is unmeasured risk for a few KB; left for a
ticket of its own.

`throttled-load` (Lighthouse mobile throttling, 5 runs of each, interleaved, one local static server with
the precompressed files): before, TBT 2707, 3032, 2277, 4048, 4648 (median 3032); after, 2378, 2839, 2138,
4128, 2929 (median 2839). FCP 404 to 540 ms before, 404 to 420 after; LCP 2952 to 2976 before, 2972 to
2996 after. TBT swings by a second between runs on this machine, so the 6% reads as no worse and the bytes
are the result.

**Granular chunking (`experiments.chunking.mode: "granular"`), not shipped.** Two exports, each run 5 to 8
times against the zod-slimmed baseline:

| Export | first load (gzip) | deferred (gzip) | TBT median, ms |
|---|---|---|---|
| baseline (`asyncRoutes: false`) | 951.1 KB, one file | 159.9 KB, 5 files | 2482 (8 runs) |
| granular, `asyncRoutes: false` | 941.8 KB, entry plus Metro's runtime | 159.3 KB, 5 files | 2339 (8 runs) |
| granular, `asyncRoutes: true` | 288.8 KB, entry plus runtime | 886.6 KB, 94 files | 2230 (8 runs) |

With `asyncRoutes` off, granular finds nothing to split (it cuts at async boundaries) and only moves
Metro's 10 KB runtime out of the entry. With it on, the first load falls to 289 KB and the deferred JS
rises to 886.6 KB in 94 files, 642 KB over the 250,000 bytes `DEFERRED_BUDGET_BYTES` then allowed; `web.output: "single"` writes no
route manifest, so `index.html` preloads none of the chunks home needs. Runs ranged 1.4 to 3.3 s in
every arm, FCP and LCP did not move (LCP is 2.98 to 3.02 s in all three), and the medians differ by less
than a run's own spread. The audit's TBT 2.1-2.7 s to 1.14 s was not reproduced. Reverted; revisit only
with a preload of home's chunks and a budget set for the split.

## Candidates measured first (#2239)

Each was a suspected cost with no number. Production export of `867c7e84`, 4x CPU, DPR 3, motion on.

| Candidate | Probe | Measured | Verdict |
|---|---|---|---|
| Reanimated `insertRule` | `PERF_URL=http://127.0.0.1:<port> npx playwright test --config tests/e2e/playwright.perf.config.ts -g insertRule --workers=1` against a production export (`node scripts/e2e-server.mjs --play`); counts only inserts into the `ReanimatedCSSStyleTag` sheet, and fails if no `@keyframes` reached it | 485 inserts, all `@keyframes`, each name once, 455 deletes, 14.7 ms/s of insertRule's own time (~9 ms each at 4x), 1.5% of the round's ~990 ms/s; an earlier run counting every sheet read 14.2 and 15.7 ms/s, so the time sits in Reanimated's sheet. A `replaceSync` or `textContent` write would not be seen | no change |
| Audio decode | `ffprobe -v error -show_entries stream=channels,sample_rate:format=duration -of csv=p=0 <file>` over `assets/sounds/*.mp3` and `assets/music/native/*.flac`, then seconds x 48,000 x channels x 4 bytes (float32): an arithmetic bound, not a device reading | effects 26.0 s mono, 5.0 MB; the music loops 40 s and 60 s stereo, 15.4 and 23.0 MB; the engines keep only the one that plays, so 20.4 MB resting on the menu, 28.0 MB at the table and 43.4 MB while the two cross | follow-up #2253: over the 20 MB line on paper, unmeasured on a device |
| Particle buffers | none yet: native only; the device probe is #2255 | `PARTICLE_BUDGET` = 200 (`components/table/particles.ts:34`) slots in each of the three buffers (`components/table/particleLayer.tsx:204`, `:211`, `:217`): 3 x 200 = 600 callbacks each time the buffers are filled; how often that is on a device is what #2255 measures | undecided: #2255 |
| Online `safeParse` | `node --test tests/server/gameStateParseCost.test.ts` | p50 7 to 9 us, p95 12 to 18 us a `game:state` frame at full speed | no change |
| Persisted envelope | `node --test tests/server/envelopeBytes.test.ts`, the envelope as `JSON.stringify`, not the stored jsonb row | p50 2.6 KB, p95 3.3 KB, largest 3.8 KB over 3,048 moves of three matches, and a round's writes together a mean of 201 KB (276 KB at the longest, 99 moves): every move rewrites the envelope, so the cumulative bytes are the write cost. With cards stored whole and replay moves as objects the same probe read p50 7.3 KB, largest 11.0 KB, a mean of 572 KB a round | compacted; the budget is asserted in the probe |
| Orientation relock | `npx jest tests/native/orientationFirstRender.test.tsx` | no relock in landscape: 3 s of fake time, one lock | no change |

## What a load with nothing cached waits for

`9a43fe81`, then with the sound effects fetched one at a time (`lib/device/audioEngine.web.ts`), then with
each sharp picture also waiting for the small ones (`lib/sharp.ts`). Signed out, Italian, the tutorial
seen, 874 × 402 at DPR 3, 4x CPU, 1.6 Mbps, 150 ms latency, from a local server on a 4-core Linux VM;
medians of three alternated loads. Seconds from navigation:

| | `9a43fe81` | Effects in turn | Sharp pictures last |
| --- | --- | --- | --- |
| Home stands, HTTP/2 | 6.46, in English | 5.86, in Italian | 5.86, in Italian |
| Home is in Italian, HTTP/2 | 7.84 | 5.86 | 5.86 |
| Home's small pictures are in, HTTP/2 | 11.55 | 10.57 | 7.94 |
| Its sharp ones are in, HTTP/2 | 12.81 | 11.84 | 12.40 |
| The effects are in, HTTP/2 | 12.56 | 15.34 | 14.71 |
| Home is in Italian, HTTP/1.1 | 9.12 | 5.85 | 5.89 |
| Home's small pictures are in, HTTP/1.1 | 8.73 | 7.45 | 7.51 |

All at once, the 32 effects held the catalog past the 800 ms `lib/i18n.ts` gives it. Largest contentful
paint moves by 1.9 s between runs of one build over HTTP/1.1, so it decides nothing here. The page's load
event, which waits for the entry bundle, is at 4.8 s. Gained nothing: `fetchPriority = "low"` on the sharp copies
(over HTTP/1.1, the only one tried), and a near-lossless logo 60 KB smaller.

`fetchpriority="high"` on the opening's word in `public/index.html` gained nothing and is not there (2026-12-28,
seven alternated loads of each, the conditions above, medians). The word is painted at 1.28 s with it and
1.33 without over HTTP/2, single loads running from 1.21 to 1.36, and at 1.28 and 1.26 over HTTP/1.1, from 1.12 to 1.37. The entry
bundle is in at 3.82 s either way. The local server does not order its answers by priority; a host that does
may differ.

### The opening over the same line

The film plays on every start and home's pictures load behind it (`components/OpeningFilm.tsx`). The
finished logo stands until they are in, for `Hold.logo` at the most. The table is its own chunk
(`components/tableChunk.ts`), and what nobody has opened yet is fetched once the opening is over
(`lib/chunk.ts`). HTTP/2, the conditions above, three alternated loads, medians in seconds:

| | Before the film always played | With it | And the table in its own chunk |
| --- | --- | --- | --- |
| The film starts | skipped | 6.47 | 5.72 |
| Home is handed over | 6.98, its main card empty | 8.40 | 8.11 |

On a fast line home is handed over at 2.2 s. The sharp cloth of a table is fetched for the room in front
alone: what follows home's arrival went from 3,067 to 2,376 KB.

The first load is 750 KB gzipped, from 917; the deferred scripts are 393 KB, from 226.

Joined with the redesign's table and rooms, five alternated loads of each on one busy machine, medians in seconds:

| | `6022b8acb` | Joined |
| --- | --- | --- |
| The page's load event | 4.38 | 4.16 |
| The film starts | 6.08 | 5.83 |
| Home is handed over | 8.43 | 8.10 |
| The film is gone | 9.83 | 9.52 |

The first load is 710 KB there and the deferred scripts are 407 KB: one naming order in every module
(`scripts/metro/minify.js`) took 27 KB off the one and 19 KB off the other, and worklet hashes of four
digits took 4 KB more off each.

### What a repeat visit waits for

The service worker (ADR-0030) against the same build without one: 874 × 402 at DPR 3, 4x CPU, 150 ms added to
each request that reaches the server and no limit on its bytes, seven alternated visits each, medians in
seconds, two runs on a machine other work was sharing: read the gap, not the times. Both make the same 5 requests, 2.3 KB.

| | Without | With |
| --- | --- | --- |
| The page's load event | 1.93, 1.83 | 1.44, 1.65 |
| The film starts | 5.53, 7.12 | 4.12, 4.83 |

## The gate: `skiaPerf.spec.ts`

What blocks a pull request is `tests/e2e/skiaPerf.spec.ts`. It runs in the browser shards, so
`CI gate` holds it. The setup:

- the table once its cloth is painted, whatever draws it (`clothPainted`), motion on, 4x CPU throttle;
- 874x402 at DPR 1, seeded, on the virtual clock.

It reads two 240-frame windows. One is the settled table. The other is the viewer's throw with the
three bots answering. Each window is held to `tests/e2e/helpers/skiaPerfBudgets.ts`, which counts:

- WebGL draws per frame on the page's canvases;
- 2D draws on the page's canvases;
- draws on canvases outside the document;
- `readPixels` calls;
- style writes anywhere under `game-root`;
- through the turn, style writes inside the cards, between a floor and a ceiling;
- the elements in the document (`domNodes`) and those a computed transform moves (`transformed`),
  the most any frame counted, each between a floor of about 90% of what it measured and its budget.

At rest every draw, readback and style count is 0. Through the turn the table's state sentence must
change at the throw and at each bot's move, and the bots must hold fewer cards after it.

A slow runner steps the same frames as a fast one, so these counts do not move with the runner.

Nothing timed gates, for the reasons in § Why this recorder does not gate CI. Script ms, task ms and
long tasks go into the `table perf at 4x` annotation only. Script ms would not catch much anyway.
Under the virtual clock a frame's callbacks run inside `page.evaluate`, and CDP's `ScriptDuration`
misses that work: a planted 1.5M `Math.sin` a frame moved it by 2%. **A regression that only burns
CPU, with no extra draw, readback or style write, passes this gate.** Catching it would need a time
budget, and this runner cannot hold one.

The budgets and the spec are targets (rule 52), set by
`docs/adr/0018-the-skia-table-is-held-to-counted-budgets.md`, their numbers by
`docs/adr/0025-the-old-tables-targets-retire.md`. A budget moves in a pull request of
its own, touching nothing under `app/`, `components/` or `lib/`, and `@rotonmeta` owns both files.

The gate's `domNodes` and `transformed` are read on its own table (DPR 1, seed 1255), not the
recorder's. Their headroom is less than one card (§ What a card costs in the document).

Not covered: DPR 3, where SwiftShader had not finished the rest window after six minutes. The
recorder's 3x case (§ The Skia felt at 3x) prints figures there and holds no budget.

## Why this recorder does not gate CI

It records; it does not fail a build. That is a decision, not an omission.

Frame timing on a shared runner is noisy, and this repo has the evidence in
hand: #152 records three separate `tableFit` failures where a plain
`locator.click` timed out on CI — one waiting **240 seconds** for the home
screen's first button — while the identical spec runs all eight of its cases
locally in 1.1 minutes. A runner whose *functional* timeouts vary that much
cannot host a frame-timing threshold that means anything.

A perf check that goes red at random gets disabled, and a disabled check is
worse than no check: it reads as coverage that is not there. So the numbers are
recorded on demand and compared by a person, and the only assertions in the spec
are anti-vacuity ones — that frames were observed at all, and that the table
rendered.

## What this does not cover

> [!IMPORTANT]
> **A desktop CI runner will never show what a mid-range Android phone does.**
> The baseline above is desktop Chromium, throttled in software, and nothing else.

Getting the number that actually matters needs a person with a handset:

1. Serve the web build on the LAN (`npm run expo:web:build`, then serve `dist/`).
2. Open it in Chrome on a mid-range Android phone.
3. `chrome://inspect` from a desktop Chrome, and record a Performance trace
   across an offline game's deal, a throw, and a bomb.
4. Record the same fields as the table above here, labelled with the device.

Until that row exists, every "is this fast enough on a phone?" answer is still a
guess — a better-informed one than before, but a guess.

The app is on **Expo SDK 58**, whose React 19.3 carries 19.2's Chrome Performance
Tracks — the closest thing to a first-party answer, and worth recording in that
trace (`tests/tooling/webPerfDoc.test.ts` keeps this sentence on `package.json`'s SDK).
