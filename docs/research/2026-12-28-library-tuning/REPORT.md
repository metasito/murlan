# Tuning every library to its current docs, 2026-12-28

The native, drawing, web, server and tooling settings were read against the libraries' current docs through
Context7 (`.mcp.json`), and against library source where the docs were silent. Most were already as advised.
This holds what changed, what was tried and refused so that it is not tried again, and what only a device,
a store build or production can answer. Server figures come from a shared, busy machine: read them as before
against after, never as what a host will do.

## Adopted

| Change | Why, or what it measured |
| --- | --- |
| Reanimated, Worklets and Skia compiled from source on EAS | Expo's prebuilt Reanimated has both synchronous-props flags compiled in as `false`, and no prebuilt carries `patches/`. `tools/ci/easPods.rb` asks Expo's own resolver |
| Android asks for the display's highest rate | Android 15 holds a game to 60 Hz. On 16 and later the request counts only while a view redraws; on 15 it stands while the app is open |
| Fonts embedded in the native builds | Start-up need not wait for them; about 320 KB more, the loaded copies staying as a fallback |
| Resource shrinking on, Android's GIF decoder out | Not measured |
| A press on a view Reanimated has moved is kept | React Native measures it in the shadow tree, which synchronous props skip (`components/parts/Pressable.tsx`) |
| The native effects layer hidden at rest, none under reduced motion | Compositing, not surface memory, at rest |
| A changed network probes the socket | A dead link was found only by the heartbeat |
| Heartbeat 10 s + 15 s, from 25 + 20 | Dead link noticed in 15–24 s, from 22–43 s; a 12 s stall survived 20 of 20 both ways |
| The move's write is a prepared statement | CPU a move 1.41 to 1.12 ms, ack p50 8.8 to 6.2 ms |
| V8 compile cache in the image | Module load 790 to 640 ms of CPU |
| `node_modules` an image layer of its own | A source-only rebuild changes 62 MB and reuses 64 MB, on a warm builder |
| Idle HTTP connections kept 75 s; two Postgres connections kept | Longer than a proxy's; a reconnection cost about 13 ms |
| A service worker keeping one build (ADR-0030) | The opening starts 26–32 % sooner on a repeat visit (`docs/WEB-PERF.md`) |

## Refused

| Tried | Result |
| --- | --- |
| Socket.IO `perMessageDeflate` | 6.8 to 2.7 KB a move, but ack p99 up at least 66 % in all six pairs, against a limit of 10 % (`docs/BACKEND-HARNESS.md`) |
| `--max-old-space-size` | Half the container is already the default up to 2 GB; the heap peaked at 106 MB |
| `--max-semi-space-size` 16 and 32 MB | Less time in GC, median pause 3.5 to 10 and 15 ms, no gain in acks or CPU |
| Buffered logs | 2.5 µs a line at most, and the last lines are lost on a kill |
| `fetchpriority` on the opening's word | 1.28 against 1.33 s, within noise |
| A third CI shard for the native tests | Slowest job 350 to 318 s, for about 45 % more runner time |
| Android predictive back | On 13 to 15 it stops `onBackPressed`, and React Native registers its replacement only from 16: the guards on leaving a match would go silent |
| Building every Expo module from source | Only the three whose flags or sources change need it |
| gesture-handler's `Pressable` | Drops the busy and expanded states on iOS |

## Not answered here

- An EAS iPhone build: that it links and starts, and that the fonts show.
- A phone at 120 Hz: the rate in motion, its fall at rest, energy on Android 15 (`docs/perf/DEVICE-MATRIX.md`).
- Taps in the second after a room opens, on a phone.
- Safari on an iPhone: the service worker and the Home Screen hint.
- Production: links wrongly dropped by the shorter heartbeat on mobile networks.
