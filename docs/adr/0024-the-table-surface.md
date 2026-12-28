# 0024. The table is a still picture

**Status:** Accepted
**Date:** 2026-12-24

## Context

The table was a shader: a woven cloth in a wooden rim under a moving lamp, drawn every frame. The
owner asked for one simple table that adapts to every screen.

## Decision

1. The table is a rounded table in a dark room, seen from above: a metal rim, the cloth in the
   player's chosen colour, one carved suit. One still picture per colour,
   `assets/images/table/cloth_*.webp`, loaded when that colour is on screen, and pieces of it kept
   sharper in `assets/images/table/sharp/`: `clothCopyFor` picks one by the window and its density,
   and the whole picture stands until it is decoded. Rendered and finished by `scripts/art/table/`.
2. `components/table/tablePicture.tsx` lays the room and the rounded cloth in plain colour under
   the picture, so the table stands before it loads and without it.
3. `tableLayout`'s `rim` places it. The seats stand outside the rim, their hands on the cloth, and
   the rim runs off the window's foot.
4. Nothing on it moves at rest: no lamp, no particles, no loop. The seat on move is told by its
   ring, its light and the bar.
5. What an event throws (dust, sparks, suit pieces, a bomb's rings) goes through one layer over the
   cloth and under the cards: ready-made pictures as views of their own on iOS and Android
   (`components/table/particleLayer.tsx`), mounted once with the table and unseen
   at rest, so that no play mounts a view and no canvas over the table waits for the screen; a 2D canvas on the web, where one canvas costs
   less than a hundred elements restyled at every frame. One simulation feeds both
   (`components/table/burstScene.ts`, `useBurst.ts`), under one budget that shrinks while frames run
   late, and its frame callback is released when nothing flies.

## Consequences

- The Skia felt, the web felt, the lamp rig and their tracks are deleted. ADR-0020 is superseded, and
  the felt ADR-0018 counts is no longer there to count.
- Where ADR-0020 names the weave, the rail and the lamp among the looks to keep, this record holds
  instead.
