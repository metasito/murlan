# ADR-0031: No picture of the game gates a change

**Status:** Accepted
**Date:** 2026-12-29

## Context

Supersedes ADR-0022. Two specs compared the game with fifteen committed pictures, pixel for pixel, on every
pull request. Any intended change of look turned them red and needed a dispatched run to draw the
pictures again. The owner, 2026-12-29: "the screenshot comparison (either disable it or fix it) in
order to not check stupid things", and "remove all that slows us down and doesn't give really a help".

## Decision

1. The picture specs, their pictures and the nightly workflow's `record` run are removed.
2. The specs that measure stay: layout, overlap, contrast, the hand (`handParity*`), the nightly
   pixel specs, and the table's cost at rest and in play.
3. A change a player can see is still read on its captures by `ui-review` (rule 55).

## Consequences

- An unintended change of colour, shadow, art or font that no measuring spec reads passes CI. Only a
  person or `ui-review` looking at captures catches it.
- A change of look needs no re-recording.
