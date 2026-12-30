# RC device matrix

The rows a release candidate is measured on, one perf manifest per row
(`docs/engineering/perf/README.md`). "Tested on device" without a row name is not a
claim. Cadence: every release candidate, and any PR that touches rendering,
animation or asset weight re-measures the rows its change can move.

| Row | Rig | Throttle | What it gates |
|---|---|---|---|
| `iphone-120` | iPhone with ProMotion (120 Hz), real device, release build | none | Frame pacing at 120 Hz, 10-minute bot-match energy at 120 vs 60 Hz, table entry/deal/throw/bomb timelines |
| `iphone-60` | Oldest supported iPhone (60 Hz), real device, release build | none | Cold TTI, frame p95 at 60 Hz, resting energy with music on and off |
| `android-120` | Android 16 or later phone with a 120 Hz screen, real device, release build, smooth display on, battery saver off | none | Frames at 120 Hz while a card moves and the screen's fall at rest (`adb shell dumpsys SurfaceFlinger`), 10-minute bot-match energy at 120 vs 60 Hz; resting energy on an Android 15 phone, where the window's request (`preferredRefreshRate`) stays set; 60 Hz at most in Battery game mode (`adb shell cmd game mode battery com.metasito.murlan`, then return to the app). Not covered: a React Native `Modal`, whose own window asks for nothing |
| `android-mid` | Mid-range Android, real device, release build | none | GPU frame timeline (entry/deal/throw/bomb), texture and RAM residency at the table, hierarchy view count |
| `web-throttled` | Desktop browser, release web build | 4x CPU, 1.6 Mbps, DPR 3 | First-load waterfall, round/turn frame numbers (rule 51), retained bitmaps after home↔table trips |
| `web-mobile` | Real mobile browser on a phone | the phone's own network, noted in the manifest | Cold load and first words on a real radio and GPU, touch latency |

Notes:

- **No iPad native row yet**: tablet support is an owner decision still
  open; until it is made, a tablet row would measure a form factor nobody
  is promised. If tablets are adopted, this matrix gains a row in the same
  change. Web on a tablet browser is covered by `web-throttled` meanwhile.
- **Simulators and emulators are not rows.** They are for development; a
  manifest taken on one is labelled `simulator` by the schema and gates
  nothing. Emulator GPU timings especially measure the host.
- **Android is a real device or it is nothing** for GPU and texture numbers:
  the mid row exists because that is where texture residency and fill rate
  bite first.
- Each row's manifest names the exact device, OS and build in its rig label;
  when a row's device is replaced, the first manifest on the new device is
  paired with a re-run of the base so the step change is visible as a rig
  change, not as a perf change.
