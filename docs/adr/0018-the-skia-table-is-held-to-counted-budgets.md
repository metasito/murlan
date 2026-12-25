# 0018. The Skia table is held to counted budgets, and to no time budget

**Status:** Accepted; budgets re-measured, and the felt's frame counts replaced, by ADR-0025
**Date:** 2026-11-08

## Context

S5 of `docs/research/2026-11-07-stabilization/REPORT.md` asks for the speed of the renderer
players get to block a pull request: the Skia felt, motion on, 4x CPU throttle, with budgets that
cannot loosen with the code they judge (rule 52). `tests/e2e/skiaPerf.spec.ts` measures two
240-frame windows on the virtual clock: the settled table (**rest**), and the viewer's throw with
three bot moves (**turn**).

Its first version also gated script ms per frame, from CDP's `ScriptDuration`. Review of #1996
planted four regressions in `components/table/feltCanvas.tsx`:

- a style write on every card each frame;
- `bakeCloth` each frame;
- a `setState` each frame;
- about 1.5M `Math.sin` each `requestAnimationFrame`.

The fourth moved turn script ms from 17.4 to 17.8. Under the virtual clock, a frame's callbacks run
inside `page.evaluate`, and `ScriptDuration` does not see that work. It was also the only
wall-time threshold, which the reasons in `docs/WEB-PERF.md` § Why this recorder does not gate CI
rule out. The first plant passed every budget. The second failed only because it exhausted the
WebGL contexts, so the felt stopped drawing: its 240 offscreen draws and 240 `readPixels` showed in
no gated count.

## Decision

Decided by the coordinator, under the owner's standing authority for long-term-optimal decisions.
The owner can overrule it in a pull request that touches only the targets.

1. **Only counts gate, and every count the counters keep.** Each window is held to:
   - WebGL draws per frame on the page's canvases;
   - 2D draws (clears, image draws, fills) on the page's canvases;
   - draws on canvases outside the document;
   - `readPixels` calls;
   - style writes anywhere under `game-root`.

   Through the turn, style writes inside a card's view are also held, between a floor of half the
   budget and the budget. The felt's drawn frames have a ceiling at rest and a floor through the
   turn. Script ms, task ms and long tasks go into the `skia perf at 4x` annotation and are not
   gated. A second review of #1996 planted a style write on every seat disc each frame, and a
   full-table 2D canvas drawn each frame. Both passed a gate that held only card writes and WebGL
   draws, although the counters had seen them.
2. **The budgets**, set in `tests/e2e/helpers/skiaPerfBudgets.ts`, against head on 2026-11-08.
   Measured is the range a count took over the review's seven unplanted runs and this pull
   request's three, and over its planted runs whose plant does not touch that count:

   | Window | Count | Budget | Measured | Basis |
   |---|---|---|---|---|
   | rest | felt frames, of 240 | 89 | 86 every run | about 3% over |
   | rest | WebGL draws per frame | 5.1 | 4.92 every run | about 3% over |
   | rest | 2D draws | 1580 | 1537 every run | about 3% over; the particles draw in 120 of the 240 frames |
   | rest | offscreen draws | 0 | 0 | a settled table bakes nothing |
   | rest | `readPixels` | 0 | 0 | a settled table reads nothing back |
   | rest | style writes | 0 | 0 | a settled table writes no style |
   | turn | WebGL draws per frame | 35.5 | 34.49 – 34.65 | about 3% over the highest |
   | turn | 2D draws | 11850 | 11509 – 11516 | about 3% over the highest |
   | turn | offscreen draws | 4 | 4 every run | the four bakes the turn makes; one more fails |
   | turn | `readPixels` | 0 | 0 | nothing reads back through a turn |
   | turn | style writes | 17700 | 17146 – 17222 | about 3% over the highest |
   | turn | card style writes | 16800, floor 8400 | 16253 – 16329 | about 3% over the highest |

   About 3% because the counts are near-deterministic: the widest spread, turn card writes, is
   under 0.5%. Wider headroom lets real regressions through: a style write on every seat disc
   each frame adds about 650 turn style writes, against 478 of headroom, and the first gate's
   10% would have passed it.

