# 0027. Skia stays for the particles; the opaque patch goes

**Status:** Accepted
**Date:** 2026-12-27

## Context

After the Royale redesign, Skia's only remaining job is one native particle
layer (`components/table/particleLayer.tsx`, its sole runtime import): one
full-screen Canvas, one `<Atlas colorBlendMode="modulate">`, one baked sprite
sheet (338×608 px, ~0.78 MiB RGBA), simulation stepped on the UI thread in a
frame callback released while nothing flies, so the table at rest does zero
particle work. Real concurrency is at most 70 sprites (ordinary landing
13–18 dust; bomb 40; royal 36–52; match-won 70) against a 200 budget, with
lifetimes under ~1.4 s (match rain ~3.4 s). Web already runs the same shared
simulation on a plain 2D canvas; no CanvasKit ships to web.

The owner, 2026-12-27: effects must look beautiful and be efficient, use the
GPU properly, and Skia must not be removed if it is still needed. The
evaluation (2026-12-27, against redesign head `8684f2d`) applied one rule:
replace only if visually indistinguishable-or-better and measurably cheaper.

Alternatives fail that rule today. Two hundred RN Image views cannot reproduce
the enamel look: plain `tintColor` is an alpha mask, not modulate, and flattens
the gradient and side shading into flat confetti; the fidelity variant needs a
pre-tinted atlas plus roughly 400 Fabric views and animated mappers mounted
before anything flies — a per-frame and mount regression, worst on low-end
Android, bought with an unmeasured binary saving. `react-native-svg` has the
same view-count and flat-fill problems. RN core has no canvas primitive, so a
single-view replacement means a custom native view with duplicated simulation.
`expo-gl` instanced quads are the only fidelity-preserving removal path, but
trade a proven dependency for an unproven one with context-loss, compositing,
colour-space and shader-compile risks, plus device QA on both platforms.

Keeping Skia costs binary size and maintenance, not frame time: the exact pin
`@shopify/react-native-skia` 2.14.0 (the Expo SDK 58 pin), its native binary
packages and nested reconciler. The true IPA/AAB delta is unmeasured in-repo;
no artifact sizes are recorded.

One piece of that maintenance is now orphaned. The iOS patch
`patches/@shopify+react-native-skia+2.14.0.patch` made each Metal layer follow
its canvas's `opaque` prop for the deleted felt. Upstream 2.14.0 forces
`_layer.opaque = false` in `MetalWindowContext.mm`, and `SkiaUIView`'s
`_opaque` ivar defaults to false, so without the patch the particle canvas —
which never asks for an opaque layer — is transparent exactly as it is with
the patch setting the layer from `_opaque`. Verified against the published
2.14.0 package on 2026-12-27.

## Decision

1. **Keep Skia** for the native particle layer. It is the beautiful-and-
   efficient option per frame: one GPU atlas draw call, zero idle work.
2. **Remove the orphaned opaque patch**, its CI gate step, and its pinning
   test. A slimmer guard remains: no canvas may ask for an opaque layer,
   because upstream would silently ignore the prop; needing one is a new
   decision, not a silent regression.
3. **Do not bake the sprite sheet at 2× yet.** The sheet is baked at 1× (suit
   cell 76 px drawn up to ~41 pt, ~123 px at DPR 3), so near pieces are soft.
   A 2× bake costs ~3.1 MiB of texture, still trivial for the GPU, but it is
   a visual change and the look tests hide particles, so no capture comparison
   can prove it sharper here. It needs seeded fixed-time captures with
   thresholds unmoved (rule 52) before it lands.
4. **Do not cap the native canvas density yet.** The always-mounted
   full-screen surface renders at device resolution (web caps at 1.5) and the
   three 200-wide buffers step 600 worklet callbacks per frame while flying;
   both costs are unmeasured. Measure the retained layer and buffer cost on
   device (#2255) before any mount-gating, density cap, or buffer change, and
   do not lower `PARTICLE_BUDGET`, which changes dropped-particle behaviour.
5. **Record the binary-size number** from the next EAS build. Replacement is
   revisited only with proof: a target-only PR first (rule 52), seeded
   captures old-vs-new at a predeclared pixel tolerance with owner
   side-by-side, a particle-isolated Release bench (200 live, frame
   p50/p95/p99, stalls, CPU/GPU/thermal) on iPhone and low-end Android, and
   an IPA/AAB size delta under identical configuration.

## Consequences

The particle layer keeps its enamel look at one draw call and zero idle cost,
and one patch, one CI gate, and one pinning test leave the maintenance bill.
Skia stays an exact pin whose upgrade must re-verify that no canvas asks for
an opaque layer. The 2× bake and density cap remain open, each gated on the
measurement named above rather than on opinion.
