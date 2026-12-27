# Perf manifests

Rule 51's before/after numbers reach a PR body only as a generated manifest
pair: the same rig, the same throttle, one manifest at the base SHA and one at
the head SHA. A number without its rig is not a measurement, and a simulator
number labelled as a device number is worse than none.

The generator and renderer are `scripts/perf-manifest.mjs`; the schema is
enforced there and pinned by `tests/tooling/perfManifest.test.ts`. This file
names the workflow, it does not restate the schema (rule 47).

## Making one

1. Measure on a row of `docs/perf/DEVICE-MATRIX.md`, motion on, at the
   throttle the row names. Keep every raw sample, not just the summary.
2. Write the input JSON — both SHAs, the rig with its kind (`device`,
   `simulator` or `browser`), the throttle, the build type, and the raw
   samples per metric — then let the generator compute the percentiles:

   ```sh
   node scripts/perf-manifest.mjs --create input.json > manifest.json
   ```

3. Render the PR table from the manifest, never by hand:

   ```sh
   node scripts/perf-manifest.mjs manifest.json
   ```

   Rendering refuses, naming the field, when anything is missing or empty,
   when a SHA is not a SHA, when the rig kind would leave a simulator
   unlabelled, or when a percentile is not what the raw samples give.

4. Commit the manifest pair under `docs/perf/` in a directory named for the
   date and head SHA, and paste the rendered tables into the PR body.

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
`scripts/asset-budget.mjs` (per-screen image bytes and texture size) and
`scripts/bundle-budget.mjs` (web first load and deferred JS).
