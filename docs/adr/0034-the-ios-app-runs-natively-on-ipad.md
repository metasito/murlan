# 0034. The iOS app runs natively on iPad, in landscape

**Status:** Accepted
**Date:** 2026-12-29

Supersedes decision 3 (tablet scope) of
[ADR-0026](0026-royale-identity-landscape-and-pacing.md). Its other decisions stand.

## Context

ADR-0026 kept `ios.supportsTablet` false: an iPad ran the iPhone app in compatibility mode. On
2026-12-29, filling in the App Store page, the owner asked for native iPad support. The table and
the menus already had tablet layouts, built and tested for the browser at 1024 x 768 to 1376 x 1032.

Two configurations were run on iPad simulators (13-inch and mini, iPadOS 27.2), the player's
Release build:

- `requireFullScreen` off: the window follows the device upright. The menus lay out upright, and
  the table stops at "Turn your device sideways". A player with rotation locked is stuck there.
- `requireFullScreen` on: every screen stays in landscape however the device is held, as on iPhone.

## Decision

1. `ios.supportsTablet` is `true`, one app for iPhone and iPad.
2. `ios.requireFullScreen` is `true`, so decision 2 of ADR-0026 (landscape on every screen) holds on
   iPad too. Apple has deprecated the key
   ([TN3192](https://developer.apple.com/documentation/technotes/tn3192-migrating-your-app-from-the-deprecated-uirequiresfullscreen-key)):
   built with the iOS 27 SDK it still honours the supported orientations, but no longer keeps the window from being resized.
3. The status bar is hidden (`UIStatusBarHidden`, not per view controller). An iPhone lying down shows
   none; an iPad does, and on the mini it was drawn over the table's menu and score.
4. The App Store page carries iPad pictures: Apple requires the 13-inch size of an app that runs on
   iPad.

## Consequences

- **The real-iPad pass ADR-0026 asked for has not been done.** The runs above are simulator runs. It
  is a step before the release, on TestFlight, in `docs/app-store/README.md`.
- A player can make the iPad window narrower than it is tall. The table then asks for a wider window
  (`landscapeHelp`, `lib/device/orientation.tsx`), since turning the iPad would not help. Resizing has not
  been run on an iPad: it belongs to the real-iPad pass above.
- `tests/tooling/identityDecisions.test.ts` pins the tablet, full-screen and status bar keys.
