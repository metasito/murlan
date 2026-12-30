# 0037. The app is landscape everywhere, its browser too

**Status:** Accepted
**Date:** 2026-12-30, amended the same day to take in computers

Extends decision 2 (landscape on every screen) of
[ADR-0026](0026-royale-identity-landscape-and-pacing.md) to the browser.

## Context

The owner, 2026-12-30: "On web it should show landscape, on iPhone and Android phone too, like most
games", and of tablets, which were first to turn freely, on finding the table has no upright design:
"make tablets landscape too then ... all landscape?" A browser cannot be locked (iOS Safari has no
lock at all, and others only from a fullscreen page after a tap). The owner then ruled the same for
computers: the app is landscape everywhere.

## Decision

1. The native apps stay locked to landscape on phones and tablets, as before (ADR-0026, ADR-0034).
2. A browser window taller than wide, whatever points at it, draws `body` turned a quarter, from the
   stylesheet in `public/index.html`, so the first frame and every dialog are lying down. The window
   reports its sides changed over, the safe area is turned with it, and `lib/device/turned.ts` answers
   pointer and element places in the turned page's own.
3. The turn-your-device cover is left for the beat before a native app has turned. No browser is
   asked to turn, so nothing takes fullscreen.

## Consequences

- A browser's on-screen keyboard stands along the turned page's right side; the browser pans to the
  field. A real iPhone and iPad pass is owed for that, for scrolling and for the edge swipes.
- A desktop window made narrow is drawn sideways too.
- A room still stands a landscape window too narrow for it upright (`components/rooms/stageChrome.ts`).
- The menus' `useIsLandscape()` branches are reached only by a square window and by a native app's
  first frame.
