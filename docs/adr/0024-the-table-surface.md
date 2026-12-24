# 0024. The table is one plain surface

**Status:** Accepted
**Date:** 2026-12-24

## Context

The table was a woven cloth inside a wooden rim, on a black room. The owner's ruling, verbatim:
"Let's keep one simple adaptable table for now (not the one with signs that illuminate) then will
do more work later."

## Decision

1. The table is one smooth surface in the player's chosen colour, softly lit from the centre and
   dark at its edges. It fills the window, whatever its shape: no rim, no weave, no room round it.
2. The turn still reads from the pool of light over the seat on move, and from that seat's ring
   and name.
3. A suit is carved into it: one still picture, `assets/images/table_relief.webp`, holding shade and
   light alone in its alpha, laid over the felt so it takes whichever colour the player chose.
   It dims with the lamp and never moves.
4. One shader body, `FELT_BODY` in `components/table/feltShader.ts`, draws it on Skia and on the
   web fallback. A later look replaces that body; the lamp and its bakes stay as they are.

## Consequences

- Where ADR-0020 names the weave and the rail among the looks to keep, this record holds instead,
  and its refusal of a felt DPR cap no longer rests on the weave.
- `tests/ui-rules/feltSurface.test.ts` holds the surface smooth, opaque and dark at every edge.
