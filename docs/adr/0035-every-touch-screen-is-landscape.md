# 0035. Every phone and tablet is landscape, its browser too

**Status:** Accepted
**Date:** 2026-12-30

Extends decision 2 (landscape on every screen) of
[ADR-0026](0026-royale-identity-landscape-and-pacing.md) to the browser.

## Context

The owner, 2026-12-30: "On web it should show landscape, on iPhone and Android phone too, like most
games", and of tablets, which were first to turn freely, on finding the table has no upright design:
"make tablets landscape too then ... all landscape?" A browser on a phone or tablet cannot be locked
(iOS Safari has no lock at all, and others only from a fullscreen page after a tap).

## Decision

1. The native apps stay locked to landscape on phones and tablets, as before (ADR-0026, ADR-0034).
2. A touch screen's browser held upright draws `body` turned a quarter, from the stylesheet in
   `public/index.html`, so the first frame and every dialog are lying down. The window reports its
   sides changed over, the safe area is turned with it, and `lib/device/turned.ts` answers pointer and
   element places in the turned page's own.
3. The turn-your-device cover is left for a desktop window taller than wide, and for the beat before an
   app has turned. No browser is asked to turn, so nothing takes fullscreen.
4. A mouse's window is left as it is.

## Consequences

- A browser's on-screen keyboard stands along the turned page's right side; the browser pans to the
  field. A real iPhone and iPad pass is owed for that, for scrolling and for the edge swipes.
- Upright menu layouts stay: narrow desktop windows draw them.
