# ADR-0022: The approved look is pictures of the game, not a mockup

**Status:** Superseded by ADR-0031; was Accepted
**Date:** 2026-12-02

## Context

A nightly suite compared the table with HTML mockups. Each change of look then needed two pull
requests, one for the mockup and one for the game, and the mockup still had to be taught every place
where the game differed. The owner, asked on 2026-12-02 whether to replace it with pictures of the
game's own approved look and drop the mockup's own-pull-request rule: "yes go. simplify all as per
your findings".

## Decision

1. The mockup comparison is gone: its nightly specs, their staging and their side-by-side page.
2. `look.spec.ts` compares a few still moments of the game with committed pictures, drawn
   on CI's runner, with no retry and threshold 0 (`match-lost` 0.0038: one level of 255, measured). The spec is a target (rule 52).
3. The pull request that changes the look re-records the pictures, and the owner approves them.
   The pictures are judges (rule 53), not targets, so they move with the code.
4. Tests that nothing overlaps, is cut off or runs off the screen stay. So do the specs that judge
   the game against itself or against physics, and rule 52 for their thresholds.

## Consequences

- Timing and motion between two still moments are held only by the specs that measure them, not by
  a mockup's trace.
- `tests/e2e/fixtures/lantern-table/` and `felt-and-card-materials/` stay as reference formulas that
  unit tests of the lamp, air, gloss, foil and cloth read. A change to one of those formulas may
  move its reference line in the same pull request, with the owner's review.
