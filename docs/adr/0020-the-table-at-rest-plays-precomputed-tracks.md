# 0020. The table at rest plays precomputed tracks, and nothing redraws per frame

**Status:** Superseded by ADR-0024 (no ambient motion is left on the table); was Accepted; decisions 4 and 1 amended 2026-11-12 and 2026-12-01; decision 1's encoding updated 2026-12-22
**Date:** 2026-11-10

## Context

A resting table was redrawn constantly: the lamp's sway repainted the felt about every third frame,
the motes repainted a second canvas, and two frame callbacks never released. At 4x CPU that kept
the page about 80% busy while nothing happened, and play landed on top of it (#1989 § 3a).

The owner's ruling of 2026-11-09, verbatim: "the idea is to be more efficient and not have a laggy
app... looking good". The owner also asked for a durable framework, not a fix per feature. The
table must keep its look: the lamp's light pool and sway, the weave, card shadows, the gloss on
backs, the rail light. Where the app and `tests/e2e/fixtures/lantern-table/index.html` differ,
the mockup wins.

## Decision

1. **At rest nothing redraws per frame, on the JS thread or in a canvas.** Ambient motion (lamp
   sway, felt light, the motes and the moth, the back gloss) plays as precomputed tracks on the
   compositor: CSS keyframes on web, Reanimated on native, declared only through `ambient()` in
   `lib/motion.ts`. This is the standard technique in games: bake what does not change, let the
   compositor move and blend the pictures.
2. **The lamp rig stays the source of truth** (`components/table/lampRig.ts`), with the mockup's
   semantics. A track is baked from the rig's state when the lamp settles and rebaked at the next
   settle. The rig, the tracks and the trace source read one sway model (`swayTable.ts`),
   so there is one copy of the sway (rule 48).
3. **Live drawing is for events only** (glide, flare, kick), started with the event and released
   at its end. The one-off bakes an event needs are done at glide time.
4. **Native keeps today's rest path** until a profile on device shows the compositor shape
   working there; a per-platform seam is added only when native needs one (rule 50).
   - **Amended 2026-11-12** (owner decision, #1989 PR D3): an iOS simulator or Android emulator
     profile is accepted in place of a profile on device. What only a device can show (real-GPU
     frame cost, an on-screen read the Android emulator's software GL cannot give) is named in
     the pull request body as unverified.

- **Decision 1 amended 2026-12-01** (the owner's ruling of that day on ambient motion; measured on a real GPU at 874x402, DPR 3, 10 s
  windows: 60.2 frames drawn a second and 180 to 198 ms of GPU process time a second before, no animation refused the
  compositor in 91 to 95 starts): **tracks hold between visible steps.** On web the sway tracks
  (end B, the gloss) put a keyframe only where the light crosses a band of 0.25 pt, half the felt's 0.5 pt step
  (`SWAY_BAND`), holding the band's centre with `step-end`; the motes step at `AMBIENT_HZ` (30). A held value draws no
  frame: Chrome's compositor returns early on an unchanged opacity or transform (`cc/trees/property_tree.cc`), and a
  200-change `step-end` track drew 41 frames in 4 s against 240 for a linear one. WebKit runs `steps()` on the main
  thread every frame (bugs 214712, 215229, 240752) and Firefox is unmeasured, so `ambientHold` is defined on Chromium
  only and everywhere else the tracks stay linear. Measured on a real GPU at rest: GPU process time -20%, frames
  drawn -7 to -13% at 60 Hz. **The motes are loops.** Each plays a loop of 8 to 13 twinkles, simulated once, from a
  place of its own; the lamp settling on a seat swaps in that target's keyframes from a cache instead of rebuilding
  60 s tracks (a rebuild cost a median 70 ms at 4x CPU: 100, 52, 77, 50, 62, 180). The motes' light no longer follows
  the lamp's sway, a deviation of up to 0.06 alpha that the owner approved on a before/after capture. Their steps are
  delayed half a measured frame interval so none falls on a frame tick.
  - **How a held sway track is written, 2026-12-22** (the decision is unchanged): end B and the gloss are two keyframes
    and one `linear()` table of steps at the same bands (`swaySteps`, `restEnds.ts`), not a keyframe a
    band. About 1,250 keyframes a rule, nine rules a settle, were most of what a settle cost in script. The table runs
    between a track's two ends, so a style it moves must be affine in the sway. `ambientSteps` (`lib/motion.ts`) names
    where: Chromium from 113, which has `linear()`; an older one plays the linear tracks. `ambientHold` is the motes'.

## Not adopted

- **A felt DPR cap.** The weave's visibility is `smoothstep(1.4, 3, min(uK, 2.5) * uPitch)`: 0.37 at DPR 3, 0.065 at
  a 2x cap, so a cap removes 82% of the weave's contrast, and drawing it at the cap's pixels aliases into the plaid of
  `8b7b571ca`. The 33 fps that motivated it was taken at 4x CPU throttle, which a pixel cap does not move. In play,
  with the blurred card shadows and glow off, the window's total GPU time falls 16% (730 against 864 ms); the
  per-frame figure is noise-dominated and is not quoted. The 16% above is the share of the window's GPU time that the shadows and glow cost, under the 20% that would have justified a cap or held shadow and glow images. A cap needs a new decision with a moire plan.
  The shadows and glow have since become held images on the owner's ruling of 2026-12-02: pre-blurred sprites the felt draws through one `drawAtlas` a pass (`shadowSprites.ts`).

## Consequences

- A rest-window lower bound that needed canvas redraws ("felt draws >= N", "particles >= 1") is
  replaced by an assertion that the motion is visible and moving on the compositor layers: the
  tracks are running and their values change over the window. The floor stays, so a dead table
  cannot satisfy "zero draws". The upper bounds are unchanged.
- The turn-time budgets in `tests/e2e/helpers/skiaPerfBudgets.ts` may count the one-off bakes at
  glide time, widened before the code that needs them and tightened after (ADR-0018 stays
  counts only).
- The owner froze the `tableAtRest` limits as a target on 2026-11-10 (`docs/agents/target-freeze.md`).
  This ADR is the decision rule 52 requires before those target lines can move, in a pull request
  of their own that cites it; the code that meets them lands after.
- A new perpetual motion goes through `ambient()`; nothing else starts a loop.
- Tracks are rebuilt at each settle, so a change that moves the lamp without settling shows a stale
  track until the next one.
