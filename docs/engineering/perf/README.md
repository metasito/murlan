# Perf manifests

Rule 51's before/after numbers reach a PR body only as a generated manifest
pair: the same rig, the same throttle, one manifest at the base SHA and one at
the head SHA. A number without its rig is not a measurement, and a simulator
number labelled as a device number is worse than none.

The generator and renderer are `scripts/bench/perf-manifest.mjs`; the schema is
enforced there and pinned by `tests/tooling/perfManifest.test.ts`. This file
names the workflow, it does not restate the schema (rule 47).

## Making one

1. Measure on a row of `docs/engineering/perf/DEVICE-MATRIX.md`, motion on, at the
   throttle the row names. Keep every raw sample, not just the summary.
2. Write the input JSON — both SHAs, the rig with its kind (`device`,
   `simulator` or `browser`), the throttle, the build type, and the raw
   samples per metric — then let the generator compute the percentiles:

   ```sh
   node scripts/bench/perf-manifest.mjs --create input.json > manifest.json
   ```

3. Render the PR table from the manifest, never by hand:

   ```sh
   node scripts/bench/perf-manifest.mjs manifest.json
   ```

   Rendering refuses, naming the field, when anything is missing or empty,
   when a SHA is not a SHA, when the rig kind would leave a simulator
   unlabelled, or when a percentile is not what the raw samples give.

4. Commit the manifest pair under `docs/engineering/perf/` in a directory named for the
   date and head SHA, and paste the rendered tables into the PR body.

## From a device run, in one command

The bench already records UI-thread frame intervals (`lib/diagnostics/FrameProbe.tsx`,
only while a scenario window is open; with diagnostics off the probe is not in the
bundle). `scripts/bench/perf-from-bench.mjs` turns one run's collector file into a manifest
— raw frame samples per scenario, percentiles computed by the generator, and a
summary of dropped frames and the worst frame — or refuses, naming the reason, when
the run has lost or dropped batches, is a dev build labelled release, or never ran
a named scenario. It invents no numbers: without a device run there is no manifest.

For a row of `docs/engineering/perf/DEVICE-MATRIX.md` (`android-mid`, `iphone-60`, …):

1. Install the Release diagnostics build on the row's device: iPhone via
   `npm run ios:device -- --ref <branch> --bench` (`docs/agents/device-runs.md`);
   Android as a release APK built with `EXPO_PUBLIC_DIAGNOSTICS=1` (the build
   `.github/workflows/audio-soak.yml` makes), installed with `adb install -r`.
2. Start the collector on the PC, on the same Wi-Fi as the phone:
   `node scripts/bench/diagnostics-collector.mjs diagnostics/<row>-<date>.ndjson`
3. Open the frame scenarios on the phone, motion on, and leave it face up:
   `murlan://bench?host=<pc-lan-ip>&scenario=sustained,dealBurst,throwStalls&capture=0`
   (`sustained` runs 8 minutes of bot play by default; `&minutes=2` shortens it,
   and the manifest says nothing about duration, so note a shortened run in the PR).
4. Convert, once per side (base and head, same rig, same session where possible):

   ```sh
   node scripts/bench/perf-from-bench.mjs diagnostics/<row>-<date>.ndjson \
     --row android-mid --rig "<device, OS>" --base <baseSha> --head <headSha> \
     > docs/engineering/perf/<date>-<headSha>/android-mid.json
   node scripts/bench/perf-manifest.mjs docs/engineering/perf/<date>-<headSha>/android-mid.json
   ```

   The first command prints the per-scenario summary (n, p50/p95/p99, dropped
   frames) to stderr and the manifest to stdout.

## What a claim needs

- **Both sides.** A head-only number proves nothing about the change; the
  base manifest is taken on the same rig in the same session where possible.
- **The rig named as it is.** Simulator and emulator rows say so in the
  manifest, and their numbers gate nothing a real device has not confirmed —
  emulator GPU timings in particular measure the host, not a phone.
- **Throttle said out loud.** Unthrottled is a value (`cpu: 1`,
  `network: "unthrottled"`), not an omission; rule 51's table numbers are
  taken at 4x CPU throttle.
- **Release or profile builds for anything a player feels.** A debug build's
  numbers describe the debugger as much as the app.

Budgets the manifests are judged against live as code, not prose:
`scripts/build/asset-budget.mjs` (per-screen image bytes and texture size) and
`scripts/build/bundle-budget.mjs` (web first load and deferred JS). The counted
table budgets are also held to a modelled 60 Hz frame in CI
(`scripts/lib/frameBudget.mjs`, `tests/tooling/frameBudget.test.ts`): an
allocation that fails when the counted ceilings outgrow the frame, not a
device measurement and no substitute for one (ADR-0018).
