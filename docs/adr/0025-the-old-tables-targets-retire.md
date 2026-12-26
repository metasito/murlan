# 0025. The old table's targets retire; what outlives it measures any table

**Status:** Accepted
**Date:** 2026-12-24

## Context

The redesign replaces the shader felt and its lamp with a still picture. Rule 52 keeps the targets
out of the pull request that moves the code, and 51 browser tests and two tooling checks still
judged the old table. The owner, 2026-12-24: "The 51 failing screen tests all describe the old lamp
and old look, and so do two smaller checks - remove them if not needed anymore."

## Decision

1. **Removed**, with their helpers and list entries, because only the lamp, its light, the felt's
   pixels or the shadows baked into it were their subject: the nightly specs lampSeats,
   lampLegibility, feltParityGrid (six), cardShadowViews and skiaFallback, and the iOS screenshots'
   check for a black felt layer (feltPixels). Of `tests/e2e/tableNotices.nightly.spec.ts`, six cases on
   the lit turn pill, the who-starts panel, the waiting pill and the last card's glow.
2. **Rewritten to hold on either table**, as targets:
   - `tests/e2e/tableAtRest.spec.ts`: the five settled states and their zeros are unchanged. The
     sway, the motes and the felt's shadow lists are no longer read. A play must show draws, card
     styles, animation frames and frame callbacks, or the zeros prove nothing.
   - `tests/e2e/skiaPerf.spec.ts`: it waits for the cloth to be painted, by a canvas or by pictures.
   - `tests/e2e/lampSeats.spec.ts`: the light on the seat on move lies on the way from that seat to
     the pile, at most a quarter of it, where the table laid the seat out.
   - `tests/e2e/seatNameContrast.spec.ts`: names are judged over everything drawn behind them, except
     the canvas felt's wooden rail, which was never judged. A lit name without the ruled halo now
     holds 4.5:1 like the rest.
   - The refused GIOCA's reason must be whole on screen and clear of both keys, wherever it stands.
3. **The budgets of ADR-0018**, measured on both tables. A ceiling is over the higher count, a floor
   about 90% of the lower:

   | Window | Count | Was | Now | Old table | New table |
   |---|---|---|---|---|---|
   | rest | WebGL draws per frame | 5.1 | 0 | 0 | 0 |
   | rest | 2D draws | 1580 | 0 | 0 | 0 |
   | rest | `domNodes` | 538 – 786 | 577 – 652 | 641 | 642 |
   | rest | `transformed` | 108 – 134 | 74 – 127 | 123 | 83 |
   | turn | WebGL draws per frame | 35.5 | 7.7 | 7.45 | 0 |
   | turn | 2D draws | 11854 | 7067 | 6861 | 3446 |
   | turn | offscreen draws | 12 | 10 | 10 | 2 |
   | turn | `readPixels` | 8 | 6 | 6 | 0 |
   | turn | style writes | 17700 | 2843 | 1618 | 2760 |
   | turn | card style writes | 400 – 16800 | 467 – 952 | 519 | 924 |
   | turn | `domNodes` | 642 – 1006 | 622 – 766 | 756 | 691 |
   | turn | `transformed` | 132 – 200 | 83 – 155 | 150 | 93 |

   Three floors go down, because the new table moves fewer elements: they catch a blind counter, not
   a cost. The floor on frames the felt drew counted the lamp's glide. In its place the state sentence
   must change at the throw and at each bot's move, and the bots must hold fewer cards after it.
4. **Second pass, 2026-12-25**, after the owner approved the new look and asked for the old tests to
   go. Removed because the app draws none of it any more: the device bench's lamp, rest-lamp and
   opaque-felt gates (their handles had no table to register them), the sway reader's test, the foil,
   glint and gloss pictures with what baked them, and `PERF_SKIA` with its cases.
5. The pictures of ADR-0022 stay. Their scenes wait for the painted cloth, so the change that moves
   the look can record them.

## Consequences

- Once the redesign has landed, a target-only pull request brings the turn's ceilings down to the new
  table's counts, and takes the lamp and Skia arms out of the helpers.
- From here to the redesign, nothing holds the old lamp's light, the baked shadows or the iOS felt's
  opaque layer.
