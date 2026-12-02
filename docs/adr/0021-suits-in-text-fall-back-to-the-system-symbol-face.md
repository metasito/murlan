# 0021. Suits and a few marks in text fall back to the system symbol face

**Status:** Accepted
**Date:** 2026-12-02

## Context

Rajdhani and Inter, the two shipped families, draw `♥` (Inter only) but not `♠ ♣ ♦`, nor `▸` and `─`.
Copy writes them in running text ("3♠", "▸ 2 players", the FAQ), so those characters render in
whichever symbol face the platform picks. The subset build cannot add what the source faces lack.

## Decision

Card art never depends on a font: every suit is a vector path (`SUIT_GLYPHS`, `components/cardFaceModel.ts`).
Suits in running copy are left to the platform's symbol face, which every target ships, rather than
bundling a third family for four marks. `tests/tooling/fontSubset.test.ts` records each such
character in `SYSTEM_SYMBOLS` and fails on any other character no shipped face draws, and on a
recorded one a shipped face has since gained.

## Consequences

- A suit in text may differ in shape between platforms; the card faces do not.
- A new character outside both faces is a red test until it is recorded here or drawn another way.