3. **A pure-CPU regression is not gated.** A frame that does more JavaScript with no extra draw,
   readback or style write passes. A `setState` each frame whose drawn output does not change is such a
   regression: Skia commits the same props without drawing. On a shared runner the only measure of
   such work is wall time, and decision 1 rules that out. Script ms stays in the annotation for a
   person to compare.
4. **DPR 1 only.** At DPR 3, SwiftShader had not finished the rest window after six minutes.
5. **The document's size is counted too** (amended 2026-12-10, #2191). Each window also holds:
   - `domNodes`, the elements in the document;
   - `transformed`, those of them whose computed `transform` is not `none`, by the same predicate
     as `tests/e2e/webPerf.spec.ts`.

   Each is a high-water mark: the document is counted after every one of the window's 240
   frames, and the most is held. An element that lives a single frame counts. The counts' own
   style reads are taken out of the annotation's script and task ms, but not out of its long
   tasks. Measured on `df054959` (main after #2199), on this gate's table. Every unplanted run read the
   same counts, locally and on CI:

   | Window | Count | Budget | Floor | Measured |
   |---|---|---|---|---|
   | rest | `domNodes` | 1089 | 971 | 1079 |
   | rest | `transformed` | 288 | 252 | 280 |
   | turn | `domNodes` | 1309 | 1169 | 1299 |
   | turn | `transformed` | 354 | 310 | 344 |

   **Floors lowered (2026-12-11, #2193).** The fans' gloss draws each end of a fan, and its spot,
   as one picture instead of an inline SVG of every back. On that change the gate read rest 776
   and 130, turn 996 and 194: under all four floors above. The floors went to about 90% of those,
   in a pull request of their own before the change (rule 52): rest 698 and 117, turn 896 and 175.
   The budgets stay where they were until the change has landed, then come down to the new counts.

   **Budgets lowered (2026-12-12, #2193).** The change landed in #2244. Its CI run (48952864542, and
   two earlier runs, 48848228290 and 48844163103) read the same counts every time: rest 776 and 130,
   turn 996 and 194. The budgets went to the measured count plus the headroom above: ten `domNodes`
   (786 and 1006), about 3% `transformed` (134 and 200). The floors, set at about 90% of those
   counts, stay.

   **Floors lowered (2026-12-23, #2192).** Each opponent holds its cards as one hand, a single
   lit element a back, in place of a fan of whole card views and its gloss. On that change the
   gate read rest 598 and 120, turn 713 and 147: under three of the four floors above. The floors
   went to about 90% of those, in a pull request of their own before the change (rule 52): rest
   538 and 108, turn 642 and 132. The budgets stay where they were until the change has landed,
   then come down to the new counts.

   - **The `domNodes` headroom is under one card.** A face card is 15 elements and a back is 17
     (`docs/WEB-PERF.md` § What a card costs in the document). Ten over the measured count fails
     any added card, or a wrapper on every card.
     - A plant of one transformed `View` inside every card's box added 30 elements at rest and 33
       through the turn, and failed all four counts.
     - That plant passed a 3% `domNodes` budget (1,111 and 1,336).
     - `transformed` keeps about 3%: eight and ten.
   - **A transient counts.** Forty transformed elements planted for ten frames (100 to 110) failed:
     - rest `domNodes` (1,119), rest `transformed` (320) and turn `transformed` (366);
     - not turn `domNodes`, which those frames left under the turn's own high-water mark.
   - **The floor is about 90% of the measured count, set on its own, not from the budget.** A
     counter blind to one element in five read 863, 221, 1,039 and 277, and failed all four floors.

   **Raising a budget.** Re-measure on main and on the pull request's own CI run, and quote the
   `skia perf at 4x` line. Name the change that added the elements. Set the budget from the new
   count with the same headroom, and the floor at about 90% of it. A budget is never widened to
   absorb a count that nobody explains.

## Consequences

- The budgets move only in their own pull request, which cites a decision moving them (rule 52).
  `.github/CODEOWNERS` routes both files to the owner.
- The counts are near-deterministic but not exact: turn card writes vary by 76 between runs, and
  turn draws per frame by 0.16. Each budget leaves about 3% for that jitter, so a regression smaller
  than that passes.
- The document counts read the same in every run, so their headroom is not for jitter. It is less
  than one card. A change that adds any card or a wrapper to every card moves these budgets in a
  pull request of its own, and so does one that adds a transformed layer to a handful of views.
  So does a browser update that moves a single element.
