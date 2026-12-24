# 0024. The table is a still picture

**Status:** Accepted
**Date:** 2026-12-24

## Context

The table was a shader: a woven cloth in a wooden rim under a moving lamp, drawn every frame. The
owner asked for one simple table that adapts to every screen.

## Decision

1. The table is a rounded table in a dark room, seen from above: a metal rim, the cloth in the
   player's chosen colour, one carved suit. One still picture per colour,
   `assets/images/table/cloth_*.webp`, loaded when that colour is on screen.
2. `components/table/tablePicture.tsx` lays the room and the rounded cloth in plain colour under
   the picture, so the table stands before it loads and without it.
3. `tableLayout`'s `rim` places it. The seats stand outside the rim, their hands on the cloth, and
   the rim runs off the window's foot.
4. Nothing on it moves at rest: no lamp, no particles, no loop. The seat on move is told by its
   ring, its light and the bar.

## Consequences

- The Skia felt, the web felt and the lamp rig are no longer mounted by the table.
- Where ADR-0020 names the weave, the rail and the lamp among the looks to keep, this record holds
  instead.
